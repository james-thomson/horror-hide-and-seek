import { beforeAll, describe, expect, it } from 'vitest';
import { HEAD_START, LAIR, Monster, type Prey } from '../src/server/monster';
import { Paths } from '../src/server/paths';
import { canCatch, canSee, chanceOfHearing, noiseReach, secondsToNotice } from '../src/server/senses';
import type { Vec3 } from '../src/shared/geometry';
import { floorAt, ROOMS, roomAt, STOREY_HEIGHT } from '../src/shared/house';
import { MAX_SPEED, SPAWN, SPAWNS, speedForPush } from '../src/shared/movement';
import { reachable } from './reachable';

const TICK = 1 / 30;
let paths: Paths;
beforeAll(async () => { paths = await Paths.load(); });

/** The same "random" numbers every run. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function awake(at: Vec3, yaw = 0, seed = 1): Monster {
  const monster = new Monster(paths, seeded(seed));
  monster.update(HEAD_START, []);
  monster.position = { ...at };
  monster.yaw = yaw;
  return monster;
}

function live(monster: Monster, seconds: number, prey: readonly Prey[] = [], each: () => void = () => undefined): string[] {
  for (let t = 0; t < seconds; t += TICK) {
    const caught = monster.update(TICK, prey);
    each();
    if (caught.length > 0) return caught;
  }
  return [];
}

const roomOf = (p: Vec3): string | undefined => roomAt(floorAt(p.y), p.x, p.z)?.id;

describe('finding the way', () => {
  it('can get to within reach of anywhere you can hide', () => {
    const outOfReach = reachable().filter((spot) => {
      const end = paths.find(SPAWN, spot).at(-1) ?? SPAWN;
      return !canCatch(end, spot);
    });
    expect(outOfReach.map((p) => `${roomOf(p)} ${p.x.toFixed(1)},${p.z.toFixed(1)},${p.y.toFixed(1)}`)).toEqual([]);
  });

  it('takes the stairs', () => {
    const route = paths.find(LAIR, SPAWN);
    expect(route[0]!.y).toBeGreaterThan(STOREY_HEIGHT - 0.3);
    expect(route.at(-1)!.y).toBeLessThan(0.3);
  });
});

describe('seeing', () => {
  const at = { x: 6, y: 0, z: 1 };

  it('sees ahead but not behind', () => {
    const ahead = { x: 6, y: 0, z: 5 };
    expect(canSee(at, 0, ahead, false)).toBe(true);
    expect(canSee(at, Math.PI, ahead, false)).toBe(false);
    expect(canSee(at, Math.PI, { x: 6, y: 0, z: 1.5 }, false)).toBe(true);
  });

  it('can\'t see through walls or floors', () => {
    expect(canSee(at, -Math.PI / 2, { x: 4, y: 0, z: 1 }, false)).toBe(false);
    expect(canSee(at, 0, { x: 6, y: STOREY_HEIGHT, z: 3 }, false)).toBe(false);
  });

  it('takes longer to notice you from further away', () => {
    expect(secondsToNotice(1)).toBe(0);
    expect(secondsToNotice(4)).toBeLessThan(secondsToNotice(8));
  });
});

describe('hearing', () => {
  it('hears you better the faster you go', () => {
    const [creep, walk, run] = [0.4, 0.68, 1].map((push) => noiseReach(speedForPush(push)));
    expect(creep).toBeLessThan(2);
    expect(walk).toBeGreaterThan(creep! * 2);
    expect(run).toBeGreaterThan(walk! * 2);
    expect(noiseReach(0)).toBe(0);
  });

  it('hears you better up close, and worse through a wall', () => {
    const from = { x: 6, y: 0, z: 1 };
    const chance = (to: Vec3): number => chanceOfHearing(from, to, 10, 0.1);
    expect(chance({ x: 6, y: 0, z: 2 })).toBeGreaterThan(chance({ x: 6, y: 0, z: 5 }));
    expect(chance({ x: 4, y: 0, z: 1 })).toBeLessThan(chance({ x: 6, y: 0, z: 3 }));
    expect(chance({ x: 6, y: 0, z: 12 })).toBe(0);
  });

  it('goes to look when it hears someone running, but ignores creeping', () => {
    const study = { x: 12, y: 0, z: 5.5 };
    const hall = { x: 6, y: 0, z: 2 };
    const listening = awake(study);
    for (let t = 0; t < 3; t += TICK) listening.hear(hall, noiseReach(speedForPush(0.4)), TICK);
    expect(listening.mood).toBe('wandering');
    for (let t = 0; t < 3; t += TICK) listening.hear(hall, noiseReach(MAX_SPEED), TICK);
    expect(listening.mood).toBe('curious');
    let closest = Infinity;
    live(listening, 10, [], () => {
      closest = Math.min(closest, Math.hypot(listening.position.x - hall.x, listening.position.z - hall.z));
    });
    expect(closest).toBeLessThan(3);
  });
});

describe('the monster', () => {
  it('leaves you alone at first', () => {
    const monster = new Monster(paths, seeded(1));
    live(monster, HEAD_START - 1, [{ id: 'a', ...LAIR }]);
    expect(monster.position).toEqual(LAIR);
  });

  it('searches the whole house, both floors', () => {
    const monster = awake(LAIR);
    const visited = new Set<string | undefined>();
    let last = monster.position;
    live(monster, 600, [], () => {
      visited.add(roomOf(monster.position));
      expect(Math.hypot(monster.position.x - last.x, monster.position.z - last.z)).toBeLessThan(0.2);
      expect(Math.abs(monster.position.y - last.y)).toBeLessThan(0.36);
      last = monster.position;
    });
    expect([...visited].sort()).toEqual(ROOMS.map((r) => r.id).sort());
  });

  it('hunts down whoever it sees', () => {
    const monster = awake({ x: 6, y: 0, z: 1 });
    const prey = [{ id: 'a', x: 6, y: 0, z: 6 }];
    live(monster, 1, prey);
    expect(monster.mood).toBe('hunting');
    expect(live(monster, 5, prey)).toEqual(['a']);
  });

  it('chases you upstairs', () => {
    const chasing = awake({ x: 7.35, y: 0, z: 1 });
    const start = { id: 'a', x: 7.35, y: 1.5, z: 4.1 };
    live(chasing, 0.7, [start]);
    expect(chasing.mood).toBe('hunting');
    const upstairs = { id: 'a', x: 7.35, y: STOREY_HEIGHT, z: 6.6 };
    expect(live(chasing, 6, [upstairs])).toEqual(['a']);
    expect(chasing.position.y).toBeGreaterThan(2);
  });

  it('searches near where it lost you, then gives up', () => {
    const monster = awake({ x: 6, y: 0, z: 1 });
    live(monster, 0.8, [{ id: 'a', x: 6, y: 0, z: 6 }]);
    expect(monster.mood).toBe('hunting');
    const moods = new Set<string>();
    live(monster, 40, [], () => moods.add(monster.mood));
    expect([...moods]).toEqual(['hunting', 'curious', 'wandering']);
  });

  it('can\'t grab you through a wall', () => {
    expect(canCatch({ x: 5.4, y: 0, z: 2 }, { x: 4.6, y: 0, z: 2 })).toBe(false);
    expect(canCatch(SPAWNS[0]!, SPAWNS[1]!)).toBe(true);
  });
});
