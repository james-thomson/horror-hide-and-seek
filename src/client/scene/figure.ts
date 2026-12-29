import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { PLAYER_HEIGHT, PLAYER_RADIUS } from '../../shared/movement';
import type { Pose } from '../otherPlayer';
import { skylightAround } from './bakedLight';
import { LIGHT_COUNT } from './materials';

type Colour = readonly [number, number, number];

/** Pyjamas, one colour each, so you can tell who's who up close. */
const PYJAMAS: readonly Colour[] = [
  [0.3, 0.12, 0.11],
  [0.13, 0.19, 0.3],
  [0.34, 0.27, 0.13],
  [0.14, 0.25, 0.17],
];
const SKIN: Colour = [0.44, 0.33, 0.28];
const HAIR: Colour = [0.05, 0.035, 0.03];
const EYE_SOCKET: Colour = [0.12, 0.08, 0.07];

/** Half the outline of a body from hem to neck, as [distance out, height]. Spun round to make it. */
const BODY_OUTLINE: readonly (readonly [number, number])[] = [
  [0, 0.7], [0.17, 0.71], [0.185, 0.78], [0.17, 0.95], [0.165, 1.08], [0.185, 1.22],
  [0.195, 1.32], [0.17, 1.39], [0.1, 1.435], [0.065, 1.46], [0, 1.465],
];

const HIP = 0.84;
const SHOULDER = 1.38;
/** How far a figure travels per swing of the legs, matching the sway of your own view. */
const STRIDE = 2.1;
const FULL_SWING_SPEED = 3;
/** The room's light is looked up this often, then blended, because it's slow to work out. */
const LIGHT_EVERY = 0.2;
/** Stairs move feet in jumps, so the body follows more gently. */
const CLIMB_FOLLOW = 14;

const ease = (rate: number, seconds: number): number => 1 - Math.exp(-rate * seconds);

function paint(mesh: Mesh, [r, g, b]: Colour): Mesh {
  const colours = new Array<Color4>(mesh.getTotalVertices()).fill(new Color4(r, g, b, 1));
  mesh.setVerticesData(VertexBuffer.ColorKind, colours.flatMap((c) => c.asArray()));
  return mesh;
}

/** Another player: a person in pyjamas, plain enough for a phone to draw three of. */
export class Figure {
  private readonly root: TransformNode;
  private readonly legs: readonly Mesh[];
  private readonly arms: readonly Mesh[];
  private readonly material: StandardMaterial;
  private stride = 0;
  private swing = 0;
  private light = 0;
  private lightWanted = 0;
  private sinceLight = 0;

  constructor(scene: Scene, slot: number) {
    const clothes = PYJAMAS[slot % PYJAMAS.length]!;
    this.root = new TransformNode(`player-${slot}`, scene);
    this.material = new StandardMaterial(`player-${slot}`, scene);
    this.material.maxSimultaneousLights = LIGHT_COUNT;
    this.material.specularColor = new Color3(0.03, 0.03, 0.03);

    const place = (mesh: Mesh, x: number, y: number, z: number): Mesh => {
      mesh.position.set(x, y, z);
      return mesh;
    };
    const ball = (colour: Colour, w: number, h: number, d: number): Mesh =>
      paint(CreateSphere('part', { diameterX: w, diameterY: h, diameterZ: d, segments: 8 }, scene), colour);

    this.join([
      paint(CreateLathe('part', { shape: BODY_OUTLINE.map(([out, up]) => new Vector3(out, up, 0)), tessellation: 16 }, scene), clothes),
      place(paint(CreateCylinder('part', { height: 0.14, diameter: 0.11, tessellation: 10 }, scene), SKIN), 0, 1.47, 0),
      place(ball(SKIN, 0.17, 0.24, 0.24), 0, PLAYER_HEIGHT - 0.13, 0.01),
      place(ball(HAIR, 0.2, 0.24, 0.27), 0, PLAYER_HEIGHT - 0.1, -0.03),
      place(ball(SKIN, 0.026, 0.05, 0.05), 0, PLAYER_HEIGHT - 0.15, 0.13),
      ...[-0.036, 0.036].map((x) => place(ball(EYE_SOCKET, 0.04, 0.026, 0.03), x, PLAYER_HEIGHT - 0.125, 0.115)),
    ]).scaling.z = 0.75;

    this.legs = [-1, 1].map((side) => {
      const leg = this.join([
        place(paint(CreateCapsule('part', { height: HIP - 0.04, radius: 0.075, tessellation: 10, capSubdivisions: 3 }, scene), clothes), 0, -HIP / 2 + 0.02, 0),
        place(ball(SKIN, 0.1, 0.1, 0.24), 0, -HIP + 0.05, 0.05),
      ]);
      leg.position.set(side * 0.1, HIP, 0);
      return leg;
    });
    this.arms = [-1, 1].map((side) => {
      const arm = this.join([
        place(paint(CreateCapsule('part', { height: 0.6, radius: 0.052, tessellation: 10, capSubdivisions: 3 }, scene), clothes), 0, -0.27, 0),
        place(ball(SKIN, 0.08, 0.13, 0.08), 0, -0.6, 0),
      ]);
      arm.position.set(side * 0.205, SHOULDER - 0.03, 0);
      arm.rotation.z = side * 0.12;
      return arm;
    });
    this.root.setEnabled(false);
  }

  /** Get the graphics ready now, so nobody's arrival makes the game stutter. */
  async prepare(): Promise<void> {
    await Promise.all(this.root.getChildMeshes().map((mesh) => this.material.forceCompilationAsync(mesh)));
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
    const angle = Math.sin(this.stride * STRIDE) * this.swing * 0.65;
    this.legs.forEach((leg, i) => { leg.rotation.x = i === 0 ? angle : -angle; });
    this.arms.forEach((arm, i) => { arm.rotation.x = (i === 0 ? -angle : angle) * 0.8; });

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
        y0: pose.y + 0.4, y1: pose.y + PLAYER_HEIGHT,
        z0: pose.z - PLAYER_RADIUS, z1: pose.z + PLAYER_RADIUS,
      });
    }
    this.light = atOnce ? this.lightWanted : this.light + (this.lightWanted - this.light) * ease(6, seconds);
    this.material.diffuseColor.setAll(this.light);
  }

  /** Joined parts share a draw call, and hang from the figure's root. */
  private join(parts: Mesh[]): Mesh {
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
