import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { PLAYER_HEIGHT } from '../../shared/movement';
import type { Vec3 } from '../../shared/geometry';
import { isShining } from '../../shared/state';
import type { OtherView } from '../connection';
import { ease, paint, place, Walker, type Colour } from './walker';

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
const THIGH = 0.42;
const SHIN = HIP - THIGH;
/** How far a figure travels per swing of the legs, matching the sway of your own view. */
const STRIDE = 2.1;

/** Squatting on its heels, curled forwards. Angles are in radians. */
const CROUCH = { height: 0.95, hip: 0.3, lean: 0.7, thigh: 1.75, shin: 0.5, swing: 0.4 };
/** How far it holds something out in front, in radians from straight down. */
const HOLDING = 1;
/** Where a torch shines from: to the left, up and forwards, in metres. It points slightly down. */
const TORCH = { left: 0.2, standing: 1.12, crouched: 0.62, forward: 0.52, arm: 1.2 };
export const TORCH_DIP = 0.1;

/** Another player: a person in pyjamas, plain enough for a phone to draw three of. */
export class Figure extends Walker {
  /** Whatever they're carrying goes here. */
  readonly hand: TransformNode;
  private isCrouched = false;
  private isHolding = false;
  private isTorchUp = false;
  /** From 0, standing, to 1, crouched. */
  private crouch = 0;
  private reach = 0;
  private torchReach = 0;
  /** Everything above the hips. */
  private readonly torso: TransformNode;
  private readonly thighs: readonly Mesh[];
  private readonly shins: readonly Mesh[];
  private readonly arms: readonly Mesh[];

  constructor(scene: Scene, slot: number) {
    super(scene, `player-${slot}`, STRIDE);
    const clothes = PYJAMAS[slot % PYJAMAS.length]!;
    const limb = (length: number, radius: number): Mesh =>
      paint(CreateCapsule('part', { height: length, radius, tessellation: 10, capSubdivisions: 3 }, scene), clothes);

    this.torso = new TransformNode(`player-${slot}-torso`, scene);
    this.torso.parent = this.root;
    const body = this.join([
      paint(CreateLathe('part', { shape: BODY_OUTLINE.map(([out, up]) => new Vector3(out, up, 0)), tessellation: 16 }, scene), clothes),
      place(paint(CreateCylinder('part', { height: 0.14, diameter: 0.11, tessellation: 10 }, scene), SKIN), 0, 1.47, 0),
      place(this.ball(SKIN, 0.17, 0.24, 0.24), 0, PLAYER_HEIGHT - 0.13, 0.01),
      place(this.ball(HAIR, 0.2, 0.24, 0.27), 0, PLAYER_HEIGHT - 0.1, -0.03),
      place(this.ball(SKIN, 0.026, 0.05, 0.05), 0, PLAYER_HEIGHT - 0.15, 0.13),
      ...[-0.036, 0.036].map((x) => place(this.ball(EYE_SOCKET, 0.04, 0.026, 0.03), x, PLAYER_HEIGHT - 0.125, 0.115)),
    ]);
    body.scaling.z = 0.75;
    body.parent = this.torso;
    body.position.y = -HIP;

    this.thighs = [-1, 1].map((side) => {
      const thigh = this.join([place(limb(THIGH + 0.15, 0.075), 0, -THIGH / 2, 0)]);
      thigh.position.x = side * 0.1;
      return thigh;
    });
    this.shins = this.thighs.map((thigh) => {
      const shin = this.join([
        place(limb(SHIN + 0.06, 0.072), 0, -SHIN / 2 + 0.05, 0),
        place(this.ball(SKIN, 0.1, 0.1, 0.24), 0, -SHIN + 0.05, 0.05),
      ]);
      shin.parent = thigh;
      shin.position.y = -THIGH;
      return shin;
    });
    this.arms = [-1, 1].map((side) => {
      const arm = this.join([
        place(limb(0.6, 0.052), 0, -0.27, 0),
        place(this.ball(SKIN, 0.08, 0.13, 0.08), 0, -0.6, 0),
      ]);
      arm.parent = this.torso;
      arm.position.set(side * 0.205, SHOULDER - 0.03 - HIP, 0);
      arm.rotation.z = side * 0.12;
      return arm;
    });
    this.hand = new TransformNode(`player-${slot}-hand`, scene);
    this.hand.parent = this.arms[1]!;
    this.hand.position.set(0, -0.67, 0.04);
  }

  showDoing({ pose, isCrouched, isHolding, torch }: OtherView, seconds: number): void {
    this.isTorchUp = isShining(torch);
    this.isCrouched = isCrouched;
    this.isHolding = isHolding;
    this.height = isCrouched ? CROUCH.height : PLAYER_HEIGHT;
    this.show(pose, seconds);
  }

  /** Where their torch is. */
  static torchAt({ pose, isCrouched }: OtherView): Vec3 {
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    return {
      x: pose.x - cos * TORCH.left + sin * TORCH.forward,
      y: pose.y + (isCrouched ? TORCH.crouched : TORCH.standing),
      z: pose.z + sin * TORCH.left + cos * TORCH.forward,
    };
  }

  protected override moveLimbs(angle: number, seconds: number): void {
    this.crouch += ((this.isCrouched ? 1 : 0) - this.crouch) * ease(10, seconds);
    this.reach += ((this.isHolding ? HOLDING : 0) - this.reach) * ease(10, seconds);
    this.torchReach += ((this.isTorchUp ? TORCH.arm : 0) - this.torchReach) * ease(10, seconds);
    const { crouch } = this;
    const lean = CROUCH.lean * crouch;
    const hip = HIP + (CROUCH.hip - HIP) * crouch;
    const swing = angle * (1 + (CROUCH.swing - 1) * crouch);

    // Turning backwards about x lifts a limb forwards.
    this.torso.position.y = hip;
    this.torso.rotation.x = lean;
    this.thighs.forEach((thigh, i) => {
      thigh.position.y = hip;
      thigh.rotation.x = -CROUCH.thigh * crouch + (i === 0 ? swing : -swing) * 0.65;
    });
    for (const shin of this.shins) shin.rotation.x = (CROUCH.thigh + CROUCH.shin) * crouch;
    this.arms.forEach((arm, i) => {
      const lifted = i === 1 ? this.reach : this.torchReach;
      // Undo the lean first, so they hang straight down.
      arm.rotation.x = -lean - lifted + (i === 0 ? -swing : swing) * 0.52;
    });
  }
}
