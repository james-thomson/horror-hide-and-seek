import { Client, CloseCode, ErrorCode, MatchMakeError, type Room } from '@colyseus/sdk';
import type { MoveInput } from '../shared/movement';
import { ROOM_NAME, UPDATES_PER_SECOND } from '../shared/protocol';
import { HouseState, type Mood } from '../shared/state';
import { OtherPlayer, type Pose } from './otherPlayer';
import { Prediction } from './prediction';

const BETWEEN_SENDS = 1 / UPDATES_PER_SECOND;
/** Together these keep trying for about as long as the server keeps your place. */
const RECONNECT_TRIES = 9;
const RECONNECT_LONGEST_WAIT = 2000;

const nowInSeconds = (): number => performance.now() / 1000;

export interface OtherView {
  readonly slot: number;
  readonly pose: Pose;
}

export interface MonsterView {
  readonly pose: Pose;
  readonly mood: Mood;
}

/** Your place in the shared house: where you are, and where everyone else (and everything else) is. */
export class Connection {
  /** Called once if the house is gone for good. Not called when you choose to leave. */
  onLost: () => void = () => undefined;
  /** Called when a new round puts everyone back at the front door. */
  onNewRound: () => void = () => undefined;
  isDropped = false;
  isCaught = false;

  private readonly others = new Map<string, { slot: number; player: OtherPlayer; isCaught: boolean }>();
  private readonly monster = new OtherPlayer();
  private monsterMood: Mood = 'wandering';
  private readonly prediction: Prediction;
  private sinceSend = 0;

  private constructor(private readonly room: Room<unknown, HouseState>, state: HouseState) {
    const me = state.players.get(room.sessionId);
    if (!me) throw new Error('Joined, but the server has no player for us');
    this.prediction = new Prediction(me);

    // Not 0, because clocks sometimes get put back while you're playing.
    room.reconnection.minUptime = -Infinity;
    room.reconnection.maxRetries = RECONNECT_TRIES;
    room.reconnection.maxDelay = RECONNECT_LONGEST_WAIT;
    room.onDrop(() => {
      this.isDropped = true;
      this.prediction.forgetUnconfirmed();
    });
    room.onReconnect(() => { this.isDropped = false; });
    room.onLeave((code) => { if (code !== CloseCode.CONSENTED) this.onLost(); });
    room.onStateChange((latest) => this.receive(latest));
    this.receive(state);
  }

  static async join(): Promise<Connection> {
    const room = await new Client(location.origin).join<HouseState>(ROOM_NAME, {}, HouseState);
    const state = room.state.players?.has(room.sessionId)
      ? room.state
      : await new Promise<HouseState>((done, fail) => {
        room.onStateChange.once(done);
        room.onLeave.once(() => fail(new Error('Left before the house arrived')));
      });
    return new Connection(room, state);
  }

  get position(): Prediction['position'] {
    return this.prediction.position;
  }

  get playerCount(): number {
    return this.others.size + 1;
  }

  /** Including you. */
  get caughtCount(): number {
    return [...this.others.values()].filter((other) => other.isCaught).length + (this.isCaught ? 1 : 0);
  }

  /** Move, and pass it on to the server. While disconnected you're stuck, as others see you. */
  frame(input: MoveInput, seconds: number): void {
    if (this.isDropped) return;
    this.prediction.step(input, seconds);
    this.sinceSend += seconds;
    if (this.sinceSend < BETWEEN_SENDS) return;
    this.sinceSend %= BETWEEN_SENDS;
    const batch = this.prediction.takeBatch(input.yaw);
    if (batch) this.room.send('move', batch);
  }

  /** Everyone still hiding. Nobody can see a ghost. */
  seeOthers(): OtherView[] {
    const now = nowInSeconds();
    return [...this.others.values()].flatMap(({ slot, player, isCaught }) => {
      const pose = isCaught ? null : player.poseAt(now);
      return pose ? [{ slot, pose }] : [];
    });
  }

  seeMonster(): MonsterView | null {
    const pose = this.monster.poseAt(nowInSeconds());
    return pose && { pose, mood: this.monsterMood };
  }

  leave(): void {
    void this.room.leave();
  }

  /** Development only: the server ignores this in a real game. */
  goTo(x: number, floor: 0 | 1, z: number): void {
    this.room.send('goTo', { x, floor, z });
  }

  private receive(state: HouseState): void {
    const now = nowInSeconds();
    state.players.forEach((player, id) => {
      if (id === this.room.sessionId) {
        this.prediction.confirm(player, player.lastBatch);
        const isNewRound = this.isCaught && !player.isCaught;
        this.isCaught = player.isCaught;
        if (isNewRound) this.onNewRound();
        return;
      }
      let other = this.others.get(id);
      if (!other) {
        other = { slot: player.slot, player: new OtherPlayer(), isCaught: false };
        this.others.set(id, other);
      }
      other.player.update(player, now);
      other.isCaught = player.isCaught;
    });
    this.monster.update(state.monster, now);
    this.monsterMood = state.monster.mood as Mood;
    for (const id of this.others.keys()) if (!state.players.has(id)) this.others.delete(id);
  }
}

export function explainFailure(error: unknown): string {
  // Joining only fails this way when all the places are taken, because the house is always open.
  if (error instanceof MatchMakeError && error.code === ErrorCode.MATCHMAKE_INVALID_CRITERIA) {
    return 'The house is full. Wait for someone to leave, then try again.';
  }
  return 'Can\'t reach the house. Check the game is running and you\'re on the same Wi-Fi.';
}
