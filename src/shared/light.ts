import { FURNITURE_BLOCKERS } from './furniture';
import { clamp, segmentHitsBox, type Box, type Vec3 } from './geometry';
import { floorY, HOUSE, STRUCTURE_OCCLUDERS, WALLS } from './house';
import { eyeHeight, PLAYER_RADIUS } from './movement';

/*
 * How dark each part of the house is. The phone draws with this and the monster
 * sees by it, so a corner that looks dark really does hide you.
 *
 * Most of it is soft light from the night sky, worked out once for the house
 * while the game loads.
 *
 * For each point on a surface we ask "how much window can you see from here?".
 * That gives rooms a gentle glow near the windows, real darkness in the corners
 * and soft shadows under furniture, and costs nothing at all while playing.
 */

/** How lit a point is, from near 0 (pitch dark corner) to 1 (right by a window). */
export type LightAt = (point: Vec3, normal: Vec3) => number;

/** A point on a window that we look for from everywhere else. */
interface Glint extends Vec3 {
  /** Whatever blocked the last look. It very often blocks the next one too. */
  blocker: Box | null;
}

interface Pane {
  readonly samples: readonly Glint[];
  readonly area: number;
  /** Points into the room. */
  readonly inward: Vec3;
}

/** Never quite black, so a phone screen always shows something. */
const DARKEST = 0.16;
const GLOW = 2.8;
const REACH = 9;
/** Not worth checking whether you can see it. */
const TOO_FAINT = 0.002;

const PANES: readonly Pane[] = WALLS.flatMap((wall) => {
  const inwards = wall.at === 0 ? 1 : -1;
  return wall.openings.filter((o) => o.kind === 'window').map((o) => {
    const y = floorY(wall.floor) + (o.sill + o.head) / 2;
    const inward = wall.runs === 'x' ? { x: 0, y: 0, z: inwards } : { x: inwards, y: 0, z: 0 };
    const samples = [-0.25, 0.25].map((t) => {
      const alongWall = o.at + t * o.width;
      return wall.runs === 'x'
        ? { x: alongWall, y: y + t * 0.8, z: wall.at, blocker: null }
        : { x: wall.at, y: y + t * 0.8, z: alongWall, blocker: null };
    });
    return { samples, area: o.width * (o.head - o.sill), inward };
  });
});

const OCCLUDERS: readonly Box[] = [...STRUCTURE_OCCLUDERS, ...FURNITURE_BLOCKERS];

function canSee(from: Vec3, glint: Glint): boolean {
  if (glint.blocker && segmentHitsBox(from, glint, glint.blocker)) return false;
  for (const box of OCCLUDERS) {
    if (segmentHitsBox(from, glint, box)) {
      glint.blocker = box;
      return false;
    }
  }
  return true;
}

export const skylightAt: LightAt = (point, normal) => {
  const from = {
    x: point.x + normal.x * 0.03,
    y: point.y + normal.y * 0.03,
    z: point.z + normal.z * 0.03,
  };
  let light = 0;
  for (const pane of PANES) {
    for (const sample of pane.samples) {
      const dx = sample.x - from.x;
      const dy = sample.y - from.y;
      const dz = sample.z - from.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > REACH) continue;
      const facing = (dx * normal.x + dy * normal.y + dz * normal.z) / distance;
      const slant = -(dx * pane.inward.x + dz * pane.inward.z) / distance;
      if (facing <= 0 || slant <= 0) continue;
      const strength = (pane.area / pane.samples.length) * facing * slant / (distance * distance + 0.6);
      if (strength < TOO_FAINT || !canSee(from, sample)) continue;
      light += strength;
    }
  }
  return Math.min(1, DARKEST + GLOW * light);
};

const DIRECTIONS: readonly Vec3[] = [
  { x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 },
];

/** One overall brightness for a whole object, taken just outside its box. */
export function skylightAround(box: Box): number {
  const centre = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, z: (box.z0 + box.z1) / 2 };
  const half = { x: box.x1 - centre.x, y: box.y1 - centre.y, z: box.z1 - centre.z };
  const values = DIRECTIONS.map((n) => skylightAt(
    { x: centre.x + n.x * half.x, y: centre.y + n.y * half.y, z: centre.z + n.z * half.z }, n));
  const average = values.reduce((a, b) => a + b, 0) / values.length;
  return (average + Math.max(...values)) / 2;
}

/** Which way moonlight travels. The moon hangs over the front-left of the house, so it shines into those rooms only. */
export const MOON_DIRECTION: Readonly<Vec3> = { x: 0.482, y: -0.556, z: 0.667 };
const OUT_OF_THE_HOUSE = HOUSE.x1 + HOUSE.z1;

function isMoonlit(point: Vec3): boolean {
  const towardsMoon = {
    x: point.x - MOON_DIRECTION.x * OUT_OF_THE_HOUSE,
    y: point.y - MOON_DIRECTION.y * OUT_OF_THE_HOUSE,
    z: point.z - MOON_DIRECTION.z * OUT_OF_THE_HOUSE,
  };
  return !OCCLUDERS.some((box) => segmentHitsBox(point, towardsMoon, box));
}

/** Skylight at which someone is hidden, and at which they're in plain sight. */
const DARK = 0.3;
const LIT = 0.6;

/** Someone in the house: where their feet are, and whether they're keeping low. */
export interface Body extends Readonly<Vec3> {
  readonly isCrouched: boolean;
  readonly isTorchOn?: boolean;
}

/** How well lit somebody is, from 0 (hidden by the dark) to 1 (in plain sight). */
export function exposure({ x, y, z, isCrouched, isTorchOn }: Body): number {
  // However dark the corner, a torch gives you away.
  if (isTorchOn) return 1;
  const eyes = eyeHeight(isCrouched);
  if ([0.5, 0.95].some((part) => isMoonlit({ x, y: y + eyes * part, z }))) return 1;
  const light = skylightAround({
    x0: x - PLAYER_RADIUS, x1: x + PLAYER_RADIUS,
    y0: y + 0.2, y1: y + eyes + 0.1,
    z0: z - PLAYER_RADIUS, z1: z + PLAYER_RADIUS,
  });
  return clamp((light - DARK) / (LIT - DARK), 0, 1);
}
