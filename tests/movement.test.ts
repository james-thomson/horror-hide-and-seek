import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/shared/geometry';
import { STOREY_HEIGHT } from '../src/shared/house';
import { isClear, MAX_SPEED, movePlayer, SPAWN, speedForPush } from '../src/shared/movement';

const FRAME = 1 / 60;
const walk = (from: Vec3, yaw: number, seconds: number, push = 1): Vec3 => {
  let position = from;
  for (let t = 0; t < seconds; t += FRAME) {
    position = movePlayer(position, { right: 0, forward: push, yaw, isCrouched: false }, FRAME);
  }
  return position;
};

describe('movement', () => {
  it('starts somewhere clear', () => {
    expect(isClear(SPAWN)).toBe(true);
  });

  it('goes faster the further you push', () => {
    expect(speedForPush(0)).toBe(0);
    expect(speedForPush(0.4)).toBeLessThan(speedForPush(0.8));
    expect(speedForPush(1)).toBe(MAX_SPEED);
    expect(speedForPush(5)).toBe(MAX_SPEED);
  });

  it('is slower when crouched', () => {
    const go = (isCrouched: boolean): number =>
      movePlayer(SPAWN, { right: 0, forward: 1, yaw: 0, isCrouched }, 0.2).z - SPAWN.z;
    expect(go(true)).toBeGreaterThan(0);
    expect(go(true)).toBeLessThan(go(false) / 2);
  });

  it('climbs the stairs and comes back down', () => {
    const top = walk({ x: 7.35, y: 0, z: 1.4 }, 0, 1.45);
    expect(top.y).toBeCloseTo(STOREY_HEIGHT);
    expect(top.z).toBeGreaterThan(6.2);
    const bottom = walk({ ...top, x: 7.35 }, Math.PI, 1.6);
    expect(bottom.y).toBe(0);
  });

  it('never lets you into a wall, even on one very slow frame', () => {
    for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.1) {
      const p = movePlayer(SPAWN, { right: 0, forward: 1, yaw, isCrouched: false }, 2);
      expect(isClear(p)).toBe(true);
      expect(p.x > 0 && p.x < 14 && p.z > 0 && p.z < 12).toBe(true);
    }
  });

  it('slides along walls instead of sticking', () => {
    const start = { x: 5.8, y: 0, z: 3.6 };
    const p = walk(start, -Math.PI / 4, 0.4);
    expect(p.z).toBeGreaterThan(start.z + 0.5);
  });
});
