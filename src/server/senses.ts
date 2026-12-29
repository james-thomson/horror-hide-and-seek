import { FURNITURE_BLOCKERS } from '../shared/furniture';
import { segmentHitsBox, type Box, type Vec3 } from '../shared/geometry';
import { STRUCTURE_OCCLUDERS } from '../shared/house';
import { MAX_SPEED } from '../shared/movement';

/*
 * What the monster can see and hear. All distances are in metres.
 */

const EYES = 1.8;
/** It sees you if it can see your face or your chest. */
const VISIBLE_PARTS = [1.55, 1.05];
const SIGHT = 11;
/** Half the width of its view, in radians. Once it's after you it looks around more. */
const VIEW = { calm: 1.05, hunting: 1.6 };
/** Close enough to feel you there, even behind it. */
const TOUCHING = 0.7;
const CATCHING = 0.95;

/** How far off a full sprint can be heard. */
const SPRINT_REACH = 14;
/** Chances per second of hearing something right beside it. */
const KEENNESS = 5;
/** Walls and floors make things sound further away. */
const MUFFLED = 1.5;

const SIGHT_BLOCKERS: readonly Box[] = [...STRUCTURE_OCCLUDERS, ...FURNITURE_BLOCKERS];

const raise = (feet: Readonly<Vec3>, height: number): Vec3 => ({ x: feet.x, y: feet.y + height, z: feet.z });
const isOpen = (from: Vec3, to: Vec3, blockers: readonly Box[]): boolean =>
  !blockers.some((box) => segmentHitsBox(from, to, box));

export const distanceBetween = (a: Readonly<Vec3>, b: Readonly<Vec3>): number =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The way to face to look from one place to another. */
export const directionTo = (from: Readonly<Vec3>, to: Readonly<Vec3>): number => Math.atan2(to.x - from.x, to.z - from.z);

/** The short way round from one direction to another. */
export const turnBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function canSee(
  monster: Readonly<Vec3>, yaw: number, player: Readonly<Vec3>, isHunting: boolean,
): boolean {
  const distance = distanceBetween(monster, player);
  if (distance > SIGHT) return false;
  const angle = Math.abs(turnBetween(yaw, directionTo(monster, player)));
  if (distance > TOUCHING && angle > (isHunting ? VIEW.hunting : VIEW.calm)) return false;
  const eyes = raise(monster, EYES);
  return VISIBLE_PARTS.some((height) => isOpen(eyes, raise(player, height), SIGHT_BLOCKERS));
}

/** A glimpse across a room isn't enough. Up close it's instant. */
export function secondsToNotice(distance: number): number {
  return Math.max(0, (distance - 1.5) / (SIGHT - 1.5)) * 1.4;
}

/** It can grab you over a table, but not through a wall. */
export function canCatch(monster: Readonly<Vec3>, player: Readonly<Vec3>): boolean {
  return Math.hypot(monster.x - player.x, monster.z - player.z) < CATCHING &&
    Math.abs(monster.y - player.y) < 1 &&
    isOpen(raise(monster, 1.2), raise(player, 1.2), STRUCTURE_OCCLUDERS);
}

/** How far off you can be heard. Creeping is nearly silent and running carries across the house. */
export function noiseReach(speed: number): number {
  return SPRINT_REACH * Math.min(1, speed / MAX_SPEED) ** 1.7;
}

/** The chance of hearing a noise that lasts this long. */
export function chanceOfHearing(
  monster: Readonly<Vec3>, source: Readonly<Vec3>, reach: number, seconds: number,
): number {
  const isMuffled = !isOpen(raise(monster, EYES), raise(source, 0.5), STRUCTURE_OCCLUDERS);
  const distance = distanceBetween(monster, source) * (isMuffled ? MUFFLED : 1);
  if (distance >= reach) return 0;
  return 1 - Math.exp(-KEENNESS * (1 - distance / reach) * seconds);
}
