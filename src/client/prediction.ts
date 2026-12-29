import type { Vec3 } from '../shared/geometry';
import { movePlayer, type MoveInput } from '../shared/movement';
import type { MoveBatch, Step } from '../shared/protocol';

/**
 * Moves you the instant you push, without waiting for the server.
 *
 * The server's answer is always slightly old. So start from where it says you
 * were, then redo the moves it hasn't seen yet. Both sides use the same rules,
 * so normally that lands exactly where you already are.
 */
export class Prediction {
  position: Vec3;
  private unsent: Step[] = [];
  private unconfirmed: MoveBatch[] = [];
  private lastId = 0;
  private lastPose: { readonly yaw: number; readonly isCrouched: boolean } | null = null;

  constructor(start: Readonly<Vec3>) {
    this.position = { ...start };
  }

  step(input: MoveInput, seconds: number): void {
    if (input.right === 0 && input.forward === 0) return;
    this.unsent.push({ right: input.right, forward: input.forward, yaw: input.yaw, isCrouched: input.isCrouched, seconds });
    this.position = movePlayer(this.position, input, seconds);
  }

  /** The next batch to send, or null if nothing has changed. */
  takeBatch(yaw: number, isCrouched: boolean): MoveBatch | null {
    const isSamePose = yaw === this.lastPose?.yaw && isCrouched === this.lastPose.isCrouched;
    if (this.unsent.length === 0 && isSamePose) return null;
    const batch = { id: ++this.lastId, yaw, isCrouched, steps: this.unsent };
    this.unsent = [];
    this.lastPose = { yaw, isCrouched };
    this.unconfirmed.push(batch);
    return batch;
  }

  /** The server says: after batch `lastBatch`, you were here. */
  confirm(position: Readonly<Vec3>, lastBatch: number): void {
    this.unconfirmed = this.unconfirmed.filter((batch) => batch.id > lastBatch);
    this.position = { x: position.x, y: position.y, z: position.z };
    for (const step of [...this.unconfirmed.flatMap((batch) => batch.steps), ...this.unsent]) {
      this.position = movePlayer(this.position, step, step.seconds);
    }
  }

  /** The connection dropped, so anything on its way is lost. */
  forgetUnconfirmed(): void {
    this.unconfirmed = [];
    this.unsent = [];
    this.lastPose = null;
  }
}
