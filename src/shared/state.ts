import { schema, t, type SchemaType } from '@colyseus/schema';

/*
 * What the server tells every phone. Colyseus sends only what changed.
 * Full-precision numbers, so replaying your own moves lands in exactly the same spot.
 */

/** Failing means it's flickering, just before it dies. Dead ones won't switch on for a while. */
export type TorchMode = 'off' | 'on' | 'failing' | 'dead';
export const isShining = (torch: TorchMode): boolean => torch === 'on' || torch === 'failing';

export const PlayerState = schema({
  /** 0 to 3. Decides where they start and what they wear. */
  slot: t.uint8(),
  x: t.float64(),
  y: t.float64(),
  z: t.float64(),
  yaw: t.float32(),
  isCrouched: t.boolean(),
  /** The last batch of moves the server has applied for this player. */
  lastBatch: t.uint32(),
  /** The monster got them. They're a ghost until the round ends. */
  isCaught: t.boolean(),
  /** A TorchMode. */
  torch: t.string(),
}, 'PlayerState');
export type PlayerState = SchemaType<typeof PlayerState>;

/** Wandering the house, going to see what a noise was, or after someone it has seen. */
export type Mood = 'wandering' | 'curious' | 'hunting';

export const MonsterState = schema({
  x: t.float32(),
  y: t.float32(),
  z: t.float32(),
  yaw: t.float32(),
  /** A Mood. */
  mood: t.string(),
}, 'MonsterState');
export type MonsterState = SchemaType<typeof MonsterState>;

export const ItemState = schema({
  x: t.float32(),
  y: t.float32(),
  z: t.float32(),
  /** Session id of whoever has it, or empty. While it's held, the position means nothing. */
  heldBy: t.string(),
}, 'ItemState');
export type ItemState = SchemaType<typeof ItemState>;

/** How the round is going, or how it ended: somebody lasted long enough, or it got everyone. */
export type Outcome = 'playing' | 'survived' | 'caught';

export const HouseState = schema({
  /** Goes up by one each time everybody goes back to the front door. */
  round: t.uint32().default(0),
  /** An Outcome. */
  outcome: t.string(),
  /** Whole seconds until somebody wins, or 0 if nobody's about to. */
  secondsLeft: t.uint8(),
  /** By session id. */
  players: t.map(PlayerState),
  monster: MonsterState,
  /** In the same order as THROWABLES. */
  items: t.array(ItemState),
}, 'HouseState');
export type HouseState = SchemaType<typeof HouseState>;
