import { tau, type Masonry } from '../port/masonry';
import * as shore from './shoreArt';
import { gable, hip, merlons, slab, type Stand } from './shoreArt';
import { cypress, flag } from './townArchitecture';
import {
  belfryOpenings,
  block,
  finial,
  lip,
  opening,
  pyramid,
  rampart,
  tower,
  vault,
  type TowerForm,
  type TowerLook,
} from './towers';
import { mix, occlusion } from './townStyles';

/**
 * The great buildings that tell one big port from the next. A city profile lists them with
 * their place, size and colours; `settlement.ts` finds the ground and this file draws them.
 * They are larger than life on purpose: from the anchorage a dome has to stand well clear of
 * the roofs. Generic shapes for each kind of building, never a survey of the real one.
 */
export type MonumentKind =
  | 'church'
  | 'cathedral'
  | 'mosque'
  | 'prayer-hall'
  | 'castle'
  | 'star-fort'
  | 'palace'
  | 'arsenal'
  | 'tower'
  | 'temple'
  | 'columns'
  | 'obelisk'
  | 'mills'
  | 'aqueduct'
  | 'arch'
  | 'palms'
  | 'domes';

export interface Monument {
  kind: MonumentKind;
  name: string;
  /** Metres to the right of the quay and inland from it, as an arriving captain sees them. */
  at: [number, number];
  /** Scale: 1 is a big building of its kind. */
  size?: number;
  /** Radians it turns away from facing the harbour. */
  yaw?: number;
  /** Height in metres of the hill raised for it, see `cityHills.ts`. */
  crag?: number;
  tower?: TowerForm;
  /** Towers, minarets, vaults, mills or trees: what there are several of. */
  count?: number;
  /** Metres to the cornice of its towers. */
  high?: number;
  domes?: number;
  /** Colours, where they differ from the stone, plaster and roofs of the city. */
  wall?: string;
  trim?: string;
  roof?: string;
}

const tint = (hex?: string) => (hex === undefined ? undefined : Number.parseInt(hex.slice(1), 16));

/** Metres round its middle that a monument keeps clear of houses. */
export function monumentRoom(spec: Monument) {
  const { kind, size: k = 1, count = 1 } = spec;
  const own = {
    church: 27,
    cathedral: 34,
    mosque: 36,
    'prayer-hall': 32,
    castle: 34,
    'star-fort': 46,
    palace: 34,
    arsenal: 11 + 7 * count,
    tower: 9 + 6 * (count - 1),
    temple: spec.crag ? 36 : 28,
    columns: 6 + 3 * count,
    obelisk: 9 + 6 * (count - 1),
    mills: 9 * count,
    aqueduct: 5 * count,
    arch: 15,
    palms: 10 + 5 * Math.sqrt(count),
    domes: 11 + 5 * count,
  }[kind];
  return own * k;
}

/** Pale stone, plaster and roof colours of one monument. */
interface Look {
  wall: number;
  trim: number;
  roof: number;
  tile: number;
}

/** Tall windows along the two long sides. */
function sideWindows(m: Masonry, w: number, l: number, y: number, n: number, wide: number, high: number) {
  for (const side of [-1, 1])
    m.place(0, 0, (side * Math.PI) / 2, () => {
      for (let i = 0; i < n; i++) opening(m, l * ((i + 0.5) / n - 0.5), y, -w / 2 - 0.08, wide, high);
    });
}

/** Towers beside the front, or one at the back corner. */
function bells(s: Stand, spec: Monument, look: Look, x: number, front: number, back: number, foot: number) {
  const { count = 0, high = 34 } = spec,
    k = spec.size ?? 1;
  if (!count) return;
  const form = spec.tower ?? 'baroque';
  const colours: TowerLook = {
    wall: tint(spec.wall),
    trim: tint(spec.trim),
    roof: tint(spec.roof),
  };
  const w = 7 * k;
  const spots = count === 1 ? [[x + w * 0.4, back]] : [-1, 1].map((d) => [d * (x - w * 0.35), front]);
  for (const [u, v] of spots as [number, number][])
    s.m.place(u, v, 0, () => tower(s.m, s.palette, form, w, high, s.lod, foot, form === 'campanile' ? {} : colours));
}

/** A drum with windows under a ribbed dome and its lantern. */
function drumDome(m: Masonry, look: Look, y: number, r: number, lod: number, tall = 1.12) {
  const sides = lod ? 10 : 18;
  const top = y + r * 0.82;
  m.turn(
    look.wall,
    0,
    0,
    [
      [y, r],
      [top, r],
      [top, r * 1.09],
      [top + r * 0.12, r * 1.09],
      [top + r * 0.12, r],
    ],
    sides,
    1,
    [0.78, 1, 0.9, 1, 1],
  );
  if (lod < 2) belfryOpenings(m, 8, r * 0.985, y + r * 0.2, 1, r * 0.2, r * 0.5);
  vault(m, look.roof, top + r * 0.12, r * 1.01, tall, sides, 0.05, lod ? undefined : look.trim);
  const lantern = top + r * (0.1 + tall);
  m.turn(
    look.trim,
    0,
    0,
    [
      [lantern - r * 0.04, r * 0.2],
      [lantern + r * 0.34, r * 0.18],
      [lantern + r * 0.34, r * 0.25],
      [lantern + r * 0.6, 0],
    ],
    8,
  );
  finial(m, lantern + r * 0.55, r * 0.16);
}

