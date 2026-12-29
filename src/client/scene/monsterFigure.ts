import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Mood } from '../../shared/state';
import { ease, paint, place, Walker, type Colour } from './walker';

/** Nearly black, so in most rooms it's only a shape. */
const HIDE: Colour = [0.05, 0.045, 0.045];
const FACE: Colour = [0.17, 0.155, 0.14];
const HOLLOW: Colour = [0.01, 0.01, 0.01];

/** Half its outline, as [distance out, height above the hips]. Starved, with a jutting ribcage. */
const BODY_OUTLINE: readonly (readonly [number, number])[] = [
  [0, -0.08], [0.12, -0.05], [0.13, 0.03], [0.085, 0.16], [0.1, 0.3], [0.16, 0.44],
  [0.185, 0.56], [0.16, 0.66], [0.07, 0.73], [0.045, 0.82], [0, 0.83],
];

/** Too tall for the house: it only just fits through the doors. */
const HIP = 1.13;
const SHOULDER = 0.64;
const ARM = 1.05;
const STRIDE = 1.7;
/** Even in a torch beam it's mostly a shape against the wall behind. */
const TORCH_SHINE = 0.3;

/** How far it stoops, and how far its arms reach out in front, in radians. */
const STANCE: Record<Mood, { readonly stoop: number; readonly reach: number }> = {
  wandering: { stoop: 0.16, reach: 0 },
  curious: { stoop: 0.32, reach: 0.25 },
  hunting: { stoop: 0.45, reach: 1.35 },
};

/** The monster. Tall, thin and dark, with arms that are too long. */
export class MonsterFigure extends Walker {
  mood: Mood = 'wandering';
  private readonly spine: TransformNode;
  private readonly head: TransformNode;
  private readonly legs: readonly Mesh[];
  private readonly arms: readonly Mesh[];
  private stoop = STANCE.wandering.stoop;
  private reach = STANCE.wandering.reach;

  constructor(scene: Scene) {
    super(scene, 'monster', STRIDE, TORCH_SHINE);
    const limb = (length: number, radius: number): Mesh => place(
      paint(CreateCapsule('part', { height: length, radius, tessellation: 8, capSubdivisions: 2 }, scene), HIDE), 0, -length / 2, 0);

    this.spine = new TransformNode('monster-spine', scene);
    this.spine.parent = this.root;
    this.spine.position.y = HIP;
    const body = this.join([
      paint(CreateLathe('part', { shape: BODY_OUTLINE.map(([out, up]) => new Vector3(out, up, 0)), tessellation: 14 }, scene), HIDE),
    ]);
    body.scaling.z = 0.7;
    body.parent = this.spine;

    this.head = new TransformNode('monster-head', scene);
    this.head.parent = this.spine;
    this.head.position.set(0, 0.8, 0.02);
    this.join([
      place(this.ball(HIDE, 0.18, 0.3, 0.23), 0, 0.1, -0.02),
      place(this.ball(FACE, 0.145, 0.27, 0.12), 0, 0.085, 0.055),
      ...[-0.034, 0.034].map((x) => place(this.ball(HOLLOW, 0.046, 0.052, 0.03), x, 0.12, 0.103)),
      // Its mouth hangs open.
      place(this.ball(HOLLOW, 0.05, 0.1, 0.03), 0, 0.012, 0.1),
    ]).parent = this.head;
    this.addEyes();

    this.legs = [-1, 1].map((side) => {
      const leg = this.join([
        limb(HIP - 0.03, 0.052),
        place(this.ball(HIDE, 0.09, 0.08, 0.3), 0, -HIP + 0.04, 0.07),
      ]);
      leg.position.set(side * 0.08, HIP, 0);
      return leg;
    });
    this.arms = [-1, 1].map((side) => {
      const fingers = [-0.03, 0, 0.03].map((across) => {
        const finger = limb(0.22, 0.009);
        finger.position.set(across, -ARM - 0.08, 0.01);
        finger.rotation.z = across * 5;
        return finger;
      });
      const arm = this.join([limb(ARM, 0.034), ...fingers]);
      arm.parent = this.spine;
      arm.position.set(side * 0.19, SHOULDER, 0);
      arm.rotation.z = side * 0.09;
      return arm;
    });
  }

  protected override moveLimbs(angle: number, seconds: number): void {
    const stance = STANCE[this.mood];
    this.stoop += (stance.stoop - this.stoop) * ease(5, seconds);
    this.reach += (stance.reach - this.reach) * ease(5, seconds);
    this.spine.rotation.x = this.stoop;
    // However far it stoops, it keeps looking ahead.
    this.head.rotation.x = -this.stoop * 0.9;
    this.legs.forEach((leg, i) => { leg.rotation.x = (i === 0 ? angle : -angle) * 0.6; });
    this.arms.forEach((arm, i) => {
      // Turning backwards about x lifts an arm forwards. Undo the stoop first, so they hang straight down.
      arm.rotation.x = -this.stoop - this.reach + (i === 0 ? -angle : angle) * 0.3;
    });
  }

  /** Two dull points, the only part of it you can see in the dark. */
  private addEyes(): void {
    const glow = new StandardMaterial('monster-eyes', this.scene);
    glow.disableLighting = true;
    glow.emissiveColor = new Color3(0.42, 0.36, 0.24);
    const eyes = Mesh.MergeMeshes([-0.034, 0.034].map((x) =>
      place(CreateSphere('part', { diameter: 0.013, segments: 6 }, this.scene), x, 0.12, 0.121)), true)!;
    eyes.name = 'monster-eyes';
    eyes.material = glow;
    eyes.parent = this.head;
    eyes.isPickable = false;
  }
}
