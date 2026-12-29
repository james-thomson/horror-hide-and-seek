import { CloseCode, Room, type Client } from '@colyseus/core';
import { floorY } from '../shared/house';
import { movePlayer, SPAWNS } from '../shared/movement';
import { isMoveBatch, MAX_PLAYERS, RECONNECT_SECONDS, UPDATES_PER_SECOND } from '../shared/protocol';
import { HouseState, PlayerState } from '../shared/state';
import { Monster } from './monster';
import { Paths } from './paths';
import { noiseReach } from './senses';
import { TimeAllowance } from './timeAllowance';

/** How long everyone sees that they've all been caught before the next round. */
export const BETWEEN_ROUNDS = 6;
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
  private paths!: Paths;
  private monster!: Monster;
  private untilNextRound = BETWEEN_ROUNDS;

  override async onCreate(): Promise<void> {
    this.paths = await Paths.load();
    this.startRound();
    this.setSimulationInterval((ms) => this.advance(Math.min(LONGEST_TICK, ms / 1000)), 1000 / UPDATES_PER_SECOND);
    this.onMessage('move', (client, message: unknown) => this.move(client, message));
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
    this.state.players.set(client.sessionId, new PlayerState().assign({ slot, ...spawn, yaw: 0, lastBatch: 0, isCaught: false }));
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
    this.state.players.delete(client.sessionId);
    this.allowances.delete(client.sessionId);
    this.arriving.delete(client.sessionId);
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
    const prey = players
      .filter(([id]) => this.canBeNoticed(id))
      .map(([id, { x, y, z }]) => ({ id, x, y, z }));
    for (const id of this.monster.update(seconds, prey)) this.state.players.get(id)!.isCaught = true;
    this.showMonster();

    if (!players.every(([, player]) => player.isCaught)) {
      this.untilNextRound = BETWEEN_ROUNDS;
      return;
    }
    this.untilNextRound -= seconds;
    if (this.untilNextRound <= 0) this.startRound();
  }

  /** Everyone back to the front door, and the monster back to its lair. */
  private startRound(): void {
    this.untilNextRound = BETWEEN_ROUNDS;
    this.monster = new Monster(this.paths);
    this.showMonster();
    for (const player of this.state.players.values()) {
      player.assign({ ...SPAWNS[player.slot]!, isCaught: false });
    }
  }

  private showMonster(): void {
    this.state.monster.assign({ ...this.monster.position, yaw: this.monster.yaw, mood: this.monster.mood });
  }

  private canBeNoticed(id: string): boolean {
    return !this.arriving.has(id) && this.state.players.get(id)?.isCaught === false;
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
    player.assign({ ...position, yaw: message.yaw, lastBatch: message.id });
    // Timed by the phone's steps, so a Wi-Fi hiccup that bunches them up doesn't sound like a sprint.
    if (seconds > 0 && this.canBeNoticed(client.sessionId)) {
      this.monster.hear(position, noiseReach(distance / seconds), seconds);
    }
  }
}