/** A tall temple front: four half columns, a gable and a door in the shade. */
function facade(m: Masonry, look: Look, w: number, h: number, z: number, lod: number) {
  slab(m, look.trim, 0, z + 0.6, w, 2.2, -0.5, h, 1);
  m.face(
    look.trim,
    [-w * 0.54, h, z - 0.9],
    [w * 0.54, h, z - 0.9],
    [0, h + w * 0.26, z - 0.9],
    [0, h + w * 0.26, z - 0.9],
  );
  m.face(
    look.tile,
    [-w * 0.54, h, z - 0.9],
    [0, h + w * 0.26, z - 0.9],
    [0, h + w * 0.26, z + 3],
    [-w * 0.54, h, z + 3],
    0.95,
  );
  m.face(
    look.tile,
    [0, h + w * 0.26, z - 0.9],
    [w * 0.54, h, z - 0.9],
    [w * 0.54, h, z + 3],
    [0, h + w * 0.26, z + 3],
    0.95,
  );
  m.box(look.trim, 0, h - 0.1, z - 0.7, w * 1.08, 0.7, 1.4);
  if (lod < 2)
    for (const u of [-0.42, -0.17, 0.17, 0.42]) m.box(look.trim, u * w, h / 2, z - 0.75, w * 0.075, h, 0.8, 1.04);
  opening(m, 0, 0, z - 0.6, w * 0.17, h * 0.42, 0x4a352a);
  if (lod < 2) for (const u of [-0.29, 0.29]) opening(m, u * w, h * 0.42, z - 0.6, w * 0.09, h * 0.24);
  opening(m, 0, h * 0.58, z - 0.6, w * 0.16, w * 0.17);
}

/** Domed baroque or Renaissance church. */
function church(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const w = 17 * k,
    l = 36 * k,
    h = 13 * k,
    r = 7.4 * k;
  const { domes = 1 } = spec;
  m.place(0, 0, 0, () => {
    block(m, look.wall, w, 0, h, 1, foot, l);
    m.place(0, 0, Math.PI / 2, () => gable(m, look.tile, look.wall, l, w, h, w * 0.24, 1));
    // Lower chapels along both sides and arms across the crossing.
    for (const side of [-1, 1])
      m.place(side * w * 0.68, 0, 0, () => {
        block(m, look.wall, w * 0.4, 0, h * 0.56, 0.96, foot, l * 0.82);
        slab(m, look.tile, 0, 0, w * 0.44, l * 0.84, h * 0.56, h * 0.62, 0.94);
        if (lod < 2)
          for (let i = 0; i < 5; i++)
            m.place(0, l * 0.82 * ((i + 0.5) / 5 - 0.5), (side * -Math.PI) / 2, () =>
              opening(m, 0, h * 0.14, -w * 0.2 - 0.08, w * 0.09, h * 0.28),
            );
      });
    if (lod < 2) sideWindows(m, w, l * 0.9, h * 0.66, 5, 1.7 * k, 3 * k);
  });
  m.place(0, l * 0.16, 0, () => {
    block(m, look.wall, w * 1.72, 0, h, 0.98, foot, w * 0.74);
    gable(m, look.tile, look.wall, w * 1.76, w * 0.74, h, w * 0.2, 0.98);
    lip(m, look.trim, w * 1.75, h - 0.7, 0.5, w * 0.77);
  });
  facade(m, look, w * 1.14, h * 1.16, -l / 2 - 1, lod);
  if (domes) m.place(0, l * 0.16, 0, () => drumDome(m, look, h + 1.6 * k, r, lod));
  if (domes > 1)
    for (const [u, v] of [
      [-0.62, 0.42],
      [0.62, 0.42],
      [-0.62, -0.16],
      [0.62, -0.16],
    ].slice(0, domes - 1) as [number, number][])
      m.place(u * w, v * l, 0, () => drumDome(m, look, h * (v > 0.3 ? 0.9 : 0.72), r * 0.44, lod + 1));
  bells(s, spec, look, w * 0.78, -l / 2 + 2 * k, l * 0.36, foot);
}

