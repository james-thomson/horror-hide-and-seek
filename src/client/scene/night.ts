import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { boxOnWall, floorY, HOUSE, STRUCTURE_OCCLUDERS, WALLS, type Opening, type Wall } from '../../shared/house';

/** The moon hangs over the front-left of the house, so it shines into those rooms only. */
const MOON_DIRECTION = new Vector3(0.52, -0.6, 0.72).normalize();
const MOONLIGHT = new Color3(0.62, 0.74, 1);
const SHADOW_MAP_SIZE = 2048;

export interface Night {
  /** Follows the player: the little you can make out right in front of you. */
  readonly eyes: PointLight;
  /** Draws the moon shadows once. Nothing they fall from ever moves. */
  castShadows(from: readonly AbstractMesh[], onto: readonly AbstractMesh[]): Promise<void>;
}

export function createNight(scene: Scene): Night {
  const glow = new HemisphericLight('glow', Vector3.Up(), scene);
  glow.diffuse = new Color3(0.3, 0.37, 0.52);
  glow.groundColor = new Color3(0.17, 0.2, 0.3);
  glow.specular = Color3.Black();
  glow.intensity = 1.05;

  const moon = new DirectionalLight('moon', MOON_DIRECTION, scene);
  moon.diffuse = MOONLIGHT;
  moon.specular = MOONLIGHT;
  moon.intensity = 2.6;
  const centre = new Vector3((HOUSE.x0 + HOUSE.x1) / 2, 2.7, (HOUSE.z0 + HOUSE.z1) / 2);
  moon.position = centre.subtract(MOON_DIRECTION.scale(20));

  const eyes = new PointLight('eyes', Vector3.Zero(), scene);
  eyes.diffuse = new Color3(0.5, 0.52, 0.56);
  eyes.specular = new Color3(0.12, 0.12, 0.14);
  eyes.range = 3.6;
  eyes.intensity = 1.6;

  const castShadows = async (from: readonly AbstractMesh[], onto: readonly AbstractMesh[]): Promise<void> => {
    // Walls are single sheets seen from inside, so solid boxes stand in for them here.
    const standIns = STRUCTURE_OCCLUDERS.map((b) => {
      const box = CreateBox('stand-in', { width: b.x1 - b.x0, height: b.y1 - b.y0, depth: b.z1 - b.z0 }, scene);
      box.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      return box;
    });
    const shell = Mesh.MergeMeshes(standIns, true, true)!;
    const generator = new ShadowGenerator(SHADOW_MAP_SIZE, moon);
    generator.usePercentageCloserFiltering = true;
    generator.filteringQuality = ShadowGenerator.QUALITY_LOW;
    generator.bias = 0.002;
    generator.normalBias = 0.015;
    const map = generator.getShadowMap()!;
    map.renderList = [shell, ...from];
    for (const mesh of onto) mesh.receiveShadows = true;
    await generator.forceCompilationAsync();
    map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    await new Promise<void>((done) => {
      map.onAfterUnbindObservable.addOnce(() => {
        // Tidy up after this frame, not in the middle of drawing it.
        scene.onAfterRenderObservable.addOnce(() => {
          // Keep the light's framing, which would otherwise shrink to fit an empty list.
          moon.autoUpdateExtends = false;
          map.renderList = [];
          shell.dispose();
          done();
        });
      });
    });
  };
  return { eyes, castShadows };
}

/** A scrap of sky with bare branches, painted at load time. */
function paintSky(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture('sky', { width: 512, height: 512 }, scene);
  const g = texture.getContext() as CanvasRenderingContext2D;
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#2b3a58');
  sky.addColorStop(0.6, '#54678a');
  sky.addColorStop(1, '#1a2233');
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 512);

  let seed = 11;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  g.strokeStyle = '#080b12';
  g.lineCap = 'round';
  const branch = (x: number, y: number, angle: number, length: number, width: number): void => {
    if (width < 0.7) return;
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(endX, endY);
    g.stroke();
    const forks = random() > 0.4 ? 3 : 2;
    for (let i = 0; i < forks; i++) {
      branch(endX, endY, angle + (random() - 0.5) * 1.5, length * (0.62 + random() * 0.25), width * 0.62);
    }
  };
  branch(130, 530, -1.45, 130, 20);
  branch(420, 540, -1.75, 105, 15);
  texture.update();
  return texture;
}

export function hangWindows(scene: Scene): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const add = (wall: Wall, o: Opening, i: number): void => {
    const b = boxOnWall(wall, o.at - o.width / 2, o.at + o.width / 2, o.sill, o.head, 0.02);
    const [ax, az, bx, bz] = wall.runs === 'x' ? [b.x0, wall.at, b.x1, wall.at] : [wall.at, b.z0, wall.at, b.z1];
    const first = positions.length / 3;
    positions.push(ax, b.y0, az, bx, b.y0, bz, bx, b.y1, bz, ax, b.y1, az);
    const left = (i * 0.37) % 1;
    const bottom = floorY(wall.floor) > 0 ? 0.35 : 0.1;
    const across = o.width / 2.6;
    const up = (o.head - o.sill) / 2.6;
    uvs.push(left, bottom, left + across, bottom, left + across, bottom + up, left, bottom + up);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  let count = 0;
  for (const wall of WALLS) {
    for (const o of wall.openings) if (o.kind === 'window') add(wall, o, count++);
  }
  const mesh = new Mesh('windows', scene);
  const data = new VertexData();
  Object.assign(data, { positions, uvs, indices });
  data.applyToMesh(mesh);
  const material = new StandardMaterial('night-sky', scene);
  material.disableLighting = true;
  material.backFaceCulling = false;
  material.emissiveTexture = paintSky(scene);
  // Dim enough that the windows don't light up the whole screen.
  material.emissiveTexture.level = 0.6;
  mesh.material = material;
  mesh.freezeWorldMatrix();
  mesh.isPickable = false;
  return mesh;
}
