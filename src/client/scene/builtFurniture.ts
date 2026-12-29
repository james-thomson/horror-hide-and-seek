import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { BUILT, FURNITURE, isModel, type BuiltId, type Placement } from '../../shared/furniture';
import type { Box, Vec3 } from '../../shared/geometry';
import { floorY } from '../../shared/house';
import { skylightAt } from '../../shared/light';
import type { FinishId } from './materials';
import { SurfaceBuilder, vec } from './surfaceBuilder';

/** Draws in the piece's own space: centred, standing on y = 0, front towards +z. */
interface Carpenter {
  block(finish: FinishId, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void;
  drape(finish: FinishId, point: (u: number, v: number) => Vec3, columns: number, rows: number, width: number, height: number): void;
}

type Design = (c: Carpenter, w: number, h: number, d: number) => void;

function legs(c: Carpenter, finish: FinishId, x: number, z: number, height: number, thick = 0.07): void {
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (x - thick / 2);
      const cz = sz * (z - thick / 2);
      c.block(finish, cx - thick / 2, cx + thick / 2, 0, height, cz - thick / 2, cz + thick / 2);
    }
  }
}

const bed: Design = (c, w, h, d) => {
  const x = w / 2;
  const z = d / 2;
  c.block('darkWood', -x, x, 0, h, -z, -z + 0.07);
  c.block('darkWood', -x, x, 0, 0.6, z - 0.06, z);
  c.block('darkWood', -x, x, 0.2, 0.36, -z + 0.07, z - 0.06);
  legs(c, 'darkWood', x, z, 0.2, 0.09);
  c.block('sheet', -x + 0.04, x - 0.04, 0.36, 0.56, -z + 0.08, z - 0.08);
  // The blanket hangs over the sides, unevenly, as if thrown back in a hurry.
  c.block('blanket', -x - 0.01, x + 0.01, 0.3, 0.6, -z + 0.75, z - 0.07);
  c.block('sheet', -x + 0.02, x - 0.02, 0.58, 0.62, -z + 0.66, -z + 0.95);
  const pillows = w > 1.3 ? 2 : 1;
  const width = (w - 0.2) / pillows;
  for (let i = 0; i < pillows; i++) {
    const left = -x + 0.1 + i * width;
    c.block('sheet', left + 0.03, left + width - 0.03, 0.56, 0.68, -z + 0.12, -z + 0.5);
  }
};

const cupboard = (doors: number, drawers: number): Design => (c, w, h, d) => {
  const x = w / 2;
  const z = d / 2;
  c.block('darkWood', -x, x, 0.08, h - 0.05, -z, z - 0.02);
  c.block('trim', -x + 0.03, x - 0.03, 0, 0.08, -z + 0.02, z - 0.05);
  c.block('trim', -x, x, h - 0.05, h, -z, z);
  const doorWidth = w / doors;
  const drawerHeight = (h - 0.17) / Math.max(1, drawers);
  for (let i = 0; i < doors; i++) {
    const left = -x + i * doorWidth;
    for (let j = 0; j < Math.max(1, drawers); j++) {
      const bottom = 0.1 + j * drawerHeight;
      c.block('darkWood', left + 0.02, left + doorWidth - 0.02, bottom, bottom + drawerHeight - 0.02, z - 0.02, z);
      const knobX = drawers > 0 || doors === 1 ? left + doorWidth / 2 : left + (i % 2 === 0 ? doorWidth - 0.07 : 0.07);
      const knobY = bottom + drawerHeight / 2;
      c.block('metal', knobX - 0.015, knobX + 0.015, knobY - 0.03, knobY + 0.03, z, z + 0.02);
    }
  }
};

