import { describe, expect, it } from 'vitest';
import type { MonsterView } from '../src/client/connection';
import { blackness, isFaceShowing, isStunned, type ScareLevel } from '../src/client/scares';
import { heartRate, Soundscape, type Moment } from '../src/client/sound/soundscape';
import type { PlayOptions, SoundName, Speaker } from '../src/client/sound/speaker';
import { STOREY_HEIGHT } from '../src/shared/house';
import { MAX_SPEED } from '../src/shared/movement';
import type { Mood } from '../src/shared/state';

const TICK = 1 / 30;
const YOU = { x: 6, y: 0, z: 1.5 };

interface Heard extends PlayOptions {
  readonly name: SoundName;
}

function listen(level: ScareLevel = 'scary'): { heard: Heard[]; soundscape: Soundscape; names: () => Set<SoundName> } {
  const heard: Heard[] = [];
  const speaker: Speaker = {
    play: (name, options) => { heard.push({ name, ...options }); },
    loop: () => ({ set: () => undefined }),
    listenFrom: () => undefined,
  };
  const soundscape = new Soundscape(speaker, () => 0.5);
  soundscape.level = level;
  soundscape.begin();
  return { heard, soundscape, names: () => new Set(heard.map((h) => h.name)) };
}

const monsterAt = (x: number, y: number, z: number, mood: Mood = 'wandering'): MonsterView => ({ pose: { x, y, z, yaw: 0 }, mood });
const moment = (changes: Partial<Moment> = {}): Moment =>
  ({ you: YOU, yaw: 0, torch: 'off', isCaught: false, isLastMinute: false, monster: null, others: [], ...changes });

function play(soundscape: Soundscape, seconds: number, at: (t: number) => Partial<Moment>): void {
  for (let t = 0; t < seconds; t += TICK) soundscape.update(moment(at(t)), TICK);
}

describe('your heart', () => {
  it('beats faster as it gets near, and is calm when it\'s far away', () => {
    const rates = [11, 7, 3, 1].map((away) => heartRate(YOU, { ...YOU, z: YOU.z + away }));
    expect(rates).toEqual([...rates].sort((a, b) => a - b));
    expect(heartRate(YOU, { x: 13, y: STOREY_HEIGHT, z: 11 })).toBe(0);
  });

  it('is heard at that rate', () => {
    const { heard, soundscape } = listen('gentle');
    const monster = monsterAt(6, 0, 5.5);
    play(soundscape, 30, () => ({ monster }));
    const beats = heard.filter((h) => h.name === 'heartbeat').length;
    expect(Math.abs(beats - heartRate(YOU, monster.pose) / 2)).toBeLessThan(3);
  });
});

describe('footsteps', () => {
  it('are louder the faster you go, and silent when you stand still or you\'re a ghost', () => {
    const walk = (speed: number, isCaught = false): Heard[] => {
      const { heard, soundscape } = listen();
      play(soundscape, 5, (t) => ({ isCaught, you: { x: 6, y: 0, z: speed * t } }));
      return heard.filter((h) => h.name.startsWith('step-'));
    };
    expect(walk(0)).toEqual([]);
    expect(walk(2, true)).toEqual([]);
    expect(walk(MAX_SPEED).at(-1)!.volume).toBeGreaterThan(walk(1).at(-1)!.volume! * 3);
  });

  it('come from where the monster is, upstairs too', () => {
    const { heard, soundscape } = listen();
    play(soundscape, 5, (t) => ({ monster: monsterAt(6, STOREY_HEIGHT, 1 + t) }));
    const steps = heard.filter((h) => h.name.startsWith('monster-step'));
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.every((h) => h.at?.y === STOREY_HEIGHT)).toBe(true);
  });

  it('don\'t sound when someone\'s put back at the front door', () => {
    const { heard, soundscape } = listen();
    play(soundscape, 1, (t) => ({ you: t < 0.5 ? { x: 1, y: 0, z: 11 } : YOU }));
    expect(heard).toEqual([]);
  });
});

describe('jump scares', () => {
  const seen = { monster: monsterAt(6, 0, 4.5, 'hunting') };

  it('make you jump when it\'s suddenly in front of you, once', () => {
    const { heard, soundscape } = listen();
    play(soundscape, 100, () => seen);
    expect(heard.filter((h) => h.name === 'sting-seen')).toHaveLength(1);
  });

  it('don\'t go off through a wall, or behind you', () => {
    const { names, soundscape } = listen();
    play(soundscape, 2, () => ({ monster: monsterAt(3.5, 0, 1.5), yaw: -Math.PI / 2 }));
    play(soundscape, 2, () => ({ monster: monsterAt(6, 0, 4.5), yaw: Math.PI }));
    expect(names()).not.toContain('sting-seen');
  });

  it('never happen on gentle', () => {
    const { heard, names, soundscape } = listen('gentle');
    play(soundscape, 200, () => seen);
    soundscape.caught();
    for (const name of ['sting-seen', 'sting-caught', 'scream', 'breath-close'] as const) expect(names()).not.toContain(name);
    expect(Math.max(...heard.map((h) => h.volume ?? 1))).toBeLessThan(1);
    for (let t = 0; t < 5; t += TICK) expect(isFaceShowing(t, 'gentle')).toBe(false);
  });

  it('show its face, then darkness, then let you see again', () => {
    expect(isFaceShowing(0, 'scary')).toBe(true);
    expect(blackness(0, 'scary')).toBe(0);
    expect(blackness(2, 'scary')).toBe(1);
    for (const level of ['gentle', 'scary', 'terrifying'] as const) {
      expect(blackness(10, level)).toBe(0);
      expect(blackness(Infinity, level)).toBe(0);
    }
    expect(isStunned(1)).toBe(true);
    expect(isStunned(Infinity)).toBe(false);
  });
});
