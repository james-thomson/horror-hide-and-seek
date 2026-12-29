import { Client, CloseCode, ErrorCode, MatchMakeError, type Room } from '@colyseus/sdk';
import type { Vec3 } from '../shared/geometry';
import type { MoveInput } from '../shared/movement';
import { ROOM_NAME, UPDATES_PER_SECOND, type CrashNoise } from '../shared/protocol';
import { HouseState, isShining, type Mood, type Outcome, type TorchMode } from '../shared/state';
import { pickItem } from '../shared/throwables';
import { OtherPlayer, type Pose } from './otherPlayer';
import { Prediction } from './prediction';
import type { ItemPlace } from './scene/throwableMeshes';

const BETWEEN_SENDS = 1 / UPDATES_PER_SECOND;
/** Together these keep trying for about as long as the server keeps your place. */
const RECONNECT_TRIES = 9;
const RECONNECT_LONGEST_WAIT = 2000;

const nowInSeconds = (): number => performance.now() / 1000;

export interface OtherView {
  readonly slot: number;
  readonly pose: Pose;
  readonly isCrouched: boolean;
  readonly isHolding: boolean;
  readonly torch: TorchMode;
}

interface Other {
  readonly slot: number;
  readonly player: OtherPlayer;
  isCrouched: boolean;
  isCaught: boolean;
  torch: TorchMode;
}

interface Item {
  heldBy: string;
  /** Only while nobody has it. */
  loose: OtherPlayer | null;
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
  /** Called the moment the monster gets you. */
  onCaught: () => void = () => undefined;
  onCrash: (noise: CrashNoise) => void = () => undefined;
  isDropped = false;
  isCaught = false;
  /** You came in too late to play, so you're a ghost until the next round. */
  isWaiting = false;
  outcome: Outcome = 'playing';
  /** Until somebody wins, or 0 if nobody's about to. */
  secondsLeft = 0;
  torch: TorchMode = 'off';

  private readonly others = new Map<string, Other>();
  private readonly items: Item[] = [];
  private readonly monster = new OtherPlayer();
  private monsterMood: Mood = 'wandering';
  private readonly prediction: Prediction;
  private sinceSend = 0;
  private round: number;

  private constructor(private readonly room: Room<unknown, HouseState>, state: HouseState) {
    const me = state.players.get(room.sessionId);
    if (!me) throw new Error('Joined, but the server has no player for us');
    this.prediction = new Prediction(me);
    this.round = state.round;
    this.isWaiting = me.isCaught;
    this.isCaught = me.isCaught;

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
    room.onMessage('crash', (noise: CrashNoise) => this.onCrash(noise));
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

  get isHolding(): boolean {
    return this.items.some((item) => item.heldBy === this.room.sessionId);
  }

  /** What you'd pick up if you tried now, as a place in THROWABLES. */
  itemInReach({ yaw, isCrouched }: MoveInput): number | null {
    if (this.isCaught || this.isHolding) return null;
    const now = nowInSeconds();
    return pickItem({ ...this.position, isCrouched }, yaw, this.items.map((item) => item.loose?.poseAt(now) ?? null));
  }

  grab(item: number): void {
    if (!this.isDropped) this.room.send('grab', { item });
  }

  throw(yaw: number, pitch: number): void {
    if (!this.isDropped) this.room.send('throw', { yaw, pitch });
  }

  switchTorch(): void {
    if (!this.isDropped) this.room.send('torch', { isOn: !isShining(this.torch) });
  }

  /** Move, and pass it on to the server. While disconnected you're stuck, as others see you. */
  frame(input: MoveInput, seconds: number): void {
    if (this.isDropped) return;
    this.prediction.step(input, seconds);
    this.sinceSend += seconds;
    if (this.sinceSend < BETWEEN_SENDS) return;
    this.sinceSend %= BETWEEN_SENDS;
    const batch = this.prediction.takeBatch(input.yaw, input.isCrouched);
    if (batch) this.room.send('move', batch);
  }

  /** Everyone still hiding. Nobody can see a ghost. */
  seeOthers(): OtherView[] {
    const now = nowInSeconds();
    return [...this.others].flatMap(([id, { slot, player, isCrouched, isCaught, torch }]) => {
      const pose = isCaught ? null : player.poseAt(now);
      const isHolding = this.items.some((item) => item.heldBy === id);
      return pose ? [{ slot, pose, isCrouched, isHolding, torch }] : [];
    });
  }

  /** Where everything you can throw is, in the same order as THROWABLES. */
  seeItems(): (ItemPlace | null)[] {
    const now = nowInSeconds();
    return this.items.map(({ heldBy, loose }) => {
      if (heldBy === this.room.sessionId) return { in: 'your hand' };
      const holder = this.others.get(heldBy);
      if (holder) return { in: 'their hand', slot: holder.slot };
      const at = loose?.poseAt(now);
      return at ? { in: 'the house', at } : null;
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
    this.outcome = state.outcome as Outcome;
    this.secondsLeft = state.secondsLeft;
    const isNewRound = this.round !== state.round;
    this.round = state.round;
    if (isNewRound) this.isWaiting = false;
    state.players.forEach((player, id) => {
      if (id === this.room.sessionId) {
        this.prediction.confirm(player, player.lastBatch);
        const isJustCaught = !this.isCaught && player.isCaught;
        this.isCaught = player.isCaught;
        this.torch = player.torch as TorchMode;
        if (isJustCaught) this.onCaught();
        if (isNewRound) this.onNewRound();
        return;
      }
      let other = this.others.get(id);
      if (!other) {
        other = { slot: player.slot, player: new OtherPlayer(), isCrouched: false, isCaught: false, torch: 'off' };
        this.others.set(id, other);
      }
      other.player.update(player, now);
      other.isCrouched = player.isCrouched;
      other.isCaught = player.isCaught;
      other.torch = player.torch as TorchMode;
    });
    state.items.forEach((item, i) => this.receiveItem(item, i, now));
    this.monster.update(state.monster, now);
    this.monsterMood = state.monster.mood as Mood;
    for (const id of this.others.keys()) if (!state.players.has(id)) this.others.delete(id);
  }

  private receiveItem({ x, y, z, heldBy }: Readonly<Vec3> & { readonly heldBy: string }, index: number, now: number): void {
    const item = (this.items[index] ??= { heldBy, loose: null });
    item.heldBy = heldBy;
    if (heldBy !== '') {
      item.loose = null;
      return;
    }
    // When it's let go it starts from the hand, instead of gliding from where it was picked up.
    item.loose ??= new OtherPlayer();
    item.loose.update({ x, y, z, yaw: 0 }, now);
  }
}

export function explainFailure(error: unknown): string {
  // Joining only fails this way when all the places are taken, because the house is always open.
  if (error instanceof MatchMakeError && error.code === ErrorCode.MATCHMAKE_INVALID_CRITERIA) {
    return 'The house is full. Wait for someone to leave, then try again.';
  }
  return 'Can\'t reach the house. Check the game is running and you\'re on the same Wi-Fi.';
}
