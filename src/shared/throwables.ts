import { segmentHitsBox, type Vec3 } from './geometry';
import { floorY, STRUCTURE_OCCLUDERS, type Floor } from './house';
import type { Body } from './light';

/*
 * Things you can pick up and throw. Where each one is right now is in HouseState.items.
 */

/** Half its height, in metres. For bouncing, everything is a ball this big. */
export const RADIUS = { ball: 0.07, tin: 0.06, block: 0.05, cup: 0.05 } as const;
export type ThrowableKind = keyof typeof RADIUS;

export interface Throwable {
  readonly kind: ThrowableKind;
  /** Where its middle is at the start of a round. */
  readonly start: Readonly<Vec3>;
}

/** `up` is the height of whatever it stands on. */
const put = (kind: ThrowableKind, floor: Floor, x: number, z: number, up = 0): Throwable =>
  ({ kind, start: { x, y: floorY(floor) + up + RADIUS[kind], z } });

export const THROWABLES: readonly Throwable[] = [
  put('ball', 0, 7.5, 0.5), // hall
  put('cup', 0, 1.85, 3.4, 0.39), // living room, coffee table
  put('block', 0, 0.8, 2.3),
  put('cup', 0, 2.4, 8.7, 0.76), // dining table
  put('tin', 0, 1.9, 11.62, 0.76), // sideboard
  put('tin', 0, 6.65, 9.2, 0.92), // kitchen island
  put('cup', 0, 5.62, 11.5, 0.92), // counter
  put('tin', 0, 9.45, 11.5, 0.86), // utility room, washer
  put('cup', 0, 11.4, 2.6, 0.76), // study, desk
  put('block', 0, 8.95, 6.6, 0.55),
  put('ball', 1, 7.3, 0.4, 0.5), // landing, chest
  put('cup', 1, 0.4, 1.3, 0.95), // main bedroom, dresser
  put('ball', 1, 2.9, 10.2), // nursery
  put('block', 1, 2.4, 7.4, 0.95),
  put('tin', 1, 5.6, 11), // bathroom
  put('tin', 1, 12.6, 9.2), // box room
  put('cup', 1, 8.4, 3.6, 0.95), // spare room, dresser
];

/** How far to the side, below your feet and above them you can stretch. */
const REACH = { across: 1.25, below: 0.4, above: 2.3 };
const SHOULDER = { standing: 1.2, crouched: 0.6 };
/** Radians to either side of straight ahead. */
const IN_FRONT = 1;
/** Close enough that it doesn't matter which way you face. */
const UNDERFOOT = 0.4;

/** You can stretch over furniture, but not through walls. */
export function canReach(player: Body, item: Readonly<Vec3>): boolean {
  const up = item.y - player.y;
  if (up < -REACH.below || up > REACH.above) return false;
  if (Math.hypot(item.x - player.x, item.z - player.z) > REACH.across) return false;
  const shoulder = { x: player.x, y: player.y + (player.isCrouched ? SHOULDER.crouched : SHOULDER.standing), z: player.z };
  return !STRUCTURE_OCCLUDERS.some((box) => segmentHitsBox(shoulder, item, box));
}

/** Which of these you'd pick up: the one you're most nearly facing. Returns its index, or null. */
export function pickItem(player: Body, yaw: number, items: readonly (Readonly<Vec3> | null)[]): number | null {
  let best: number | null = null;
  let bestTurn = IN_FRONT;
  items.forEach((item, i) => {
    if (!item || !canReach(player, item)) return;
    const across = Math.atan2(item.x - player.x, item.z - player.z) - yaw;
    const isUnderfoot = Math.hypot(item.x - player.x, item.z - player.z) < UNDERFOOT;
    const turn = isUnderfoot ? 0 : Math.abs(Math.atan2(Math.sin(across), Math.cos(across)));
    if (turn >= bestTurn) return;
    best = i;
    bestTurn = turn;
  });
  return best;
}
