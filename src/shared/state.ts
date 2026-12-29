import { schema, t, type SchemaType } from '@colyseus/schema';

/*
 * What the server tells every phone. Colyseus sends only what changed.
 * Full-precision numbers, so replaying your own moves lands in exactly the same spot.
 */

export const PlayerState = schema({
  /** 0 to 3. Decides where they start and what they wear. */
  slot: t.uint8(),
  x: t.float64(),
  y: t.float64(),
  z: t.float64(),
  yaw: t.float32(),
  /** The last batch of moves the server has applied for this player. */
  lastBatch: t.uint32(),
}, 'PlayerState');
export type PlayerState = SchemaType<typeof PlayerState>;

export const HouseState = schema({
  /** By session id. */
  players: t.map(PlayerState),
}, 'HouseState');
export type HouseState = SchemaType<typeof HouseState>;
