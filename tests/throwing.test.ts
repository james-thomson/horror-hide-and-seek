import { describe, expect, it } from 'vitest';
import { Flight } from '../src/server/flight';
import { FURNITURE_BLOCKERS } from '../src/shared/furniture';
import { clamp, type Vec3 } from '../src/shared/geometry';
import { STAIRS, STOREY_HEIGHT, STRUCTURE_SOLIDS } from '../src/shared/house';
import { canReach, pickItem, RADIUS, THROWABLES } from '../src/shared/throwables';
import { reachable } from './reachable';

const TICK = 1 / 30;
const STILL = { x: 0, y: 0, z: 0 };

/** Let it fly until it stops. */
function land(from: Vec3, velocity: Vec3, radius: number = RADIUS.ball): { at: Vec3; hits: number[]; seconds: number } {
  const flight = new Flight(from, velocity, radius);
  const hits: number[] = [];
  let seconds = 0;
  while (!flight.isOver) {
    const impact = flight.advance(TICK);
    if (impact > 1) hits.push(impact);
    seconds += TICK;
  }
  return { at: flight.position, hits, seconds };
}

/** How far inside something solid a ball here would be. */
const overlap = (p: Vec3, radius: number): number => Math.max(...[...STRUCTURE_SOLIDS, ...FURNITURE_BLOCKERS].map((b) =>
  radius - Math.hypot(p.x - clamp(p.x, b.x0, b.x1), p.y - clamp(p.y, b.y0, b.y1), p.z - clamp(p.z, b.z0, b.z1))));

describe('things to throw', () => {
  const spots = reachable();

  it.each(THROWABLES.map(({ kind, start }) => [`${kind} at ${start.x},${start.z}`, kind, start] as const))(
    'puts the %s on something, where you can get it', (_name, kind, start) => {
      expect(overlap(start, RADIUS[kind])).toBeLessThan(0.001);
      const { at } = land(start, STILL, RADIUS[kind]);
      expect(Math.hypot(at.x - start.x, at.y - start.y, at.z - start.z)).toBeLessThan(0.02);
      expect(spots.some((p) => canReach({ ...p, isCrouched: false }, start))).toBe(true);
      expect(spots.some((p) => canReach({ ...p, isCrouched: true }, start))).toBe(true);
    });

  it('can\'t be reached through a wall or from too far', () => {
    const you = { x: 4.6, y: 0, z: 1.9, isCrouched: false };
    expect(canReach(you, { x: 4.6, y: 0.1, z: 2.9 })).toBe(true);
    expect(canReach(you, { x: 5.3, y: 0.1, z: 1.9 })).toBe(false);
    expect(canReach(you, { x: 4.6, y: 0.1, z: 4 })).toBe(false);
  });

  it('picks the one you\'re facing', () => {
    const you = { x: 2.5, y: 0, z: 1.5, isCrouched: false };
    const [ahead, right] = [{ x: 2.5, y: 0.1, z: 2.4 }, { x: 3.4, y: 0.1, z: 1.5 }];
    expect(pickItem(you, 0, [right, ahead])).toBe(1);
    expect(pickItem(you, Math.PI / 2, [right, ahead])).toBe(0);
    expect(pickItem(you, Math.PI, [right, ahead])).toBe(null);
    expect(pickItem(you, 0, [right, null])).toBe(null);
  });
});

describe('throwing', () => {
  it('lands across the room with a crash, then settles', () => {
    const { at, hits, seconds } = land({ x: 6, y: 1.45, z: 0.5 }, { x: 0, y: 1.8, z: 8.8 });
    expect(at.z).toBeGreaterThan(5);
    expect(at.y).toBeCloseTo(RADIUS.ball, 1);
    expect(Math.max(...hits)).toBeGreaterThan(4);
    expect(seconds).toBeLessThan(7);
  });

  const spots = reachable();

  it('never leaves the house or ends up inside anything', () => {
    for (let i = 0; i < 240; i++) {
      const yaw = i * 2.4;
      const up = Math.sin(i * 1.7);
      const from = spots[(i * 97) % spots.length]!;
      const { at } = land({ x: from.x, y: from.y + (i % 2 ? 1.45 : 0.6), z: from.z },
        { x: Math.sin(yaw) * 9, y: up * 9, z: Math.cos(yaw) * 9 }, RADIUS.block);
      expect(at.x > 0 && at.x < 14 && at.z > 0 && at.z < 12 && at.y > 0 && at.y < 6).toBe(true);
      expect(overlap(at, RADIUS.block)).toBeLessThan(0.01);
    }
  });

  it('bounces down the stairs', () => {
    const { at, hits } = land({ x: 7.35, y: STOREY_HEIGHT + 1, z: STAIRS.z1 + 0.3 }, { x: 0, y: 0, z: -3 });
    expect(at.y).toBeLessThan(1);
    expect(hits.length).toBeGreaterThan(3);
  });
});
