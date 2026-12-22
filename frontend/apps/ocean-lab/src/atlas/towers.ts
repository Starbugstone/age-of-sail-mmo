import { tau, type Masonry } from '../port/masonry';
import { iron, panel } from './townArchitecture';
import { mix, occlusion, type Palette } from './townStyles';

/**
 * Bell towers and minarets. A sailor knows a coast by them before anything else, so every
 * building tradition has its own: the shape is chosen in `regions.ts` or by a city profile.
 * Each stands at the origin with its foot at `foot` and is `h` metres tall to its cornice.
 */
export type TowerForm =
  // Bell towers
  | 'campanile' // Venice: a plain brick shaft, a white belfry and a green spire
  | 'striped' // Liguria and Tuscany: bands of dark and pale marble under an octagon
  | 'cage' // Provence: a square stone tower with the bell in an iron cage
  | 'octagon' // Catalonia and Valencia: a tall eight-sided tower with a flat top
  | 'giralda' // Andalusia: a minaret that was given bells
  | 'majolica' // Naples: storeys that step in under a glazed bulb
  | 'baroque' // Sicily and Malta: a stone tower under a small dome
  | 'arcaded' // Dalmatia and Rome: open arcades storey over storey
  | 'bellcote' // Greece: a white wall of arches, a bell in each
  | 'noble' // A family's tall blank tower with battlements
  // Minarets
  | 'pencil' // Ottoman: a slim round shaft, galleries and a lead cone
  | 'square' // The Maghreb: a square shaft with a lantern and a band of green tile
  | 'eight' // Tunis and Tripoli: an eight-sided shaft, a roofed gallery, a green cone
  | 'tiered' // Egypt: square, then eight-sided, then round, under a bulb
  | 'balcony'; // The Levant: a square shaft with a roofed balcony

export interface TowerLook {
  wall?: number;
  trim?: number;
  roof?: number;
}

const gilt = 0xd6a147;

/** Four slopes that meet in a point. */
export function pyramid(m: Masonry, color: number, w: number, y: number, h: number, shade = 1) {
  const a = w / 2;
  const slope = [occlusion.roofEave, occlusion.roofEave, 1, 1];
  for (let side = 0; side < 4; side++)
    m.place(0, 0, (side * Math.PI) / 2, () =>
      m.face(color, [-a, y, -a], [a, y, -a], [0, y + h, 0], [0, y + h, 0], shade * (side % 2 ? 0.93 : 1), slope),
    );
}

/** A dark opening with a pointed head: reads as an arch from the sea for two faces. */
export function opening(m: Masonry, x: number, y: number, z: number, w: number, h: number, color = iron) {
  const a = w / 2,
    s = y + h - a;
  m.openings.push(m.quads);
  m.face(color, [x - a, y, z], [x + a, y, z], [x + a, s, z], [x - a, s, z], 1.25);
  m.face(color, [x - a, s, z], [x + a, s, z], [x + a * 0.45, y + h, z], [x - a * 0.45, y + h, z], 1);
}

/** The same row of openings on each of `sides` fronts `r` metres from the middle. */
export function belfryOpenings(m: Masonry, sides: number, r: number, y: number, n: number, w: number, h: number) {
  for (let side = 0; side < sides; side++)
    m.place(0, 0, ((side + (sides === 4 ? 0 : 0.5)) * tau) / sides, () => {
      for (let i = 0; i < n; i++) opening(m, (i - (n - 1) / 2) * w * 1.55, y, -r - 0.07, w, h);
    });
}

/** A square block that darkens at its foot and under its lip. */
export function block(m: Masonry, color: number, w: number, low: number, high: number, shade = 1, below = low, l = w) {
  const rungs: [number, number][] = [
    [below, occlusion.foot],
    [low + Math.min(2.4, (high - low) * 0.3), 1],
    [high - Math.min(1.2, (high - low) * 0.2), 1],
    [high, 0.8],
  ];
  m.walls(color, 0, 0, w, l, rungs, shade);
}

