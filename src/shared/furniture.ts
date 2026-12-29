import type { Box } from './geometry';
import { floorY, type Floor, type RoomId } from './house';

/** Width, height and depth in metres, facing front (towards +z) with no turn. */
interface Size {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  /** Flat or hanging things you walk straight past. */
  readonly passable?: true;
}

const size = (w: number, h: number, d: number): Size => ({ w, h, d });
const passable = (w: number, h: number, d: number): Size => ({ w, h, d, passable: true });

/** Downloaded models, named after their file in public/models. */
export const MODELS = {
  'sofa-three-seat': size(2.73, 1.12, 0.92),
  'sofa-two-seat': size(1.81, 0.71, 0.82),
  'chair-arm-classic': size(0.85, 1.07, 0.77),
  'chair-arm-modern': size(0.82, 1.02, 0.99),
  'chair-dining': size(0.43, 0.97, 0.58),
  'chair-lounge-midcentury': size(1.01, 1.17, 1.19),
  'chair-shell-stacking': size(0.57, 1, 0.67),
  'shelf-display-oak': size(1.08, 1.56, 0.37),
  'shelf-steel-frame': size(0.59, 2.14, 0.5),
  'shelf-steel-modern': size(2.35, 2.31, 0.72),
  'table-coffee-rect': size(0.6, 0.39, 1.2),
  'table-side-low': size(0.55, 0.55, 0.45),
  'table-side-tall': size(0.38, 0.76, 0.38),
  'ottoman-round': size(0.88, 0.62, 0.62),
  'plant-floor-tall': size(0.59, 1.33, 0.63),
  'bench-painted': size(1.16, 0.89, 0.5),
  'decor-vase-brass': passable(0.23, 0.69, 0.23),
  'art-frame-landscape': passable(0.75, 0.5, 0.03),
  'art-frame-portrait': passable(0.59, 0.84, 0.02),
  'light-pendant-modern': passable(0.43, 0.95, 0.43),
  'kenney-toilet': size(0.55, 0.79, 0.84),
  'kenney-bathroomsink': size(0.58, 0.95, 0.49),
  'kenney-kitchenstove': size(0.84, 0.88, 0.88),
  'kenney-bear': passable(0.39, 0.45, 0.25),
  'kenney-lamproundfloor': size(0.27, 1.55, 0.32),
} as const satisfies Record<string, Size>;

/** Pieces built from boxes in client/scene/builtFurniture.ts. */
export const BUILT = {
  doubleBed: size(1.6, 1.2, 2.1),
  singleBed: size(1, 1, 2),
  wardrobe: size(1.4, 2.15, 0.6),
  bookcase: size(1, 2.2, 0.35),
  diningTable: size(1, 0.76, 2),
  sideboard: size(1.9, 0.76, 0.48),
  desk: size(1.6, 0.76, 0.75),
  fireplace: size(1.6, 1.25, 0.4),
  counter: size(1, 0.92, 0.62),
  island: size(1.4, 0.92, 0.75),
  fridge: size(0.7, 1.85, 0.68),
  washer: size(0.6, 0.86, 0.6),
  bath: size(1.75, 0.6, 0.78),
  dresser: size(1.1, 0.95, 0.48),
  clock: size(0.5, 2.1, 0.32),
  screen: size(1.8, 1.8, 0.08),
  chest: size(1, 0.5, 0.5),
  cartons: size(1, 1.35, 0.6),
  sheeted: size(1.3, 1.25, 0.8),
  rug: passable(2, 0.01, 3),
} as const satisfies Record<string, Size>;

export type ModelId = keyof typeof MODELS;
export type BuiltId = keyof typeof BUILT;
export type FurnitureId = ModelId | BuiltId;

export const isModel = (id: FurnitureId): id is ModelId => id in MODELS;
export const sizeOf = (id: FurnitureId): Size => (isModel(id) ? MODELS[id] : BUILT[id]);

/** Quarter turns: 0 faces the back of the house (+z), 1 right (+x), 2 front, 3 left. */
export type Turn = 0 | 1 | 2 | 3;

export interface Placement {
  readonly id: FurnitureId;
  readonly room: RoomId;
  readonly floor: Floor;
  readonly x: number;
  readonly z: number;
  readonly turn: Turn;
  /** Height above the floor, for things on tables, walls and ceilings. */
  readonly up: number;
  /** A small extra twist, in radians, so the house looks lived in. Looks only. */
  readonly askew: number;
}

