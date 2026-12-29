import type { Vec3 } from '../shared/geometry';
import { floorY, ROOMS, WALL_THICKNESS, type Room } from '../shared/house';
import type { Body } from '../shared/light';
import { groundHeight } from '../shared/movement';
import type { Mood } from '../shared/state';
import { SAME_SPOT, type HidingSpot, type HidingSpots } from './hidingSpots';
import type { Paths } from './paths';
import {
  canCatch, canSee, chanceOfHearing, directionTo, distanceBetween, secondsToNotice, sightRange, turnBetween,
} from './senses';

/** Somebody it could catch. */
export interface Prey extends Body {
  readonly id: string;
}

/** It starts in the box room, as far from the front door as it gets. */
export const LAIR: Readonly<Vec3> = { x: 12.6, y: floorY(1), z: 10 };
/** Time to find somewhere to hide before it wakes. */
export const HEAD_START = 12;

/** Metres a second. A sprinting player is slightly faster than a hunting monster. */
const SPEED: Record<Mood, number> = { wandering: 1.1, curious: 2, hunting: 3.3 };
/** At its most furious you can't outrun it, so you have to lose it. */
const FURIOUS_SPEED: Record<Mood, number> = { wandering: 2.2, curious: 3, hunting: 3.8 };
/** Radians a second. */
const TURNING: Record<Mood, number> = { wandering: 3, curious: 5, hunting: 9 };

/** After losing sight of you it guesses right for this long, so ducking round a door isn't enough. */
const INTUITION = 0.5;
const FURIOUS_INTUITION = 1.2;
/** At its most furious it hears this much further, and wastes this much less time standing about. */
const FURIOUS_HEARING = 1.4;
const FURIOUS_HURRY = 0.6;
/** It forgets a glimpse after about this many seconds. */
const FORGETTING = 3;
/** How often it plans a new route to something moving. */
const REPLAN = 0.15;
/** Footsteps are a stream of tiny noises. It reacts at most this often, unless it hears something louder. */
const BETWEEN_NOISES = 0.6;
/** How wrong it is about where a noise came from, for each metre away. */
const MISJUDGE = 0.2;
/** It sticks with whoever it's after unless someone else is this much closer. */
const LOYALTY = 1.5;
const LISTENING = 0.7;
const SEARCH_SPOTS = 3;
const SEARCH_RADIUS = 3.5;
/** Rooms it won't come straight back to. */
const FRESH_IN_MEMORY = 5;
/** How tempting the rest of the house is, next to a hiding spot of strength 1. */
const ELSEWHERE = 20;
/** Seconds before it checks the same hiding spot again. */
const BETWEEN_CHECKS = 45;
const ARRIVED = 0.05;
/** Short enough to follow the stairs. */
const LONGEST_STRIDE = 0.2;

/** Standing still, either staring one way or looking around. */
interface Pause {
  readonly total: number;
  left: number;
  readonly yaw: number;
  readonly isLookingAround: boolean;
}

/**
 * The thing in the house. It wanders from room to room until it hears or sees
 * someone. A noise draws it over to search. Seeing you starts a hunt. On its
 * way round it looks in on places people have hidden before.
 */
export class Monster {
  position: Vec3 = { ...LAIR };
  yaw = Math.PI;
  mood: Mood = 'wandering';
  /** From 0 to 1. Makes it faster, keener and less patient. */
  fury = 0;

  private asleep = HEAD_START;
  private route: Vec3[] = [];
  private pause: Pause | null = null;
  /** How sure it is that it's seen each player, from 0 to 1. */
  private readonly noticed = new Map<string, number>();
  private target: string | null = null;
  private sinceSeen = 0;
  private sinceRoute = 0;
  private sinceNoise = BETWEEN_NOISES;
  private lastReach = 0;
  private spotsToSearch = 0;
  private recentRooms: Room[] = [];
  private age = 0;
  /** Hiding spots it's looked in, and when. */
  private readonly checked: { readonly at: Readonly<Vec3>; readonly when: number }[] = [];

  constructor(
    private readonly paths: Paths, private readonly hidingSpots: HidingSpots, private readonly random: () => number = Math.random,
  ) {}

