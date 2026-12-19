import { tau, type Masonry } from '../port/artMesh';
import type { Frontage } from '../port/district';
import type { Plan } from './town';
import { arch, flag, iron, panel, tiledRoof, timber, wallRungs } from './townArchitecture';
import { litRuns, type Palette } from './townStyles';

type Point = [number, number, number];
type Facade = Exclude<Frontage, 'rampart' | 'customs'>;
const linen = 0xffebc3;
const brass = 0xe9b256;

function base(m: Masonry, p: Palette, width: number, height: number, shade: number, flat = false) {
  m.walls(shade, 0, 5, width, 10, wallRungs(0, height, !flat));
  m.box(p.slate, 0, 0.37, 5, width + 0.24, 0.74, 10.18);
  m.box(p.stone, 0, height - 0.15, 5, width + 0.55, 0.32, 10.54);
  if (!flat) tiledRoof(m, width, 10, height, p.tiles, false);
}

function pennant(m: Masonry, p: Palette, x: number, y: number, height: number) {
  panel(m, p.banner, x, y, -0.55, 1.27, height);
  for (const z of [0.24, 0.46]) panel(m, brass, x, y + z, -0.58, 1.28, 0.116);
  m.face(p.banner, [x - 0.64, y, -0.55], [x + 0.64, y, -0.55], [x, y - 0.55, -0.56], [x, y - 0.55, -0.56]);
}

/** A water door and a double loggia. Carved stone lozenges fill the spandrels. */
function palace(m: Masonry, p: Palette, detail: boolean) {
  base(m, p, 37, 14.1, p.plaster[0]!);
  for (const y of [5.21, 10.29]) {
    m.box(p.stone, 0, y, 0, 37.46, 0.36, 1.16);
    m.box(p.slate, 0, y - 0.28, -0.16, 37.1, 0.12, 0.58);
  }
  for (let i = -5; i <= 5; i++) {
    const x = i * 3.32;
    arch(m, x, 0.1, -0.15, 1.32, 3.04, p.stone, detail ? 9 : 5);
    arch(m, x, 5.48, -0.17, 1.23, 2.38, p.stone, detail ? 9 : 5);
    m.face(linen, [x - 1.6, 9.12, -0.14], [x - 1.12, 9.58, -0.14], [x - 1.6, 10.04, -0.14], [x - 2.08, 9.58, -0.14]);
    for (const dx of [-0.67, 0.67]) {
      panel(m, p.stone, x + dx, 11, -0.16, 1.04, 2.31);
      panel(m, iron, x + dx, 11.12, -0.22, 0.81, 2.04);
    }
    if (i === -4 || i === 4) pennant(m, p, x, 3.04, 6.8);
    if (detail) for (let k = -3; k <= 3; k++) m.box(linen, x + k * 0.47, 5.91, -0.64, 0.13, 1.21, 0.17);
  }
  m.box(linen, 0, 6.51, -0.66, 37.4, 0.15, 0.23);
  flag(m, 0, 16.76, 5, 1.26, p.banner);
}

/** Hulls are framed under transverse vaults. Stone ribs follow the barrel roofs. */
function sheds(m: Masonry, p: Palette, detail: boolean) {
  for (let bay = 0; bay < 4; bay++) {
    const x = (bay - 1.5) * 9.24;
    m.walls(p.stone, x, 5, 9.24, 10.3, wallRungs(0, 5.26, false), 0.88);
    const shell = (i: number, z: number, r = 4.62): Point => [
      x - r * Math.cos((i * tau) / 24),
      5.24 + r * Math.sin((i * tau) / 24),
      z,
    ];
    for (let i = 0; i < 12; i++) {
      m.face(
        p.tiles,
        shell(i, -0.18),
        shell(i, 10.31),
        shell(i + 1, 10.31),
        shell(i + 1, -0.18),
        0.88 + 0.12 * Math.sin(i * 0.27),
      );
      m.face(p.stone, [x, 5.24, -0.18], shell(i, -0.18), shell(i + 1, -0.18), [x, 5.24, -0.18]);
      for (const z of detail ? [-0.21, 3.57, 7.44, 10.09] : [-0.21, 10.1])
        m.face(
          p.stone,
          shell(i, z, 4.76),
          shell(i, z + 0.25, 4.76),
          shell(i + 1, z + 0.25, 4.76),
          shell(i + 1, z, 4.76),
        );
    }
    arch(m, x, 0.1, -0.31, 3.75, 4.9, p.stone, detail ? 13 : 7);
    for (const s of [-1, 1]) {
      m.box(p.stone, x + s * 4.28, 2.64, -0.42, 0.71, 5.28, 1.68);
      m.box(p.slate, x + s * 4.28, 0.59, -0.57, 0.82, 1.18, 1.71);
    }
    for (let j = 0; j < 4; j++) panel(m, timber, x, 1.3 + 0.38 * j, -0.39, 4.16 + 0.93 * j, 0.35, 0.72 + 0.08 * j);
    panel(m, timber, x, 4.72, -0.44, 7.65, 0.28);
    panel(m, p.banner, x, 4.91, -0.47, 0.73, 1.57);
    panel(m, brass, x, 5.28, -0.48, 0.77, 0.13);
  }
}

