import { FURNITURE_BLOCKERS } from '../../shared/furniture';
import { segmentHitsBox, type Box, type Vec3 } from '../../shared/geometry';
import { floorY, STRUCTURE_OCCLUDERS, WALLS } from '../../shared/house';

/*
 * Soft light from the night sky, worked out once while the game loads.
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
