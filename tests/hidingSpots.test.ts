import { beforeAll, describe, expect, it } from 'vitest';
import { HidingSpots } from '../src/server/hidingSpots';
import { HEAD_START, Monster } from '../src/server/monster';
import { Paths } from '../src/server/paths';

const SPOT = { x: 4.15, y: 0, z: 3 };
const HIDER = { id: 'a', ...SPOT, isCrouched: true };
const IN_THE_LIGHT = { id: 'a', x: 2.5, y: 0, z: 5.2, isCrouched: false };

function stay(spots: HidingSpots, seconds: number, hider = HIDER): void {
  for (let t = 0; t < seconds; t++) spots.watch(1, [hider]);
}

describe('remembering hiding spots', () => {
  it('works out where you were once the round is over', () => {
    const spots = new HidingSpots();
    stay(spots, 60);
    expect(spots.favourites).toEqual([]);
    spots.endRound();
    expect(spots.favourites).toEqual([{ at: SPOT, strength: 1 }]);
  });

  it('knows straight away if it finds you there', () => {
    const spots = new HidingSpots();
    stay(spots, 20);
    spots.found(HIDER);
    spots.found(HIDER);
    expect(spots.favourites).toHaveLength(1);
    const { strength } = spots.favourites[0]!;
    spots.endRound();
    expect(spots.favourites[0]!.strength).toBeLessThan(strength); // not counted twice
  });

  it('ignores you passing through, or standing about in the light', () => {
    const spots = new HidingSpots();
    stay(spots, 4);
    stay(spots, 60, IN_THE_LIGHT);
    spots.found(IN_THE_LIGHT);
    spots.endRound();
    expect(spots.favourites).toEqual([]);
  });

  it('remembers favourites best, and forgets places nobody uses', () => {
    const spots = new HidingSpots();
    const once = { ...HIDER, x: 11, z: 10 };
    stay(spots, 60, once);
    spots.endRound();
    for (let round = 0; round < 3; round++) {
      stay(spots, 60, { ...HIDER, x: SPOT.x + round * 0.2 });
      spots.endRound();
    }
    expect(spots.favourites).toHaveLength(2);
    const [old, favourite] = [...spots.favourites].sort((a, b) => a.strength - b.strength);
    expect(old!.at.x).toBe(11);
    expect(favourite!.strength).toBeGreaterThan(2);
    for (let round = 0; round < 6; round++) {
      stay(spots, 60);
      spots.endRound();
    }
    expect(spots.favourites).toHaveLength(1);
  });
});

describe('looking in favourite spots', () => {
  let paths: Paths;
  beforeAll(async () => { paths = await Paths.load(); });

  function seeded(seed: number): () => number {
    return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  }

  /** How many of 60 monsters find someone crouched behind the sofa within two minutes. */
  function timesFound(roundsUsed: number): number {
    let found = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const spots = new HidingSpots();
      for (let round = 0; round < roundsUsed; round++) {
        stay(spots, 60);
        spots.endRound();
      }
      const monster = new Monster(paths, spots, seeded(seed * 7919));
      monster.update(HEAD_START, []);
      for (let t = 0; t < 120; t += 0.1) {
        if (monster.update(0.1, [HIDER]).length === 0) continue;
        found++;
        break;
      }
    }
    return found;
  }

  it('finds you more often the more you\'ve used a spot', () => {
    const [never, often] = [timesFound(0), timesFound(4)];
    expect(often).toBeGreaterThan(never * 1.3);
    expect(never).toBeLessThan(50);
  });
});
