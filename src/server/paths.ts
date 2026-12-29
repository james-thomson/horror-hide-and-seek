import { CreateNavigationPluginAsync } from '@babylonjs/addons/navigation/factory/factory.single-thread.js';
import type { RecastNavigationJSPluginV2 } from '@babylonjs/addons/navigation/plugin/RecastNavigationJSPlugin.js';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Logger } from '@babylonjs/core/Misc/logger.js';
import { Scene } from '@babylonjs/core/scene.js';
import * as recastCore from '@recast-navigation/core';
import * as recastGenerators from '@recast-navigation/generators';
import { boundsOf, SOLID_FURNITURE } from '../shared/furniture';
import type { Box, Vec3 } from '../shared/geometry';
import {
  CEILING_HEIGHT, floorY, HOUSE, STAIRS, STOREY_HEIGHT, STRUCTURE_BLOCKERS, STRUCTURE_OCCLUDERS, UPPER_SLABS,
} from '../shared/house';
import { PLAYER_HEIGHT } from '../shared/movement';

/** The grid the house is measured on, in metres. Everything below is in cells. */
const CELL = 0.05;
const cells = (metres: number): number => Math.round(metres / CELL);
/** As slim as a player, so anywhere you can go, it can follow. */
const MONSTER_RADIUS = 0.25;

const GROUND: Box = { ...HOUSE, y0: -0.1, y1: 0 };

const STAIR_TREADS: readonly Box[] = Array.from({ length: STAIRS.steps }, (_, i) => {
  const depth = (STAIRS.z1 - STAIRS.z0) / STAIRS.steps;
  const top = ((i + 1) / STAIRS.steps) * STOREY_HEIGHT;
  return {
    x0: STAIRS.x0, x1: STAIRS.x1, y0: top - 0.1, y1: top,
    z0: STAIRS.z0 + i * depth, z1: STAIRS.z0 + (i + 1) * depth,
  };
});

/** Stretched to the ceiling, so it can't plan a route across the tabletops. */
const TALL_FURNITURE: readonly Box[] = SOLID_FURNITURE.map((item) =>
  ({ ...boundsOf(item), y1: floorY(item.floor) + CEILING_HEIGHT }));

const SOLIDS: readonly Box[] =
  [GROUND, ...UPPER_SLABS, ...STAIR_TREADS, ...STRUCTURE_BLOCKERS, ...STRUCTURE_OCCLUDERS, ...TALL_FURNITURE];

/** How far from a spot to look for the nearest floor. Less than a storey, so it stays on the same one. */
const NEARBY = { x: 1.5, y: 1.2, z: 1.5 };

/** Finds the monster's way around the house. */
export class Paths {
  private constructor(private readonly navigation: RecastNavigationJSPluginV2) {}

  static async load(): Promise<Paths> {
    await recastCore.init();
    // Without an instance, Babylon would download one, and only a browser can do that.
    const navigation = await CreateNavigationPluginAsync({ instance: { ...recastCore, ...recastGenerators } });
    Logger.LogLevels = Logger.WarningLogLevel | Logger.ErrorLogLevel;
    const engine = new NullEngine();
    const scene = new Scene(engine);
    navigation.createNavMesh(SOLIDS.map((box) => boxMesh(box, scene)), {
      cs: CELL,
      ch: CELL,
      walkableSlopeAngle: 45,
      walkableHeight: cells(PLAYER_HEIGHT),
      walkableClimb: cells(0.25),
      walkableRadius: cells(MONSTER_RADIUS),
      maxEdgeLen: cells(2),
      maxSimplificationError: 1,
      minRegionArea: 8,
      mergeRegionArea: 20,
      maxVertsPerPoly: 6,
      // Otherwise Babylon allows for moving obstacles, which only has room for one storey.
      maxObstacles: 0,
      detailSampleDist: 6,
      detailSampleMaxError: 1,
    });
    engine.dispose();
    return new Paths(navigation);
  }

  /** The corners to walk to in turn, not counting where it starts. As close as it can get if there's no way there. */
  find(from: Readonly<Vec3>, to: Readonly<Vec3>): Vec3[] {
    return this.navigation.computePath(from, to, { halfExtents: NEARBY }).slice(1).map(({ x, y, z }) => ({ x, y, z }));
  }

  /** The closest place it can stand. */
  nearest(to: Readonly<Vec3>): Vec3 {
    const { x, y, z } = this.navigation.getClosestPoint(to, { halfExtents: NEARBY });
    return { x, y, z };
  }
}

function boxMesh(box: Box, scene: Scene): Mesh {
  const mesh = CreateBox('solid', { width: box.x1 - box.x0, height: box.y1 - box.y0, depth: box.z1 - box.z0 }, scene);
  mesh.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2);
  mesh.computeWorldMatrix(true);
  return mesh;
}
