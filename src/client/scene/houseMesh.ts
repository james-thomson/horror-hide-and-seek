import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Box } from '../../shared/geometry';
import {
  boxOnWall, CEILING_HEIGHT, CUPBOARD_BACK, floorY, LANDING_RAILS, ROOMS, STAIR_CUPBOARD_Z0,
  STAIR_PANEL, stairHeight, STAIRS, STOREY_HEIGHT, WALL_THICKNESS, wallPieces, WALLS,
  type Opening, type Room, type Wall,
} from '../../shared/house';
import { skylightAt } from '../../shared/light';
import { ROOM_FINISH } from './materials';
import { SurfaceBuilder, vec, type Side } from './surfaceBuilder';

const HALF = WALL_THICKNESS / 2;
const SKIRTING = { height: 0.14, depth: 0.02 };
const FRAME = { width: 0.09, depth: 0.025 };
const NO_BOTTOM: readonly Side[] = ['left', 'right', 'front', 'back', 'top'];

type WallSide = 1 | -1;
interface Rect { x0: number; z0: number; x1: number; z1: number }

/** Which rooms look onto this side of the wall, and the stretch each one sees. */
function roomsAlong(wall: Wall, side: WallSide): { room: Room; from: number; to: number }[] {
  return ROOMS.filter((r) => {
    if (r.floor !== wall.floor) return false;
    if (wall.runs === 'x') return (side === 1 ? r.z0 : r.z1) === wall.at;
    return (side === 1 ? r.x0 : r.x1) === wall.at && r.z0 < wall.to && r.z1 > wall.from;
  }).map((r) => wall.runs === 'x'
    ? { room: r, from: r.x0 + HALF, to: r.x1 - HALF }
    : { room: r, from: r.z0 + HALF, to: r.z1 - HALF });
}

function addWall(build: SurfaceBuilder, wall: Wall): void {
  const y = floorY(wall.floor);
  for (const side of [1, -1] as const) {
    for (const { room, from, to } of roomsAlong(wall, side)) {
      for (const piece of wallPieces(wall)) {
        const a = Math.max(from, piece.from);
        const b = Math.min(to, piece.to);
        if (b - a < 0.001) continue;
        const face = wall.at + side * HALF;
        const run = b - a;
        const up = vec(0, piece.top - piece.bottom, 0);
        const bottom = y + piece.bottom;
        const finish = ROOM_FINISH[room.id].wall;
        if (wall.runs === 'x') {
          if (side === 1) build.rect(finish, vec(b, bottom, face), vec(-run, 0, 0), up);
          else build.rect(finish, vec(a, bottom, face), vec(run, 0, 0), up);
        } else if (side === 1) build.rect(finish, vec(face, bottom, a), vec(0, 0, run), up);
        else build.rect(finish, vec(face, bottom, b), vec(0, 0, -run), up);

        if (piece.bottom === 0) {
          build.box('trim', boxOnWall(
            wall, a, b, 0, SKIRTING.height, SKIRTING.depth, side * (HALF + SKIRTING.depth / 2),
          ), NO_BOTTOM);
        }
      }
    }
  }
  for (const opening of wall.openings) addFrame(build, wall, opening);
}

