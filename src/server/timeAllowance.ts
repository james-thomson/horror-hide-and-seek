/** Phones and laptops don't keep perfect time, so allow a little extra. */
const GENEROSITY = 1.05;
/** A Wi-Fi hiccup can hold moves back, then deliver them all at once. */
const MOST_SAVED_UP = 1;

/** Stops anyone moving faster than time passes, by accident or by cheating. */
export class TimeAllowance {
  private saved = MOST_SAVED_UP;

  constructor(private last: number) {}

  /** How much of `wanted` they can have, given that it's now `now`. All in seconds. */
  spend(wanted: number, now: number): number {
    this.saved = Math.min(MOST_SAVED_UP, this.saved + Math.max(0, now - this.last) * GENEROSITY);
    this.last = now;
    const granted = Math.min(wanted, this.saved);
    this.saved -= granted;
    return granted;
  }
}