/** Tall gable warehouses with roof hoists and two-storey loading hatches. */
function depot(m: Masonry, p: Palette, detail: boolean) {
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 9.27,
      h = [8.9, 12.4, 11.1, 9.5][i]!;
    m.walls(p.plaster[(i + 2) % p.plaster.length]!, x, 5, 8.94, 10, wallRungs(0, h, true));
    for (const z of [0, 10])
      m.face(p.plaster[1]!, [x - 4.47, h, z], [x + 4.47, h, z], [x, h + 3.41, z], [x, h + 3.41, z]);
    for (const side of [-1, 1]) {
      const eave = x + side * 4.69;
      m.face(
        p.tiles,
        [x, h + 3.56, -0.52],
        [eave, h, -0.52],
        [eave, h, 10.46],
        [x, h + 3.56, 10.46],
        1,
        [1, 0.72, 0.72, 1],
      );
      m.face(timber, [x, h + 3.56, -0.54], [x, h + 3.24, -0.54], [eave, h - 0.32, -0.54], [eave, h, -0.54]);
      m.box(p.stone, x + side * 4.23, h / 2, -0.08, 0.46, h, 0.44);
      for (const y of [2.28, 5.91]) {
        panel(m, p.shutter, x + side * 2.9, y, -0.12, 1.44, 1.81);
        panel(m, iron, x + side * 2.9, y, -0.19, 0.94, 1.8);
      }
    }
    m.box(timber, x, h + 1.11, -0.83, 0.41, 0.38, 3.9);
    m.box(iron, x, h - 0.75, -2.61, 0.062, 3.73, 0.062);
    m.box(timber, x, h - 2.57, -2.61, 0.28, 0.39, 0.29);
    for (const y of [0, 4]) {
      panel(m, iron, x, y, -0.11, 3.26, 3.59);
      for (const s of [-1, 1]) panel(m, p.shutter, x + s * 0.73, y, -0.19, 1.39, 3.33);
      for (const z of [0.58, 2.75]) panel(m, timber, x, y + z, -0.22, 2.96, 0.21);
      m.box(p.stone, x, y, -0.14, 3.78, 0.29, 1.01);
    }
    if (detail) for (let j = -2; j <= 2; j++) panel(m, timber, x + 0.38 * j, h - 0.37, -0.05, 0.17, 0.89);
  }
}

function palm(m: Masonry, x: number, z: number, h: number, detail: boolean) {
  const offset = (v: number) => x + 0.85 * v * v;
  for (let j = 0; j < 6; j++) {
    const s = j / 6;
    m.turn(
      timber,
      offset(s),
      z,
      [
        [s * h, 0.46 - s * 0.2],
        [(s + 1 / 6) * h, 0.4 - s * 0.2],
      ],
      7,
      0.88 + (j % 2) * 0.13,
    );
  }
  for (let i = 0, n = detail ? 16 : 11; i < n; i++) {
    const a = 2.4 * i,
      r = h * (0.34 + 0.035 * (i % 4)),
      lift = 1.28 - (i % 3) * 0.33;
    const tip = (j: number, s: number): Point => {
      const t = j / 5,
        w = s * r * 0.17 * Math.sin(Math.PI * t);
      return [
        offset(0.89) + t * r * Math.cos(a) - w * Math.sin(a),
        h + r * t * (lift - 1.35 * t) - Math.abs(w) * 0.66,
        z + t * r * Math.sin(a) + w * Math.cos(a),
      ];
    };
    for (let j = 0; j < 5; j++)
      for (const side of [-1, 1]) {
        const col = [0x476634, 0x597d3a, 0x506e30][i % 3]!;
        if (j === 0) m.face(col, tip(0, 0), tip(1, side), tip(1, 0), tip(0, 0), 1.08);
        else m.face(col, tip(j, 0), tip(j, side), tip(j + 1, side), tip(j + 1, 0), 1.08 - j * 0.046);
      }
  }
}

