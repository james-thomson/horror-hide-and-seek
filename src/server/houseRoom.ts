import { CloseCode, Room, type Client } from '@colyseus/core';
import { floorY } from '../shared/house';
import { movePlayer, SPAWNS } from '../shared/movement';
import { isMoveBatch, MAX_PLAYERS, RECONNECT_SECONDS, UPDATES_PER_SECOND } from '../shared/protocol';
import { HouseState, PlayerState } from '../shared/state';
import { TimeAllowance } from './timeAllowance';

const nowInSeconds = (): number => performance.now() / 1000;

/** The one house everybody plays in. The server decides where everyone is. */
export class HouseRoom extends Room<{ state: HouseState }> {
  /** Lets the browser console teleport you. Only for `npm run dev`. */
  static allowTeleport = false;

  override maxClients = MAX_PLAYERS;
  /** The house stays open when everyone has left. */
  override autoDispose = false;
  override patchRate = 1000 / UPDATES_PER_SECOND;
  override state = new HouseState();

  private readonly allowances = new Map<string, TimeAllowance>();

  override onCreate(): void {
    this.onMessage('move', (client, message: unknown) => this.move(client, message));
    if (HouseRoom.allowTeleport) {
      this.onMessage('goTo', (client, to: { x: number; floor: 0 | 1; z: number }) => {
        this.state.players.get(client.sessionId)?.assign({ x: to.x, y: floorY(to.floor), z: to.z });
      });
    }
  }

  override onJoin(client: Client): void {
    const taken = new Set([...this.state.players.values()].map((p) => p.slot));
    const slot = SPAWNS.findIndex((_, i) => !taken.has(i));
    const spawn = SPAWNS[slot];
    if (!spawn) throw new Error('The house is full');
    this.state.players.set(client.sessionId, new PlayerState().assign({ slot, ...spawn, yaw: 0, lastBatch: 0 }));
    this.allowances.set(client.sessionId, new TimeAllowance(nowInSeconds()));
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
  }

  private move(client: Client, message: unknown): void {
    const player = this.state.players.get(client.sessionId);
    const allowance = this.allowances.get(client.sessionId);
    if (!player || !allowance || !isMoveBatch(message)) return;
    let position = { x: player.x, y: player.y, z: player.z };
    for (const step of message.steps) {
      position = movePlayer(position, step, allowance.spend(step.seconds, nowInSeconds()));
    }
    player.assign({ ...position, yaw: message.yaw, lastBatch: message.id });
  }
}