  /** Live a little longer. Returns whoever it caught. */
  update(seconds: number, prey: readonly Prey[]): string[] {
    if (this.asleep > 0) {
      this.asleep -= seconds;
      return [];
    }
    this.age += seconds;
    this.sinceNoise += seconds;
    this.hidingSpots.watch(seconds, prey);
    const seen = this.look(seconds, prey);
    for (const p of seen) this.hidingSpots.found(p);
    this.chooseTarget(seen);
    if (this.target !== null) this.hunt(seconds, seen, prey);
    if (this.pause) this.standStill(seconds);
    else if (this.route.length > 0) this.walk(seconds);
    else if (this.target === null) this.arrive();

    const caught = seen.filter((p) => canCatch(this.position, p)).map((p) => p.id);
    if (this.target !== null && caught.includes(this.target)) this.searchAround();
    return caught;
  }

  /** Something made a noise that can usually be heard up to `loudness` metres away. */
  hear(source: Readonly<Vec3>, loudness: number, seconds: number): void {
    if (this.asleep > 0) return;
    const reach = loudness * this.whenFurious(1, FURIOUS_HEARING);
    if (this.sinceNoise < BETWEEN_NOISES && reach <= this.lastReach) return;
    // It believes its eyes over its ears.
    if (this.target !== null) return;
    if (this.random() >= chanceOfHearing(this.position, source, reach, seconds)) return;

    this.sinceNoise = 0;
    this.lastReach = reach;
    const error = distanceBetween(this.position, source) * MISJUDGE;
    const goal = this.randomSpotNear(source, error);
    if (this.mood === 'wandering') {
      // It stops dead and turns towards you. Then it comes.
      this.pauseFor(LISTENING, directionTo(this.position, source), false);
    } else {
      this.pause = null;
    }
    if (this.mood !== 'hunting') this.mood = 'curious';
    this.spotsToSearch = SEARCH_SPOTS;
    this.route = this.paths.find(this.position, goal);
  }

  private look(seconds: number, prey: readonly Prey[]): Prey[] {
    for (const id of this.noticed.keys()) if (!prey.some((p) => p.id === id)) this.noticed.delete(id);
    const isHunting = this.mood === 'hunting';
    return prey.filter((p) => {
      const before = this.noticed.get(p.id) ?? 0;
      const isVisible = canSee(this.position, this.yaw, p, isHunting);
      const change = isVisible
        ? seconds / Math.max(seconds, secondsToNotice(distanceBetween(this.position, p), sightRange(p, isHunting)))
        : -seconds / FORGETTING;
      const now = Math.min(1, Math.max(0, before + change));
      this.noticed.set(p.id, now);
      return isVisible && now === 1;
    });
  }

  private chooseTarget(seen: readonly Prey[]): void {
    const appeal = (p: Prey): number => distanceBetween(this.position, p) - (p.id === this.target ? LOYALTY : 0);
    const best = [...seen].sort((a, b) => appeal(a) - appeal(b))[0];
    if (!best) return;
    // Set off now, rather than at the next replan.
    if (this.target !== best.id) this.sinceRoute = REPLAN;
    this.target = best.id;
    this.mood = 'hunting';
    this.pause = null;
  }

  private hunt(seconds: number, seen: readonly Prey[], prey: readonly Prey[]): void {
    this.sinceSeen = seen.some((p) => p.id === this.target) ? 0 : this.sinceSeen + seconds;
    const target = prey.find((p) => p.id === this.target);
    if (!target || this.sinceSeen > this.whenFurious(INTUITION, FURIOUS_INTUITION)) {
      // Still hunting: it runs to where you were before it starts to search.
      this.target = null;
      this.spotsToSearch = SEARCH_SPOTS;
      return;
    }
    this.sinceRoute += seconds;
    if (this.sinceRoute < REPLAN) return;
    this.sinceRoute = 0;
    this.route = this.paths.find(this.position, target);
  }

  /** It's got where it was going, so decide what to do next. */
  private arrive(): void {
    if (this.mood === 'hunting') {
      this.searchAround();
    } else if (this.spotsToSearch > 0) {
      this.spotsToSearch--;
      this.lookAround(1.6 + this.random());
      this.route = this.paths.find(this.position, this.randomSpotNear(this.position, SEARCH_RADIUS));
    } else {
      this.mood = 'wandering';
      this.lookAround(1.5 + this.random() * 2.5);
      this.route = this.paths.find(this.position, this.chooseHidingSpot() ?? this.randomSpotIn(this.chooseRoom()));
    }
  }

  private searchAround(): void {
    this.target = null;
    this.mood = 'curious';
    this.spotsToSearch = SEARCH_SPOTS;
    this.route = [];
  }