/** High garden walls and projecting stone basins at the water's edge. */
function garden(m: Masonry, p: Palette, detail: boolean) {
  base(m, p, 36.9, 5.66, p.plaster[2]!, true);
  for (let i = -4; i <= 4; i++) {
    const x = i * 4;
    arch(m, x, 0.38, -0.16, 1.54, 2.93, p.stone, detail ? 9 : 5);
    if (i % 2 === 0) {
      panel(m, p.shutter, x, 1.01, -0.21, 2.17, 2.03);
      panel(m, brass, x, 1.79, -0.23, 0.41, 0.41);
      m.box(p.stone, x, 0.59, -0.59, 3.09, 1.18, 1.78);
      m.box(p.copper, x, 1.21, -0.78, 2.48, 0.08, 1.08);
    }
    m.box(p.stone, x, 6.11, 0.22, 0.52, 0.97, 0.56);
  }
  m.box(p.stone, 0, 6.58, 0.22, 37.21, 0.27, 0.39);
  for (const [x, z, h] of [
    [-13, 5.7, 12],
    [-4.7, 2.1, 8],
    [6.3, 5.4, 14],
    [13, 1.9, 9.7],
  ] as const)
    m.place(x, z, 0, () => palm(m, 0, 0, h, detail), 5.62);
}

/** Low vaulted shops, tiled parapet and awnings stretched out over the market. */
function souk(m: Masonry, p: Palette, detail: boolean) {
  base(m, p, 37, 7.25, p.plaster[1]!, true);
  for (let i = -2; i <= 2; i++) {
    const x = 7.24 * i;
    m.turn(
      p.stone,
      x,
      4.7,
      [
        [7.25, 3.49],
        [8.06, 3.49],
        [8.61, 3.26],
        [9.71, 2.38],
        [10.24, 1.34],
        [10.51, 0],
      ],
      detail ? 20 : 12,
    );
    m.turn(
      brass,
      x,
      4.7,
      [
        [10.46, 0.18],
        [11.3, 0.04],
      ],
      5,
    );
    for (const dx of [-1.61, 1.61]) arch(m, x + dx, 0, -0.14, 1.29, 3.7, p.stone, detail ? 9 : 5);
    for (let j = 0; j < 9; j++) {
      const left = x - 3.39 + j * 0.754,
        colour = j % 2 ? linen : i % 2 ? p.shutter : p.banner;
      m.face(colour, [left, 3.16, -3.3], [left + 0.75, 3.16, -3.3], [left + 0.75, 5.13, -0.23], [left, 5.13, -0.23]);
      panel(m, colour, left + 0.375, 2.84, -3.3, 0.75, 0.32);
    }
    panel(m, p.shutter, x, 6.11, -0.1, 7.2, 0.69);
    for (let j = -4; j <= 4; j++) {
      const a = x + j * 0.75;
      m.face(linen, [a - 0.29, 6.47, -0.15], [a, 6.18, -0.15], [a + 0.29, 6.47, -0.15], [a, 6.76, -0.15]);
    }
    for (const dx of [-3.23, 3.23]) m.box(timber, x + dx, 1.61, -3.23, 0.14, 3.22, 0.14);
  }
}

/** Double rows of painted timber-supported oriels over the covered courtyard. */
function han(m: Masonry, p: Palette) {
  base(m, p, 37, 12.3, p.plaster[0]!);
  for (let i = -3; i <= 3; i++) {
    const x = i * 5.22,
      reach = i % 2 ? 2.16 : 0.76;
    arch(m, x, 0.12, -0.11, 2.01, 2.41, p.stone, 7);
    m.box(p.plaster[(i + 5) % p.plaster.length]!, x, 8.78, -reach / 2, 4.95, 6.91, reach);
    for (const y of [5.24, 8.57, 11.87]) m.box(timber, x, y, -reach / 2, 5.16, 0.33, reach + 0.64);
    for (const s of [-1, 1]) {
      m.box(timber, x + 2.36 * s, 8.57, -reach, 0.24, 6.77, 0.27);
      m.face(
        timber,
        [x + 1.61 * s, 3.78, 0],
        [x + 1.61 * s, 5.2, -reach],
        [x + 1.61 * s, 5.25, -reach + 0.57],
        [x + 1.61 * s, 4.13, 0],
      );
    }
    for (const dx of [-1.34, 0, 1.34]) {
      for (const y of [6.15, 9.27]) {
        panel(m, p.shutter, x + dx, y, -reach - 0.11, 1.13, 2.16);
        panel(m, iron, x + dx, y, -reach - 0.13, 0.84, 2.16);
        panel(m, linen, x + dx, y + 1.29, -reach - 0.19, 1.15, 0.12);
      }
    }
    m.place(x, -reach, 0, () => tiledRoof(m, 4.88, reach + 1, 12.31, p.tiles, false));
  }
}

