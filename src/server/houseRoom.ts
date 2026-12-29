import { CloseCode, Room, type Client } from '@colyseus/core';
import { floorY } from '../shared/house';
import { movePlayer, SPAWNS } from '../shared/movement';
import { isGrab, isMoveBatch, isThrow, isTorchSwitch, MAX_PLAYERS, RECONNECT_SECONDS, UPDATES_PER_SECOND, type CrashNoise } from '../shared/protocol';
import { HouseState, isShining, PlayerState } from '../shared/state';
import { HidingSpots } from './hidingSpots';
import { Items } from './items';
import { Monster } from './monster';
import { Paths } from './paths';
import { Round } from './round';
import { CRASH_LASTS, crashReach, noiseReach } from './senses';
import { TimeAllowance } from './timeAllowance';
import { Torch } from './torch';

/** The monster can't touch you while you're still coming through the door. */
const ARRIVING = 5;
/** If the laptop stalls, the monster doesn't leap ahead. */
const LONGEST_TICK = 0.1;

const nowInSeconds = (): number => performance.now() / 1000;

/** The one house everybody plays in. The server decides where everyone is, and runs the monster. */
export class HouseRoom extends Room<{ state: HouseState }> {
  /** Lets the browser console teleport you. Only for `npm run dev`. */
  static allowTeleport = false;

  override maxClients = MAX_PLAYERS;
  /** The house stays open when everyone has left. */
  override autoDispose = false;
  override patchRate = 1000 / UPDATES_PER_SECOND;
  override state = new HouseState();

  private readonly allowances = new Map<string, TimeAllowance>();
  /** Seconds until the monster can notice each new arrival. */
  private readonly arriving = new Map<string, number>();
  private readonly torches = new Map<string, Torch>();
  private readonly items = new Items(this.state.items);
  private paths!: Paths;
  private monster!: Monster;
  private round = new Round();
  /** Outlives each monster, so nowhere stays safe. */
  private readonly hidingSpots = new HidingSpots();

  override async onCreate(): Promise<void> {
    this.paths = await Paths.load();
    this.startRound();
    this.setSimulationInterval((ms) => this.advance(Math.min(LONGEST_TICK, ms / 1000)), 1000 / UPDATES_PER_SECOND);
    this.onMessage('move', (client, message: unknown) => this.move(client, message));
    this.onMessage('grab', (client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (player && !player.isCaught && isGrab(message)) this.items.grab(client.sessionId, player, message.item);
    });
    this.onMessage('throw', (client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (player && isThrow(message)) this.items.throw(client.sessionId, player, message);
    });
    this.onMessage('torch', (client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (player && !player.isCaught && isTorchSwitch(message)) this.torches.get(client.sessionId)?.switch(message.isOn);
    });
    if (HouseRoom.allowTeleport) {
      this.onMessage('goTo', (client, to: { x: number; floor: 0 | 1; z: number }) => {
        this.state.players.get(client.sessionId)?.assign({ x: to.x, y: floorY(to.floor), z: to.z });
      });
    }
  }

  override onJoin(client: Client): void {
    if (this.state.players.size === 0) this.startRound();
    const taken = new Set([...this.state.players.values()].map((p) => p.slot));
    const slot = SPAWNS.findIndex((_, i) => !taken.has(i));
    const spawn = SPAWNS[slot];
    if (!spawn) throw new Error('The house is full');
    this.state.players.set(client.sessionId, new PlayerState().assign({ slot, ...spawn, yaw: 0, isCrouched: false, lastBatch: 0, isCaught: !this.round.isOpen, torch: 'off' }));
    this.torches.set(client.sessionId, new Torch());
    this.allowances.set(client.sessionId, new TimeAllowance(nowInSeconds()));
    this.arriving.set(client.sessionId, ARRIVING);
  }

  /** Wi-Fi dropped, or the phone went to sleep. They stand where they were until they're back. */
  override onDrop(client: Client, code?: number): void {
    // Closing or reloading the page is leaving, so free the place straight away.
    if (code === CloseCode.GOING_AWAY) return;
    this.allowReconnection(client, RECONNECT_SECONDS).catch(() => undefined);
  }