const bookcase: Design = (c, w, h, d) => {
  const x = w / 2;
  const z = d / 2;
  const board = 0.03;
  c.block('darkWood', -x, -x + board, 0, h, -z, z);
  c.block('darkWood', x - board, x, 0, h, -z, z);
  c.block('darkWood', -x, x, 0, h, -z, -z + 0.02);
  const shelves = 6;
  const spines: readonly FinishId[] = ['booksRed', 'booksGreen', 'booksTan'];
  for (let i = 0; i <= shelves; i++) {
    const y = 0.06 + (i * (h - 0.09)) / shelves;
    c.block('darkWood', -x + board, x - board, y, y + board, -z, z);
    if (i === shelves) break;
    // Runs of books with gaps. The pattern is fixed so every player sees the same shelf.
    let left = -x + board + 0.01;
    for (let run = 0; left < x - 0.2; run++) {
      const mix = (i * 7 + run * 5) % 11;
      const runWidth = 0.12 + mix * 0.02;
      if (mix % 5 !== 4) {
        const right = Math.min(left + runWidth, x - board - 0.01);
        c.block(spines[mix % 3]!, left, right, y + board, y + 0.24 + (mix % 4) * 0.02, -z + 0.03, z - 0.05 - (mix % 3) * 0.02);
      }
      left += runWidth + 0.01;
    }
  }
};

const table = (finish: FinishId): Design => (c, w, h, d) => {
  c.block(finish, -w / 2, w / 2, h - 0.05, h, -d / 2, d / 2);
  c.block(finish, -w / 2 + 0.08, w / 2 - 0.08, h - 0.14, h - 0.05, -d / 2 + 0.08, d / 2 - 0.08);
  legs(c, finish, w / 2 - 0.06, d / 2 - 0.06, h - 0.05, 0.08);
};

const kitchenUnit: Design = (c, w, h, d) => {
  const x = w / 2;
  const z = d / 2;
  c.block('paleWood', -x, x, 0.1, h - 0.04, -z, z - 0.04);
  c.block('soot', -x, x, 0, 0.1, -z, z - 0.1);
  c.block('stone', -x, x, h - 0.04, h, -z, z);
  for (const left of [-x, 0]) {
    c.block('paleWood', left + 0.01, left + x - 0.01, 0.12, h - 0.07, z - 0.04, z - 0.02);
    c.block('metal', left + x / 2 - 0.06, left + x / 2 + 0.06, h - 0.14, h - 0.125, z - 0.02, z);
  }
};