/** Gothic nave: a high clerestory between ranks of buttresses, pinnacles along the skyline. */
function cathedral(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const w = 15 * k,
    l = 48 * k,
    h = 25 * k,
    aisle = 14.5 * k;
  block(m, look.wall, w, 0, h, 1, foot, l);
  m.place(0, 0, Math.PI / 2, () => gable(m, look.tile, look.wall, l, w, h, w * 0.2, 1));
  for (const side of [-1, 1])
    m.place(side * w * 0.76, 0, 0, () => block(m, look.wall, w * 0.56, 0, aisle, 0.97, foot, l * 0.96));
  const n = lod === 0 ? 8 : 5;
  for (const side of [-1, 1])
    for (let i = 0; i <= n; i++) {
      const z = l * (i / n - 0.5) * 0.96;
      // A pier outside the aisle and a flyer up to the nave.
      slab(m, look.trim, side * w * 1.12, z, w * 0.2, 1.3 * k, foot, aisle * 1.2, 0.96);
      if (lod < 2) {
        m.place(side * w * 1.12, z, 0, () => pyramid(m, look.trim, 1.5 * k, aisle * 1.2, 5 * k));
        for (const dz of [-0.45 * k, 0.45 * k])
          m.face(
            look.trim,
            [side * w * 1.06, aisle * 1.02, z + dz],
            [side * w * 0.5, h * 0.84, z + dz],
            [side * w * 0.5, h * 0.92, z + dz],
            [side * w * 1.06, aisle * 1.2, z + dz],
            0.92,
          );
        m.face(
          look.trim,
          [side * w * 1.06, aisle * 1.2, z - 0.45 * k],
          [side * w * 1.06, aisle * 1.2, z + 0.45 * k],
          [side * w * 0.5, h * 0.92, z + 0.45 * k],
          [side * w * 0.5, h * 0.92, z - 0.45 * k],
        );
      }
      slab(m, look.trim, side * w * 0.5, z, 1.1 * k, 1.1 * k, h * 0.6, h * 1.09, 1);
      if (i < n && lod < 2)
        m.place(0, z + (0.48 * l) / n, (side * -Math.PI) / 2, () => {
          opening(m, 0, h * 0.62, -w * 0.5 - 0.1, (l / n) * 0.34, h * 0.27);
          opening(m, 0, aisle * 0.34, -w * 1.04 - 0.1, (l / n) * 0.3, aisle * 0.5);
        });
    }
  const f = -l / 2;
  slab(m, look.trim, 0, f - 0.6, w * 1.12, 2.4, foot, h * 1.02);
  m.face(
    look.trim,
    [-w * 0.56, h * 1.02, f - 1.8],
    [w * 0.56, h * 1.02, f - 1.8],
    [0, h * 1.26, f - 1.8],
    [0, h * 1.26, f - 1.8],
  );
  m.face(
    look.trim,
    [w * 0.56, h * 1.02, f + 0.6],
    [-w * 0.56, h * 1.02, f + 0.6],
    [0, h * 1.26, f + 0.6],
    [0, h * 1.26, f + 0.6],
  );
  // The rose over the west door.
  m.place(0, f - 1.9, 0, () => {
    const rose = w * 0.25,
      y = h * 0.66;
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12,
        b = a + tau / 12;
      const at = (t: number, d: number): [number, number, number] => [Math.cos(t) * d, y + Math.sin(t) * d, 0];
      m.face(i % 2 ? 0x35506b : 0x7b3b3a, [0, y, 0], at(a, rose), at(b, rose), [0, y, 0], 1.1);
      m.face(look.trim, at(a, rose), at(a, rose * 1.2), at(b, rose * 1.2), at(b, rose), 1.06);
    }
    opening(m, 0, 0, 0, w * 0.26, h * 0.34, 0x4a352a);
    for (const u of [-0.36, 0.36]) opening(m, u * w, 0, 0, w * 0.13, h * 0.22, 0x4a352a);
  });
  if (spec.domes) m.place(0, l * 0.2, 0, () => drumDome(m, look, h + 1.5 * k, w * 0.38, lod));
  bells(s, spec, look, w * 0.88, f + 3 * k, l * 0.4, foot);
}

