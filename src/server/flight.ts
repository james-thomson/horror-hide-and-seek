import { FURNITURE_BLOCKERS } from '../shared/furniture';
import { clamp, type Box, type Vec3 } from '../shared/geometry';
import { STRUCTURE_SOLIDS } from '../shared/house';

const GRAVITY = 9.8;
/** The furthest it travels between checks. Smaller than anything it could hit. */
const LONGEST_HOP = 0.03;
/** How much speed is left after a bounce, straight on and sideways. */
const BOUNCE = 0.35;
const GLANCE = 0.75;
/** Hits softer than this don't bounce. It rolls instead. */
const SOFT = 0.5;
/** How quickly rolling slows down. */
const FRICTION = 2.5;
const STOPPED = 0.12;
/** By now it's wedged somewhere, so let it lie. */
const LONGEST_FLIGHT = 8;

const SOLIDS: readonly Box[] = [...STRUCTURE_SOLIDS, ...FURNITURE_BLOCKERS];

/** Something thrown or dropped, on its way to the floor. */
export class Flight {
  isOver = false;
  readonly position: Vec3;
  private readonly velocity: Vec3;
  private age = 0;

  constructor(from: Readonly<Vec3>, velocity: Readonly<Vec3>, private readonly radius: number) {
    this.position = { ...from };
    this.velocity = { ...velocity };
  }

  /** Fly a little further. Returns how hard its hardest hit was, in metres a second. */
  advance(seconds: number): number {
    this.age += seconds;
    let hardest = 0;
    let left = seconds;
    while (left > 0 && !this.isOver) {
      const { position, velocity } = this;
      const hop = Math.min(left, LONGEST_HOP / Math.max(1, this.speed()));
      left -= hop;
      velocity.y -= GRAVITY * hop;
      position.x += velocity.x * hop;
      position.y += velocity.y * hop;
      position.z += velocity.z * hop;
      for (const box of SOLIDS) hardest = Math.max(hardest, this.hit(box, hop));
    }
    if (this.age > LONGEST_FLIGHT) this.isOver = true;
    return hardest;
  }

  private speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.y, this.velocity.z);
  }

  /** Bounce off this box if it's touching it. Returns how hard it hit. */
  private hit(box: Box, seconds: number): number {
    const { position, velocity, radius } = this;
    const dx = position.x - clamp(position.x, box.x0, box.x1);
    const dy = position.y - clamp(position.y, box.y0, box.y1);
    const dz = position.z - clamp(position.z, box.z0, box.z1);
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= radius || distance < 1e-6) return 0;
    const out = { x: dx / distance, y: dy / distance, z: dz / distance };
    position.x += out.x * (radius - distance);
    position.y += out.y * (radius - distance);
    position.z += out.z * (radius - distance);

    const impact = -(velocity.x * out.x + velocity.y * out.y + velocity.z * out.z);
    if (impact <= 0) return 0;
    const isSoft = impact < SOFT;
    const bounce = isSoft ? 0 : impact * BOUNCE;
    const keep = isSoft ? Math.exp(-FRICTION * seconds) : GLANCE;
    velocity.x = (velocity.x + out.x * impact) * keep + out.x * bounce;
    velocity.y = (velocity.y + out.y * impact) * keep + out.y * bounce;
    velocity.z = (velocity.z + out.z * impact) * keep + out.z * bounce;
    if (isSoft && out.y > 0.9 && this.speed() < STOPPED) this.isOver = true;
    return impact;
  }
}