const DESIGNS: Record<BuiltId, Design> = {
  doubleBed: bed,
  singleBed: bed,
  wardrobe: cupboard(2, 0),
  sideboard: cupboard(4, 0),
  dresser: cupboard(2, 3),
  bookcase,
  diningTable: table('darkWood'),
  counter: kitchenUnit,
  island: kitchenUnit,
  desk: (c, w, h, d) => {
    c.block('darkWood', -w / 2, w / 2, h - 0.04, h, -d / 2, d / 2);
    c.block('darkWood', -w / 2 + 0.03, -w / 2 + 0.45, 0.05, h - 0.04, -d / 2 + 0.03, d / 2 - 0.03);
    c.block('darkWood', w / 2 - 0.45, w / 2 - 0.03, 0.05, h - 0.04, -d / 2 + 0.03, d / 2 - 0.03);
    c.block('darkWood', -w / 2 + 0.45, w / 2 - 0.45, 0.2, h - 0.04, -d / 2 + 0.04, -d / 2 + 0.06);
    c.block('booksRed', 0.3, 0.55, h, h + 0.06, -0.15, 0.05);
    c.block('booksTan', 0.32, 0.52, h + 0.06, h + 0.1, -0.13, 0.05);
    c.block('sheet', -0.25, -0.03, h, h + 0.004, 0, 0.3);
  },
  fireplace: (c, w, h, d) => {
    const x = w / 2;
    const z = d / 2;
    c.block('stone', -x + 0.08, -0.45, 0, h - 0.1, -z, z - 0.08);
    c.block('stone', 0.45, x - 0.08, 0, h - 0.1, -z, z - 0.08);
    c.block('stone', -0.45, 0.45, 0.8, h - 0.1, -z, z - 0.08);
    c.block('soot', -0.45, 0.45, 0.02, 0.8, -z, -z + 0.03);
    c.block('stone', -x, x, 0, 0.03, -z, z);
    c.block('trim', -x, x, h - 0.1, h, -z, z);
    for (const bar of [-0.25, -0.12, 0, 0.12, 0.25]) {
      c.block('metal', bar - 0.01, bar + 0.01, 0.05, 0.28, 0, 0.02);
    }
    c.block('metal', -0.3, 0.3, 0.26, 0.28, 0, 0.02);
  },
  fridge: (c, w, h, d) => {
    c.block('enamel', -w / 2, w / 2, 0.05, h, -d / 2, d / 2 - 0.05);
    c.block('enamel', -w / 2, w / 2, 0.06, 1.2, d / 2 - 0.045, d / 2);
    c.block('enamel', -w / 2, w / 2, 1.22, h, d / 2 - 0.045, d / 2);
    c.block('metal', -w / 2 + 0.04, -w / 2 + 0.07, 0.8, 1.12, d / 2, d / 2 + 0.03);
    c.block('metal', -w / 2 + 0.04, -w / 2 + 0.07, 1.3, 1.55, d / 2, d / 2 + 0.03);
  },
  washer: (c, w, h, d) => {
    c.block('enamel', -w / 2, w / 2, 0, h, -d / 2, d / 2 - 0.02);
    c.block('metal', -0.2, 0.2, 0.22, 0.62, d / 2 - 0.02, d / 2 - 0.005);
    c.block('soot', -0.15, 0.15, 0.27, 0.57, d / 2 - 0.005, d / 2);
  },
  bath: (c, w, h, d) => {
    const x = w / 2;
    const z = d / 2;
    const rim = 0.07;
    c.block('enamel', -x, x, 0, h, z - rim, z);
    c.block('enamel', -x, x, 0, h, -z, -z + rim);
    c.block('enamel', -x, -x + rim, 0, h, -z + rim, z - rim);
    c.block('enamel', x - rim, x, 0, h, -z + rim, z - rim);
    c.block('enamel', -x + rim, x - rim, 0.1, 0.14, -z + rim, z - rim);
    c.block('metal', -x, x, 2, 2.025, z + 0.035, z + 0.055);
    // Drawn just far enough that you can't see what's behind it.
    c.drape('sheet', (u, v) => vec(
      -x + u * w * 0.62, 0.15 + v * 1.86, z + 0.045 + Math.sin(u * Math.PI * 15) * 0.035,
    ), 45, 5, w * 0.9, 1.9);
  },
  clock: (c, w, h, d) => {
    const z = d / 2;
    c.block('darkWood', -w / 2, w / 2, 0, 0.45, -z, z);
    c.block('darkWood', -w / 2 + 0.07, w / 2 - 0.07, 0.45, h - 0.55, -z, z - 0.04);
    c.block('soot', -w / 2 + 0.13, w / 2 - 0.13, 0.55, h - 0.65, z - 0.04, z - 0.035);
    c.block('metal', -0.05, 0.05, 0.7, 0.8, z - 0.035, z - 0.025);
    c.block('metal', -0.008, 0.008, 0.8, h - 0.65, z - 0.035, z - 0.03);
    c.block('darkWood', -w / 2, w / 2, h - 0.55, h, -z, z - 0.02);
    c.block('sheet', -0.16, 0.16, h - 0.45, h - 0.13, z - 0.02, z - 0.012);
    c.block('soot', -0.008, 0.008, h - 0.29, h - 0.16, z - 0.012, z - 0.006);
    c.block('soot', 0, 0.08, h - 0.3, h - 0.286, z - 0.012, z - 0.006);
  },
  screen: (c, w, h, d) => {
    const panels = 4;
    for (let i = 0; i < panels; i++) {
      const left = -w / 2 + (i * w) / panels;
      const right = left + w / panels;
      const shift = (i % 2 === 0 ? -1 : 1) * d * 0.25;
      c.block('blanket', left + 0.03, right - 0.03, 0.12, h - 0.05, shift - 0.006, shift + 0.006);
      c.block('trim', left, left + 0.03, 0, h, shift - 0.015, shift + 0.015);
      c.block('trim', right - 0.03, right, 0, h, shift - 0.015, shift + 0.015);
      c.block('trim', left, right, 0.09, 0.12, shift - 0.015, shift + 0.015);
      c.block('trim', left, right, h - 0.05, h, shift - 0.015, shift + 0.015);
    }
  },
  chest: (c, w, h, d) => {
    c.block('darkWood', -w / 2, w / 2, 0, h - 0.08, -d / 2, d / 2);
    c.block('trim', -w / 2 - 0.01, w / 2 + 0.01, h - 0.07, h, -d / 2 - 0.01, d / 2 + 0.01);
    c.block('metal', -0.04, 0.04, h - 0.16, h - 0.05, d / 2, d / 2 + 0.02);
  },
  cartons: (c, w, h, d) => {
    c.block('card', -w / 2, 0.05, 0, 0.5, -d / 2, d / 2);
    c.block('card', 0.08, w / 2, 0, 0.42, -d / 2 + 0.05, d / 2 - 0.03);
    c.block('card', -w / 2 + 0.08, 0.12, 0.5, 0.95, -d / 2 + 0.06, d / 2 - 0.05);
    c.block('card', 0.14, w / 2 - 0.04, 0.42, 0.85, -d / 2 + 0.02, d / 2 - 0.1);
    c.block('card', -w / 2 + 0.2, 0.2, 0.95, h, -d / 2 + 0.05, d / 2 - 0.12);
  },
  /** Something under a dust sheet. Could be a chair. */
  sheeted: (c, w, h, d) => {
    c.drape('sheet', (u, v) => {
      const angle = -u * Math.PI * 2;
      const flare = 1 - v * 0.28 + Math.sin(angle * 9) * 0.035 * (1 - v);
      const closing = v > 0.8 ? (1 - v) / 0.2 : 1;
      const corner = 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle)));
      const reach = Math.min(corner, 1.18) * flare * closing;
      const slump = Math.sin(angle + 0.7) * 0.12 * closing * v;
      return vec(
        Math.cos(angle) * (w / 2 / 1.05) * reach,
        Math.min(v / 0.8, 1) * (h - 0.12 + slump) + (1 - closing) * 0.06,
        Math.sin(angle) * (d / 2 / 1.05) * reach,
      );
    }, 72, 10, 4, h);
  },
  rug: (c, w, _h, d) => {
    c.block('velvet', -w / 2, w / 2, 0, 0.008, -d / 2, d / 2);
    c.block('blanket', -w / 2 + 0.14, w / 2 - 0.14, 0.008, 0.012, -d / 2 + 0.14, d / 2 - 0.14);
  },
};