/** A broad stone pediment over a deep, shaded promenade. */
function stoa(m: Masonry, p: Palette) {
  base(m, p, 37, 9.3, p.slate, true);
  for (let i = 0; i < 5; i++) m.box(p.stone, 0, 0.17 + i * 0.33, -2.74 + i * 0.41, 37.5, 0.34, 4.24 - i * 0.52);
  for (let i = -6; i <= 6; i++) {
    const x = 2.89 * i;
    m.turn(
      p.stone,
      x,
      -2.61,
      [
        [1.65, 0.88],
        [1.92, 0.88],
        [2.28, 0.62],
        [7.6, 0.48],
        [7.98, 0.8],
      ],
      9,
      1,
      [0.74, 1, 1, 1, 0.74],
    );
    m.box(p.stone, x, 8.14, -2.61, 1.74, 0.34, 1.71);
    if (i % 2 === 0) pennant(m, p, x, 3.02, 4.81);
  }
  m.box(p.stone, 0, 8.84, -1.18, 37.72, 1.21, 4.91);
  for (let j = -18; j <= 18; j++) panel(m, p.shutter, j, 8.51, -3.68, 0.56, 0.77);
  m.face(p.plaster[1]!, [-18.68, 9.43, -3.6], [18.68, 9.43, -3.6], [0, 13.85, -3.6], [0, 13.85, -3.6]);
  for (const s of [-1, 1]) {
    m.face(p.tiles, [0, 14, -3.87], [s * 18.96, 9.61, -3.87], [s * 18.96, 9.61, 10.21], [0, 14, 10.21]);
    m.face(p.stone, [0, 14, -3.86], [s * 18.96, 9.61, -3.86], [s * 18.96, 9.12, -3.86], [0, 13.52, -3.86]);
  }
}

/** Reefed canvas on the two windmills. Spar positions remain fixed in every LOD. */
function mills(m: Masonry, p: Palette) {
  for (const s of [-1, 1]) {
    const x = s * 8.92,
      h = s === 1 ? 10.73 : 12.67;
    m.turn(
      p.plaster[0]!,
      x,
      5,
      [
        [0, 4.49],
        [1.1, 4.33],
        [h - 0.51, 3.6],
        [h, 3.79],
        [h, 0],
      ],
      16,
      0.96,
      [0.7, 1, 1, 0.7, 1],
    );
    m.turn(
      p.tiles,
      x,
      5,
      [
        [h, 4.46],
        [h + 0.51, 4.31],
        [h + 3.74, 0.91],
        [h + 4.27, 0],
      ],
      16,
    );
    arch(m, x, 0.05, 0.39, 1.06, 2.12, p.stone, 7);
    panel(m, p.shutter, x, 4.72, 0.71, 0.96, 1.41);
    m.box(timber, x, h, 0.61, 0.59, 0.63, 2.67);
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.13 * s) * tau) / 8;
      const tip = (r: number, w: number, z: number): Point => [
        x + r * Math.cos(a) - w * Math.sin(a),
        h + r * Math.sin(a) + w * Math.cos(a),
        z,
      ];
      m.face(timber, tip(0, -0.094, -0.64), tip(8, -0.094, -0.64), tip(8, 0.094, -0.64), tip(0, 0.094, -0.64));
      m.face(
        linen,
        tip(2.07, 0.08, -0.635),
        tip(7.84, 0.08, -0.635),
        tip(7.59, 1.42, -0.19),
        tip(5.41, 0.84, -0.36),
        0.94 + (i % 2) * 0.06,
      );
      m.face(timber, tip(7.91, -0.04, -0.65), tip(5.59, 5.55, -0.65), tip(5.65, 5.6, -0.65), tip(7.99, 0.04, -0.65));
    }
    m.box(timber, x, h, -0.67, 0.74, 0.72, 0.31);
    flag(m, x, h + 4.08, 5, 0.82, p.banner);
  }
}

const builds: Record<Facade, (m: Masonry, p: Palette, detail: boolean) => void> = {
  palazzo: palace,
  sheds,
  depot,
  mills,
  souk,
  han,
  garden,
  stoa,
};

/** The two plots beyond the walkable quay are each 38 metres wide. */
export function waterfrontFront(m: Masonry, glass: Masonry, plan: Plan, front: Facade, x: number, detail: boolean) {
  const z = 1.65;
  m.place(x, z, 0, () => builds[front](m, plan.palette, detail));
  if (front !== 'palazzo' && front !== 'han') return;
  const rooms = litRuns(plan.streets.seed, x, z, 2, 7);
  for (let i = -3; i <= 3; i++)
    if (rooms[i + 3]) {
      if (front === 'palazzo') panel(glass, 0xffdb94, x + i * 3.32 + 0.67, 11.24, z - 0.24, 0.79, 1.78);
      else panel(glass, 0xffdb94, x + i * 5.22, 9.31, z - (i % 2 ? 2.16 : 0.76) - 0.16, 0.78, 1.18);
    }
}
