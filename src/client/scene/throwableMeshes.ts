import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../../shared/geometry';
import { skylightAround } from '../../shared/light';
import { RADIUS, THROWABLES, type ThrowableKind } from '../../shared/throwables';
import { LIGHT_COUNT } from './materials';
import { catchTorchlight } from './torchlight';
import { ease, paint, place, type Colour } from './walker';

const RUBBER: Colour = [0.42, 0.13, 0.1];
const TINPLATE: Colour = [0.5, 0.51, 0.52];
const LABEL: Colour = [0.4, 0.25, 0.12];
const PINE: Colour = [0.5, 0.37, 0.22];
const PAINTED: Colour = [0.2, 0.28, 0.42];
const ENAMEL: Colour = [0.62, 0.62, 0.58];

/** A gleam, so you can find the one in reach in the dark. */
const GLEAM = new Color3(0.13, 0.13, 0.12);
const DULL = Color3.Black();
/** Where it sits in your view: to the right, below and in front of your eyes. */
const IN_YOUR_HAND = new Vector3(0.17, -0.24, 0.62);
const IN_THEIR_HAND = Vector3.Zero();
/** The light around your eyes is strongest right by them, so dull whatever you hold. */
const HELD_DULLNESS = 0.45;
/** Move further than this and its light is worked out again. */
const NEW_PLACE = 0.15;

/** A solid turned on a lathe, from [distance out, height] pairs. */
const turned = (scene: Scene, colour: Colour, ...outline: readonly (readonly [number, number])[]): Mesh =>
  paint(CreateLathe('part', { shape: outline.map(([out, up]) => new Vector3(out, up, 0)), tessellation: 16 }, scene), colour);

/** Each is drawn around its middle, and is twice its RADIUS tall. */
const DESIGNS: Record<ThrowableKind, (scene: Scene) => Mesh[]> = {
  ball: (scene) => [paint(CreateSphere('part', { diameter: 2 * RADIUS.ball, segments: 10 }, scene), RUBBER)],
  tin: (scene) => [
    turned(scene, TINPLATE, [0, -0.06], [0.044, -0.06], [0.044, 0.06], [0.038, 0.06], [0.038, 0.055], [0, 0.055]),
    turned(scene, LABEL, [0.0445, -0.045], [0.0455, -0.045], [0.0455, 0.045], [0.0445, 0.045]),
  ],
  block: (scene) => [
    paint(CreateBox('part', { size: 0.1 }, scene), PINE),
    paint(CreateBox('part', { width: 0.076, height: 0.076, depth: 0.102 }, scene), PAINTED),
    paint(CreateBox('part', { width: 0.102, height: 0.076, depth: 0.076 }, scene), PAINTED),
  ],
  cup: (scene) => {
    const handle = paint(CreateTorus('part', { diameter: 0.05, thickness: 0.011, tessellation: 14 }, scene), ENAMEL);
    handle.rotation.x = Math.PI / 2;
    return [
      turned(scene, ENAMEL, [0, -0.05], [0.036, -0.05], [0.042, 0.05], [0.038, 0.05], [0.033, -0.042], [0, -0.042]),
      place(handle, 0.053, 0, 0),
    ];
  },
};

/** Where one of the THROWABLES is drawn. */
export type ItemPlace =
  | { readonly in: 'the house'; readonly at: Readonly<Vec3> }
  | { readonly in: 'your hand' }
  | { readonly in: 'their hand'; readonly slot: number };

/** One thing you can throw, wherever it's got to. */
class ThrowableMesh {
  private readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private readonly litAt = new Vector3(Infinity, 0, 0);
  private roll = 0;
  private light = 0;

  constructor(scene: Scene, kind: ThrowableKind, private readonly radius: number) {
    this.material = new StandardMaterial(`throwable-${kind}`, scene);
    this.material.maxSimultaneousLights = LIGHT_COUNT;
    this.material.specularColor = new Color3(0.08, 0.08, 0.08);
    // You can see into the cups and tins.
    this.material.backFaceCulling = false;
    this.material.twoSidedLighting = true;
    catchTorchlight(this.material, 'material');
    this.mesh = Mesh.MergeMeshes(DESIGNS[kind](scene), true)!;
    this.mesh.name = `throwable-${kind}`;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    // Without this the moon would shine on it through walls.
    this.mesh.receiveShadows = true;
  }

  async prepare(): Promise<void> {
    await this.material.forceCompilationAsync(this.mesh);
  }

  lieAt(at: Readonly<Vec3>, isInReach: boolean, seconds: number): void {
    const { position } = this.mesh;
    const isLetGo = this.mesh.parent !== null;
    this.mesh.parent = null;
    const across = isLetGo ? 0 : at.x - position.x;
    const along = isLetGo ? 0 : at.z - position.z;
    const moved = Math.hypot(across, along);
    position.set(at.x, at.y, at.z);
    if (moved > 0.001) {
      this.roll += moved / this.radius;
      this.mesh.rotation.y = Math.atan2(across, along);
    } else {
      // Settle the right way up.
      const upright = Math.round(this.roll / (2 * Math.PI)) * 2 * Math.PI;
      this.roll += (upright - this.roll) * ease(12, seconds);
    }
    this.mesh.rotation.x = this.roll;
    this.material.emissiveColor = isInReach ? GLEAM : DULL;
    this.takeOnRoomLight(position, 1);
  }

  holdIn(hand: Node, offset: Vector3, dullness: number): void {
    this.mesh.parent = hand;
    this.mesh.position.copyFrom(offset);
    this.mesh.rotation.setAll(0);
    this.roll = 0;
    this.material.emissiveColor = DULL;
    this.takeOnRoomLight(hand.getWorldMatrix().getTranslation(), dullness);
  }

  /** As dark as the furniture would be if it stood here. */
  private takeOnRoomLight(at: Vector3, dullness: number): void {
    if (Vector3.Distance(at, this.litAt) >= NEW_PLACE) {
      this.litAt.copyFrom(at);
      const { x, y, z } = at;
      const r = this.radius;
      this.light = skylightAround({ x0: x - r, x1: x + r, y0: y - r, y1: y + r, z0: z - r, z1: z + r });
    }
    this.material.diffuseColor.setAll(this.light * dullness);
  }
}

/** Somebody else who might be holding one. */
interface Holder {
  readonly hand: Node;
}

/** Everything you can throw, in the same order as THROWABLES. */
export class ThrowableMeshes {
  private readonly meshes: readonly ThrowableMesh[];

  constructor(scene: Scene, private readonly you: Node, private readonly others: readonly Holder[]) {
    this.meshes = THROWABLES.map(({ kind }) => new ThrowableMesh(scene, kind, RADIUS[kind]));
  }

  async prepare(): Promise<void> {
    await Promise.all(this.meshes.map((mesh) => mesh.prepare()));
  }

  show(places: readonly (ItemPlace | null)[], inReach: number | null, seconds: number): void {
    this.meshes.forEach((mesh, i) => {
      const place = places[i] ?? { in: 'the house', at: THROWABLES[i]!.start };
      if (place.in === 'the house') mesh.lieAt(place.at, i === inReach, seconds);
      else if (place.in === 'your hand') mesh.holdIn(this.you, IN_YOUR_HAND, HELD_DULLNESS);
      else mesh.holdIn(this.others[place.slot]!.hand, IN_THEIR_HAND, 1);
    });
  }
}
