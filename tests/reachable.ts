import type { Vec3 } from '../src/shared/geometry';
import { groundHeight, isClear, SPAWN } from '../src/shared/movement';

/** Everywhere a player can walk to from the front door, on a 10 cm grid. */
export function reachable(): Vec3[] {
  const cell = 0.1;
  const start = { x: SPAWN.x, y: 0, z: 0.7 };
  const seen = new Set<string>();
  const queue = [start];
  const found: typeof queue = [];
  while (queue.length > 0) {
    const p = queue.pop()!;
    const key = `${Math.round(p.x / cell)},${Math.round(p.z / cell)},${Math.round(p.y / 0.5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!isClear(p)) continue;
    found.push(p);
    for (const [dx, dz] of [[cell, 0], [-cell, 0], [0, cell], [0, -cell]] as const) {
      const x = p.x + dx;
      const z = p.z + dz;
      queue.push({ x, z, y: groundHeight(x, p.y, z) });
    }
  }
  return found;
}
