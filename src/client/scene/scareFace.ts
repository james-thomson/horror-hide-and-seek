import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import { clamp } from '../../shared/geometry';
import { paint, type Colour } from './walker';

const SKIN: Colour = [0.55, 0.5, 0.44];
const TOOTH: Colour = [0.5, 0.45, 0.32];
const PUPIL: Colour = [0.95, 0.9, 0.75];
/** Lit from below and to one side, as if by a dropped torch. */
const LIGHT = { x: -0.45, y: -0.55, z: -0.7 };

/** Half its width, height and depth, in metres. The face looks along -z, at you. */
const SIZE = { x: 0.115, y: 0.19, z: 0.13 };
const EYE = { x: 0.045, y: 0.045, wide: 0.026, tall: 0.03 };
const MOUTH = { y: -0.085, wide: 0.036, tall: 0.062 };

const ARRIVES_AFTER = 0.13;
const FAR = 1.1;
const NEAR = 0.36;
/** Drawn over everything else, so walls and furniture never hide it. */
const IN_FRONT_OF_EVERYTHING = 1;

/** 1 in the middle of an oval, falling smoothly to 0 outside it. */
const oval = (x: number, y: number, wide: number, tall: number): number => Math.exp(-(((x / wide) ** 2 + (y / tall) ** 2) ** 1.5));

function shapeHead(scene: Scene): Mesh {
  const head = CreateSphere('scare-part', { diameter: 2, segments: 40 }, scene);
  const at = head.getVerticesData(VertexBuffer.PositionKind)!;
  const colours: number[] = [];
  const hollows: number[] = [];
  for (let i = 0; i < at.length; i += 3) {
    let x = at[i]! * SIZE.x;
    const y = at[i + 1]! * SIZE.y;
    let z = at[i + 2]! * SIZE.z;
    // Narrow at the jaw and pinched at the temples.
    x *= 1 - 0.38 * clamp(-y / SIZE.y, 0, 1) ** 1.5 - 0.1 * oval(0, y - 0.05, 1, 0.03);
    let hollow = 0;
    if (z < 0) {
      const eye = oval(Math.abs(x) - EYE.x, y - EYE.y, EYE.wide, EYE.tall);
      const mouth = oval(x, y - MOUTH.y, MOUTH.wide, MOUTH.tall);
      const nose = oval(Math.abs(x) - 0.009, y + 0.005, 0.006, 0.012);
      const cheek = oval(Math.abs(x) - 0.06, y + 0.035, 0.022, 0.035);
      const brow = oval(Math.abs(x) - 0.04, y - 0.088, 0.035, 0.012);
      z += 0.05 * eye + 0.06 * mouth + 0.012 * nose + 0.02 * cheek - 0.01 * brow;
      hollow = clamp(1.25 * eye + 1.4 * mouth + 0.8 * nose + 0.25 * cheek, 0, 1);
    }
    at[i] = x;
    at[i + 1] = y;
    at[i + 2] = z;
    hollows.push(hollow);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(at, head.getIndices(), normals);
  hollows.forEach((hollow, i) => {
    const [x, y, z] = [normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!];
    const lit = Math.max(0, x * LIGHT.x + y * LIGHT.y + z * LIGHT.z);
    // Blotches and creases.
    const blotch = 1 + 0.12 * Math.sin(at[i * 3]! * 170 + Math.sin(at[i * 3 + 1]! * 90) * 2) * Math.sin(at[i * 3 + 1]! * 130);
    const light = (0.1 + 0.9 * lit) * blotch * (1 - hollow) ** 1.6;
    colours.push(...SKIN.map((c) => c * light), 1);
  });
  head.setVerticesData(VertexBuffer.PositionKind, at);
  head.setVerticesData(VertexBuffer.ColorKind, colours);
  return head;
}

function growTeeth(scene: Scene): Mesh[] {
  return [1, -1].flatMap((row) => Array.from({ length: 9 }, (_, i) => {
    const across = (i - 4) / 4;
    const length = 0.017 + 0.009 * Math.abs(Math.sin(i * 2.7 + row));
    const tooth = CreateCylinder('scare-part', { height: length, diameterTop: row > 0 ? 0.007 : 0, diameterBottom: row > 0 ? 0 : 0.007, tessellation: 5 }, scene);
    const edge = MOUTH.tall * 0.92 * Math.sqrt(1 - (across * 0.85) ** 2);
    tooth.position.set(across * MOUTH.wide * 0.85, MOUTH.y + row * (edge - length / 2), -0.098 + 0.014 * across ** 2 + (row > 0 ? 0 : 0.022));
    tooth.rotation.z = across * 0.25 * row;
    return paint(tooth, TOOTH);
  }));
}

/** The last thing you see. */
export class ScareFace {
  private readonly face: Mesh;

  constructor(scene: Scene, you: Node) {
    const eyes = [-1, 1].map((side) => {
      const eye = CreateSphere('scare-part', { diameter: 0.009, segments: 8 }, scene);
      eye.position.set(side * EYE.x * 0.95, EYE.y - 0.002, -0.088);
      return paint(eye, PUPIL);
    });
    this.face = Mesh.MergeMeshes([shapeHead(scene), ...growTeeth(scene), ...eyes], true)!;
    this.face.name = 'scare-face';
    // Its light and shade are painted on, so it looks the same wherever you're caught.
    const material = new StandardMaterial('scare-face', scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.White();
    this.face.material = material;
    this.face.parent = you;
    this.face.renderingGroupId = IN_FRONT_OF_EVERYTHING;
    this.face.isPickable = false;
    this.face.applyFog = false;
    this.face.setEnabled(false);
  }

  async prepare(): Promise<void> {
    await this.face.material!.forceCompilationAsync(this.face);
  }

  /** `since` is in seconds since it caught you. */
  lunge(since: number): void {
    const arrived = clamp(since / ARRIVES_AFTER, 0, 1) ** 2;
    // Once it's there it leans in, trembling.
    const near = NEAR - 0.05 * clamp(since - ARRIVES_AFTER, 0, 1.5);
    const tremble = 0.007 * arrived;
    this.face.position.set(
      Math.sin(since * 71) * tremble, 0.015 + Math.sin(since * 93) * tremble - 0.25 * (1 - arrived), FAR + (near - FAR) * arrived);
    this.face.rotation.z = 0.16 + Math.sin(since * 47) * 0.03;
    this.face.rotation.x = 0.35 * (1 - arrived);
    // Its jaw drops further than it should.
    this.face.scaling.set(1, 0.85 + 0.3 * clamp(since / 0.3, 0, 1), 1);
    this.face.setEnabled(true);
  }

  hide(): void {
    this.face.setEnabled(false);
  }
}