/** The wooden lining and surround of a door or window. */
function addFrame(build: SurfaceBuilder, wall: Wall, o: Opening): void {
  const left = o.at - o.width / 2;
  const right = o.at + o.width / 2;
  const lining = 0.02;
  const outside = wall.at === 0 ? [1] : wall.at === 14 || (wall.runs === 'x' && wall.at === 12) ? [-1] : [1, -1];
  build.box('trim', boxOnWall(wall, left, left + lining, o.sill, o.head, WALL_THICKNESS));
  build.box('trim', boxOnWall(wall, right - lining, right, o.sill, o.head, WALL_THICKNESS));
  build.box('trim', boxOnWall(wall, left, right, o.head - lining, o.head, WALL_THICKNESS));
  if (o.kind === 'door') {
    build.box('trim', boxOnWall(wall, left, right, -0.01, 0.006), ['top']);
  }
  for (const side of outside) {
    const surround = (a: number, b: number, bottom: number, top: number, depth = FRAME.depth): void =>
      build.box('trim', boxOnWall(wall, a, b, bottom, top, depth, side * (HALF + depth / 2)));
    surround(left - FRAME.width, left, Math.max(0, o.sill - 0.02), o.head + FRAME.width);
    surround(right, right + FRAME.width, Math.max(0, o.sill - 0.02), o.head + FRAME.width);
    surround(left, right, o.head, o.head + FRAME.width);
    if (o.kind === 'window') surround(left - 0.12, right + 0.12, o.sill - 0.04, o.sill, 0.12);
  }
  if (o.kind === 'window') {
    const bar = 0.045;
    const middle = (o.sill + o.head) / 2;
    build.box('trim', boxOnWall(wall, left, right, o.sill, o.sill + bar, bar));
    build.box('trim', boxOnWall(wall, left, right, middle - bar / 2, middle + bar / 2, bar));
    build.box('trim', boxOnWall(wall, o.at - bar / 2, o.at + bar / 2, o.sill, o.head, bar));
    if (o.sill < 1) addCurtains(build, wall, o, outside[0] as WallSide);
  }
}

function addCurtains(build: SurfaceBuilder, wall: Wall, o: Opening, side: WallSide): void {
  const y = floorY(wall.floor);
  const top = y + o.head + 0.16;
  const drop = o.head + 0.1;
  const width = 0.42;
  for (const end of [-1, 1] as const) {
    const start = o.at + end * (o.width / 2 + 0.2) - (end === 1 ? width : 0);
    build.patch('velvet', (u, v) => {
      const fold = Math.sin(u * Math.PI * 7) * 0.035 * (1.2 - v * 0.5);
      const along = start + u * width;
      const out = wall.at + side * (HALF + 0.13 + fold);
      const height = top - (1 - v) * drop;
      return wall.runs === 'x' ? vec(along, height, out) : vec(out, height, along);
    }, 21, 5, width * 1.6, drop, true);
  }
  const pole = boxOnWall(wall, o.at - o.width / 2 - 0.3, o.at + o.width / 2 + 0.3,
    o.head + 0.16, o.head + 0.19, 0.03, side * (HALF + 0.13));
  build.box('trim', pole);
}

const inside = (r: Room): Rect =>
  ({ x0: r.x0 + HALF, z0: r.z0 + HALF, x1: r.x1 - HALF, z1: r.z1 - HALF });

function aroundStairwell(r: Rect): Rect[] {
  return [
    { ...r, x1: STAIRS.x0 },
    { ...r, x0: STAIRS.x0, z1: STAIRS.z0 },
    { ...r, x0: STAIRS.x0, z0: STAIRS.z1 },
  ];
}

function addFloorAndCeiling(build: SurfaceBuilder, room: Room): void {
  const y = floorY(room.floor);
  const whole = inside(room);
  for (const r of room.id === 'landing' ? aroundStairwell(whole) : [whole]) {
    build.rect(ROOM_FINISH[room.id].floor, vec(r.x0, y, r.z0), vec(r.x1 - r.x0, 0, 0), vec(0, 0, r.z1 - r.z0));
  }
  for (const r of room.id === 'hall' ? aroundStairwell(whole) : [whole]) {
    build.rect('ceiling', vec(r.x0, y + CEILING_HEIGHT, r.z1), vec(r.x1 - r.x0, 0, 0), vec(0, 0, r.z0 - r.z1));
  }
}