/** A great wall in courses: repaired, weathered and rebuilt, so no two bands are one tone. */
export function rampart(m: Masonry, color: number, w: number, top: number, below: number, l = w, shade = 1, bands = 4) {
  let low = below;
  for (let i = 0; i < bands; i++) {
    const high = i === bands - 1 ? top : (top * (i + 0.8 + 0.3 * Math.sin(i * 5 + w))) / bands;
    if (high <= low) continue;
    const worn = mix(color, i % 2 ? 0x8d7a5e : 0xfff1d4, i % 2 ? 0.13 : 0.1);
    const foot = i ? 0.95 : occlusion.foot,
      head = i === bands - 1 ? 0.84 : 1;
    m.walls(
      worn,
      0,
      0,
      w,
      l,
      [
        [low, foot],
        [high, head],
      ],
      shade * (0.97 + 0.05 * Math.sin(i * 2.7 + l)),
    );
    low = high;
  }
}

/** A cornice: a pale lip round a square shaft. */
export function lip(m: Masonry, color: number, w: number, y: number, h = 0.5, l = w) {
  m.box(color, 0, y + h / 2, 0, w, h, l);
}

/** Ring round a turned shaft, with a flat top. */
export function ring(m: Masonry, color: number, r: number, y: number, h: number, sides: number, out = 1.14) {
  m.turn(
    color,
    0,
    0,
    [
      [y - h * 0.8, r],
      [y, r * out],
      [y + h, r * out],
      [y + h, 0],
    ],
    sides,
    1,
    [0.72, 0.86, 1, 1],
  );
}

/** A dome that may bulge or flatten: `tall` is its height against its radius. */
export function vault(
  m: Masonry,
  color: number,
  y: number,
  r: number,
  tall: number,
  sides: number,
  bulge = 0,
  rib?: number,
) {
  const steps = sides > 10 ? 6 : 3;
  const profile: [number, number][] = [];
  const shades: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i * Math.PI) / 2 / steps;
    profile.push([y + r * tall * Math.sin(a), r * (Math.cos(a) + bulge * Math.sin(2 * a))]);
    shades.push(0.82 + 0.18 * Math.sin(a));
  }
  profile[steps]![1] = 0;
  m.turn(color, 0, 0, profile, sides, 1, shades);
  if (rib === undefined) return;
  for (let k = 0; k < 8; k++) {
    const angle = (k * tau) / 8,
      n = 0.055;
    const at = (i: number, t: number): [number, number, number] => {
      const [h, w] = profile[i]!;
      return [Math.cos(angle + t) * (w * 1.02 + 0.05), h + 0.05, Math.sin(angle + t) * (w * 1.02 + 0.05)];
    };
    for (let i = 0; i < steps; i++) m.face(rib, at(i, -n), at(i, n), at(i + 1, n), at(i + 1, -n));
  }
}

export function finial(m: Masonry, y: number, size: number) {
  m.turn(
    gilt,
    0,
    0,
    [
      [y, 0.1 * size],
      [y + 0.5 * size, 0.28 * size],
      [y + 0.8 * size, 0.08 * size],
      [y + 1.2 * size, 0.18 * size],
      [y + 1.9 * size, 0],
    ],
    5,
  );
}

function shaft(m: Masonry, color: number, r: number, foot: number, top: number, sides: number, taper = 1, shade = 1) {
  m.turn(
    color,
    0,
    0,
    [
      [foot, r],
      [Math.min(2.4, top * 0.2), r],
      [top - 0.8, r * taper],
      [top, r * taper],
    ],
    sides,
    shade,
    [occlusion.foot, 1, 1, 0.82],
  );
}