/** An Ottoman imperial mosque: half domes climb to the great one, minarets at the corners. */
function mosque(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const w = 28 * k,
    h = 12 * k,
    r = 9.6 * k;
  const court = 24 * k;
  const small = lod ? 8 : 12;
  m.place(0, 6 * k, 0, () => {
    block(m, look.wall, w, 0, h, 1, foot);
    lip(m, look.trim, w * 1.03, h - 0.4, 0.8);
    for (let side = 0; side < 4 && lod < 2; side++)
      m.place(0, 0, (side * Math.PI) / 2, () => {
        for (let i = 0; i < 6; i++)
          for (const [y, high] of [
            [1.6 * k, 3.4 * k],
            [6.6 * k, 3 * k],
          ] as const)
            opening(m, w * ((i + 0.5) / 6 - 0.5), y, -w / 2 - 0.08, 1.7 * k, high);
      });
    block(m, look.wall, w * 0.74, h, h * 1.42, 1);
    for (let i = 0; i < 4; i++)
      m.place(0, 0, (i * Math.PI) / 2, () =>
        m.place(0, -w * 0.33, 0, () => {
          m.turn(
            look.wall,
            0,
            0,
            [
              [h, r * 0.8],
              [h * 1.26, r * 0.8],
            ],
            small,
            1,
          );
          vault(m, look.roof, h * 1.26, r * 0.84, 0.82, small);
        }),
      );
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        m.place(x * w * 0.37, z * w * 0.37, 0, () => {
          m.turn(
            look.wall,
            0,
            0,
            [
              [h, r * 0.36],
              [h * 1.24, r * 0.36],
            ],
            8,
          );
          vault(m, look.roof, h * 1.24, r * 0.38, 0.9, small);
          finial(m, h * 1.24 + r * 0.34, r * 0.12);
        });
    const drum = h * 1.42;
    m.turn(
      look.wall,
      0,
      0,
      [
        [drum, r * 1.03],
        [drum + r * 0.42, r * 1.03],
      ],
      lod ? 12 : 24,
    );
    if (lod < 2) belfryOpenings(m, 16, r * 1.02, drum + r * 0.08, 1, r * 0.14, r * 0.27);
    vault(m, look.roof, drum + r * 0.42, r * 1.05, 0.86, lod ? 12 : 24, 0.03, undefined);
    finial(m, drum + r * 1.3, r * 0.22);
  });
  // The forecourt: a colonnade roofed with little domes.
  m.place(0, -w / 2 - court * 0.24, 0, () => {
    for (const [x, z, a, b] of [
      [0, -court / 2, w, 4.4 * k],
      [-w / 2 + 2.2 * k, 0, 4.4 * k, court],
      [w / 2 - 2.2 * k, 0, 4.4 * k, court],
    ] as const)
      m.place(x, z, 0, () => block(m, look.wall, a, 0, 6.4 * k, 1, foot, b));
    const n = lod ? 5 : 7;
    for (let i = 0; i < n; i++) {
      const u = (w - 4.4 * k) * (i / (n - 1) - 0.5);
      m.place(u, -court / 2, 0, () => vault(m, look.roof, 6.4 * k, 1.9 * k, 0.9, 8));
      if (lod < 2) opening(m, u, 0.4, -court / 2 - 2.2 * k - 0.1, 2.5 * k, 4.8 * k);
    }
    for (const x of [-1, 1])
      for (let j = 1; j < 4; j++)
        m.place((x * (w - 4.4 * k)) / 2, court * (j / 4 - 0.5), 0, () => vault(m, look.roof, 6.4 * k, 1.9 * k, 0.9, 8));
  });
  const corners: [number, number][] = [
    [1, 0.58],
    [-1, 0.58],
    [1, -0.36],
    [-1, -0.36],
    [1, -1.04],
    [-1, -1.04],
  ];
  const high = spec.high ?? 48;
  // The mahya: lamps strung between two minarets over a feast night.
  const span = w + 4.8 * k;
  for (let i = 1; i < 16 && (spec.count ?? 2) > 1; i++) {
    const t = i / 8 - 1;
    s.lamp((t * span) / 2, high * (0.66 - 0.1 * (1 - t * t)), 6 * k + w * 0.418, 0.12);
  }
  for (const [i, [x, z]] of corners.slice(0, spec.count ?? 2).entries()) {
    // The balcony lamps that Ottoman cities hang out on feast nights.
    s.lamp(x * (w / 2 + 2.4 * k), high * (i > 3 ? 0.6 : 0.73), 6 * k + z * w * 0.72 - 3 * k, 0.34);
    m.place(x * (w / 2 + 2.4 * k), 6 * k + z * w * 0.72, 0, () =>
      tower(m, s.palette, spec.tower ?? 'pencil', 5.2 * k, high * (i > 3 ? 0.82 : 1), lod, foot, {
        wall: tint(spec.wall),
        roof: spec.tower && spec.tower !== 'pencil' ? look.roof : undefined,
      }),
    );
  }
}

/** A western mosque: long ranges of tiled roofs or rows of white domes round a court, and one
 * great minaret. */
function prayerHall(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const w = 38 * k,
    l = 30 * k,
    h = 7.4 * k;
  block(m, look.wall, w, 0, h, 1, foot, l);
  const naves = 5;
  if (spec.domes) {
    slab(m, look.wall, 0, 0, w + 0.6, l + 0.6, h, h + 0.8);
    const rows = spec.domes;
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < rows - 1; j++) {
        const big = i === rows >> 1 && j === rows - 2;
        m.place(w * ((i + 0.5) / rows - 0.5), l * ((j + 0.5) / (rows - 1) - 0.5), 0, () => {
          const r = (big ? 0.62 : 0.36) * (w / rows);
          m.turn(
            look.wall,
            0,
            0,
            [
              [h + 0.8, r],
              [h + 0.8 + r * (big ? 1 : 0.4), r],
            ],
            8,
          );
          vault(m, big ? look.roof : look.wall, h + 0.8 + r * (big ? 1 : 0.4), r, 1.02, lod ? 8 : 12, 0.04);
          if (big) finial(m, h + 0.6 + r * 2, r * 0.3);
        });
      }
  } else
    for (let i = 0; i < naves; i++)
      m.place(0, l * ((i + 0.5) / naves - 0.5), 0, () =>
        gable(m, look.roof, look.wall, w + 0.6, l / naves, h, l * 0.07, 1),
      );
  if (lod < 2) {
    const n = 9;
    for (let i = 0; i < n; i++) opening(m, w * ((i + 0.5) / n - 0.5), 0.3, -l / 2 - 0.09, (w / n) * 0.56, h * 0.66);
    for (let i = 0; i < n * 2; i++) {
      const x = w * ((i + 0.5) / (2 * n) - 0.5);
      m.face(
        look.wall,
        [x - 0.6 * k, h + 0.7, -l / 2 - 0.3],
        [x + 0.6 * k, h + 0.7, -l / 2 - 0.3],
        [x, h + 2.2 * k, -l / 2 - 0.3],
        [x, h + 2.2 * k, -l / 2 - 0.3],
      );
    }
  }
  const high = spec.high ?? 40;
  const n = spec.count ?? 1;
  for (let i = 0; i < n; i++)
    m.place((i ? -1 : 1) * w * 0.36, l / 2 + 3 * k, 0, () =>
      tower(m, s.palette, spec.tower ?? 'square', 8.6 * k, high, lod, foot, {
        wall: tint(spec.wall),
        roof: look.roof,
        trim: tint(spec.trim),
      }),
    );
}

