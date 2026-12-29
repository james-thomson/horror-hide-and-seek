import type { Vec3 } from './geometry';

/*
 * What phones send to the server, and the noises it sends back. A phone never says where it is, only how it
 * pushed and for how long. The server works out where that leads.
 */

export const ROOM_NAME = 'house';
export const MAX_PLAYERS = 4;
export const UPDATES_PER_SECOND = 30;
/** How many seconds the last one alive has to survive. The monster gets worse all the while. */
export const LAST_MINUTE = 60;
/** How long a dropped player's place is kept. */
export const RECONNECT_SECONDS = 15;

/** One frame of movement. */
export interface Step {
  readonly right: number;
  readonly forward: number;
  readonly yaw: number;
  readonly isCrouched: boolean;
  readonly seconds: number;
}

/** A few frames, sent together. */
export interface MoveBatch {
  readonly id: number;
  /** Which way they face and whether they're crouched now, even if they're standing still. */
  readonly yaw: number;
  readonly isCrouched: boolean;
  readonly steps: readonly Step[];
}

/** Pick something up. The number is its place in THROWABLES. */
export interface Grab {
  readonly item: number;
}

/** Throw whatever they're holding, in the direction they're looking. */
export interface Throw {
  readonly yaw: number;
  /** Radians. Looking down is positive. */
  readonly pitch: number;
}

/** Switch your torch on or off. */
export interface TorchSwitch {
  readonly isOn: boolean;
}

/** From the server: something thrown just hit something. Only sent if it was hard enough to hear. */
export interface CrashNoise extends Readonly<Vec3> {
  /** Its place in THROWABLES. */
  readonly item: number;
  /** Metres a second. */
  readonly impact: number;
}

/** Plenty for one update on even the fastest screen. */
const MAX_STEPS = 60;
const MAX_STEP_SECONDS = 0.25;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isStep = (value: unknown): value is Step =>
  isObject(value) && isNumber(value['right']) && isNumber(value['forward']) && isNumber(value['yaw']) &&
  typeof value['isCrouched'] === 'boolean' &&
  isNumber(value['seconds']) && value['seconds'] >= 0 && value['seconds'] <= MAX_STEP_SECONDS;

/** Messages come from outside, so check them before trusting them. */
export function isMoveBatch(value: unknown): value is MoveBatch {
  return isObject(value) && isNumber(value['yaw']) && typeof value['isCrouched'] === 'boolean' &&
    Number.isInteger(value['id']) && (value['id'] as number) >= 0 && (value['id'] as number) <= 0xffffffff &&
    Array.isArray(value['steps']) && value['steps'].length <= MAX_STEPS && value['steps'].every(isStep);
}

export const isGrab = (value: unknown): value is Grab => isObject(value) && Number.isInteger(value['item']);

export const isTorchSwitch = (value: unknown): value is TorchSwitch =>
  isObject(value) && typeof value['isOn'] === 'boolean';

export const isThrow = (value: unknown): value is Throw =>
  isObject(value) && isNumber(value['yaw']) && isNumber(value['pitch']);