function addStairs(build: SurfaceBuilder): void {
  const { x0, x1, z0, z1, steps } = STAIRS;
  const rise = STOREY_HEIGHT / steps;
  const run = (z1 - z0) / steps;
  for (let i = 0; i < steps; i++) {
    const nosing = 0.025;
    build.rect('boards', vec(x0, i * rise, z0 + i * run), vec(x1 - x0, 0, 0), vec(0, rise, 0));
    build.box('trim', {
      x0, x1, y0: (i + 1) * rise - 0.03, y1: (i + 1) * rise,
      z0: z0 + i * run - nosing, z1: z0 + (i + 1) * run,
    }, ['top', 'front', 'bottom']);
  }
  build.box('darkWood', STAIR_PANEL);
  build.box('darkWood', CUPBOARD_BACK, ['back']);
  // The sloping underside you see from inside the cupboard.
  const low = stairHeight(STAIR_CUPBOARD_Z0) - 0.1;
  const high = STOREY_HEIGHT - 0.1;
  build.rect('trim', vec(x0, high, z1), vec(x1 - x0, 0, 0), vec(0, low - high, STAIR_CUPBOARD_Z0 - z1));

  // Edges of the hole in the upstairs floor.
  const thickness = STOREY_HEIGHT - CEILING_HEIGHT;
  const up = vec(0, thickness, 0);
  build.rect('trim', vec(x1, CEILING_HEIGHT, z0), vec(x0 - x1, 0, 0), up);
  build.rect('trim', vec(x0, CEILING_HEIGHT, z1), vec(x1 - x0, 0, 0), up);
  build.rect('trim', vec(x1, CEILING_HEIGHT, z1), vec(0, 0, z0 - z1), up);

  for (const rail of LANDING_RAILS) addRailing(build, rail);
}

function addRailing(build: SurfaceBuilder, rail: Box): void {
  const spindle = 0.035;
  const alongZ = rail.z1 - rail.z0 > rail.x1 - rail.x0;
  const from = alongZ ? rail.z0 : rail.x0;
  const to = alongZ ? rail.z1 : rail.x1;
  build.box('trim', { ...rail, y0: rail.y1 - 0.06 });
  const count = Math.round((to - from) / 0.14);
  for (let i = 0; i <= count; i++) {
    const thick = i === 0 || i === count ? 0.08 : spindle;
    const centre = from + ((to - from) * i) / count;
    const middle = alongZ ? (rail.x0 + rail.x1) / 2 : (rail.z0 + rail.z1) / 2;
    const [x, z] = alongZ ? [middle, centre] : [centre, middle];
    build.box('trim', {
      x0: x - thick / 2, x1: x + thick / 2, z0: z - thick / 2, z1: z + thick / 2,
      y0: rail.y0, y1: rail.y1 - 0.06,
    }, ['left', 'right', 'front', 'back']);
  }
}

/** The way in, now very firmly shut. */
function addFrontDoor(build: SurfaceBuilder): void {
  const x0 = 5.75;
  const x1 = 6.65;
  build.box('trim', { x0: x0 - 0.1, x1: x1 + 0.1, y0: 0, y1: 2.15, z0: HALF, z1: HALF + 0.04 });
  build.box('darkWood', { x0, x1, y0: 0, y1: 2.05, z0: HALF, z1: HALF + 0.07 });
  for (const [low, high] of [[0.2, 0.85], [1.05, 1.9]] as const) {
    for (const left of [x0 + 0.1, x0 + 0.5]) {
      build.box('trim', { x0: left, x1: left + 0.3, y0: low, y1: high, z0: HALF, z1: HALF + 0.085 });
    }
  }
  build.box('metal', { x0: x1 - 0.09, x1: x1 - 0.04, y0: 0.93, y1: 0.98, z0: HALF, z1: HALF + 0.14 });
}

export function buildHouse(scene: Scene): Mesh[] {
  const build = new SurfaceBuilder(skylightAt);
  for (const wall of WALLS) addWall(build, wall);
  for (const room of ROOMS) addFloorAndCeiling(build, room);
  addStairs(build);
  addFrontDoor(build);
  return build.build(scene, 'house');
}