/** Curtain walls between towers with a keep inside. `count` towers: round in the west and in
 * the crusader east, square where the wall colour says brick or earth. */
function castle(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const n = spec.count ?? 5,
    r = 25 * k,
    wall = 11 * k;
  const square = spec.tower === 'noble' || spec.tower === 'square';
  const at = (i: number) => {
    const a = ((i + 0.5) * tau) / n + Math.PI / 2;
    return [Math.cos(a) * r, Math.sin(a) * r * 0.82] as const;
  };
  slab(m, s.palette.paving, 0, 0, r * 1.2, r, foot, 0.6, 0.9);
  for (let i = 0; i < n; i++) {
    const [x, z] = at(i),
      [u, v] = at((i + 1) % n);
    const span = Math.hypot(u - x, v - z),
      yaw = Math.atan2(-(v - z), u - x);
    m.place((x + u) / 2, (z + v) / 2, yaw, () => {
      rampart(m, look.wall, span, wall, foot, 2.8 * k, 0.97, lod ? 2 : 4);
      if (lod < 2) {
        const c = Math.floor(span / (2.8 * k));
        for (let j = 0; j < c; j++)
          slab(m, look.wall, span * ((j + 0.5) / c - 0.5), 1 * k, 1.5 * k, 0.7 * k, wall, wall + 1.5 * k);
      }
    });
    const high = wall * (1.5 + 0.24 * Math.sin(i * 2.4 + 7 * s.seed));
    m.place(x, z, square ? yaw : 0, () => {
      if (square) {
        rampart(m, look.wall, 8.4 * k, high, foot, 8.4 * k, 1, lod ? 2 : 5);
        lip(m, look.trim, 9.2 * k, high, 0.8 * k);
        for (let side = 0; side < 4 && lod < 2; side++)
          m.place(0, 0, (side * Math.PI) / 2, () => {
            for (const t of [-0.36, 0, 0.36])
              slab(m, look.wall, t * 8.4 * k, -4.2 * k, 1.4 * k, 0.8, high + 0.8 * k, high + 2.4 * k);
            opening(m, 0, high * 0.6, -4.2 * k - 0.08, 0.9 * k, 2.2 * k);
          });
      } else {
        const q = 4.7 * k;
        m.turn(
          look.wall,
          0,
          0,
          [
            [foot, q * 1.24],
            [high * 0.3, q],
            [high - 1.8 * k, q],
            [high - 0.8 * k, q * 1.16],
            [high + 1.4 * k, q * 1.16],
            [high + 1.4 * k, 0],
          ],
          lod ? 9 : 16,
          1,
          [occlusion.foot, 1, 0.96, 0.78, 1, 1],
        );
        if (lod < 2) merlons(m, look.wall, q * 1.08, high + 1.4 * k, 9, k);
        if (spec.roof)
          m.turn(
            look.roof,
            0,
            0,
            [
              [high + 1.6 * k, q * 0.98],
              [high + 9 * k, 0],
            ],
            lod ? 8 : 14,
          );
      }
    });
  }
  // The keep, and the gate that faces the harbour.
  m.place(-r * 0.12, r * 0.1, 0.12, () => {
    const w = 12 * k,
      high = spec.high ?? wall * 2.1;
    rampart(m, look.wall, w, high, foot, w, 1.02, lod ? 3 : 6);
    lip(m, look.trim, w * 1.08, high, 0.9 * k);
    if (lod < 2) {
      for (let side = 0; side < 4; side++)
        m.place(0, 0, (side * Math.PI) / 2, () => {
          for (const u of [-0.24, 0.24]) opening(m, u * w, high * 0.7, -w / 2 - 0.08, 1.3 * k, 2.8 * k);
          for (let j = 0; j < 4; j++)
            slab(m, look.wall, w * ((j + 0.5) / 4 - 0.5), -w / 2, 1.7 * k, 0.8, high + 0.9 * k, high + 2.6 * k);
        });
    }
    flag(m, 0, high + 1, 0, 2.6 * k, s.palette.banner);
  });
  m.place(r * 0.34, r * 0.24, 0, () => {
    block(m, s.palette.plaster[1]!, 15 * k, 0, wall * 1.16, 1, foot, 9 * k);
    if (s.palette.flatRoof < 0.6) hip(m, look.tile, 15 * k, 9 * k, wall * 1.16, 3 * k, 1);
    else lip(m, look.trim, 15.6 * k, wall * 1.16, 0.6, 9.6 * k);
  });
}

