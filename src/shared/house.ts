import type { Box } from './geometry';

/*
 * The house as plain data. No 3D code in here: the phone draws from it, and the
 * server uses the same data for the monster's pathfinding and eyesight.
 *
 * Units are metres. x runs left to right, z runs front to back (the front door
 * is at z = 0) and y is up.
 */

export type Floor = 0 | 1;

export const WALL_THICKNESS = 0.2;
export const CEILING_HEIGHT = 2.6;
export const STOREY_HEIGHT = 2.9;
export const HOUSE = { x0: 0, z0: 0, x1: 14, z1: 12 } as const;

export const floorY = (floor: Floor): number => floor * STOREY_HEIGHT;
export const floorAt = (y: number): Floor => (y > STOREY_HEIGHT / 2 ? 1 : 0);

export type RoomId =
  | 'hall' | 'living' | 'study' | 'dining' | 'kitchen' | 'utility'
  | 'landing' | 'master' | 'spare' | 'nursery' | 'bathroom' | 'store';

export interface Room {
  readonly id: RoomId;
  readonly name: string;
  readonly floor: Floor;
  /** Bounds run to the middle of the surrounding walls. */
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

const room = (
  id: RoomId, name: string, floor: Floor, x0: number, z0: number, x1: number, z1: number,
): Room => ({ id, name, floor, x0, z0, x1, z1 });

export const ROOMS: readonly Room[] = [
  room('living', 'Living room', 0, 0, 0, 5, 7),
  room('hall', 'Hall', 0, 5, 0, 8, 7),
  room('study', 'Study', 0, 8, 0, 14, 7),
  room('dining', 'Dining room', 0, 0, 7, 5, 12),
  room('kitchen', 'Kitchen', 0, 5, 7, 9, 12),
  room('utility', 'Utility room', 0, 9, 7, 14, 12),
  room('master', 'Main bedroom', 1, 0, 0, 5, 7),
  room('landing', 'Landing', 1, 5, 0, 8, 7),
  room('spare', 'Spare room', 1, 8, 0, 14, 7),
  room('nursery', 'Nursery', 1, 0, 7, 5, 12),
  room('bathroom', 'Bathroom', 1, 5, 7, 9, 12),
  room('store', 'Box room', 1, 9, 7, 14, 12),
];

export function roomAt(floor: Floor, x: number, z: number): Room | undefined {
  return ROOMS.find((r) => r.floor === floor && x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1);
}

export interface Opening {
  readonly kind: 'door' | 'window';
  /** Centre of the opening, measured along the wall. */
  readonly at: number;
  readonly width: number;
  /** Bottom and top, measured up from the floor. */
  readonly sill: number;
  readonly head: number;
}

const DOOR_WIDTH = 1.1;
const door = (at: number): Opening => ({ kind: 'door', at, width: DOOR_WIDTH, sill: 0, head: 2.1 });
const window = (at: number, width: number, sill = 0.8, head = 2.2): Opening =>
  ({ kind: 'window', at, width, sill, head });

export interface Wall {
  readonly floor: Floor;
  /** The axis the wall runs along. */
  readonly runs: 'x' | 'z';
  /** Where its centre line sits on the other axis. */
  readonly at: number;
  readonly from: number;
  readonly to: number;
  readonly openings: readonly Opening[];
}

const HALF = WALL_THICKNESS / 2;
const across = (floor: Floor, z: number, openings: Opening[]): Wall =>
  ({ floor, runs: 'x', at: z, from: HOUSE.x0 - HALF, to: HOUSE.x1 + HALF, openings });
/** Front-to-back walls stop short of the side-to-side ones so corners don't overlap. */
const along = (floor: Floor, x: number, z0: number, z1: number, openings: Opening[]): Wall =>
  ({ floor, runs: 'z', at: x, from: z0 + HALF, to: z1 - HALF, openings });

export const WALLS: readonly Wall[] = [
  // Ground floor. Every room has two ways out, so there are loops to run.
  across(0, 0, [window(2.5, 1.8), window(7.3, 0.6, 1), window(10, 1.2), window(12.3, 1.2)]),
  across(0, 7, [door(3.8), door(5.9), door(12.6)]),
  across(0, 12, [window(2.5, 1.4), window(7, 1.2, 1.15), window(11.5, 1, 1.15)]),
  along(0, 0, 0, 7, [window(1.8, 1.2), window(5.2, 1.2)]),
  along(0, 0, 7, 12, [window(9.5, 1.4)]),
  along(0, 5, 0, 7, [door(4.6)]),
  along(0, 5, 7, 12, [door(10.2)]),
  along(0, 8, 0, 7, [door(0.95)]),
  along(0, 9, 7, 12, [door(8.3)]),
  along(0, 14, 0, 7, [window(3.5, 1.2)]),
  along(0, 14, 7, 12, []),

  // Upstairs.
  across(1, 0, [window(2.5, 1.6), window(6.2, 1), window(11, 1.4)]),
  across(1, 7, [door(1), door(5.9), door(12.6)]),
  across(1, 12, [window(2.5, 1.2), window(7, 0.9, 1.3)]),
  along(1, 0, 0, 7, [window(3.2, 1.2)]),
  along(1, 0, 7, 12, [window(9.5, 1.2)]),
  along(1, 5, 0, 7, [door(4.4)]),
  along(1, 5, 7, 12, [door(10.4)]),
  along(1, 8, 0, 7, [door(0.95)]),
  along(1, 9, 7, 12, [door(9)]),
  along(1, 14, 0, 7, [window(3.5, 1.2)]),
  along(1, 14, 7, 12, [window(10, 0.8)]),
];

/** The staircase climbs from z0 to z1 against the hall's right-hand wall. */
export const STAIRS = { x0: 6.8, x1: 7.9, z0: 1.8, z1: 6.2, steps: 16 } as const;
/** Under the high end of the stairs is an open cupboard: a dead end, but a dark one. */
export const STAIR_CUPBOARD_Z0 = 4.4;
export const BANISTER_HEIGHT = 0.95;
const BANISTER_THICKNESS = 0.06;

export function stairHeight(z: number): number {
  return ((z - STAIRS.z0) / (STAIRS.z1 - STAIRS.z0)) * STOREY_HEIGHT;
}

/** The pieces of wall left once its doors and windows are cut out. */
export interface WallPiece {
  readonly from: number;
  readonly to: number;
  readonly bottom: number;
  readonly top: number;
}

export function wallPieces(wall: Wall): WallPiece[] {
  const pieces: WallPiece[] = [];
  let cursor = wall.from;
  for (const opening of [...wall.openings].sort((a, b) => a.at - b.at)) {
    const from = opening.at - opening.width / 2;
    const to = opening.at + opening.width / 2;
    pieces.push({ from: cursor, to: from, bottom: 0, top: CEILING_HEIGHT });
    if (opening.sill > 0) pieces.push({ from, to, bottom: 0, top: opening.sill });
    pieces.push({ from, to, bottom: opening.head, top: CEILING_HEIGHT });
    cursor = to;
  }
  pieces.push({ from: cursor, to: wall.to, bottom: 0, top: CEILING_HEIGHT });
  return pieces;
}

/** A box spanning `from`..`to` along the wall, centred on it, `depth` thick. */
export function boxOnWall(
  wall: Wall, from: number, to: number, bottom: number, top: number,
  depth = WALL_THICKNESS, offset = 0,
): Box {
  const y = floorY(wall.floor);
  const near = wall.at + offset - depth / 2;
  const far = wall.at + offset + depth / 2;
  return wall.runs === 'x'
    ? { x0: from, x1: to, z0: near, z1: far, y0: y + bottom, y1: y + top }
    : { x0: near, x1: far, z0: from, z1: to, y0: y + bottom, y1: y + top };
}

const WALL_BOXES: readonly Box[] = WALLS.flatMap((wall) =>
  wallPieces(wall).map((p) => boxOnWall(wall, p.from, p.to, p.bottom, p.top)));

/** Glass stops people, but not moonlight. */
const GLASS: readonly Box[] = WALLS.flatMap((wall) =>
  wall.openings
    .filter((o) => o.kind === 'window')
    .map((o) => boxOnWall(wall, o.at - o.width / 2, o.at + o.width / 2, o.sill, o.head)));

const T = BANISTER_THICKNESS;
const RAIL_TOP = STOREY_HEIGHT + BANISTER_HEIGHT;
/** The panelled side of the stairs, and the end wall of the cupboard beneath. */
export const STAIR_PANEL: Box =
  { x0: STAIRS.x0 - T, x1: STAIRS.x0, y0: 0, y1: STOREY_HEIGHT, z0: STAIRS.z0, z1: STAIRS.z1 };
export const CUPBOARD_BACK: Box = {
  x0: STAIRS.x0, x1: STAIRS.x1,
  y0: 0, y1: stairHeight(STAIR_CUPBOARD_Z0) - 0.1,
  z0: STAIR_CUPBOARD_Z0 - 0.1, z1: STAIR_CUPBOARD_Z0,
};
/** Railings: solid to walk into, but you can see (and be seen) through them. */
export const LANDING_RAILS: readonly Box[] = [
  { x0: STAIRS.x0 - T, x1: STAIRS.x0, y0: STOREY_HEIGHT, y1: RAIL_TOP, z0: STAIRS.z0 - T, z1: STAIRS.z1 },
  { x0: STAIRS.x0, x1: STAIRS.x1, y0: STOREY_HEIGHT, y1: RAIL_TOP, z0: STAIRS.z0 - T, z1: STAIRS.z0 },
];

/** The floor between storeys, in four slabs around the stairwell. */
export const UPPER_SLABS: readonly Box[] = [
  { x0: HOUSE.x0, x1: STAIRS.x0, z0: HOUSE.z0, z1: HOUSE.z1 },
  { x0: STAIRS.x1, x1: HOUSE.x1, z0: HOUSE.z0, z1: HOUSE.z1 },
  { x0: STAIRS.x0, x1: STAIRS.x1, z0: HOUSE.z0, z1: STAIRS.z0 },
  { x0: STAIRS.x0, x1: STAIRS.x1, z0: STAIRS.z1, z1: HOUSE.z1 },
].map((s) => ({ ...s, y0: CEILING_HEIGHT, y1: STOREY_HEIGHT }));

const ROOF: Box = { ...HOUSE, y0: STOREY_HEIGHT + CEILING_HEIGHT, y1: 2 * STOREY_HEIGHT };

const GROUND: Box = { ...HOUSE, y0: -0.1, y1: 0 };

const STAIR_TREADS: readonly Box[] = Array.from({ length: STAIRS.steps }, (_, i) => {
  const depth = (STAIRS.z1 - STAIRS.z0) / STAIRS.steps;
  const top = ((i + 1) / STAIRS.steps) * STOREY_HEIGHT;
  return {
    x0: STAIRS.x0, x1: STAIRS.x1, y0: top - 0.1, y1: top,
    z0: STAIRS.z0 + i * depth, z1: STAIRS.z0 + (i + 1) * depth,
  };
});

/** Everything you can stand on. */
export const FLOORS: readonly Box[] = [GROUND, ...UPPER_SLABS, ...STAIR_TREADS];

/** Structure you can't walk through. */
export const STRUCTURE_BLOCKERS: readonly Box[] =
  [...WALL_BOXES, ...GLASS, STAIR_PANEL, CUPBOARD_BACK, ...LANDING_RAILS];

/** Structure that light (and the monster's eyes) can't pass through. */
export const STRUCTURE_OCCLUDERS: readonly Box[] =
  [...WALL_BOXES, STAIR_PANEL, CUPBOARD_BACK, ...UPPER_SLABS, ROOF];

/** Everything a thrown object can bounce off, apart from the furniture. */
export const STRUCTURE_SOLIDS: readonly Box[] = [...FLOORS, ...STRUCTURE_BLOCKERS, ROOF];
