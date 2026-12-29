import { LAST_MINUTE } from '../shared/protocol';
import type { Outcome } from '../shared/state';

/** How long you have to survive if you play alone. Its last minute is just as bad. */
export const SURVIVE_ALONE = 180;
/** How long everyone sees how it ended before the next round. */
export const BETWEEN_ROUNDS = 6;

/** How much worse the monster gets the moment the last minute starts, out of 1. */
const SUDDEN_FURY = 0.3;

/** Decides when a round is won or lost. */
export class Round {
  outcome: Outcome = 'playing';
  private countdown: number | null = null;
  private hasCaughtSomeone = false;
  private untilNext = BETWEEN_ROUNDS;

  update(seconds: number, players: readonly { readonly isCaught: boolean }[]): void {
    if (this.outcome !== 'playing') {
      this.untilNext -= seconds;
      return;
    }
    const hiding = players.filter((player) => !player.isCaught).length;
    if (hiding < players.length) this.hasCaughtSomeone = true;
    if (hiding === 0) {
      this.countdown = null;
      this.outcome = 'caught';
    } else if (hiding > 1) {
      this.countdown = null;
    } else {
      // If the others only went home, you're playing alone.
      this.countdown ??= this.hasCaughtSomeone ? LAST_MINUTE : SURVIVE_ALONE;
      this.countdown -= seconds;
      if (this.countdown > 0) return;
      this.countdown = null;
      this.outcome = 'survived';
    }
  }

  /** Whole seconds until somebody wins, or 0 if nobody's about to. */
  get secondsLeft(): number {
    return Math.ceil(this.countdown ?? 0);
  }

  /** How fast and aggressive the monster should be, from 0 to 1. */
  get fury(): number {
    if (this.countdown === null || this.countdown > LAST_MINUTE) return 0;
    return SUDDEN_FURY + (1 - SUDDEN_FURY) * (1 - this.countdown / LAST_MINUTE);
  }

  /** Once it matters who's left, newcomers wait for the next round. Otherwise you could come back to life by reloading. */
  get isOpen(): boolean {
    return this.outcome === 'playing' && !this.hasCaughtSomeone && this.fury === 0;
  }

  get isFinished(): boolean {
    return this.outcome !== 'playing' && this.untilNext <= 0;
  }
}