/** A long front of arcades: a doge's, a viceroy's or a bey's. Pointed merlons on the roofline. */
function palace(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const w = 48 * k,
    l = 22 * k,
    h = 19 * k;
  block(m, look.wall, w, 0, h, 1, foot, l);
  const f = -l / 2;
  const n = lod === 0 ? 13 : 7;
  slab(m, look.trim, 0, f - 0.5, w, 1.2, foot, h * 0.42, 1);
  for (let i = 0; i < n; i++) {
    const x = w * ((i + 0.5) / n - 0.5);
    opening(m, x, 0.2, f - 1.2, (w / n) * 0.66, h * 0.22);
    if (lod < 2) opening(m, x, h * 0.25, f - 1.2, (w / n) * 0.62, h * 0.15);
  }
  if (lod < 2) {
    for (let i = 0; i < 7; i++) {
      const x = w * ((i + 0.5) / 7 - 0.5);
      opening(m, x, h * 0.54, f - 0.1, w * 0.045, h * 0.24);
      m.box(look.trim, x, h * 0.52, f - 0.3, w * 0.07, 0.5, 0.8);
    }
    for (const side of [-1, 1])
      m.place(0, 0, (side * Math.PI) / 2, () => {
        for (let i = 0; i < 4; i++) opening(m, l * ((i + 0.5) / 4 - 0.5), h * 0.5, -w / 2 - 0.1, l * 0.08, h * 0.24);
      });
  }
  lip(m, look.trim, w * 1.02, h, 0.7, l * 1.04);
  if (spec.roof) hip(m, look.roof, w, l, h + 0.7, 5 * k, 1);
  else if (lod < 2)
    for (let i = 0; i < 22; i++) {
      const x = w * ((i + 0.5) / 22 - 0.5);
      m.face(look.trim, [x - k * 0.8, h + 0.7, f], [x + k * 0.8, h + 0.7, f], [x, h + 3.2 * k, f], [x, h + 3.2 * k, f]);
    }
  if (spec.domes)
    for (let i = 0; i < spec.domes; i++)
      m.place(w * ((i + 0.5) / spec.domes - 0.5), 0, 0, () =>
        drumDome(m, { ...look, roof: s.palette.copper }, h, 4 * k, lod + 1),
      );
  const t = spec.count ?? 0;
  for (let i = 0; i < t; i++)
    m.place(t === 1 ? w * 0.36 : (i ? 1 : -1) * w * 0.5, t === 1 ? l * 0.3 : f + 3 * k, 0, () =>
      tower(m, s.palette, spec.tower ?? 'noble', 8 * k, spec.high ?? h * 1.7, lod, foot, {
        wall: look.wall,
        trim: look.trim,
        roof: tint(spec.roof),
      }),
    );
}

/** Ship sheds: a row of vaults open to the harbour. */
function arsenal(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const n = spec.count ?? 5,
    w = 11 * k,
    l = 34 * k,
    h = 7 * k;
  for (let i = 0; i < n; i++)
    m.place((i - (n - 1) / 2) * w, 0, 0, () => {
      block(m, look.wall, w, 0, h, i % 2 ? 0.97 : 1, foot, l);
      m.place(0, 0, Math.PI / 2, () => gable(m, look.tile, look.wall, l, w, h, w * 0.36, 1));
      m.face(
        look.wall,
        [-w / 2, h, -l / 2 - 0.4],
        [w / 2, h, -l / 2 - 0.4],
        [0, h + w * 0.42, -l / 2 - 0.4],
        [0, h + w * 0.42, -l / 2 - 0.4],
      );
      opening(m, 0, 0, -l / 2 - 0.5, w * 0.66, h * 1.16);
      if (lod < 2) slab(m, look.trim, w / 2, -l / 2 - 0.4, 1.1 * k, 1.1, foot, h * 1.05);
      // A galley's bow looks out of every other shed.
      if (i % 2 && lod < 2) {
        m.box(0x7a4e2e, 0, 1.6 * k, -l / 2 - 1.6, w * 0.34, 2.2 * k, 5);
        m.box(0xb03a2c, 0, 2.9 * k, -l / 2 - 1.6, w * 0.37, 0.4, 5.2);
      }
    });
}

function lone(s: Stand, spec: Monument, k: number, foot: number) {
  const n = spec.count ?? 1,
    high = spec.high ?? 40;
  for (let i = 0; i < n; i++)
    s.m.place((i - (n - 1) / 2) * 15 * k, 9 * k * ((i * 0.62) % 1), 0.3 * Math.sin(i * 2), () =>
      tower(s.m, s.palette, spec.tower ?? 'noble', 8 * k, high * (1 - 0.22 * ((i * 0.618) % 1)), s.lod, foot, {
        wall: tint(spec.wall),
        trim: tint(spec.trim),
        roof: tint(spec.roof),
      }),
    );
}

