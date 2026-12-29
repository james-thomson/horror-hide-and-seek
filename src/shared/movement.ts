import { clamp, type Box, type Vec3 } from './geometry';
import { FURNITURE_BLOCKERS } from './furniture';
import { STAIRS, STOREY_HEIGHT, STRUCTURE_BLOCKERS, stairHeight } from './house';

/*
 * How a player moves. This is a plain function of (position, input, time), and
 * the server and the phones both run it, so they agree on where everyone is.
 * Players walk through each other, so nobody can be trapped in a corner.
 */

export const PLAYER_RADIUS = 0.27;
export const PLAYER_HEIGHT = 1.7;
const EYE_HEIGHT = 1.6;
/** Low enough to hide behind a sofa, a bed or the kitchen counters. */
const CROUCHED_EYE_HEIGHT = 0.75;
export const MAX_SPEED = 3.6;
/** How much of your usual speed you keep while crouched. */
const CROUCHED_PACE = 0.4;

/** Tall enough to climb a stair, too short to climb the furniture. */
const STEP_UP = 0.35;
/** Longest distance to move between collision checks. Thinner than any wall. */
const MAX_STRIDE = 0.05;

/** Which way the player pushes, relative to where they face. Length 0 to 1. */
export interface MoveInput {
  readonly right: number;
  readonly forward: number;
  /** Radians. 0 looks along +z, and turning right is positive. */
  readonly yaw: number;
  readonly isCrouched: boolean;
}

const BLOCKERS: readonly Box[] = [...STRUCTURE_BLOCKERS, ...FURNITURE_BLOCKERS];

/** Where the four players start: together in the hall, by the front door. */
export const SPAWNS: readonly Readonly<Vec3>[] = [
  { x: 6.2, y: 0, z: 0.75 },
  { x: 7.1, y: 0, z: 0.75 },
  { x: 6.3, y: 0, z: 1.7 },
  { x: 6.1, y: 0, z: 2.6 },
];
export const SPAWN: Readonly<Vec3> = SPAWNS[0]!;

/** The gentle start to the curve makes creeping easy to hold with a thumb. */
export function speedForPush(push: number): number {
  return MAX_SPEED * clamp(push, 0, 1) ** 1.4;
}

/** From 0 to 1. Creeping is nearly silent, and you hear your own feet as loudly as the monster does. */
export const footstepLoudness = (speed: number): number => Math.min(1, speed / MAX_SPEED) ** 1.7;

export const eyeHeight = (isCrouched: boolean): number => (isCrouched ? CROUCHED_EYE_HEIGHT : EYE_HEIGHT);

export function groundHeight(x: number, y: number, z: number): number {
  const overStairs = x > STAIRS.x0 && x < STAIRS.x1 && z > STAIRS.z0 && z < STAIRS.z1;
  const surface = overStairs ? stairHeight(z) : STOREY_HEIGHT;
  return surface <= y + STEP_UP ? surface : 0;
}

/** Push a circle out of every box it overlaps, so players slide along walls. */
function pushOut(position: Vec3): void {
  const feet = position.y + STEP_UP;
  const head = position.y + PLAYER_HEIGHT;
  for (const box of BLOCKERS) {
    if (box.y1 <= feet || box.y0 >= head) continue;
    const nearestX = clamp(position.x, box.x0, box.x1);
    const nearestZ = clamp(position.z, box.z0, box.z1);
    const dx = position.x - nearestX;
    const dz = position.z - nearestZ;
    const distance = Math.hypot(dx, dz);
    if (distance >= PLAYER_RADIUS) continue;
    if (distance > 1e-6) {
      position.x = nearestX + (dx / distance) * PLAYER_RADIUS;
      position.z = nearestZ + (dz / distance) * PLAYER_RADIUS;
    } else {
      leaveByNearestSide(position, box);
    }
  }
}

function leaveByNearestSide(position: Vec3, box: Box): void {
  const exits = [
    { distance: position.x - box.x0, go: () => { position.x = box.x0 - PLAYER_RADIUS; } },
    { distance: box.x1 - position.x, go: () => { position.x = box.x1 + PLAYER_RADIUS; } },
    { distance: position.z - box.z0, go: () => { position.z = box.z0 - PLAYER_RADIUS; } },
    { distance: box.z1 - position.z, go: () => { position.z = box.z1 + PLAYER_RADIUS; } },
  ];
  exits.reduce((best, exit) => (exit.distance < best.distance ? exit : best)).go();
}

export function movePlayer(from: Readonly<Vec3>, input: MoveInput, seconds: number): Vec3 {
  const position = { ...from };
  const push = Math.min(1, Math.hypot(input.right, input.forward));
  if (push === 0) return position;

  const distance = speedForPush(push) * (input.isCrouched ? CROUCHED_PACE : 1) * seconds;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const length = Math.hypot(input.right, input.forward);
  const dirX = (input.right * cos + input.forward * sin) / length;
  const dirZ = (input.forward * cos - input.right * sin) / length;

  const strides = Math.ceil(distance / MAX_STRIDE);
  for (let i = 0; i < strides; i++) {
    position.x += (dirX * distance) / strides;
    position.z += (dirZ * distance) / strides;
    pushOut(position);
    position.y = groundHeight(position.x, position.y, position.z);
  }
  return position;
}

/** Can a player stand here without touching anything? */
export function isClear(position: Readonly<Vec3>): boolean {
  const nudged = { ...position };
  pushOut(nudged);
  return Math.hypot(nudged.x - position.x, nudged.z - position.z) < 1e-6;
}
