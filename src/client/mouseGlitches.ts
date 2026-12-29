/** Pixels in one go. Turns you about 35 degrees, so real hands build up to it. */
const SUSPICIOUS = 260;
/** How many times bigger than the movement before it a glitch is. */
const SUDDEN = 5;

/**
 * Browsers sometimes report one huge mouse movement that never happened,
 * which would jerk your view round. This spots them.
 */
export class MouseGlitches {
  private previous = 0;

  isGlitch(dx: number, dy: number): boolean {
    const size = Math.hypot(dx, dy);
    const isSudden = size > SUSPICIOUS && size > this.previous * SUDDEN;
    // Remembered even if it's a glitch, so a real flick loses one movement at most.
    this.previous = size;
    return isSudden;
  }
}
