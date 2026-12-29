import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { FURNITURE_BLOCKERS } from '../../shared/furniture';
import { isOpen, type Vec3 } from '../../shared/geometry';
import { STRUCTURE_OCCLUDERS } from '../../shared/house';

const LONGEST = 9;
/** How wide the shaft of light spreads, for each metre it travels. */
const SPREAD = 0.4;
/** Halving the distance this many times is accurate to a few centimetres. */
const NARROWING = 8;
const SHAFT = 0.05;

const SOLID = [...STRUCTURE_OCCLUDERS, ...FURNITURE_BLOCKERS];

/** How far you can go this way before you hit something. */
export function distanceToWall(from: Readonly<Vec3>, along: Readonly<Vec3>): number {
  const after = (distance: number): Vec3 =>
    ({ x: from.x + along.x * distance, y: from.y + along.y * distance, z: from.z + along.z * distance });
  let near = 0;
  let far = LONGEST;
  if (isOpen(from, after(far), SOLID)) return far;
  for (let i = 0; i < NARROWING; i++) {
    const middle = (near + far) / 2;
    if (isOpen(from, after(middle), SOLID)) near = middle;
    else far = middle;
  }
  return near;
}

/** What you see of somebody else's torch in the dark: the bulb, and a faint shaft of light. */
export class OthersTorch {
  private readonly bulb: Mesh;
  private readonly shaft: Mesh;
  private readonly glow: StandardMaterial;

  constructor(scene: Scene, slot: number) {
    this.glow = new StandardMaterial(`torch-${slot}`, scene);
    this.glow.disableLighting = true;
    this.glow.backFaceCulling = false;
    this.glow.alphaMode = Constants.ALPHA_ADD;
    this.glow.alpha = 0.99;

    this.bulb = CreateSphere('torch-bulb', { diameter: 0.055, segments: 8 }, scene);
    // It lies along +z with its narrow end at the bulb.
    this.shaft = CreateCylinder('torch-shaft', { height: 1, diameterTop: 0.01, diameterBottom: SPREAD, tessellation: 20, cap: 0 }, scene);
    this.shaft.rotation.x = -Math.PI / 2;
    this.shaft.position.z = 0.5;
    this.shaft.bakeCurrentTransformIntoVertices();
    const at = this.shaft.getVerticesData(VertexBuffer.PositionKind)!;
    const fade = Array.from({ length: at.length / 3 }, (_, i) => SHAFT * (1 - at[i * 3 + 2]!));
    this.shaft.setVerticesData(VertexBuffer.ColorKind, fade.flatMap((light) => [light, light, light, 1]));
    for (const mesh of [this.bulb, this.shaft]) {
      mesh.material = this.glow;
      mesh.isPickable = false;
      mesh.setEnabled(false);
    }
  }

  async prepare(): Promise<void> {
    await Promise.all([this.bulb, this.shaft].map((mesh) => this.glow.forceCompilationAsync(mesh)));
  }

  show(from: Readonly<Vec3>, yaw: number, dip: number, length: number, strength: number): void {
    this.bulb.position.set(from.x, from.y, from.z);
    this.shaft.position.copyFrom(this.bulb.position);
    this.shaft.rotation.set(dip, yaw, 0);
    this.shaft.scaling.set(length, length, length);
    this.glow.emissiveColor = new Color3(1, 0.9, 0.72).scaleInPlace(strength);
    this.bulb.setEnabled(true);
    this.shaft.setEnabled(true);
  }

  hide(): void {
    this.bulb.setEnabled(false);
    this.shaft.setEnabled(false);
  }
}