export function tower(
  m: Masonry,
  p: Palette,
  form: TowerForm,
  w: number,
  h: number,
  lod: number,
  foot = -1,
  look: TowerLook = {},
) {
  const near = lod < 2;
  const stone = look.trim ?? p.stone;
  switch (form) {
    case 'campanile': {
      const brick = look.wall ?? 0xb0563b,
        roof = look.roof ?? p.copper;
      const belfry = h - w * 1.5;
      block(m, brick, w, 0, belfry, 0.98, foot);
      if (near)
        for (let side = 0; side < 4; side++)
          m.place(0, 0, (side * Math.PI) / 2, () => {
            // Shallow pilasters run the whole height, as on the tower of Saint Mark.
            for (const u of [-0.44, -0.15, 0.15, 0.44])
              m.box(mix(brick, stone, 0.16), u * w, belfry / 2, -w / 2 - 0.1, w * 0.1, belfry, 0.35);
            for (const t of [0.3, 0.52, 0.72]) panel(m, iron, w * 0.29, belfry * t, -w / 2 - 0.05, w * 0.06, w * 0.24);
          });
      lip(m, stone, w * 1.14, belfry, 0.7);
      block(m, stone, w * 0.96, belfry + 0.7, h, 1);
      belfryOpenings(m, 4, w * 0.48, belfry + 1.1, near ? 3 : 1, near ? w * 0.19 : w * 0.5, w * 0.95);
      lip(m, stone, w * 1.16, h, 0.6);
      block(m, brick, w * 0.86, h + 0.6, h + w * 0.72, 1);
      lip(m, stone, w * 0.94, h + w * 0.72, 0.35);
      pyramid(m, roof, w * 0.94, h + w * 0.72 + 0.35, w * 1.75);
      finial(m, h + w * 2.45, w * 0.28);
      return;
    }
    case 'striped': {
      const pale = look.wall ?? 0xf0e8da,
        dark = look.trim ?? 0x4b5250;
      const bands = near ? Math.max(6, Math.round(h / 3.4)) : 5;
      for (let i = 0; i < bands; i++) {
        const a = (i * h) / bands,
          b = ((i + 1) * h) / bands;
        m.walls(
          pale,
          0,
          0,
          w,
          w,
          [
            [i ? a : foot, i ? 1 : occlusion.foot],
            [a + (b - a) * 0.62, 1],
          ],
          1,
        );
        m.walls(
          dark,
          0,
          0,
          w * 1.012,
          w * 1.012,
          [
            [a + (b - a) * 0.62, 1],
            [b, 1],
          ],
          1,
        );
      }
      if (near)
        for (const t of [0.42, 0.62, 0.82]) belfryOpenings(m, 4, w * 0.506, h * t, t > 0.7 ? 3 : 2, w * 0.17, h * 0.13);
      lip(m, pale, w * 1.12, h, 0.7);
      shaft(m, pale, w * 0.42, h, h + w * 0.8, 8);
      belfryOpenings(m, 8, w * 0.39, h + w * 0.18, 1, w * 0.17, w * 0.5);
      m.turn(
        look.roof ?? p.slate,
        0,
        0,
        [
          [h + w * 0.8, w * 0.5],
          [h + w * 1.9, 0],
        ],
        8,
      );
      finial(m, h + w * 1.85, w * 0.24);
      return;
    }
    case 'cage': {
      const wall = look.wall ?? stone;
      block(m, wall, w, 0, h, 1, foot);
      for (const t of near ? [0.36, 0.68] : []) lip(m, stone, w * 1.08, h * t, 0.4);
      belfryOpenings(m, 4, w / 2, h * 0.73, near ? 2 : 1, w * 0.2, h * 0.18);
      lip(m, stone, w * 1.16, h, 0.6);
      // The mistral blows straight through an iron cage and leaves the bell where it is.
      const r = w * 0.36,
        top = h + w * 0.95;
      const ribs = near ? 8 : 4;
      for (let i = 0; i < ribs; i++)
        m.place(0, 0, (i * tau) / ribs, () => {
          m.box(iron, 0, (h + top) / 2, -r, 0.2, top - h, 0.2);
          m.face(iron, [-0.12, top, -r], [0.12, top, -r], [0.08, top + r * 1.25, 0], [-0.08, top + r * 1.25, 0]);
        });
      if (near)
        for (const y of [h + 0.7, top - 0.1])
          m.turn(
            iron,
            0,
            0,
            [
              [y, r * 1.04],
              [y + 0.24, r * 1.04],
            ],
            8,
          );
      m.turn(
        0x8a6b35,
        0,
        0,
        [
          [h + w * 0.28, r * 0.62],
          [h + w * 0.5, r * 0.4],
          [h + w * 0.74, 0],
        ],
        7,
      );
      m.box(iron, 0, top + r * 1.25 + w * 0.13, 0, 0.16, w * 0.3, 0.16);
      return;
    }
    case 'octagon': {
      const wall = look.wall ?? stone,
        r = w * 0.56;
      shaft(m, wall, r, foot, h, 8);
      const bands = near ? [0.24, 0.46, 0.68] : [0.68];
      for (const t of bands)
        m.turn(
          stone,
          0,
          0,
          [
            [h * t, r * 1.02],
            [h * t + 0.2, r * 1.08],
            [h * t + 0.6, r * 1.08],
            [h * t + 0.7, r],
          ],
          8,
          1.03,
        );
      belfryOpenings(m, 8, r * 0.924, h * 0.72, 1, r * 0.36, h * 0.2);
      if (near)
        for (let i = 0; i < 8; i++)
          m.place(0, 0, (i * tau) / 8 + Math.PI / 2, () =>
            m.box(stone, 0, h * 0.52, -r * 0.985, r * 0.16, h * 1.04, r * 0.16),
          );
      ring(m, stone, r, h, 0.9, 8);
      if (near)
        for (let i = 0; i < 16; i++)
          m.place(0, 0, ((i + 0.5) * tau) / 16, () => m.box(stone, 0, h + 1.5, -r * 1.04, r * 0.2, 1.3, 0.4));
      if (look.roof !== undefined)
        m.turn(
          look.roof,
          0,
          0,
          [
            [h + 0.9, r * 0.8],
            [h + r * 2.2, 0],
          ],
          8,
        );
      else {
        block(m, wall, r * 0.6, h + 0.9, h + 4, 1);
        opening(m, 0, h + 1.7, -r * 0.3 - 0.08, r * 0.3, 2);
      }
      return;
    }
    case 'giralda': {
      const brick = look.wall ?? 0xe2b67f,
        roof = look.roof ?? 0x3f7c74;
      const body = h * 0.72;
      block(m, brick, w, 0, body, 1, foot);
      if (near)
        for (let side = 0; side < 4; side++)
          m.place(0, 0, (side * Math.PI) / 2, () => {
            for (const u of [-0.28, 0.28]) {
              // Panels of brick lattice, left from the minaret.
              panel(m, mix(brick, 0x9a5a35, 0.35), u * w, body * 0.42, -w / 2 - 0.05, w * 0.26, body * 0.46);
              opening(m, u * w, body * 0.62, -w / 2 - 0.09, w * 0.1, body * 0.1);
            }
            for (const t of [0.24, 0.48, 0.74]) opening(m, 0, body * t, -w / 2 - 0.09, w * 0.15, body * 0.11);
          });
      lip(m, lightStone, w * 1.12, body, 0.6);
      block(m, lightStone, w * 0.9, body + 0.6, h, 1);
      belfryOpenings(m, 4, w * 0.45, body + 1.1, near ? 3 : 1, w * 0.18, (h - body) * 0.7);
      lip(m, lightStone, w * 1.02, h, 0.5);
      block(m, lightStone, w * 0.56, h + 0.5, h + w * 0.5, 1);
      belfryOpenings(m, 4, w * 0.28, h + 0.8, 1, w * 0.2, w * 0.34);
      pyramid(m, roof, w * 0.66, h + w * 0.5, w * 0.72);
      finial(m, h + w * 1.18, w * 0.26);
      return;
    }
    case 'majolica': {
      const wall = look.wall ?? p.plaster[1]!,
        roof = look.roof ?? 0xd9a838;
      const levels = [0.4, 0.68, 0.86, 1];
      let low = 0;
      for (const [i, t] of levels.entries()) {
        const size = w * (1 - i * 0.13),
          high = h * t;
        block(m, i % 2 ? stone : wall, size, low, high, 1, i ? low : foot);
        lip(m, stone, size * 1.13, high, 0.5);
        belfryOpenings(m, 4, size / 2, low + (high - low) * 0.3, 1, size * 0.34, (high - low) * 0.52);
        low = high + 0.5;
      }
      const r = w * 0.32;
      m.turn(
        stone,
        0,
        0,
        [
          [low, r],
          [low + r * 0.8, r],
        ],
        8,
      );
      vault(m, roof, low + r * 0.8, r * 1.02, 1.5, near ? 12 : 8, 0.24, near ? 0x3f7a55 : undefined);
      finial(m, low + r * 2.25, w * 0.26);
      return;
    }
    case 'baroque': {
      const wall = look.wall ?? stone,
        roof = look.roof ?? p.copper;
      const belfry = h * 0.7;
      block(m, wall, w, 0, belfry, 1, foot);
      lip(m, stone, w * 1.16, belfry, 0.8);
      if (near) {
        lip(m, stone, w * 1.08, h * 0.36, 0.5);
        for (let i = 0; i < 4; i++)
          m.place(0, 0, (i * Math.PI) / 2, () => {
            for (const u of [-0.42, 0.42]) m.box(stone, u * w, belfry / 2, -w / 2 - 0.12, w * 0.12, belfry, 0.4);
            panel(m, iron, 0, h * 0.18, -w / 2 - 0.06, w * 0.2, w * 0.34);
          });
      }
      block(m, wall, w * 0.86, belfry + 0.8, h, 1);
      belfryOpenings(m, 4, w * 0.43, belfry + 1.3, 1, w * 0.4, (h - belfry) * 0.72);
      lip(m, stone, w, h, 0.6);
      m.turn(
        stone,
        0,
        0,
        [
          [h + 0.6, w * 0.36],
          [h + w * 0.26, w * 0.36],
        ],
        8,
      );
      vault(m, roof, h + w * 0.26, w * 0.37, 1.15, near ? 12 : 8, 0.12);
      block(m, stone, w * 0.14, h + w * 0.66, h + w * 0.92, 1);
      finial(m, h + w * 0.9, w * 0.26);
      return;
    }
    case 'arcaded': {
      const wall = look.wall ?? stone;
      const levels = near ? 5 : 3;
      for (let i = 0; i < levels; i++) {
        const a = (h * (i + 0.3 * Number(i > 0))) / (levels + 0.3),
          b = (h * (i + 1.3)) / (levels + 0.3);
        const size = w * (1 - 0.05 * i);
        block(m, wall, size, a, b, 1, i ? a : foot);
        lip(m, stone, size * 1.1, b - 0.2, 0.45);
        if (i) belfryOpenings(m, 4, size / 2, a + (b - a) * 0.2, near ? 2 : 1, size * 0.25, (b - a) * 0.62);
        else panel(m, iron, 0, 0, -size / 2 - 0.06, w * 0.24, 3);
      }
      pyramid(m, look.roof ?? p.tiles, w * 0.86, h, w * 1.25);
      finial(m, h + w * 1.2, w * 0.24);
      return;
    }
    case 'bellcote': {
      const wall = look.wall ?? 0xfaf6ec,
        thick = w * 0.42;
      block(m, wall, w, 0, h * 0.56, 1, foot, thick * 1.2);
      const rows = [
        [h * 0.56, 2],
        [h * 0.8, 1],
      ] as const;
      for (const [y, n] of rows) {
        const wide = n === 2 ? w : w * 0.52,
          high = h * 0.22;
        for (let i = 0; i <= n; i++)
          m.box(wall, wide * (i / n - 0.5) * 0.88, y + high / 2, 0, wide * (n === 2 ? 0.16 : 0.24), high, thick);
        m.box(wall, 0, y + high, 0, wide, h * 0.045, thick * 1.1);
        for (let i = 0; i < n; i++)
          m.turn(
            0x8a6b35,
            (i - (n - 1) / 2) * wide * 0.44,
            0,
            [
              [y + high * 0.36, w * 0.1],
              [y + high * 0.7, w * 0.05],
              [y + high * 0.94, 0],
            ],
            6,
          );
      }
      m.box(0xf5efe2, 0, h * 1.1, 0, 0.16, h * 0.12, 0.16);
      m.box(0xf5efe2, 0, h * 1.12, 0, w * 0.16, 0.16, 0.16);
      return;
    }
    case 'noble': {
      const wall = look.wall ?? mix(stone, 0x9b6a48, 0.35);
      block(m, wall, w, 0, h, 0.97, foot);
      if (near)
        for (let side = 0; side < 4; side++)
          m.place(0, 0, (side * Math.PI) / 2, () => {
            for (const t of [0.3, 0.52, 0.76])
              opening(m, w * (t > 0.5 ? 0.16 : -0.14), h * t, -w / 2 - 0.06, w * 0.11, w * 0.3);
          });
      m.walls(
        wall,
        0,
        0,
        w * 1.16,
        w * 1.16,
        [
          [h, 0.7],
          [h + w * 0.26, 1],
        ],
        1,
      );
      const n = near ? 4 : 2;
      for (let side = 0; side < 4; side++)
        m.place(0, 0, (side * Math.PI) / 2, () => {
          for (let i = 0; i < n; i++)
            m.box(wall, w * 1.1 * ((i + 0.5) / n - 0.5), h + w * 0.36, -w * 0.54, (w * 0.6) / n, w * 0.24, w * 0.1);
        });
      return;
    }
    case 'pencil': {
      const wall = look.wall ?? 0xeee4d0,
        lead = look.roof ?? 0x76848c;
      const sides = near ? 12 : 7,
        r = w * 0.3;
      block(m, wall, w, 0, h * 0.13, 1, foot);
      m.turn(
        wall,
        0,
        0,
        [
          [h * 0.13, w * 0.52],
          [h * 0.2, r],
          [h * 0.98, r * 0.88],
        ],
        sides,
      );
      const galleries = h > 44 ? [0.52, 0.76] : [0.7];
      for (const t of galleries) {
        m.turn(
          stone,
          0,
          0,
          [
            [h * t - r * 1.5, r],
            [h * t, r * 1.72],
            [h * t + r * 0.8, r * 1.72],
            [h * t + r * 0.8, r * 0.9],
          ],
          sides,
          1,
          [0.62, 0.84, 1, 1],
        );
      }
      m.turn(
        lead,
        0,
        0,
        [
          [h * 0.98, r * 1.18],
          [h * 0.98 + r * 2.2, r * 0.62],
          [h * 0.98 + r * 6, 0],
        ],
        sides,
      );
      finial(m, h * 0.98 + r * 5.6, w * 0.22);
      return;
    }
    case 'square': {
      const wall = look.wall ?? 0xf7eedb,
        green = look.roof ?? p.copper;
      block(m, wall, w, 0, h, 1, foot);
      if (near)
        for (let side = 0; side < 4; side++)
          m.place(0, 0, (side * Math.PI) / 2, () => {
            // Lattice of interlaced arches, tinted by its own shade.
            panel(m, mix(wall, 0xb98a55, 0.5), 0, h * 0.5, -w / 2 - 0.05, w * 0.66, h * 0.3);
            for (const u of [-0.2, 0, 0.2]) opening(m, u * w, h * 0.54, -w / 2 - 0.1, w * 0.12, h * 0.2);
            opening(m, 0, h * 0.24, -w / 2 - 0.07, w * 0.16, h * 0.12);
          });
      m.box(green, 0, h * 0.89, 0, w * 1.03, h * 0.055, w * 1.03);
      lip(m, stone, w * 1.08, h - 0.2, 0.5);
      if (near)
        for (let side = 0; side < 4; side++)
          m.place(0, 0, (side * Math.PI) / 2, () => {
            for (let i = 0; i < 4; i++) {
              const x = w * ((i + 0.5) / 4 - 0.5);
              m.face(
                wall,
                [x - w * 0.1, h + 0.3, -w / 2],
                [x + w * 0.1, h + 0.3, -w / 2],
                [x, h + w * 0.28, -w / 2],
                [x, h + w * 0.28, -w / 2],
              );
            }
          });
      block(m, wall, w * 0.46, h + 0.3, h + w * 0.86, 1);
      belfryOpenings(m, 4, w * 0.23, h + w * 0.24, 1, w * 0.17, w * 0.42);
      m.box(green, 0, h + w * 0.82, 0, w * 0.5, w * 0.1, w * 0.5);
      vault(m, wall, h + w * 0.87, w * 0.22, 1.1, 8);
      finial(m, h + w * 1.08, w * 0.34);
      return;
    }
    case 'eight': {
      const wall = look.wall ?? 0xf6eddc,
        green = look.roof ?? 0x2f7f5a;
      const r = w * 0.44;
      block(m, wall, w, 0, h * 0.16, 1, foot);
      shaft(m, wall, r, h * 0.16, h, 8, 0.97);
      if (near) {
        belfryOpenings(m, 8, r * 0.905, h * 0.42, 1, r * 0.3, h * 0.14);
        belfryOpenings(m, 8, r * 0.9, h * 0.72, 1, r * 0.3, h * 0.12);
        for (const t of [0.36, 0.62])
          m.turn(
            green,
            0,
            0,
            [
              [h * t, r * 1.02],
              [h * t + 0.7, r * 1.02],
            ],
            8,
          );
      }
      ring(m, stone, r, h, 0.6, 8, 1.42);
      // A wooden gallery under its own ring of green tiles shades the muezzin.
      for (let i = 0; i < 8; i++)
        m.place(0, 0, (i * tau) / 8, () => m.box(0x6d4a30, 0, h + 1.9, -r * 1.3, 0.22, 2.7, 0.22));
      m.turn(
        green,
        0,
        0,
        [
          [h + 3.2, r * 1.5],
          [h + 4.4, r * 0.62],
        ],
        8,
      );
      shaft(m, wall, r * 0.6, h + 0.6, h + 7, 8);
      m.turn(
        green,
        0,
        0,
        [
          [h + 7, r * 0.78],
          [h + 7 + r * 2.1, 0],
        ],
        8,
      );
      finial(m, h + 6.8 + r * 2, w * 0.24);
      return;
    }
    case 'tiered': {
      const wall = look.wall ?? 0xe6c896,
        red = 0xb9774f;
      const a = h * 0.44,
        b = h * 0.74;
      block(m, wall, w, 0, a, 1, foot);
      if (near)
        for (let i = 1; i < 7; i++)
          m.walls(
            red,
            0,
            0,
            w * 1.008,
            w * 1.008,
            [
              [(a * i) / 7, 1],
              [(a * (i + 0.42)) / 7, 1],
            ],
            1,
          );
      belfryOpenings(m, 4, w / 2, a * 0.6, 1, w * 0.26, a * 0.3);
      // Each storey leaves a gallery on corbels round the slimmer one above it.
      ring(m, stone, w * 0.5, a, 0.9, 8, 1.26);
      shaft(m, wall, w * 0.37, a, b, 8);
      belfryOpenings(m, 8, w * 0.34, a + (b - a) * 0.3, 1, w * 0.13, (b - a) * 0.45);
      ring(m, stone, w * 0.37, b, 0.8, 8, 1.42);
      shaft(m, wall, w * 0.22, b, h, near ? 10 : 6);
      ring(m, stone, w * 0.22, h, 0.6, 8, 1.5);
      vault(m, wall, h + 0.6, w * 0.22, 1.9, 10, 0.3);
      finial(m, h + w * 0.4 + 0.5, w * 0.3);
      return;
    }
    case 'balcony': {
      const wall = look.wall ?? p.plaster[0]!;
      block(m, wall, w, 0, h, 1, foot);
      if (near) {
        for (let i = 1; i < 6; i++)
          m.walls(
            0x6b6256,
            0,
            0,
            w * 1.006,
            w * 1.006,
            [
              [(h * i) / 6.4, 1],
              [(h * (i + 0.3)) / 6.4, 1],
            ],
            1,
          );
        belfryOpenings(m, 4, w / 2, h * 0.52, 1, w * 0.2, h * 0.14);
      }
      m.walls(
        stone,
        0,
        0,
        w * 1.42,
        w * 1.42,
        [
          [h, 0.7],
          [h + 0.9, 1],
        ],
        1,
      );
      for (const x of [-1, 1])
        for (const z of [-1, 1]) m.box(0x6d4a30, x * w * 0.62, h + 2.1, z * w * 0.62, 0.24, 2.6, 0.24);
      pyramid(m, look.roof ?? 0x8c5a3a, w * 1.6, h + 3.3, w * 0.36);
      shaft(m, wall, w * 0.28, h + 0.9, h + 6.4, 8);
      vault(m, look.roof ?? p.copper, h + 6.4, w * 0.32, 1.2, 8, 0.16);
      finial(m, h + 6.3 + w * 0.36, w * 0.28);
    }
  }
}
const lightStone = 0xf3e3c4;
