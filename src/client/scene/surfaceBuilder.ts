import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type Box, type Vec3 } from '../../shared/geometry';
import { createFinish, FINISHES, type FinishId } from './materials';
import type { LightAt } from '../../shared/light';

/** Lighting is worked out at each corner of a grid this fine, in metres. */
const GRID = 0.4;
/** Light is sampled slightly in from the edge, so corners aren't inside the next wall. */
const EDGE_INSET = 0.04;

export type Side = 'left' | 'right' | 'bottom' | 'top' | 'front' | 'back';
const ALL_SIDES: readonly Side[] = ['left', 'right', 'bottom', 'top', 'front', 'back'];

interface Buffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

export const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const subtract = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
const normalise = (a: Vec3): Vec3 => {
  const l = length(a) || 1;
  return vec(a.x / l, a.y / l, a.z / l);
};

/**
 * Collects surfaces and joins everything with the same finish into one mesh.
 * That keeps the whole house to a couple of dozen draw calls, which is what a
 * phone cares about most.
 */
export class SurfaceBuilder {
  private readonly buffers = new Map<FinishId, Buffers>();

  constructor(private readonly lightAt: LightAt) {}

  /** A flat rectangle. You see it from the side that `across` × `up` points away to. */
  rect(finish: FinishId, corner: Vec3, across: Vec3, up: Vec3): void {
    this.patch(
      finish,
      (u, v) => vec(
        corner.x + across.x * u + up.x * v,
        corner.y + across.y * u + up.y * v,
        corner.z + across.z * u + up.z * v,
      ),
      Math.ceil(length(across) / GRID),
      Math.ceil(length(up) / GRID),
      length(across),
      length(up),
    );
  }

  /** Any smooth sheet, given as a function from (u, v) in 0..1 to a point. */
  patch(
    finish: FinishId, point: (u: number, v: number) => Vec3,
    columns: number, rows: number, width: number, height: number, twoSided = false,
  ): void {
    this.addPatch(finish, point, columns, rows, width, height);
    if (twoSided) this.addPatch(finish, (u, v) => point(1 - u, v), columns, rows, width, height);
  }

  box(finish: FinishId, b: Box, sides: readonly Side[] = ALL_SIDES): void {
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const d = b.z1 - b.z0;
    const x = vec(w, 0, 0);
    const y = vec(0, h, 0);
    const z = vec(0, 0, d);
    const back = (a: Vec3): Vec3 => vec(-a.x, -a.y, -a.z);
    const faces: Record<Side, () => void> = {
      front: () => this.rect(finish, vec(b.x0, b.y0, b.z0), x, y),
      back: () => this.rect(finish, vec(b.x1, b.y0, b.z1), back(x), y),
      right: () => this.rect(finish, vec(b.x1, b.y0, b.z0), z, y),
      left: () => this.rect(finish, vec(b.x0, b.y0, b.z1), back(z), y),
      top: () => this.rect(finish, vec(b.x0, b.y1, b.z0), x, z),
      bottom: () => this.rect(finish, vec(b.x0, b.y0, b.z1), x, back(z)),
    };
    for (const side of sides) faces[side]();
  }

  build(scene: Scene, name: string): Mesh[] {
    return [...this.buffers].map(([finish, buffers]) => {
      const mesh = new Mesh(`${name}:${finish}`, scene);
      const data = new VertexData();
      Object.assign(data, buffers);
      data.applyToMesh(mesh);
      mesh.material = scene.getMaterialByName(finish) ?? createFinish(finish, scene);
      mesh.freezeWorldMatrix();
      mesh.isPickable = false;
      return mesh;
    });
  }

  private addPatch(
    finish: FinishId, point: (u: number, v: number) => Vec3,
    columns: number, rows: number, width: number, height: number,
  ): void {
    const out = this.buffersFor(finish);
    const first = out.positions.length / 3;
    const { repeat } = FINISHES[finish];
    const origin = point(0, 0);
    // Line textures up with the house, not with each piece of wall.
    const offsetU = (origin.x + origin.z) / repeat;
    const offsetV = (Math.abs(origin.y - point(0, 1).y) > 0.01 ? origin.y : 0) / repeat;

    // One reading does for a small piece, and most pieces are small.
    const isSmall = columns === 1 && rows === 1;
    let sharedLight: number | undefined;

    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        const u = column / columns;
        const v = row / rows;
        const p = point(u, v);
        // Measure the slope just inside the edges, where every sheet is well behaved.
        const step = 0.01;
        const nu = clamp(u, step, 1 - step);
        const nv = clamp(v, step, 1 - step);
        const alongU = subtract(point(nu + step, nv - step / 2), point(nu - step, nv - step / 2));
        const alongV = subtract(point(nu, nv + step), point(nu, nv - step));
        const normal = normalise(cross(alongV, alongU));
        const insetU = Math.min(0.5, EDGE_INSET / width);
        const insetV = Math.min(0.5, EDGE_INSET / height);
        const sample = isSmall
          ? point(0.5, 0.5)
          : point(clamp(u, insetU, 1 - insetU), clamp(v, insetV, 1 - insetV));
        const light = sharedLight ?? this.lightAt(sample, normal);
        if (isSmall) sharedLight = light;
        out.positions.push(p.x, p.y, p.z);
        out.normals.push(normal.x, normal.y, normal.z);
        out.uvs.push(offsetU + (u * width) / repeat, offsetV + (v * height) / repeat);
        out.colors.push(light, light, light, 1);
      }
    }
    const stride = columns + 1;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const a = first + row * stride + column;
        out.indices.push(a, a + 1, a + stride + 1, a, a + stride + 1, a + stride);
      }
    }
  }

  private buffersFor(finish: FinishId): Buffers {
    let buffers = this.buffers.get(finish);
    if (!buffers) {
      buffers = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
      this.buffers.set(finish, buffers);
    }
    return buffers;
  }
}
