import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import type { RoomId } from '../../shared/house';
import { catchTorchlight } from './torchlight';

interface Finish {
  /** File name in public/textures, without the -diffuse/-normal ending. */
  readonly texture?: string;
  readonly tint: readonly [number, number, number];
  /** How many metres one repeat of the texture covers. */
  readonly repeat: number;
  readonly shine?: number;
  readonly bumpy?: boolean;
}

/** Every built surface uses one of these, and each one costs a single draw call. */
export const FINISHES = {
  boards: { texture: 'floor-walnut', tint: [1, 0.95, 0.9], repeat: 1.8, shine: 0.16, bumpy: true },
  parquet: { texture: 'floor-oak-herringbone', tint: [0.6, 0.52, 0.46], repeat: 1.6, shine: 0.2 },
  tiles: { texture: 'floor-tile', tint: [0.6, 0.62, 0.62], repeat: 1.5, shine: 0.3, bumpy: true },
  concrete: { texture: 'floor-concrete', tint: [0.8, 0.8, 0.8], repeat: 2.5 },
  carpet: { texture: 'floor-carpet-wool', tint: [0.62, 0.55, 0.55], repeat: 0.8 },

  wallGreen: { texture: 'wall-plaster-white', tint: [0.52, 0.6, 0.5], repeat: 2.6, bumpy: true },
  wallRed: { texture: 'wall-plaster-white', tint: [0.72, 0.42, 0.38], repeat: 2.6, bumpy: true },
  wallOchre: { texture: 'wall-plaster-clay', tint: [1.3, 1.2, 1.1], repeat: 2.6, bumpy: true },
  wallPale: { texture: 'wall-plaster-white', tint: [0.85, 0.87, 0.85], repeat: 2.6, bumpy: true },
  wallBlue: { texture: 'wall-plaster-white', tint: [0.5, 0.58, 0.72], repeat: 2.6, bumpy: true },
  ceiling: { texture: 'wall-plaster-white', tint: [0.6, 0.6, 0.58], repeat: 3 },

  trim: { texture: 'timber-grey-oak', tint: [0.24, 0.18, 0.15], repeat: 1.2, shine: 0.15 },
  darkWood: { texture: 'wall-walnut', tint: [0.42, 0.34, 0.3], repeat: 1.2, shine: 0.15 },
  paleWood: { texture: 'timber-grey-oak', tint: [0.62, 0.56, 0.5], repeat: 1.2 },
  sheet: { texture: 'fabric-linen', tint: [1.1, 0.88, 0.7], repeat: 1.2 },
  velvet: { texture: 'fabric-velvet', tint: [0.24, 0.3, 0.2], repeat: 1.5 },
  blanket: { texture: 'fabric-linen', tint: [0.42, 0.25, 0.16], repeat: 0.9 },
  enamel: { tint: [0.74, 0.75, 0.74], repeat: 1, shine: 0.5 },
  stone: { texture: 'floor-concrete', tint: [1, 0.98, 0.95], repeat: 1.4 },
  soot: { tint: [0.03, 0.03, 0.03], repeat: 1 },
  metal: { tint: [0.35, 0.36, 0.37], repeat: 1, shine: 0.6 },
  card: { texture: 'wall-plaster-clay', tint: [1.3, 1.25, 1.2], repeat: 1.5 },
  booksRed: { tint: [0.2, 0.07, 0.06], repeat: 1 },
  booksGreen: { tint: [0.08, 0.14, 0.1], repeat: 1 },
  booksTan: { tint: [0.26, 0.2, 0.12], repeat: 1 },
} as const satisfies Record<string, Finish>;

export type FinishId = keyof typeof FINISHES;

export const ROOM_FINISH: Record<RoomId, { floor: FinishId; wall: FinishId }> = {
  hall: { floor: 'boards', wall: 'wallGreen' },
  living: { floor: 'boards', wall: 'wallRed' },
  study: { floor: 'boards', wall: 'wallOchre' },
  dining: { floor: 'parquet', wall: 'wallGreen' },
  kitchen: { floor: 'tiles', wall: 'wallPale' },
  utility: { floor: 'concrete', wall: 'wallPale' },
  landing: { floor: 'boards', wall: 'wallGreen' },
  master: { floor: 'carpet', wall: 'wallRed' },
  spare: { floor: 'boards', wall: 'wallOchre' },
  nursery: { floor: 'carpet', wall: 'wallBlue' },
  bathroom: { floor: 'tiles', wall: 'wallPale' },
  store: { floor: 'boards', wall: 'wallPale' },
};

/** Moonlight, the dim glow of the night, and the light around your own eyes. */
export const LIGHT_COUNT = 3;

export function createFinish(id: FinishId, scene: Scene): StandardMaterial {
  const finish: Finish = FINISHES[id];
  const material = new StandardMaterial(id, scene);
  material.maxSimultaneousLights = LIGHT_COUNT;
  material.diffuseColor = new Color3(...finish.tint);
  const shine = finish.shine ?? 0.03;
  material.specularColor = new Color3(shine, shine, shine);
  material.specularPower = 24;
  catchTorchlight(material, 'vertices');
  if (finish.texture) {
    material.diffuseTexture = new Texture(`textures/${finish.texture}-diffuse.webp`, scene);
    if (finish.bumpy) {
      material.bumpTexture = new Texture(`textures/${finish.texture}-normal.webp`, scene);
    }
  }
  return material;
}
