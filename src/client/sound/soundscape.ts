import { FURNITURE_BLOCKERS } from '../../shared/furniture';
import { clamp, isOpen, type Vec3 } from '../../shared/geometry';
import { floorAt, floorY, HOUSE, roomAt, STRUCTURE_OCCLUDERS, type RoomId } from '../../shared/house';
import { footstepLoudness } from '../../shared/movement';
import type { CrashNoise } from '../../shared/protocol';
import { isShining, type Mood, type TorchMode } from '../../shared/state';
import { THROWABLES, type ThrowableKind } from '../../shared/throwables';
import type { MonsterView, OtherView } from '../connection';
import { SCARES, type ScareLevel } from '../scares';
import type { LastingSound, SoundName, Speaker } from './speaker';

/*
 * Decides what you hear. Mostly that's very little, so that when something does
 * make a noise, you notice.
 */

const BOARDS: readonly SoundName[] = ['step-wood-1', 'step-wood-2', 'step-wood-3', 'step-wood-4'];
const CARPET: readonly SoundName[] = ['step-carpet-1', 'step-carpet-2', 'step-carpet-3'];
const HARD: readonly SoundName[] = ['step-hard-1', 'step-hard-2', 'step-hard-3'];
/** Everywhere else has floorboards. */
const FLOORING: Partial<Record<RoomId, readonly SoundName[]>> =
  { kitchen: HARD, utility: HARD, bathroom: HARD, master: CARPET, nursery: CARPET };
const MONSTER_STEPS: readonly SoundName[] = ['monster-step-1', 'monster-step-2', 'monster-step-3'];
const CREAKS: readonly SoundName[] = ['creak-1', 'creak-2', 'creak-3'];
const HOUSE_NOISES: readonly SoundName[] = [...CREAKS, 'creak-4', 'creak-5'];
const CRASHES: Record<ThrowableKind, readonly SoundName[]> = {
  ball: ['ball-1', 'ball-2'],
  tin: ['tin-1', 'tin-2', 'tin-3'],
  block: ['block-1', 'block-2'],
  cup: ['cup-1', 'cup-2', 'cup-3'],
};

/** Metres. These match how the legs are drawn. */
const STRIDE = { player: 1.5, monster: 1.85 };
/** Faster than anything runs, so it was a teleport. */
const JUMP = 1.5;
/** How often a floorboard gives under the monster. */
const CREAKY = 0.14;
const MOUTH = 1.85;
const BREATHING: Record<Mood, { readonly volume: number; readonly rate: number }> = {
  wandering: { volume: 1.1, rate: 0.62 },
  curious: { volume: 1.5, rate: 0.75 },
  hunting: { volume: 2.1, rate: 1.15 },
};
/** Seconds before it growls, or makes you jump, again. */
const BETWEEN_GROWLS = 9;
const BETWEEN_SHOCKS = 45;
/** Seeing it suddenly, this close and this near the middle of your view, makes you jump. */
const SHOCK = { distance: 5, angle: 0.55 };
/** Seconds between false alarms. */
const FALSE_ALARMS = { least: 60, extra: 120 };
/** Thrown things are drawn slightly late, so they're heard late too. */
const CRASH_DELAY = 0.1;
const HARDEST_CRASH = 6;

const HEART = { distance: 12, slowest: 52, fastest: 155 };
/** A floor between you is worth this much more distance. */
const PER_FLOOR = 1.2;

/** Beats a minute, or 0 when it's far enough away that you're calm. */
export function heartRate(you: Readonly<Vec3>, monster: Readonly<Vec3>): number {
  const distance = Math.hypot(monster.x - you.x, monster.z - you.z) + Math.abs(monster.y - you.y) * PER_FLOOR;
  if (distance >= HEART.distance) return 0;
  return HEART.slowest + (HEART.fastest - HEART.slowest) * (1 - distance / HEART.distance) ** 1.6;
}

export interface Moment {
  readonly you: Readonly<Vec3>;
  readonly yaw: number;
  readonly torch: TorchMode;
  readonly isCaught: boolean;
  /** Only one of you is left, and the monster is getting worse. */
  readonly isLastMinute: boolean;
  readonly monster: MonsterView | null;
  readonly others: readonly OtherView[];
}

/** Tells you when a foot lands, and how fast it was going. */
class Feet {
  private last: Readonly<Vec3> | null = null;
  private travelled = 0;
  private speed = 0;

  constructor(private readonly stride: number) {}

