import { beforeAll, describe, expect, it } from 'vitest';
import { HidingSpots } from '../src/server/hidingSpots';
import { HEAD_START, LAIR, Monster, type Prey } from '../src/server/monster';
import { Paths } from '../src/server/paths';
import { canCatch, canSee, chanceOfHearing, CRASH_LASTS, crashReach, noiseReach, secondsToNotice } from '../src/server/senses';
import type { Vec3 } from '../src/shared/geometry';
import { floorAt, ROOMS, roomAt, STOREY_HEIGHT } from '../src/shared/house';
import { exposure, type Body } from '../src/shared/light';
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

function awake(at: Vec3, yaw = 0, seed = 1, spots = new HidingSpots()): Monster {
  const monster = new Monster(paths, spots, seeded(seed));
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
  const at = { x: 2.5, y: 0, z: 1.2 };
  const standing = (x: number, y: number, z: number): Body => ({ x, y, z, isCrouched: false });
  const crouched = (x: number, y: number, z: number): Body => ({ x, y, z, isCrouched: true });

  it('sees ahead but not behind', () => {
    const ahead = standing(2.5, 0, 5.2);
    expect(canSee(at, 0, ahead, false)).toBe(true);
    expect(canSee(at, Math.PI, ahead, false)).toBe(false);
    expect(canSee(at, Math.PI, standing(2.5, 0, 1.7), false)).toBe(true);
  });

  it('can\'t see through walls or floors', () => {
    expect(canSee({ x: 6, y: 0, z: 1 }, -Math.PI / 2, standing(4.5, 0, 1), true)).toBe(false);
    expect(canSee(at, 0, standing(2.5, STOREY_HEIGHT, 2), true)).toBe(false);
  });

  it('can\'t see you crouching behind the sofa, until it comes round', () => {
    const window = { x: 1, y: 0, z: 3 };
    const towards = Math.PI / 2;
    expect(canSee(window, towards, standing(4.15, 0, 3), true)).toBe(true);
    expect(canSee(window, towards, crouched(4.15, 0, 3), true)).toBe(false);
    expect(canSee({ x: 4.2, y: 0, z: 5.5 }, Math.PI, crouched(4.15, 0, 3), true)).toBe(true);
  });

  it('only sees you in the dark when it\'s close', () => {
    const inTheDark = standing(6, 0, 5);
    const inTheLight = standing(2.5, 0, 5.2);
    expect(exposure(inTheDark)).toBe(0);
    expect(exposure(inTheLight)).toBeGreaterThan(0.8);
    expect(canSee({ x: 6, y: 0, z: 2 }, 0, inTheDark, false)).toBe(false);
    expect(canSee({ x: 6, y: 0, z: 3.3 }, 0, inTheDark, false)).toBe(true);
    // Once it's after you, the dark doesn't help so much.
    expect(canSee({ x: 6, y: 0, z: 2 }, 0, inTheDark, true)).toBe(true);
    expect(canSee({ x: 6, y: 0, z: 0.4 }, 0, inTheDark, true)).toBe(false);
  });

  it('has dark places to hide on both floors', () => {
    const dark = reachable().filter((p, i) => i % 5 === 0 && exposure({ ...p, isCrouched: true }) === 0);
    for (const floor of [0, 1]) expect(dark.filter((p) => floorAt(p.y) === floor).length).toBeGreaterThan(50);
  });

  it('takes longer to notice you from further away', () => {
    expect(secondsToNotice(1, 11)).toBe(0);
    expect(secondsToNotice(4, 11)).toBeLessThan(secondsToNotice(8, 11));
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

describe('distractions', () => {
  it('goes to where something landed, even if it was already listening to footsteps', () => {
    const study = { x: 12, y: 0, z: 5.5 };
    const hall = { x: 6, y: 0, z: 2 };
    const monster = awake(study);
    // Somebody walking close by, then a crash further off.
    for (let t = 0; t < 0.2; t += TICK) monster.hear({ x: 12, y: 0, z: 4 }, 6, TICK);
    expect(monster.mood).toBe('curious');
    monster.hear(hall, crashReach(8), CRASH_LASTS);
    let closest = Infinity;
    live(monster, 8, [], () => {
      closest = Math.min(closest, Math.hypot(monster.position.x - hall.x, monster.position.z - hall.z));
    });
    expect(closest).toBeLessThan(3);
  });

  it('doesn\'t hear things rolling', () => {
    expect(crashReach(0.4)).toBe(0);
    expect(crashReach(3)).toBeLessThan(crashReach(6));
  });
});

describe('the monster', () => {
  it('leaves you alone at first', () => {
    const monster = new Monster(paths, new HidingSpots(), seeded(1));
    live(monster, HEAD_START - 1, [{ id: 'a', ...LAIR, isCrouched: false }]);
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
    const monster = awake({ x: 2.5, y: 0, z: 1.2 });
    const prey = [{ id: 'a', x: 2.5, y: 0, z: 5.2, isCrouched: false }];
    live(monster, 1, prey);
    expect(monster.mood).toBe('hunting');
    expect(live(monster, 5, prey)).toEqual(['a']);
  });

  it('chases you upstairs', () => {
    const chasing = awake({ x: 7.35, y: 0, z: 1 });
    const start = { id: 'a', x: 7.35, y: 0.6, z: 2.7, isCrouched: false };
    live(chasing, 0.2, [start]);
    expect(chasing.mood).toBe('hunting');
    const upstairs = { id: 'a', x: 7.35, y: STOREY_HEIGHT, z: 6.6, isCrouched: false };
    expect(live(chasing, 6, [upstairs])).toEqual(['a']);
    expect(chasing.position.y).toBeGreaterThan(2);
  });

  it('searches near where it lost you, then gives up', () => {
    const monster = awake({ x: 2.5, y: 0, z: 1.2 });
    live(monster, 0.8, [{ id: 'a', x: 2.5, y: 0, z: 5.2, isCrouched: false }]);
    expect(monster.mood).toBe('hunting');
    const moods = new Set<string>();
    live(monster, 40, [], () => moods.add(monster.mood));
    expect([...moods]).toEqual(['hunting', 'curious', 'wandering']);
  });

  it('gets faster and hears further as it gets angrier', () => {
    const distanceIn = (fury: number): number => {
      const monster = awake(LAIR);
      monster.fury = fury;
      let total = 0;
      let last = monster.position;
      live(monster, 60, [], () => {
        total += Math.hypot(monster.position.x - last.x, monster.position.z - last.z);
        last = monster.position;
      });
      return total;
    };
    expect(distanceIn(1)).toBeGreaterThan(distanceIn(0) * 1.8);

    const study = { x: 12, y: 0, z: 5.5 };
    const hall = { x: 6, y: 0, z: 2 };
    const listening = (fury: number): Monster => {
      const monster = awake(study);
      monster.fury = fury;
      for (let t = 0; t < 5; t += TICK) monster.hear(hall, 10, TICK);
      return monster;
    };
    expect(listening(0).mood).toBe('wandering');
    expect(listening(1).mood).toBe('curious');
  });

  it('can\'t grab you through a wall', () => {
    expect(canCatch({ x: 5.4, y: 0, z: 2 }, { x: 4.6, y: 0, z: 2 })).toBe(false);
    expect(canCatch(SPAWNS[0]!, SPAWNS[1]!)).toBe(true);
  });
});