function obelisks(s: Stand, spec: Monument, k: number, foot: number) {
  const n = spec.count ?? 1,
    h = spec.high ?? 26;
  const granite = tint(spec.wall) ?? 0xc78f72;
  for (let i = 0; i < n; i++)
    s.m.place((i - (n - 1) / 2) * 12 * k, 0, 0, () => {
      slab(s.m, s.palette.stone, 0, 0, 7 * k, 7 * k, foot, 2.2);
      s.m.place(0, 0, Math.PI / 4, () =>
        s.m.turn(
          granite,
          0,
          0,
          [
            [2.2, 2.6 * k],
            [h, 1.7 * k],
            [h + 3.4 * k, 0],
          ],
          4,
          1,
        ),
      );
    });
}

/** A Roman arch, or a town gate: one great opening, an attic and a cornice. */
function arch(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m } = s;
  const w = 20 * k,
    h = 17 * k,
    d = 8 * k;
  const n = spec.count ?? 1;
  for (let i = 0; i <= n; i++)
    slab(m, look.wall, w * (i / n - 0.5) * 0.76, 0, w * (n > 1 ? 0.13 : 0.26), d, foot, h * 0.62, 1);
  slab(m, look.wall, 0, 0, w, d, h * 0.58, h, 1.02);
  for (const [y, out] of [
    [h * 0.72, 1.06],
    [h, 1.1],
  ] as const)
    lip(m, look.trim, w * out, y, 0.7 * k, d * out);
  for (const turn of [0, Math.PI])
    m.place(0, 0, turn, () => {
      for (let i = 0; i < n; i++)
        opening(m, w * 0.76 * ((i + 0.5) / n - 0.5), 0, -d / 2 - 0.1, (w * (n > 1 ? 0.6 : 0.46)) / n, h * 0.62);
      if (s.lod < 2)
        for (let i = 0; i <= n; i++)
          for (const e of [-0.07, 0.07])
            m.turn(
              look.trim,
              w * (i / n - 0.5) * 0.76 + e * w,
              -d / 2 - 0.9 * k,
              [
                [0, 0.6 * k],
                [h * 0.7, 0.5 * k],
              ],
              6,
            );
    });
  if (spec.domes) m.place(0, 0, 0, () => vault(m, look.roof, h + 0.7 * k, w * 0.28, 0.9, 12));
}

/** A clump of date palms: bent trunks and drooping fronds. */
function palms(s: Stand, spec: Monument, k: number) {
  const { m, ground, seed, lod } = s;
  const n = spec.count ?? 9;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + 6 * seed,
      d = 4.6 * Math.sqrt(i) * k;
    const x = d * Math.cos(a),
      z = d * Math.sin(a),
      h = (9 + 6 * ((i * 0.618 + seed) % 1)) * k,
      y = ground(x, z) - 0.4;
    m.place(x, z, a, () => {
      const lean = 0.9 + ((i * 0.37) % 1);
      m.face(0x8a6844, [-0.32, y, 0], [0.32, y, 0], [lean + 0.2, y + h, 0], [lean - 0.2, y + h, 0]);
      m.face(0x7a5a3a, [0, y, -0.32], [0, y, 0.32], [lean, y + h, 0.2], [lean, y + h, -0.2]);
      const fronds = lod === 2 ? 5 : 9;
      for (let f = 0; f < fronds; f++)
        m.place(lean, 0, (f * tau) / fronds + i, () => {
          const reach = (3.6 + ((f * 0.43 + i * 0.3) % 1)) * k,
            green = f % 3 ? 0x5f7f3c : 0x7d934a;
          m.face(
            green,
            [-0.25, y + h, 0],
            [0.25, y + h, 0],
            [0.75, y + h + 0.9, reach * 0.55],
            [-0.75, y + h + 0.9, reach * 0.55],
          );
          m.face(
            green,
            [-0.75, y + h + 0.9, reach * 0.55],
            [0.75, y + h + 0.9, reach * 0.55],
            [0.1, y + h - 1.1, reach],
            [-0.1, y + h - 1.1, reach],
            0.86,
          );
        });
    });
  }
}

/** A caravanserai, a bath or a row of tombs: low walls under many small domes. */
function domes(s: Stand, spec: Monument, look: Look, k: number, foot: number) {
  const { m, lod } = s;
  const n = spec.count ?? 3,
    w = 9 * k;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 2; j++)
      m.place((i - (n - 1) / 2) * w, (j - 0.5) * w, 0, () => {
        const h = (6.4 + 1.6 * Number(i === n >> 1)) * k;
        block(m, look.wall, w, 0, h, 1, foot);
        vault(m, look.roof, h, w * 0.4, 0.92, lod ? 8 : 12, 0.02);
        if (!j && lod < 2) opening(m, 0, 0.3, -w / 2 - 0.08, w * 0.4, h * 0.66);
      });
}

