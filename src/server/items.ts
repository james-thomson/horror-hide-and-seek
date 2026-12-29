import type { ArraySchema } from '@colyseus/schema';
import type { Vec3 } from '../shared/geometry';
import type { Body } from '../shared/light';
import { eyeHeight } from '../shared/movement';
import type { Throw } from '../shared/protocol';
import { ItemState } from '../shared/state';
import { canReach, RADIUS, THROWABLES } from '../shared/throwables';
import { Flight } from './flight';

/** Metres a second. Enough to reach the far side of a room. */
const THROW_SPEED = 9;
/** Aim a little above where they're looking, as anyone would. */
const LOFT = 0.2;
/** It leaves from just below the eyes. */
const BELOW_EYES = 0.15;

export interface Crash {
  /** Its place in THROWABLES. */
  readonly item: number;
  readonly at: Readonly<Vec3>;
  /** Metres a second. */
  readonly impact: number;
}

/** Everything lying about that can be thrown, who has it, and what's in the air. */
export class Items {
  private readonly flights = new Map<ItemState, Flight>();

  constructor(private readonly items: ArraySchema<ItemState>) {
    items.push(...THROWABLES.map(({ start }) => new ItemState().assign({ ...start, heldBy: '' })));
  }

  /** Put everything back where it started. */
  tidy(): void {
    this.flights.clear();
    THROWABLES.forEach(({ start }, i) => this.items[i]!.assign({ ...start, heldBy: '' }));
  }

  /** The phone chooses which, but only gets it if it's free and close enough. */
  grab(id: string, player: Body, index: number): void {
    const item = this.items[index];
    if (!item || item.heldBy !== '' || this.heldBy(id) || !canReach(player, item)) return;
    this.flights.delete(item);
    item.heldBy = id;
  }

  throw(id: string, player: Body, { yaw, pitch }: Throw): void {
    const up = Math.sin(LOFT - pitch) * THROW_SPEED;
    const along = Math.cos(LOFT - pitch) * THROW_SPEED;
    this.release(id, player, { x: Math.sin(yaw) * along, y: up, z: Math.cos(yaw) * along });
  }

  drop(id: string, player: Body): void {
    this.release(id, player, { x: 0, y: 0, z: 0 });
  }

  /** Move whatever's in the air. Returns anything that hit something. */
  advance(seconds: number): Crash[] {
    const crashes: Crash[] = [];
    for (const [item, flight] of this.flights) {
      const impact = flight.advance(seconds);
      item.assign({ ...flight.position });
      if (impact > 0) crashes.push({ item: this.items.indexOf(item), at: { ...flight.position }, impact });
      if (flight.isOver) this.flights.delete(item);
    }
    return crashes;
  }

  private heldBy(id: string): ItemState | undefined {
    return this.items.find((item) => item.heldBy === id);
  }

  private release(id: string, player: Body, velocity: Readonly<Vec3>): void {
    const item = this.heldBy(id);
    if (!item) return;
    const { kind } = THROWABLES[this.items.indexOf(item)]!;
    const from = { x: player.x, y: player.y + eyeHeight(player.isCrouched) - BELOW_EYES, z: player.z };
    this.flights.set(item, new Flight(from, velocity, RADIUS[kind]));
    item.assign({ ...from, heldBy: '' });
  }
}