  /** Returns metres a second if a foot has just landed, or null. */
  follow({ x, y, z }: Readonly<Vec3>, seconds: number): number | null {
    const moved = this.last ? Math.hypot(x - this.last.x, z - this.last.z) : 0;
    this.last = { x, y, z };
    if (moved > JUMP || seconds <= 0) return null;
    this.speed += (moved / seconds - this.speed) * Math.min(1, seconds * 12);
    this.travelled += moved;
    if (this.travelled < this.stride) return null;
    this.travelled %= this.stride;
    return this.speed;
  }
}

export class Soundscape {
  level: ScareLevel = 'scary';

  private readonly breathing: LastingSound;
  private readonly wind: LastingSound;
  private yourFeet = new Feet(STRIDE.player);
  private monsterFeet = new Feet(STRIDE.monster);
  private readonly othersFeet = new Map<number, Feet>();
  private mood: Mood = 'wandering';
  private torch: TorchMode = 'off';
  private isLastMinute = false;
  private untilBeat = 0;
  private untilCreak: number;
  private untilFalseAlarm: number;
  private sinceGrowl = BETWEEN_GROWLS;
  private sinceShock = BETWEEN_SHOCKS;

  constructor(private readonly speaker: Speaker, private readonly random: () => number = Math.random) {
    this.breathing = speaker.loop('breathing');
    this.wind = speaker.loop('wind');
    this.untilCreak = this.between(SCARES[this.level].creaks);
    this.untilFalseAlarm = this.between(FALSE_ALARMS);
  }

  /** Call when you come in, so nothing carries over from last time. */
  begin(): void {
    this.yourFeet = new Feet(STRIDE.player);
    this.monsterFeet = new Feet(STRIDE.monster);
    this.othersFeet.clear();
    this.mood = 'wandering';
    this.torch = 'off';
    this.isLastMinute = false;
    this.untilCreak = this.between(SCARES[this.level].creaks);
    this.untilFalseAlarm = this.between(FALSE_ALARMS);
  }

  update(moment: Moment, seconds: number): void {
    this.wind.set({ volume: 0.05 });
    this.hearFeet(moment, seconds);
    this.hearMonster(moment, seconds);
    this.hearHeart(moment, seconds);
    this.hearHouse(moment, seconds);
    if (moment.torch !== this.torch) this.hearTorch(moment.torch);
    if (moment.isLastMinute && !this.isLastMinute) this.speaker.play('sting-low', { volume: 0.5 * SCARES[this.level].loudness });
    this.isLastMinute = moment.isLastMinute;
  }

  crash({ item, x, y, z, impact }: CrashNoise): void {
    const thrown = THROWABLES[item];
    if (!thrown) return;
    this.speaker.play(this.pick(CRASHES[thrown.kind]), {
      at: { x, y, z }, volume: 1.6 * clamp(impact / HARDEST_CRASH, 0.1, 1), rate: this.vary(0.08), delay: CRASH_DELAY,
    });
  }

  /** Pressing the switch when it's dead. */
  rattle(): void {
    this.speaker.play('torch-off', { volume: 0.25, rate: 1.3 });
  }

  /** It got you. */
  caught(): void {
    if (SCARES[this.level].hasJumpScares) {
      this.speaker.play('scream', { volume: 1.6, rate: 0.82 });
      this.speaker.play('sting-caught', { volume: 1.5 });
    } else {
      this.speaker.play('sting-low', { volume: 0.25 });
    }
  }

  private hearFeet({ you, others, isCaught }: Moment, seconds: number): void {
    const step = (feet: Feet, at: Readonly<Vec3>): { sound: SoundName; loudness: number } | null => {
      const speed = feet.follow(at, seconds);
      if (speed === null) return null;
      const flooring = FLOORING[roomAt(floorAt(at.y), at.x, at.z)?.id ?? 'hall'] ?? BOARDS;
      return { sound: this.pick(flooring), loudness: footstepLoudness(speed) };
    };
    const yours = step(this.yourFeet, you);
    // Ghosts make no noise.
    if (yours && !isCaught) this.speaker.play(yours.sound, { volume: 0.03 + 0.5 * yours.loudness, rate: this.vary(0.08) });
    for (const { slot, pose } of others) {
      let feet = this.othersFeet.get(slot);
      if (!feet) this.othersFeet.set(slot, feet = new Feet(STRIDE.player));
      const theirs = step(feet, pose);
      if (theirs) this.speaker.play(theirs.sound, { at: { ...pose }, volume: 0.05 + 1.1 * theirs.loudness, rate: this.vary(0.08) });
    }
  }

