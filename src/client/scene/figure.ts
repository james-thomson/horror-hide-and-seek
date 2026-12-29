import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateLathe } from '@babylonjs/core/Meshes/Builders/latheBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { PLAYER_HEIGHT } from '../../shared/movement';
import { paint, place, Walker, type Colour } from './walker';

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

/** Another player: a person in pyjamas, plain enough for a phone to draw three of. */
export class Figure extends Walker {
  private readonly legs: readonly Mesh[];
  private readonly arms: readonly Mesh[];

  constructor(scene: Scene, slot: number) {
    super(scene, `player-${slot}`, STRIDE);
    const clothes = PYJAMAS[slot % PYJAMAS.length]!;

    this.join([
      paint(CreateLathe('part', { shape: BODY_OUTLINE.map(([out, up]) => new Vector3(out, up, 0)), tessellation: 16 }, scene), clothes),
      place(paint(CreateCylinder('part', { height: 0.14, diameter: 0.11, tessellation: 10 }, scene), SKIN), 0, 1.47, 0),
      place(this.ball(SKIN, 0.17, 0.24, 0.24), 0, PLAYER_HEIGHT - 0.13, 0.01),
      place(this.ball(HAIR, 0.2, 0.24, 0.27), 0, PLAYER_HEIGHT - 0.1, -0.03),
      place(this.ball(SKIN, 0.026, 0.05, 0.05), 0, PLAYER_HEIGHT - 0.15, 0.13),
      ...[-0.036, 0.036].map((x) => place(this.ball(EYE_SOCKET, 0.04, 0.026, 0.03), x, PLAYER_HEIGHT - 0.125, 0.115)),
    ]).scaling.z = 0.75;

    this.legs = [-1, 1].map((side) => {
      const leg = this.join([
        place(paint(CreateCapsule('part', { height: HIP - 0.04, radius: 0.075, tessellation: 10, capSubdivisions: 3 }, scene), clothes), 0, -HIP / 2 + 0.02, 0),
        place(this.ball(SKIN, 0.1, 0.1, 0.24), 0, -HIP + 0.05, 0.05),
      ]);
      leg.position.set(side * 0.1, HIP, 0);
      return leg;
    });
    this.arms = [-1, 1].map((side) => {
      const arm = this.join([
        place(paint(CreateCapsule('part', { height: 0.6, radius: 0.052, tessellation: 10, capSubdivisions: 3 }, scene), clothes), 0, -0.27, 0),
        place(this.ball(SKIN, 0.08, 0.13, 0.08), 0, -0.6, 0),
      ]);
      arm.position.set(side * 0.205, SHOULDER - 0.03, 0);
      arm.rotation.z = side * 0.12;
      return arm;
    });
  }

  protected override moveLimbs(angle: number): void {
    this.legs.forEach((leg, i) => { leg.rotation.x = (i === 0 ? angle : -angle) * 0.65; });
    this.arms.forEach((arm, i) => { arm.rotation.x = (i === 0 ? -angle : angle) * 0.52; });
  }
}
