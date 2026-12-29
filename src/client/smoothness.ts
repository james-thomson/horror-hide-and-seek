import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';

const CHECK_EVERY = 1.5;
const TOO_SLOW = 48;
const PLENTY = 57;
/** Sharper than this is wasted in the dark. */
const SHARPEST = 1.75;
const BLURRIEST = 0.7;

/** Trades sharpness for smoothness, so older phones still feel responsive. */
export class Smoothness {
  private density = Math.min(window.devicePixelRatio, SHARPEST);
  private elapsed = 0;
  private frames = 0;
  /** Once a sharpness has proved too slow, don't creep back up to it. */
  private ceiling = this.density;

  constructor(private readonly engine: AbstractEngine) {
    this.apply();
  }

  frame(seconds: number): void {
    this.elapsed += seconds;
    this.frames++;
    if (this.elapsed < CHECK_EVERY) return;
    const fps = this.frames / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    if (fps < TOO_SLOW && this.density > BLURRIEST) {
      this.ceiling = this.density * 0.95;
      this.density = Math.max(BLURRIEST, this.density * 0.85);
      this.apply();
    } else if (fps > PLENTY && this.density < this.ceiling) {
      this.density = Math.min(this.ceiling, this.density * 1.08);
      this.apply();
    }
  }

  /** Forget the last few frames, for example after loading. */
  reset(): void {
    this.elapsed = 0;
    this.frames = 0;
  }

  describe(): string {
    return `${this.density.toFixed(2)}x`;
  }

  private apply(): void {
    this.engine.setHardwareScalingLevel(1 / this.density);
  }
}
