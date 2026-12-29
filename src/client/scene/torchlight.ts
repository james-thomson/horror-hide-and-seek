import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { TorchMode } from '../../shared/state';

/*
 * Torch beams, added to every material in the house.
 *
 * They aren't ordinary lights, because how dark each room is gets baked into the
 * colours of things, and a torch has to light up a dark corner as well as a
 * bright one. This also costs a phone almost nothing while they're off.
 */

/** Yours, and the nearest of anyone else's. */
const BEAMS = 2;

export interface Beam {
  /** x, y, z and how bright it is. 0 is off. */
  readonly from: Float32Array;
  /** The direction it points, and how far it gets before something stops it. */
  readonly along: Float32Array;
}

export const beams: readonly Beam[] = Array.from({ length: BEAMS }, () =>
  ({ from: new Float32Array(4), along: new Float32Array(4) }));

const UNIFORMS = beams.flatMap((_, i) => [`torchFrom${i}`, `torchAlong${i}`]);

const DEFINITIONS = `
vec3 torchlight(vec4 from, vec4 along, vec3 at, vec3 normal) {
  if (from.w <= 0.0) return vec3(0.0);
  vec3 ray = at - from.xyz;
  float away = length(ray);
  ray /= away;
  float middle = dot(ray, along.xyz);
  // A bright spot, inside a dimmer pool with a hard edge.
  float pool = smoothstep(0.957, 0.966, middle) * 0.4 + smoothstep(0.966, 0.995, middle) * 0.6;
  float facing = 0.25 + 0.75 * max(0.0, -dot(ray, normal));
  float blocked = 1.0 - smoothstep(along.w, along.w + 0.4, away);
  return vec3(1.0, 0.95, 0.84) * from.w * pool * facing * blocked / (1.0 + 0.09 * away * away);
}`;

const ADD_LIGHT = `
#ifdef TORCH_UNBAKE
vec3 torchAlbedo = baseColor.rgb / max(vColor.rgb, 0.02) * diffuseColor;
#else
vec3 torchAlbedo = baseColor.rgb;
#endif
${beams.map((_, i) => `color.rgb += torchAlbedo * torchShine * torchlight(torchFrom${i}, torchAlong${i}, vPositionW, normalW);`).join('\n')}`;

/** Where a material keeps the darkness of its room: in its vertices' colours, or in its own colour. */
type Baked = 'vertices' | 'material';

class Torchlight extends MaterialPluginBase {
  constructor(material: StandardMaterial, private readonly baked: Baked, private readonly shine: number) {
    super(material, 'Torchlight', 200, { TORCH_UNBAKE: false });
    this._enable(true);
  }

  override getClassName(): string {
    return 'Torchlight';
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['TORCH_UNBAKE'] = this.baked === 'vertices';
  }

  override getUniforms(): ReturnType<MaterialPluginBase['getUniforms']> {
    return {
      ubo: [...UNIFORMS.map((name) => ({ name, size: 4, type: 'vec4' })), { name: 'torchShine', size: 1, type: 'float' }],
      fragment: [...UNIFORMS.map((name) => `uniform vec4 ${name};`), 'uniform float torchShine;'].join('\n'),
    };
  }

  override bindForSubMesh(uniforms: UniformBuffer): void {
    uniforms.updateFloat('torchShine', this.shine);
    beams.forEach(({ from, along }, i) => {
      uniforms.updateFloat4(`torchFrom${i}`, from[0]!, from[1]!, from[2]!, from[3]!);
      uniforms.updateFloat4(`torchAlong${i}`, along[0]!, along[1]!, along[2]!, along[3]!);
    });
  }

  override getCustomCode(shader: string): { [point: string]: string } | null {
    if (shader !== 'fragment') return null;
    return { CUSTOM_FRAGMENT_DEFINITIONS: DEFINITIONS, CUSTOM_FRAGMENT_BEFORE_FOG: ADD_LIGHT };
  }
}

/** `shine` is how much of the light it gives back. */
export function catchTorchlight(material: StandardMaterial, baked: Baked, shine = 1): void {
  new Torchlight(material, baked, shine);
}

/** From 0 to 1. `now` is in seconds. */
export function torchStrength(torch: TorchMode, now: number): number {
  if (torch === 'on') return 1;
  if (torch !== 'failing') return 0;
  // Slow and uneven, so it falters rather than strobes.
  return Math.sin(now * 9) + Math.sin(now * 14.3) > 0 ? 0.75 : 0.12;
}
