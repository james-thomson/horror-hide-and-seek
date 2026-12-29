import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { PLAYER_HEIGHT, PLAYER_RADIUS } from '../../shared/movement';
import type { Pose } from '../otherPlayer';
import { skylightAround } from '../../shared/light';
import { LIGHT_COUNT } from './materials';
import { catchTorchlight } from './torchlight';

export type Colour = readonly [number, number, number];

const FULL_SWING_SPEED = 3;
/** The room's light is looked up this often, then blended, because it's slow to work out. */
const LIGHT_EVERY = 0.2;
/** Stairs move feet in jumps, so the body follows more gently. */
const CLIMB_FOLLOW = 14;

export const ease = (rate: number, seconds: number): number => 1 - Math.exp(-rate * seconds);

export function paint(mesh: Mesh, [r, g, b]: Colour): Mesh {
  const colours = new Array<Color4>(mesh.getTotalVertices()).fill(new Color4(r, g, b, 1));
  mesh.setVerticesData(VertexBuffer.ColorKind, colours.flatMap((c) => c.asArray()));
  return mesh;
}

export function place(mesh: Mesh, x: number, y: number, z: number): Mesh {
  mesh.position.set(x, y, z);
  return mesh;
}

/** Something on two legs that walks about the house, lit by whichever room it's in. */
export abstract class Walker {
  protected readonly root: TransformNode;
  /** How tall it is now, for working out its light. */
  protected height = PLAYER_HEIGHT;
  private readonly material: StandardMaterial;
  private stride = 0;
  private swing = 0;
  private light = 0;
  private lightWanted = 0;
  private sinceLight = 0;

  /**
   * `strideRate` is how far the legs swing, in radians, for each metre travelled.
   * `torchShine` is how much of a torch's light it gives back.
   */
  constructor(protected readonly scene: Scene, name: string, private readonly strideRate: number, torchShine = 1) {
    this.root = new TransformNode(name, scene);
    this.material = new StandardMaterial(name, scene);
    this.material.maxSimultaneousLights = LIGHT_COUNT;
    this.material.specularColor = new Color3(0.03, 0.03, 0.03);
    catchTorchlight(this.material, 'material', torchShine);
    this.root.setEnabled(false);
  }

  /** `angle` swings to and fro between -1 and 1, further the faster it goes. */
  protected abstract moveLimbs(angle: number, seconds: number): void;

  /** Get the graphics ready now, so nobody's arrival makes the game stutter. */
  async prepare(): Promise<void> {
    await Promise.all(this.root.getChildMeshes().map((mesh) => mesh.material?.forceCompilationAsync(mesh)));
  }

  show(pose: Readonly<Pose>, seconds: number): void {
    const { position } = this.root;
    const arriving = !this.root.isEnabled();
    const moved = arriving ? 0 : Math.hypot(pose.x - position.x, pose.z - position.z);
    const climbed = pose.y - position.y;
    position.set(pose.x, arriving ? pose.y : position.y + climbed * ease(CLIMB_FOLLOW, seconds), pose.z);
    this.root.rotation.y = pose.yaw;

    const speed = seconds > 0 ? moved / seconds : 0;
    this.stride += moved;
    this.swing += (Math.min(1, speed / FULL_SWING_SPEED) - this.swing) * ease(10, seconds);
    this.moveLimbs(Math.sin(this.stride * this.strideRate) * this.swing, seconds);

    this.takeOnRoomLight(pose, arriving, seconds);
    this.root.setEnabled(true);
  }

  hide(): void {
    this.root.setEnabled(false);
  }

  /** As dark as the furniture would be if it stood here. */
  private takeOnRoomLight(pose: Readonly<Pose>, atOnce: boolean, seconds: number): void {
    this.sinceLight += seconds;
    if (atOnce || this.sinceLight > LIGHT_EVERY) {
      this.sinceLight = 0;
      this.lightWanted = skylightAround({
        x0: pose.x - PLAYER_RADIUS, x1: pose.x + PLAYER_RADIUS,
        y0: pose.y + 0.4, y1: pose.y + this.height,
        z0: pose.z - PLAYER_RADIUS, z1: pose.z + PLAYER_RADIUS,
      });
    }
    this.light = atOnce ? this.lightWanted : this.light + (this.lightWanted - this.light) * ease(6, seconds);
    this.material.diffuseColor.setAll(this.light);
  }

  protected ball(colour: Colour, w: number, h: number, d: number): Mesh {
    return paint(CreateSphere('part', { diameterX: w, diameterY: h, diameterZ: d, segments: 8 }, this.scene), colour);
  }

  /** Joined parts share a draw call, and hang from the figure's root. */
  protected join(parts: Mesh[]): Mesh {
    const mesh = Mesh.MergeMeshes(parts, true)!;
    mesh.name = `${this.root.name}-part`;
    mesh.material = this.material;
    mesh.parent = this.root;
    mesh.isPickable = false;
    // Without this the moon would shine on them through walls.
    mesh.receiveShadows = true;
    return mesh;
  }
}
