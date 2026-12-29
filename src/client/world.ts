import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../shared/geometry';
import type { Body } from '../shared/light';
import { eyeHeight } from '../shared/movement';
import { MAX_PLAYERS } from '../shared/protocol';
import type { MonsterView, OtherView } from './connection';
import { buildFurniture } from './scene/builtFurniture';
import { Figure } from './scene/figure';
import { buildHouse } from './scene/houseMesh';
import { placeModels } from './scene/models';
import { MonsterFigure } from './scene/monsterFigure';
import { createNight, hangWindows, type Night } from './scene/night';
import { ThrowableMeshes, type ItemPlace } from './scene/throwableMeshes';

const DARKNESS = new Color3(0.006, 0.008, 0.014);
/** Stairs move your feet in jumps, and crouching is sudden. Your head follows more gently. */
const HEAD_FOLLOW = 14;

/** Everything you see. Knows nothing about rules or controls. */
export class World {
  readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: FreeCamera;
  private readonly night: Night;
  private figures: readonly Figure[] = [];
  private monster: MonsterFigure | null = null;
  private throwables: ThrowableMeshes | null = null;
  private headY = eyeHeight(false);
  private stride = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { powerPreference: 'high-performance', stencil: false });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = Color4.FromColor3(DARKNESS);
    this.scene.ambientColor = Color3.Black();
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = DARKNESS;
    this.scene.fogDensity = 0.055;
    this.scene.skipPointerMovePicking = true;
    this.scene.autoClear = true;

    const look = this.scene.imageProcessingConfiguration;
    look.toneMappingEnabled = true;
    look.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_STANDARD;

    this.camera = new FreeCamera('player', Vector3.Zero(), this.scene);
    this.camera.minZ = 0.05;
    this.camera.maxZ = 30;
    this.camera.fov = 1.05;
    this.camera.inputs.clear();

    this.night = createNight(this.scene);
    window.addEventListener('resize', () => this.engine.resize());
  }

  async load(onProgress: (done: number) => void): Promise<void> {
    const house = buildHouse(this.scene);
    const furniture = buildFurniture(this.scene);
    hangWindows(this.scene);
    const models = await placeModels(this.scene, (done) => onProgress(done * 0.9));
    this.scene.render();
    const shadows = this.night.castShadows(
      [...furniture, ...models],
      [...house, ...furniture, ...new Set(models.map((m) => ('sourceMesh' in m ? m.sourceMesh as typeof m : m)))],
    );
    const ticker = setInterval(() => this.scene.render(), 30);
    try {
      await shadows;
      // After the shadows, because they change how everything is drawn.
      this.figures = Array.from({ length: MAX_PLAYERS }, (_, slot) => new Figure(this.scene, slot));
      this.monster = new MonsterFigure(this.scene);
      this.throwables = new ThrowableMeshes(this.scene, this.camera, this.figures);
      await Promise.all([...this.figures, this.monster, this.throwables].map((thing) => thing.prepare()));
      await this.scene.whenReadyAsync();
    } finally {
      clearInterval(ticker);
    }
    onProgress(1);
  }

  /** 1 is how it's meant to look. Higher helps in a bright room. */
  setBrightness(value: number): void {
    this.scene.imageProcessingConfiguration.exposure = value * 1.9;
  }

  placeHead(feet: Readonly<Vec3>): void {
    this.headY = feet.y + eyeHeight(false);
  }

  showOthers(others: readonly OtherView[], seconds: number): void {
    this.figures.forEach((figure, slot) => {
      const other = others.find((o) => o.slot === slot);
      if (other) figure.showDoing(other, seconds);
      else figure.hide();
    });
  }

  /** `inReach` is the one you could pick up now. Leave out the places to put everything back. */
  showItems(places: readonly (ItemPlace | null)[], inReach: number | null, seconds: number): void {
    this.throwables?.show(places, inReach, seconds);
  }

  showMonster(view: MonsterView | null, seconds: number): void {
    if (!this.monster) return;
    if (!view) {
      this.monster.hide();
      return;
    }
    this.monster.mood = view.mood;
    this.monster.show(view.pose, seconds);
  }

  render(feet: Body, yaw: number, pitch: number, distanceMoved: number, seconds: number): void {
    this.headY += (feet.y + eyeHeight(feet.isCrouched) - this.headY) * (1 - Math.exp(-HEAD_FOLLOW * seconds));
    this.stride += distanceMoved;
    const speed = seconds > 0 ? distanceMoved / seconds : 0;
    const sway = Math.min(1, speed / 2) * 0.022;
    const step = this.stride * 4.2;
    this.camera.position.set(
      feet.x + Math.cos(yaw) * Math.sin(step / 2) * sway * 0.6,
      this.headY + Math.sin(step) * sway,
      feet.z - Math.sin(yaw) * Math.sin(step / 2) * sway * 0.6,
    );
    this.camera.rotation.set(pitch, yaw, 0);
    this.night.eyes.position.copyFrom(this.camera.position);
    this.scene.render();
  }
}