function carpenterFor(build: SurfaceBuilder, item: Placement): Carpenter {
  const angle = (item.turn * Math.PI) / 2;
  const cos = Math.round(Math.cos(angle));
  const sin = Math.round(Math.sin(angle));
  const y = floorY(item.floor) + item.up;
  const place = (p: Vec3): Vec3 =>
    vec(item.x + p.x * cos + p.z * sin, y + p.y, item.z - p.x * sin + p.z * cos);
  return {
    block: (finish, x0, x1, y0, y1, z0, z1) => {
      const a = place(vec(x0, y0, z0));
      const b = place(vec(x1, y1, z1));
      const box: Box = {
        x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: a.y, y1: b.y,
        z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z),
      };
      build.box(finish, box);
    },
    drape: (finish, point, columns, rows, width, height) =>
      build.patch(finish, (u, v) => place(point(u, v)), columns, rows, width, height, true),
  };
}

export function buildFurniture(scene: Scene): Mesh[] {
  const build = new SurfaceBuilder(skylightAt);
  for (const item of FURNITURE) {
    if (isModel(item.id)) continue;
    const { w, h, d } = BUILT[item.id];
    DESIGNS[item.id](carpenterFor(build, item), w, h, d);
  }
  return build.build(scene, 'furniture');
}