  /** A favourite hiding spot to look in, or null to wander somewhere else. The better it remembers one, the likelier it goes. */
  private chooseHidingSpot(): Vec3 | null {
    const choices = this.hidingSpots.favourites.filter((spot) => !this.hasJustChecked(spot));
    if (choices.length === 0) return null;
    const elsewhere = this.whenFurious(ELSEWHERE, ELSEWHERE / 2);
    let pick = this.random() * (elsewhere + choices.reduce((total, spot) => total + spot.strength, 0));
    const choice = choices.find((spot) => (pick -= spot.strength) < 0);
    if (!choice) return null;
    this.checked.push({ at: choice.at, when: this.age });
    return this.paths.nearest(choice.at);
  }

  private hasJustChecked(spot: HidingSpot): boolean {
    return this.checked.some(({ at, when }) => this.age - when < BETWEEN_CHECKS && distanceBetween(at, spot.at) < SAME_SPOT);
  }

  /** Slides from one to the other as it gets angrier. */
  private whenFurious(calm: number, furious: number): number {
    return calm + (furious - calm) * this.fury;
  }

  /** Somewhere it hasn't been lately, and more likely somewhere close. */
  private chooseRoom(): Room {
    const choices = ROOMS.filter((room) => !this.recentRooms.includes(room));
    const weights = choices.map((room) => 1 / (3 + distanceBetween(this.position, middleOf(room))));
    let pick = this.random() * weights.reduce((a, b) => a + b, 0);
    const index = weights.findIndex((weight) => (pick -= weight) < 0);
    const room = choices[Math.max(0, index)]!;
    this.recentRooms = [room, ...this.recentRooms].slice(0, FRESH_IN_MEMORY);
    return room;
  }

  private randomSpotIn(room: Room): Vec3 {
    const within = (from: number, to: number): number =>
      from + WALL_THICKNESS + this.random() * (to - from - 2 * WALL_THICKNESS);
    return this.paths.nearest({ x: within(room.x0, room.x1), y: floorY(room.floor), z: within(room.z0, room.z1) });
  }

  private randomSpotNear(centre: Readonly<Vec3>, radius: number): Vec3 {
    const angle = this.random() * Math.PI * 2;
    const distance = Math.sqrt(this.random()) * radius;
    return this.paths.nearest({
      x: centre.x + Math.sin(angle) * distance, y: centre.y, z: centre.z + Math.cos(angle) * distance,
    });
  }

  private lookAround(seconds: number): void {
    this.pauseFor(seconds * this.whenFurious(1, 1 - FURIOUS_HURRY), this.yaw, true);
  }

  private pauseFor(seconds: number, yaw: number, isLookingAround: boolean): void {
    this.pause = { total: seconds, left: seconds, yaw, isLookingAround };
  }

  private standStill(seconds: number): void {
    const pause = this.pause!;
    pause.left -= seconds;
    const progress = 1 - pause.left / pause.total;
    this.turnTowards(pause.yaw + (pause.isLookingAround ? Math.sin(progress * Math.PI * 2) * 1.3 : 0), seconds);
    if (pause.left <= 0) this.pause = null;
  }

  private walk(seconds: number): void {
    let distance = this.whenFurious(SPEED[this.mood], FURIOUS_SPEED[this.mood]) * seconds;
    this.turnTowards(directionTo(this.position, this.route[0]!), seconds);
    while (distance > 0 && this.route.length > 0) {
      const next = this.route[0]!;
      const toNext = Math.hypot(next.x - this.position.x, next.z - this.position.z);
      if (toNext < ARRIVED) {
        this.route.shift();
        continue;
      }
      const stride = Math.min(distance, toNext, LONGEST_STRIDE);
      const x = this.position.x + ((next.x - this.position.x) / toNext) * stride;
      const z = this.position.z + ((next.z - this.position.z) / toNext) * stride;
      this.position = { x, y: groundHeight(x, this.position.y, z), z };
      distance -= stride;
    }
  }

  private turnTowards(yaw: number, seconds: number): void {
    const most = TURNING[this.mood] * seconds;
    this.yaw += Math.min(most, Math.max(-most, turnBetween(this.yaw, yaw)));
  }
}

const middleOf = (room: Room): Vec3 =>
  ({ x: (room.x0 + room.x1) / 2, y: floorY(room.floor), z: (room.z0 + room.z1) / 2 });
