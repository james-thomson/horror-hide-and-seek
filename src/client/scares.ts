import { clamp } from '../shared/geometry';

/** How frightening it is. Each phone chooses for itself, in case children play. */
export type ScareLevel = 'gentle' | 'scary' | 'terrifying';

interface Scares {
  /** The face, the scream, and other sudden loud noises. */
  readonly hasJumpScares: boolean;
  /** How loud the monster and your heartbeat are. */
  readonly loudness: number;
  /** Seconds between the house's own noises: at least the first, up to both together. */
  readonly creaks: { readonly least: number; readonly extra: number };
  /** Now and then, something breathes right behind you when nothing's there. */
  readonly hasFalseAlarms: boolean;
}

export const SCARES: Record<ScareLevel, Scares> = {
  gentle: { hasJumpScares: false, loudness: 0.5, creaks: { least: 40, extra: 60 }, hasFalseAlarms: false },
  scary: { hasJumpScares: true, loudness: 1, creaks: { least: 18, extra: 45 }, hasFalseAlarms: false },
  terrifying: { hasJumpScares: true, loudness: 1.25, creaks: { least: 12, extra: 30 }, hasFalseAlarms: true },
};

export const isScareLevel = (value: string): value is ScareLevel => Object.hasOwn(SCARES, value);

/** When its face vanishes and everything goes black. */
const FACE_SECONDS = 1.35;
/** When you start to see again, as a ghost. */
const DARK_UNTIL = 2.3;
const FADE = 0.9;

export const isFaceShowing = (since: number, level: ScareLevel): boolean =>
  SCARES[level].hasJumpScares && since < FACE_SECONDS;

/** Too frightened to move. */
export const isStunned = (since: number): boolean => since < DARK_UNTIL;

/** How black the screen is, from 0 to 1, this many seconds after you're caught. */
export function blackness(since: number, level: ScareLevel): number {
  if (since >= DARK_UNTIL) return 1 - clamp((since - DARK_UNTIL) / FADE, 0, 1);
  if (!SCARES[level].hasJumpScares) return clamp(since / FADE, 0, 1);
  return since < FACE_SECONDS ? 0 : 1;
}