  private hearMonster({ you, yaw, monster, isCaught }: Moment, seconds: number): void {
    this.sinceGrowl += seconds;
    this.sinceShock += seconds;
    if (!monster) {
      this.breathing.set({ at: you, volume: 0 });
      return;
    }
    const { loudness, hasJumpScares } = SCARES[this.level];
    const { pose, mood } = monster;
    const mouth = { x: pose.x, y: pose.y + MOUTH, z: pose.z };
    const { volume, rate } = BREATHING[mood];
    this.breathing.set({ at: mouth, volume: volume * loudness, rate });

    if (this.monsterFeet.follow(pose, seconds) !== null) {
      const at = { x: pose.x, y: pose.y, z: pose.z };
      this.speaker.play(this.pick(MONSTER_STEPS), { at, volume: (mood === 'hunting' ? 3 : 2) * loudness, rate: 0.85 * this.vary(0.08) });
      if (this.random() < CREAKY) this.speaker.play(this.pick(CREAKS), { at, volume: 0.9 * loudness, rate: 0.8 * this.vary(0.15) });
    }

    if (mood === 'hunting' && this.mood !== 'hunting' && this.sinceGrowl > BETWEEN_GROWLS) {
      this.sinceGrowl = 0;
      this.speaker.play('growl', { at: mouth, volume: hasJumpScares ? 1.5 : 0.5, rate: 0.9 * this.vary(0.08) });
    }
    this.mood = mood;

    if (!hasJumpScares || isCaught) return;
    const distance = Math.hypot(pose.x - you.x, pose.y - you.y, pose.z - you.z);
    if (distance > SHOCK.distance) return;
    const turn = Math.atan2(pose.x - you.x, pose.z - you.z) - yaw;
    if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > SHOCK.angle) return;
    const eyes = { x: you.x, y: you.y + 1.2, z: you.z };
    if (!isOpen(eyes, mouth, STRUCTURE_OCCLUDERS) || !isOpen(eyes, mouth, FURNITURE_BLOCKERS)) return;
    if (this.sinceShock > BETWEEN_SHOCKS) this.speaker.play('sting-seen', { volume: 0.9 * loudness });
    // While you can still see it, it's no surprise.
    this.sinceShock = 0;
  }

  private hearHeart({ you, monster, isCaught }: Moment, seconds: number): void {
    this.untilBeat -= seconds;
    const rate = monster && !isCaught ? heartRate(you, monster.pose) : 0;
    if (rate === 0) return;
    // When it speeds up, don't wait out the old, slower beat.
    this.untilBeat = Math.min(this.untilBeat, 60 / rate);
    if (this.untilBeat > 0) return;
    this.untilBeat = 60 / rate;
    const fear = (rate - HEART.slowest) / (HEART.fastest - HEART.slowest);
    this.speaker.play('heartbeat', { volume: (0.12 + 0.75 * fear) * SCARES[this.level].loudness });
  }

  private hearHouse({ you, yaw, isCaught }: Moment, seconds: number): void {
    const { creaks, hasFalseAlarms, loudness } = SCARES[this.level];
    this.untilCreak -= seconds;
    if (this.untilCreak <= 0) {
      this.untilCreak = this.between(creaks);
      // More often than not it's from the other floor.
      const floor = this.random() < 0.65 ? 1 - floorAt(you.y) : floorAt(you.y);
      const at = { x: this.random() * HOUSE.x1, y: floorY(floor as 0 | 1), z: this.random() * HOUSE.z1 };
      this.speaker.play(this.pick(HOUSE_NOISES), { at, volume: 1.3 * loudness, rate: 0.75 * this.vary(0.2) });
    }
    if (!hasFalseAlarms || isCaught) return;
    this.untilFalseAlarm -= seconds;
    if (this.untilFalseAlarm > 0) return;
    this.untilFalseAlarm = this.between(FALSE_ALARMS);
    const at = { x: you.x - Math.sin(yaw) * 0.6, y: you.y + 1.5, z: you.z - Math.cos(yaw) * 0.6 };
    this.speaker.play('breath-close', { at, volume: 0.6, rate: 0.6 });
  }

  private hearTorch(torch: TorchMode): void {
    const wasShining = isShining(this.torch);
    this.torch = torch;
    // It dies without a click.
    if (torch === 'dead' || isShining(torch) === wasShining) return;
    this.speaker.play(isShining(torch) ? 'torch-on' : 'torch-off', { volume: 0.4 });
  }

  private pick(sounds: readonly SoundName[]): SoundName {
    return sounds[Math.min(sounds.length - 1, Math.floor(this.random() * sounds.length))]!;
  }

  /** Close to 1, so the same recording never sounds quite the same twice. */
  private vary(amount: number): number {
    return 1 + (this.random() * 2 - 1) * amount;
  }

  private between({ least, extra }: { readonly least: number; readonly extra: number }): number {
    return least + this.random() * extra;
  }
}