  override onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) this.items.drop(client.sessionId, player);
    this.state.players.delete(client.sessionId);
    this.allowances.delete(client.sessionId);
    this.arriving.delete(client.sessionId);
    this.torches.delete(client.sessionId);
  }

  /** Moves the house on. Runs by itself, many times a second. */
  advance(seconds: number): void {
    const players = [...this.state.players.entries()];
    // The house waits for someone to come in.
    if (players.length === 0) return;

    for (const [id, left] of this.arriving) {
      if (left > seconds) this.arriving.set(id, left - seconds);
      else this.arriving.delete(id);
    }
    for (const { item, at, impact } of this.items.advance(seconds)) {
      const reach = crashReach(impact);
      if (reach === 0) continue;
      this.monster.hear(at, reach, CRASH_LASTS);
      this.broadcast('crash', { item, ...at, impact } satisfies CrashNoise);
    }
    for (const [id, player] of players) {
      const torch = this.torches.get(id)!;
      torch.update(seconds);
      player.torch = torch.mode;
    }
    const prey = players
      .filter(([id]) => this.canBeNoticed(id))
      .map(([id, { x, y, z, isCrouched }]) => ({ id, x, y, z, isCrouched, isTorchOn: isShining(this.torches.get(id)!.mode) }));
    this.monster.fury = this.round.fury;
    for (const id of this.monster.update(seconds, prey)) {
      const player = this.state.players.get(id)!;
      player.isCaught = true;
      this.items.drop(id, player);
      this.replaceTorch(id, player);
    }

    const wasPlaying = this.round.outcome === 'playing';
    this.round.update(seconds, players.map(([, player]) => player));
    // Somebody made it, so it slinks back to its lair.
    if (wasPlaying && this.round.outcome === 'survived') this.monster = new Monster(this.paths, this.hidingSpots);
    this.showMonster();
    this.showRound();
    if (this.round.isFinished) this.startRound();
  }

  /** Everyone back to the front door, the monster back to its lair, and everything back in its place. */
  private startRound(): void {
    this.hidingSpots.endRound();
    this.round = new Round();
    this.state.round++;
    this.showRound();
    this.monster = new Monster(this.paths, this.hidingSpots);
    this.showMonster();
    this.items.tidy();
    for (const [id, player] of this.state.players.entries()) {
      player.assign({ ...SPAWNS[player.slot]!, isCrouched: false, isCaught: false });
      this.replaceTorch(id, player);
    }
  }

  private replaceTorch(id: string, player: PlayerState): void {
    const torch = new Torch();
    this.torches.set(id, torch);
    player.torch = torch.mode;
  }

  private showMonster(): void {
    this.state.monster.assign({ ...this.monster.position, yaw: this.monster.yaw, mood: this.monster.mood });
  }

  private showRound(): void {
    this.state.assign({ outcome: this.round.outcome, secondsLeft: this.round.secondsLeft });
  }

  private canBeNoticed(id: string): boolean {
    return this.round.outcome === 'playing' && !this.arriving.has(id) && this.state.players.get(id)?.isCaught === false;
  }

  private move(client: Client, message: unknown): void {
    const player = this.state.players.get(client.sessionId);
    const allowance = this.allowances.get(client.sessionId);
    if (!player || !allowance || !isMoveBatch(message)) return;
    let position = { x: player.x, y: player.y, z: player.z };
    let seconds = 0;
    let distance = 0;
    for (const step of message.steps) {
      const granted = allowance.spend(step.seconds, nowInSeconds());
      const next = movePlayer(position, step, granted);
      seconds += granted;
      distance += Math.hypot(next.x - position.x, next.z - position.z);
      position = next;
    }
    player.assign({ ...position, yaw: message.yaw, isCrouched: message.isCrouched, lastBatch: message.id });
    // Timed by the phone's steps, so a Wi-Fi hiccup that bunches them up doesn't sound like a sprint.
    if (seconds > 0 && this.canBeNoticed(client.sessionId)) {
      this.monster.hear(position, noiseReach(distance / seconds), seconds);
    }
  }
}
