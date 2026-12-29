import type { Vec3 } from '../shared/geometry';
import { exposure, type Body } from '../shared/light';
import { distanceBetween } from './senses';

/*
 * What the monster remembers about where people hide. It lasts from round to
 * round, so a good spot gets worse the more it's used.
 *
 * If it finds you in your spot, it knows that spot straight away. If it doesn't,
 * it only works out where you were once the round is over.
 */

/** Move further than this and you've left your spot. */
const SPOT_SIZE = 1;
/** Hiding places this close together count as the same one. */
export const SAME_SPOT = 1.5;
/** Any shorter and you were only passing. */
const SETTLED = 6;
/** Hiding somewhere for this long in one round makes as much of an impression as it can. */
const LONG_STAY = 45;
/** How much of an impression it makes to find you there. */
const FOUND = 1.5;
/** How much it still remembers a round later, and when it forgets altogether. */
const FADING = 0.7;
const FORGOTTEN = 0.1;
/** Working out how dark it is takes a while, so don't do it every update. */
const CHECK_EVERY = 1;

export interface HidingSpot {
  readonly at: Readonly<Vec3>;
  /** About 1 for each recent round somebody hid there. */
  readonly strength: number;
}

interface Hider extends Body {
  readonly id: string;
}

/** Someone staying in one place. */
interface Stay {
  readonly at: Readonly<Vec3>;
  /** Only counts while they're crouched or in the dark. */
  hidden: number;
  isFound: boolean;
}

export class HidingSpots {
  private known: HidingSpot[] = [];
  private readonly stays = new Map<string, Stay>();
  /** Stays this round that it hasn't worked out yet. */
  private unnoticed: Stay[] = [];
  private hasFoundSomeone = false;
  private sinceCheck = 0;

  /** The ones it knows about. */
  get favourites(): readonly HidingSpot[] {
    return this.known;
  }

  /** Keep track of everyone who's still hiding. */
  watch(seconds: number, hiders: readonly Hider[]): void {
    this.sinceCheck += seconds;
    if (this.sinceCheck < CHECK_EVERY) return;
    const elapsed = this.sinceCheck;
    this.sinceCheck = 0;
    for (const id of [...this.stays.keys()]) if (!hiders.some((h) => h.id === id)) this.endStay(id);
    for (const hider of hiders) {
      const stay = this.stays.get(hider.id);
      if (!stay || distanceBetween(stay.at, hider) > SPOT_SIZE) {
        this.endStay(hider.id);
        this.stays.set(hider.id, { at: { x: hider.x, y: hider.y, z: hider.z }, hidden: 0, isFound: false });
      } else if (hider.isCrouched || exposure(hider) === 0) {
        stay.hidden += elapsed;
      }
    }
  }

  /** It's just seen this person. If they were hiding, now it knows where. */
  found(hider: Hider): void {
    const stay = this.stays.get(hider.id);
    if (!stay || stay.isFound || stay.hidden < SETTLED || distanceBetween(stay.at, hider) > SPOT_SIZE) return;
    stay.isFound = true;
    this.hasFoundSomeone = true;
    this.remember(stay.at, FOUND);
  }

  /** The round's over, so it works out where everyone was. Old favourites fade, unless nobody hid at all. */
  endRound(): void {
    for (const id of [...this.stays.keys()]) this.endStay(id);
    if (this.unnoticed.length === 0 && !this.hasFoundSomeone) return;
    this.known = this.known
      .map(({ at, strength }) => ({ at, strength: strength * FADING }))
      .filter(({ strength }) => strength > FORGOTTEN);
    for (const { at, hidden } of this.unnoticed) this.remember(at, Math.min(1, hidden / LONG_STAY));
    this.unnoticed = [];
    this.hasFoundSomeone = false;
  }

  private endStay(id: string): void {
    const stay = this.stays.get(id);
    this.stays.delete(id);
    if (stay && !stay.isFound && stay.hidden >= SETTLED) this.unnoticed.push(stay);
  }

  private remember(at: Readonly<Vec3>, impression: number): void {
    const same = this.known.find((spot) => distanceBetween(spot.at, at) < SAME_SPOT);
    this.known = [
      ...this.known.filter((spot) => spot !== same),
      { at, strength: (same?.strength ?? 0) + impression },
    ];
  }
}