type Item = readonly [id: FurnitureId, x: number, z: number, turn: Turn, up?: number, askew?: number];

const furnish = (room: RoomId, floor: Floor, items: readonly Item[]): Placement[] =>
  items.map(([id, x, z, turn, up = 0, askew = 0]) => ({ id, room, floor, x, z, turn, up, askew }));

const BACK = 0;
const RIGHT = 1;
const FRONT = 2;
const LEFT = 3;
/** High enough to walk under. The top of the cord disappears into the ceiling. */
const LAMP_UP = 1.93;

export const FURNITURE: readonly Placement[] = [
  ...furnish('hall', 0, [
    ['table-side-tall', 5.32, 1.1, RIGHT],
    ['decor-vase-brass', 5.32, 1.1, RIGHT, 0.76],
    ['bench-painted', 5.37, 2.7, RIGHT],
    ['art-frame-portrait', 5.12, 2.7, RIGHT, 1.35, 0.04],
    ['clock', 7.6, 6.72, FRONT],
    ['light-pendant-modern', 5.95, 3.2, BACK, LAMP_UP],
  ]),
  ...furnish('living', 0, [
    ['rug', 2.1, 3.5, BACK],
    ['fireplace', 0.3, 3.5, RIGHT],
    ['sofa-three-seat', 3.35, 3, LEFT],
    ['table-coffee-rect', 1.85, 3.4, BACK, 0, 0.1],
    ['chair-arm-classic', 1.3, 0.75, BACK, 0, 0.35],
    ['chair-arm-classic', 1.35, 6.2, FRONT, 0, 0.3],
    ['shelf-display-oak', 4.7, 1.1, LEFT],
    ['plant-floor-tall', 0.5, 6.4, BACK],
    ['kenney-lamproundfloor', 4.6, 6.6, BACK],
    ['art-frame-landscape', 0.12, 3.5, RIGHT, 1.65, -0.05],
    ['light-pendant-modern', 2.5, 3.5, BACK, LAMP_UP],
  ]),
  ...furnish('dining', 0, [
    ['rug', 2.4, 9.5, BACK],
    ['diningTable', 2.4, 9.4, BACK],
    ['chair-dining', 1.55, 8.9, RIGHT],
    ['chair-dining', 1.5, 9.9, RIGHT, 0, 0.1],
    ['chair-dining', 3.25, 8.9, LEFT, 0, -0.08],
    ['chair-dining', 3.6, 9.9, LEFT, 0, 0.5],
    ['sideboard', 2.5, 11.62, FRONT],
    ['decor-vase-brass', 2.4, 9.3, BACK, 0.76],
    ['clock', 0.35, 7.35, BACK],
    ['bookcase', 1.7, 7.3, BACK],
    ['art-frame-portrait', 4.88, 8.4, LEFT, 1.3],
    ['light-pendant-modern', 2.4, 9.4, BACK, LAMP_UP],
  ]),
  ...furnish('kitchen', 0, [
    ['counter', 5.62, 11.58, FRONT],
    ['counter', 6.62, 11.58, FRONT],
    ['counter', 7.62, 11.58, FRONT],
    ['kenney-kitchenstove', 8.44, 10.7, LEFT],
    ['counter', 8.58, 9.7, LEFT],
    ['fridge', 7.4, 7.46, BACK],
    ['island', 6.65, 9.5, RIGHT],
    ['light-pendant-modern', 6.65, 9.5, BACK, LAMP_UP],
  ]),
  ...furnish('utility', 0, [
    ['shelf-steel-modern', 11.4, 9.3, BACK],
    ['shelf-steel-frame', 13.6, 9.3, LEFT],
    ['shelf-steel-frame', 13.6, 9.95, LEFT],
    ['washer', 9.45, 11.55, FRONT],
    ['washer', 10.1, 11.55, FRONT],
    ['cartons', 13.3, 11.5, FRONT],
    ['cartons', 10.3, 7.45, BACK],
    ['chest', 11.5, 11.6, FRONT],
  ]),
  ...furnish('study', 0, [
    ['rug', 11, 2.6, RIGHT],
    ['desk', 11.1, 2.6, FRONT],
    ['chair-arm-modern', 11.1, 1.5, BACK, 0, 0.3],
    ['bookcase', 8.3, 2.7, RIGHT],
    ['bookcase', 8.3, 3.7, RIGHT],
    ['bookcase', 8.3, 4.7, RIGHT],
    ['bookcase', 10.4, 4.5, BACK],
    ['bookcase', 11.4, 4.5, BACK],
    ['chair-lounge-midcentury', 10, 6.15, FRONT, 0, 0.3],
    ['table-side-low', 8.95, 6.6, FRONT],
    ['plant-floor-tall', 13.5, 0.55, BACK],
    ['light-pendant-modern', 11, 2.6, BACK, LAMP_UP],
  ]),
  ...furnish('landing', 1, [
    ['table-side-tall', 5.32, 2.4, RIGHT],
    ['decor-vase-brass', 5.32, 2.4, RIGHT, 0.76],
    ['art-frame-portrait', 5.12, 1.5, RIGHT, 1.3, -0.06],
    ['chest', 7.3, 0.4, BACK],
    ['light-pendant-modern', 5.95, 3.6, BACK, LAMP_UP],
  ]),
  ...furnish('master', 1, [
    ['rug', 3, 4.6, BACK],
    ['doubleBed', 3.2, 5.83, FRONT],
    ['table-side-low', 2.05, 6.6, FRONT],
    ['table-side-low', 4.4, 6.6, FRONT],
    ['wardrobe', 4.55, 1.7, LEFT],
    ['wardrobe', 0.45, 5.3, RIGHT],
    ['dresser', 0.4, 1.3, RIGHT],
    ['chair-arm-classic', 2.6, 0.95, BACK, 0, -0.4],
    ['ottoman-round', 3.2, 4.25, BACK],
    ['art-frame-landscape', 3.2, 6.88, FRONT, 1.55, 0.08],
    ['light-pendant-modern', 2.5, 3.2, BACK, LAMP_UP],
  ]),
  ...furnish('nursery', 1, [
    ['rug', 2.3, 9.6, RIGHT],
    ['singleBed', 4.3, 8.2, BACK],
    ['wardrobe', 0.85, 11.55, FRONT],
    ['chest', 3.9, 11.6, FRONT],
    ['dresser', 2.4, 7.4, BACK],
    ['chair-shell-stacking', 1.7, 9.5, RIGHT, 0, 0.15],
    ['kenney-bear', 1.7, 9.5, RIGHT, 0.46, 0.15],
    ['light-pendant-modern', 2.5, 9.5, BACK, LAMP_UP],
  ]),
  ...furnish('bathroom', 1, [
    ['bath', 7, 11.45, FRONT],
    ['kenney-toilet', 8.44, 10.5, LEFT],
    ['kenney-bathroomsink', 5.4, 8.6, RIGHT],
    ['wardrobe', 8.1, 7.45, BACK],
    ['light-pendant-modern', 7, 9.4, BACK, LAMP_UP],
  ]),
  ...furnish('store', 1, [
    ['sheeted', 11, 8.9, BACK],
    ['sheeted', 11.6, 10.3, RIGHT],
    ['shelf-steel-frame', 9.5, 11.6, FRONT],
    ['shelf-steel-frame', 10.15, 11.6, FRONT],
    ['cartons', 13.3, 11.5, FRONT],
    ['cartons', 10, 7.45, BACK],
    ['chair-dining', 13.3, 8.5, LEFT, 0, 0.4],
  ]),
  ...furnish('spare', 1, [
    ['doubleBed', 12.8, 1.4, LEFT],
    ['table-side-low', 13.6, 2.6, LEFT],
    ['wardrobe', 10.4, 6.55, FRONT],
    ['wardrobe', 9, 6.55, FRONT],
    ['dresser', 8.4, 3.6, RIGHT],
    ['screen', 10.6, 3.6, RIGHT],
    ['sofa-two-seat', 13.4, 4.4, LEFT],
    ['light-pendant-modern', 11, 3.5, BACK, LAMP_UP],
  ]),
];

export function boundsOf(item: Placement): Box {
  const { w, h, d } = sizeOf(item.id);
  const sideways = item.turn % 2 === 1;
  const halfX = (sideways ? d : w) / 2;
  const halfZ = (sideways ? w : d) / 2;
  const y = floorY(item.floor) + item.up;
  return {
    x0: item.x - halfX, x1: item.x + halfX,
    y0: y, y1: y + h,
    z0: item.z - halfZ, z1: item.z + halfZ,
  };
}

export const SOLID_FURNITURE: readonly Placement[] = FURNITURE.filter((f) => !sizeOf(f.id).passable);
export const FURNITURE_BLOCKERS: readonly Box[] = SOLID_FURNITURE.map(boundsOf);
