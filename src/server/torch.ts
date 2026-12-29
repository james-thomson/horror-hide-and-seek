import { isShining, type TorchMode } from '../shared/state';

/** Seconds of light before it dies: at least the first, up to both together. You never know which. */
const CHARGE = { least: 12, extra: 25 };
/** The warning you get. */
const FLICKERS = 1.4;
/** Seconds before it'll switch on again. */
const DEAD = { least: 4, extra: 6 };

/** Somebody's torch. It works, until it doesn't. */
export class Torch {
  mode: TorchMode = 'off';
  /** Only runs down while it's on, so using it in short bursts saves it. */
  private charge: number;
  private flickersLeft = FLICKERS;
  private deadLeft = 0;

  constructor(private readonly random: () => number = Math.random) {
    this.charge = this.between(CHARGE);
  }

  switch(isOn: boolean): void {
    if (this.mode === 'dead' || isOn === isShining(this.mode)) return;
    if (!isOn) this.mode = 'off';
    else this.mode = this.charge > 0 ? 'on' : 'failing';
  }

  update(seconds: number): void {
    if (this.mode === 'on') {
      this.charge -= seconds;
      if (this.charge <= 0) this.mode = 'failing';
    } else if (this.mode === 'failing') {
      this.flickersLeft -= seconds;
      if (this.flickersLeft > 0) return;
      this.mode = 'dead';
      this.deadLeft = this.between(DEAD);
    } else if (this.mode === 'dead') {
      this.deadLeft -= seconds;
      if (this.deadLeft > 0) return;
      // It doesn't come back on by itself, which could give you away.
      this.mode = 'off';
      this.charge = this.between(CHARGE);
      this.flickersLeft = FLICKERS;
    }
  }

  private between({ least, extra }: { readonly least: number; readonly extra: number }): number {
    return least + this.random() * extra;
  }
}
