import { describe, expect, it } from 'vitest';
import { boundsOf, SOLID_FURNITURE } from '../src/shared/furniture';
import type { Box } from '../src/shared/geometry';
import { floorAt, ROOMS, roomAt, STAIRS, STOREY_HEIGHT, STRUCTURE_BLOCKERS, WALLS } from '../src/shared/house';
import { groundHeight, isClear, PLAYER_RADIUS, SPAWN } from '../src/shared/movement';

const TOUCHING = 0.001;
const overlaps = (a: Box, b: Box): boolean =>
  a.x0 < b.x1 - TOUCHING && b.x0 < a.x1 - TOUCHING &&
  a.y0 < b.y1 - TOUCHING && b.y0 < a.y1 - TOUCHING &&
  a.z0 < b.z1 - TOUCHING && b.z0 < a.z1 - TOUCHING;

const describeItem = (i: number): string => {
  const f = SOLID_FURNITURE[i]!;
  return `${f.room}/${f.id} at ${f.x},${f.z}`;
};

/** Everywhere a player can walk to from the front door, on a 10 cm grid. */
function reachable(): { x: number; y: number; z: number }[] {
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

describe('the house', () => {
  const walkable = reachable();

  it.each(ROOMS.map((r) => [r.name, r] as const))('lets you walk to the %s', (_name, room) => {
    const spots = walkable.filter((p) =>
      !(p.y > 0.01 && p.y < STOREY_HEIGHT - 0.01) && roomAt(floorAt(p.y), p.x, p.z) === room);
    expect(spots.length * 0.01).toBeGreaterThan(3); // square metres
  });

  it('keeps players inside', () => {
    for (const p of walkable) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(14);
      expect(p.z).toBeGreaterThan(0);
      expect(p.z).toBeLessThan(12);
    }
  });

  it('has a cupboard under the stairs you can hide in', () => {
    expect(walkable.some((p) => p.y === 0 && p.x > STAIRS.x0 && p.z > 4.6 && p.z < 5.2)).toBe(true);
  });

  it('puts no furniture inside walls', () => {
    const clashes = SOLID_FURNITURE.flatMap((f, i) =>
      STRUCTURE_BLOCKERS.some((b) => overlaps(boundsOf(f), b)) ? [describeItem(i)] : []);
    expect(clashes).toEqual([]);
  });

  it('puts no furniture inside other furniture', () => {
    // Dining chairs are meant to be tucked under the table.
    const clashes: string[] = [];
    SOLID_FURNITURE.forEach((a, i) => SOLID_FURNITURE.forEach((b, j) => {
      if (j <= i || [a.id, b.id].includes('diningTable')) return;
      if (overlaps(boundsOf(a), boundsOf(b))) clashes.push(`${describeItem(i)} / ${describeItem(j)}`);
    }));
    expect(clashes).toEqual([]);
  });

  it('leaves every doorway passable', () => {
    const blocked: string[] = [];
    for (const wall of WALLS) {
      for (const door of wall.openings.filter((o) => o.kind === 'door')) {
        for (const side of [-0.4, 0, 0.4]) {
          const across = wall.at + side;
          const y = wall.floor * STOREY_HEIGHT;
          const p = wall.runs === 'x' ? { x: door.at, y, z: across } : { x: across, y, z: door.at };
          if (!isClear(p)) blocked.push(`floor ${wall.floor}, ${wall.runs}-wall ${wall.at}, door ${door.at}`);
        }
        expect(door.width).toBeGreaterThan(2 * PLAYER_RADIUS);
      }
    }
    expect(blocked).toEqual([]);
  });
});
