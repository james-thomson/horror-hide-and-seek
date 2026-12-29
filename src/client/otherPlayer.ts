import type { Vec3 } from '../shared/geometry';
import { UPDATES_PER_SECOND } from '../shared/protocol';

export interface Pose extends Vec3 {
  yaw: number;
}

interface Sighting extends Pose {
  readonly time: number;
}

const BETWEEN_UPDATES = 1 / UPDATES_PER_SECOND;
/** Show others this far in the past, so there's nearly always a next update to glide towards. */
const DELAY = 0.1;
/** Further than anyone can run between updates, so it must be a teleport or a lost connection. */
const JUMP = 1.5;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Turn the short way round. */
const mixAngle = (a: number, b: number, t: number): number =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** Turns 30 updates a second, arriving unevenly over Wi-Fi, into smooth movement. The monster's and thrown things' too. */
export class OtherPlayer {
  private sightings: Sighting[] = [];

  /** `now` is in seconds, on any clock that only goes forwards. */
  update(pose: Readonly<Pose>, now: number): void {
    const last = this.sightings.at(-1);
    if (last && now - last.time > DELAY) {
      // Nothing is sent while everyone stands still. They set off just now, not back then.
      this.sightings = [{ ...last, time: now - BETWEEN_UPDATES }];
    }
    if (last && Math.hypot(pose.x - last.x, pose.z - last.z) > JUMP) this.sightings = [];
    this.sightings.push({ x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, time: now });
  }

  poseAt(now: number): Pose | null {
    const time = now - DELAY;
    while (this.sightings.length > 1 && this.sightings[1]!.time <= time) this.sightings.shift();
    const [from, to] = this.sightings;
    if (!from) return null;
    if (!to || time <= from.time) return { x: from.x, y: from.y, z: from.z, yaw: from.yaw };
    const t = (time - from.time) / (to.time - from.time);
    return {
      x: mix(from.x, to.x, t),
      y: mix(from.y, to.y, t),
      z: mix(from.z, to.z, t),
      yaw: mixAngle(from.yaw, to.yaw, t),
    };
  }
}