/** A temple on a walled terrace, with its gate and a smaller shrine beside it. */
function acropolis(s: Stand, spec: Monument, k: number, foot: number) {
  const { m, palette: p } = s;
  if (spec.crag) {
    const r = monumentRoom(spec) * 0.93,
      stone = mix(p.stone, 0xb79a6e, 0.4),
      sides = 11;
    for (let i = 0; i < sides; i++) {
      const at = (n: number): [number, number] => {
        const a = (n * tau) / sides,
          d = r * (1 + 0.09 * Math.sin(n * 2.1));
        return [d * Math.cos(a), d * Math.sin(a) * 0.86];
      };
      const [x, z] = at(i),
        [u, v] = at((i + 1) % sides);
      m.place((x + u) / 2, (z + v) / 2, Math.atan2(-(v - z), u - x), () =>
        slab(m, stone, 0, 0, Math.hypot(u - x, v - z) + 0.4, 2, foot - 8, 3.4, 0.9 + 0.05 * (i % 3)),
      );
    }
    m.place(-r * 0.62, -r * 0.1, 0.3, () => {
      slab(m, 0xefe6d2, 0, 0, 11 * k, 8 * k, foot, 6.6 * k);
      gable(m, 0xe0d3ba, 0xefe6d2, 11.6 * k, 8 * k, 6.6 * k, 2 * k, 1);
      for (let i = 0; i < 4; i++) slab(m, 0xf6efe0, (i - 1.5) * 2.7 * k, -4.6 * k, 0.9 * k, 0.9 * k, foot, 6.6 * k);
    });
  }
  shore.temple(s, spec.count ?? 11, spec.high ?? 0.9, k);
}

/** Lamps at the doors and fires on the walls, by kind: how many, how high and how strong. */
const lamps: Partial<Record<MonumentKind, readonly [across: number, up: number, power: number][]>> = {
  church: [
    [-5, 4, 0.36],
    [5, 4, 0.36],
  ],
  cathedral: [
    [-7, 4.5, 0.38],
    [7, 4.5, 0.38],
  ],
  mosque: [
    [-9, 4, 0.3],
    [0, 4.6, 0.36],
    [9, 4, 0.3],
  ],
  'prayer-hall': [
    [-8, 4, 0.32],
    [8, 4, 0.32],
  ],
  palace: [
    [-14, 4, 0.34],
    [0, 4, 0.34],
    [14, 4, 0.34],
  ],
  arsenal: [[0, 5, 0.42]],
  castle: [
    [-9, 14, 0.5],
    [9, 14, 0.5],
  ],
  'star-fort': [
    [-12, 9, 0.46],
    [12, 9, 0.46],
  ],
  temple: [
    [-9, 3, 0.44],
    [9, 3, 0.44],
  ],
  arch: [
    [-4, 4, 0.36],
    [4, 4, 0.36],
  ],
  tower: [[0, 5, 0.3]],
  domes: [[0, 4, 0.34]],
};

export function drawMonument(s: Stand, spec: Monument, base: number) {
  const { m, palette: p } = s;
  const from = m.quads;
  const k = spec.size ?? 1;
  const look: Look = {
    wall: tint(spec.wall) ?? p.stone,
    trim: tint(spec.trim) ?? mix(p.stone, 0xffffff, 0.28),
    roof: tint(spec.roof) ?? p.copper,
    tile: p.flatRoof > 0.6 ? p.stone : p.tiles,
  };
  const draw = () => {
    switch (spec.kind) {
      case 'church':
        return church(s, spec, look, k, base);
      case 'cathedral':
        return cathedral(s, spec, look, k, base);
      case 'mosque':
        return mosque(s, spec, look, k, base);
      case 'prayer-hall':
        return prayerHall(s, spec, look, k, base);
      case 'castle':
        return castle(s, spec, look, k, base);
      case 'star-fort':
        return shore.fort(s, 31 * k, spec.count ?? 5);
      case 'palace':
        return palace(s, spec, look, k, base);
      case 'arsenal':
        return arsenal(s, spec, look, k, base);
      case 'tower':
        return lone(s, spec, k, base);
      case 'temple':
        return acropolis(s, spec, k, base);
      case 'columns':
        return shore.columns(s, spec.count ?? 2, spec.high ?? 14, base);
      case 'obelisk':
        return obelisks(s, spec, k, base);
      case 'mills': {
        const n = spec.count ?? 5;
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * 17,
            z = 5 * Math.sin(i * 1.7);
          const y = s.ground(x, z);
          m.place(x, z, 0, () => shore.windmill({ ...s, seed: (s.seed + i * 0.37) % 1 }, -3), y);
        }
        return;
      }
      case 'aqueduct':
        return shore.aqueduct(s, spec.count ?? 14);
      case 'arch':
        return arch(s, spec, look, k, base);
      case 'palms':
        return palms(s, spec, k);
      case 'domes':
        return domes(s, spec, look, k, base);
    }
  };
  draw();
  // After dark: some of its windows, whole runs of them, and the lamps in front.
  m.light(from, s.glass, shore.glow, (n) => Math.sin(n * 0.9 + 40 * s.seed) + 0.6 * Math.sin(n * 2.3) > 0.35);
  for (const [across, up, power] of lamps[spec.kind] ?? [])
    s.lamp(across * k, up * k, m.front(from, (Math.abs(across) + 3) * k) - 1.2, power);
  if (['church', 'cathedral', 'palace'].includes(spec.kind) && s.lod < 2)
    for (const x of [-1, 1]) {
      const u = x * 24 * k,
        z = -14 * k;
      cypress(m, u, s.ground(u, z) - 0.4, z, 11 + 5 * s.seed, 1);
    }
}
