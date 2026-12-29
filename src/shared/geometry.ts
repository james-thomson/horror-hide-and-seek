/** An axis-aligned box in metres. Everything solid in the house is one of these. */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly z0: number;
  readonly x1: number;
  readonly y1: number;
  readonly z1: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Does the straight line from `from` to `to` pass through `box`?
 *
 * Called millions of times while the lighting loads, so it's written out
 * axis by axis rather than looping, which would create garbage each time.
 */
export function segmentHitsBox(from: Vec3, to: Vec3, box: Box): boolean {
  let enter = 0;
  let exit = 1;

  const dx = to.x - from.x;
  if (dx > -PARALLEL && dx < PARALLEL) {
    if (from.x <= box.x0 || from.x >= box.x1) return false;
  } else {
    const a = (box.x0 - from.x) / dx;
    const b = (box.x1 - from.x) / dx;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter >= exit) return false;
  }

  const dz = to.z - from.z;
  if (dz > -PARALLEL && dz < PARALLEL) {
    if (from.z <= box.z0 || from.z >= box.z1) return false;
  } else {
    const a = (box.z0 - from.z) / dz;
    const b = (box.z1 - from.z) / dz;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (enter >= exit) return false;
  }

  const dy = to.y - from.y;
  if (dy > -PARALLEL && dy < PARALLEL) return from.y > box.y0 && from.y < box.y1;
  const a = (box.y0 - from.y) / dy;
  const b = (box.y1 - from.y) / dy;
  return Math.max(enter, Math.min(a, b)) < Math.min(exit, Math.max(a, b));
}

const PARALLEL = 1e-9;

/** Is there nothing in the way between these two points? */
export const isOpen = (from: Vec3, to: Vec3, blockers: readonly Box[]): boolean =>
  !blockers.some((box) => segmentHitsBox(from, to, box));
