import type { Vec2 } from '@aos/contracts';
import type { Masonry } from '../port/masonry';
import { coat } from './facadePaint';
import { roll } from './settlement';
import { faithOf } from './regions';
import { slab } from './shoreArt';
import { iron, panel, timber } from './townArchitecture';
import type { Palette } from './townStyles';
import { bird, cart, craft, person, squareRigger, tierOf, type Cast, type Craft, type Glows } from './townLife';

/** Who and what fills a quay: placed from the chart, so that a barrel or a boat keeps its
 * place when the terrain tile moves on. */

const { abs, atan2, cos, floor, hypot, max, min, PI, sin } = Math;

/** The batches that a waterfront draws into. */
export interface QuayStage {
  m: Masonry;
  /** The same ground on Low and up, on Medium and up, or on High only. */
  tiers: readonly Masonry[];
  /** Lantern glass, shown after dark. */
  glass: Masonry;
  cast: Cast;
  glows: Glows;
  palette: Palette;
  /** Middle of the tile on the chart. */
  center: Vec2;
  /** Drawn height of the land, and depth of the sea as a negative height. */
  surface: (x: number, z: number) => number;
  seabed: (x: number, z: number) => number;
  /** Records a lamp that lights the water. */
  lamp: (x: number, y: number, z: number, power: number) => void;
}

/** Port traditions that show in its people and boats. */
export interface Custom {
  rank: number;
  country: string;
  style: string;
  /** How busy the harbour is beside an ordinary day (crisis/crisisQuay.ts). */
  bustle?: number;
}

const paints = [0xb23b2e, 0x2f6d86, 0x3c7a4e, 0xd2a13f, 0xe4dac2, 0x2d3b59, 0x8c4a2c];

/** A lantern on a post, its flame, and the light on the stones below it. */
function lampPost({ m, glass, glows, lamp }: QuayStage, x: number, y: number, z: number, phase: number) {
  slab(m, iron, x, z, 0.13, 0.13, y, y + 3.6);
  slab(m, iron, x, z, 0.46, 0.46, y, y + 0.44);
  slab(m, 0xc9a35c, x, z, 0.4, 0.4, y + 3.58, y + 4.35);
  slab(m, iron, x, z, 0.62, 0.62, y + 4.35, y + 4.49);
  glass.box(0xffe2a0, x, y + 3.95, z, 0.46, 0.76, 0.46);
  glows.add('lamp', [x, y + 3.95, z], 0.21, 0.85, phase);
  glows.add('pool', [x, y + 0.09, z], 6.4, 0.42, phase);
  lamp(x, y + 3.95, z, 0.2);
}

const lid = (m: Masonry, color: number, x: number, y: number, z: number, r: number) =>
  m.face(color, [x - r, y, z - r], [x + r, y, z - r], [x + r, y, z + r], [x - r, y, z + r], 0.8);

/** Goods waiting for a ship: barrels, bales, chests and jars. */
export function cargo({ m, palette: p }: QuayStage, x: number, y: number, z: number, r: number) {
  const kind = floor(r * 4);
  const lay = (n: number, draw: (u: number, v: number, level: number, k: number) => void) => {
    for (let i = 0; i < n; i++) {
      const level = i < 5 ? 0 : i < 8 ? 1 : 2,
        row = i < 5 ? i - 2 : i < 8 ? i - 6 : i - 8;
      draw(x + row * 1.2 + 0.12 * sin(i * 7 + r * 60), z + 0.5 * sin(i * 3.1 + r * 40) * (level ? 0.3 : 1), level, i);
    }
  };
  const count = 4 + floor(5 * ((r * 37) % 1));
  if (kind === 0)
    lay(count, (u, v, level, i) => {
      const foot = y + level * 1.16,
        color = i % 3 ? 0x9b6a3c : 0x80542f;
      m.turn(
        color,
        u,
        v,
        [
          [foot, 0.42],
          [foot + 0.58, 0.55],
          [foot + 1.14, 0.42],
        ],
        6,
      );
      lid(m, color, u, foot + 1.12, v, 0.36);
    });
  else if (kind === 1) {
    m.coat = coat.sacking;
    lay(count, (u, v, level, i) => {
      const foot = y + level * 0.84;
      slab(m, i % 2 ? 0xd8c296 : 0xc4a878, u, v, 1.12, 1.5, foot, foot + 0.88, 0.92 + 0.03 * i);
    });
    m.coat = 255;
  } else if (kind === 2) {
    m.coat = coat.planks;
    lay(count, (u, v, level, i) => {
      const foot = y + level * 1.12;
      slab(m, i % 2 ? 0xb07c48 : 0x96683c, u, v, 1.1, 1.1, foot, foot + 1.12, 0.9 + 0.03 * i);
    });
    m.coat = 255;
  } else
    lay(count, (u, v, level, i) => {
      if (level) return;
      m.turn(
        i % 2 ? 0xc07a4c : 0xad6840,
        u,
        v,
        [
          [y, 0.16],
          [y + 0.62, 0.44],
          [y + 1.24, 0.22],
        ],
        6,
      );
    });
  if (r > 0.86) m.box(p.banner, x + 0.3, y + 0.1, z + 1.6, 1.8, 0.1, 1.2);
}

/** Fish, fruit or cloth under a striped awning. */
export function stall({ m, palette: p }: QuayStage, x: number, y: number, z: number, r: number) {
  const cloth = r < 0.4 ? p.banner : r < 0.75 ? p.shutter : 0xd9a441;
  slab(m, 0x8d5f38, x, z, 2.9, 1.2, y, y + 0.9, 0.86);
  const goods = r < 0.5 ? [0xb9c4c6, 0x93a5ab, 0xd2d6cf] : [0xd9902f, 0xb8402f, 0x7f9a3e, 0xe2c65a];
  for (let i = 0; i < 3; i++) slab(m, goods[i]!, x - 0.95 + i * 0.95, z, 0.82, 1, y + 0.9, y + 1.12);
  for (const u of [-1.5, 1.5]) for (const v of [-0.9, 0.9]) panel(m, timber, x + u, y, z + v, 0.12, 2.6);
  m.coat = coat.cloth;
  for (let i = 0; i < 5; i++) {
    const a = x - 1.8 + i * 0.72,
      b = a + 0.72;
    m.face(
      i % 2 ? 0xf3e4c2 : cloth,
      [a, y + 2.3, z - 1.5],
      [b, y + 2.3, z - 1.5],
      [b, y + 3, z + 1.1],
      [a, y + 3, z + 1.1],
    );
  }
  m.coat = 255;
}

/** The timber crane of a trading quay, worked by men inside its wheel. */
function crane({ m }: QuayStage, x: number, y: number, z: number, yaw: number) {
  m.place(
    x,
    z,
    yaw,
    () => {
      m.coat = coat.planks;
      slab(m, 0x8a6240, 0, 0.6, 3.6, 3.4, 0, 4.4, 0.9);
      m.coat = 255;
      for (const s of [-1, 1]) {
        m.face(0x5d3e27, [s * 2.1, 3.9, -1.7], [0, 6.2, -1.7], [0, 6.2, 2.9], [s * 2.1, 3.9, 2.9], 0.95);
        // The great wheel stands against the side of the house.
        for (let i = 0; i < 10; i++) {
          const a = (i * PI) / 5,
            b = ((i + 1) * PI) / 5;
          const rim = (t: number, r: number): [number, number, number] => [
            s * 1.95,
            2.2 + r * sin(t),
            0.6 + r * cos(t),
          ];
          m.face(0x76512f, rim(a, 1.6), rim(b, 1.6), rim(b, 1.95), rim(a, 1.95));
          if (i % 2) m.face(0x76512f, rim(a - 0.05, 0.1), rim(a + 0.05, 0.1), rim(a + 0.05, 1.7), rim(a - 0.05, 1.7));
        }
      }
      m.box(0x74502f, 0, 5.6, 0.2, 0.5, 5.4, 0.5);
      for (const s of [-0.22, 0.22]) m.face(0x8a6038, [s, 7.6, 0.4], [s, 8.3, 0.4], [s, 11.3, -7.4], [s, 10.8, -7.4]);
      m.box(iron, 0, 8.2, -7.2, 0.09, 5.4, 0.09);
      m.box(0xb88144, 0, 5, -7.2, 1.5, 1.3, 1.5);
    },
    y,
  );
}

/** Colours and rig of one small craft of this coast. */
function localCraft(custom: Custom, r: number): Craft {
  const strake = paints[floor(r * 977) % paints.length]!;
  const eastern = faithOf(custom.country) === 'sunni';
  const length = 8 + 7 * ((r * 17) % 1);
  return {
    length,
    beam: 1.5 + length * 0.17,
    rail: 0.55 + length * 0.075,
    hull: custom.style === 'maltese' ? paints[floor(r * 331) % 4]! : r < 0.3 ? 0x3f3027 : r < 0.7 ? 0x8b5b38 : 0xd9cbb0,
    strake,
    rig: 'lateen',
    masts: length > 12.5 ? 2 : 1,
    cloth: eastern && r < 0.4 ? 0xc79b63 : (r * 53) % 1 < 0.25 ? 0xb5573a : 0xe9d9b6,
  };
}

/** Everyone keeps to the paving: the longest straight walk both ways from a point. */
function stride(s: QuayStage, x: number, z: number, dx: number, dz: number, most: number, least = 0.9) {
  let reach = 0;
  for (let t = 3; t <= most; t += 3) {
    if (s.surface(x + dx * t, z + dz * t) < least || s.surface(x - dx * t, z - dz * t) < least) break;
    reach = t;
  }
  return reach;
}

/** The goods of a quay are shared out over the presets. */
const shelf = (s: QuayStage, r: number): QuayStage => ({ ...s, m: s.tiers[r < 0.36 ? 0 : r < 0.72 ? 1 : 2]! });

/** What stands, walks and floats along one stretch of an outer quay. `x`, `z` is its edge,
 * `nx`, `nz` points inland. `taken` is set where a stage already runs out. */
export function dressStretch(
  s: QuayStage,
  custom: Custom,
  edge: Vec2 & { nx: number; nz: number; length: number },
  taken: boolean,
) {
  const { x, z, nx, nz, length } = edge;
  if (length < 2.4) return;
  const i = Math.round((x + s.center.x) * 0.5),
    j = Math.round((z + s.center.z) * 0.5);
  const r = (salt: number) => roll(i, j, salt);
  const yaw = atan2(nx, nz);
  const at = (across: number, inland: number): Vec2 => ({
    x: x + nz * across + nx * inland,
    z: z - nx * across + nz * inland,
  });
  const floorAt = (p: Vec2) => max(1.36, s.surface(p.x, p.z) + 0.1);
  const busy = [0, 1, 0.8, 0.62][custom.rank]!;

  // Flagstones carry the quay up to the first houses, thinning into the dust of the lanes.
  const { m, palette: p } = s;
  m.coat = coat.flags;
  const w = length / 2 + 0.3;
  for (const [near, far] of [
    [4.6, 8.6],
    [8.6, 14],
    [14, 21],
    [21, 30],
  ] as const) {
    const corners = [at(-w, near), at(w, near), at(w, far), at(-w, far)];
    // Behind a narrow mole there is water again.
    if (corners.some((q) => s.seabed(q.x, q.z) < 0.1)) break;
    const heights = corners.map((c, k) => (near < 5 && k < 2 ? 1.34 : floorAt(c) + (near < 5 ? 0 : 0.14)));
    if (max(...heights) > 4.2) break;
    const [a, b, c, d] = corners.map((q, k): [number, number, number] => [q.x, heights[k]!, q.z]);
    m.face(p.paving, a!, b!, c!, d!, 0.84 + 0.14 * r(near));
  }
  m.coat = 255;
  m.place(x, z, yaw, () => slab(m, iron, 0, -0.95, 0.4, 0.4, 1.31, 1.93));

  const pick = r(0x11);
  // Stairs down to the water, where a ship's boat puts her people ashore.
  const steps = !taken && length > 4 && pick > 0.9 && pick < 0.965;
  if (pick < 0.17 * busy + 0.05) {
    const q = at(0, 0.6);
    lampPost(s, q.x, 1.34, q.z, r(0x12));
  } else if (pick < 0.62 * busy) {
    const q = at(2 * r(0x13) - 1, 2.6);
    const store = shelf(s, r(0x1e));
    store.m.place(q.x, q.z, yaw + 0.3 * (r(0x14) - 0.5), () => cargo(store, 0, 1.34, 0, r(0x15)));
  } else if (pick < 0.78 * busy) {
    const q = at(0, 6.4);
    const store = shelf(s, r(0x1e));
    store.m.place(q.x, q.z, yaw, () => stall(store, 0, floorAt(q), 0, r(0x16)));
    const buyer = at(0.5, 4.6);
    s.cast.add(1, 'stand', [buyer.x, 1.34, buyer.z], r(0x17), [0, 0, 0, 0], (f) => person(f, r(0x18), p.banner, false));
  } else if (steps) {
    m.coat = coat.flags;
    for (let k = 0; k < 6; k++) {
      const top = 1.1 - 0.24 * k;
      m.place(x, z, yaw, () =>
        m.box(p.stone, k * 0.62 - 1.55, top / 2 - 0.6, -1.95, 0.62, top + 1.2, 1.5, 1 - 0.04 * k),
      );
    }
    m.coat = 255;
  } else if (pick > 0.965 && custom.rank < 3) crane(s, at(0, 2.4).x, 1.34, at(0, 2.4).z, yaw);

  if (r(0x19) < 0.3 * busy) {
    const q = at(0, 12 + 9 * r(0x1a)),
      y = floorAt(q);
    const store = shelf(s, r(0x1f));
    if (y < 3.4)
      store.m.place(q.x, q.z, yaw + PI * r(0x1b), () => (r(0x1c) < 0.55 ? stall : cargo)(store, 0, y, 0, r(0x1d)));
  }
  for (let k = 0; k < 4; k++) {
    if (r(0x20 + k) > busy * 0.6) continue;
    const u = r(0x30 + k),
      q = at((u - 0.5) * length, 1 + (k > 1 ? 22 : 8) * r(0x40 + k));
    const slant = 0.5 * (r(0x50 + k) - 0.5),
      dx = nz * cos(slant) - nx * sin(slant),
      dz = -nx * cos(slant) - nz * sin(slant);
    const reach = stride(s, q.x, q.z, dx, dz, 15);
    const y = max(1.34, s.surface(q.x, q.z) + 0.1),
      tier = tierOf(r(0x60 + k));
    if (reach < 4 || u < 0.24)
      s.cast.add(tier, 'stand', [q.x, y, q.z], u, [0, 0, 0, 0], (f) => person(f, r(0x70 + k), p.banner));
    else {
      const rise = (s.surface(q.x + dx * reach, q.z + dz * reach) - s.surface(q.x - dx * reach, q.z - dz * reach)) / 2;
      const loaded = !k && r(0x80) < 0.16;
      s.cast.add(
        tier,
        loaded ? 'roll' : 'walk',
        [q.x, y, q.z],
        u,
        [dx * reach, min(1.5, max(-1.5, rise)), dz * reach, (loaded ? 0.16 : 0.24) / reach],
        (f) => (loaded ? cart(f, r(0x81), p.banner) : person(f, r(0x70 + k), p.banner)),
      );
    }
  }

  // Stern to the quay, bows to the sea, as small craft have always lain here.
  if (taken || steps) return;
  const room = floor(length / 3.4) || 1;
  for (let k = 0; k < room; k++) {
    if (r(0x90 + k) > 0.6 * busy) continue;
    const boat = localCraft(custom, r(0xa0 + k));
    const q = at((k - (room - 1) / 2) * 3.7, -2.8 - boat.length / 2),
      bow = at((k - (room - 1) / 2) * 3.7, -3 - boat.length);
    if (s.seabed(q.x, q.z) > -0.7 || s.seabed(bow.x, bow.z) > -0.9) continue;
    s.cast.add(
      tierOf(r(0xb0 + k) * 0.8),
      'moored',
      [q.x, 0.05, q.z],
      r(0xc0 + k),
      [atan2(-nx, -nz), 0.045, 0, 0],
      (f) => craft(f, boat),
    );
  }
}

/** The harbour in front of a town: its great ships, the crowd on the main quay, traffic on
 * the water and the birds over it. Local axes: `z` inland from the port, `x` along the quay. */
export function harbourLife(
  s: QuayStage,
  custom: Custom,
  port: Vec2 & { headingRad: number; halfWidth: number; seed: number },
  canal?: { x: number; width: number },
  /** Half the width of the stretch where a captain walks among townspeople of flesh and blood. */
  walked = 0,
) {
  const { rank, bustle = 1 } = custom,
    { palette: p } = s,
    c = cos(port.headingRad),
    n = sin(port.headingRad);
  const world = (x: number, z: number): Vec2 => ({ x: port.x + c * x + n * z, z: port.z - n * x + c * z });
  const r = (k: number, salt: number) => roll(port.seed, k, salt);
  const quay = 1.65,
    half = port.halfWidth - 3;
  const dry = (x: number) => !canal || abs(x - canal.x) > canal.width / 2 + 1;
  const deep = (x: number, z: number, m = 1.4) => {
    const q = world(x, z);
    return s.seabed(q.x, q.z) < -m;
  };

  for (let k = 0, x = -half; x <= half; x += 15, k++)
    if (dry(x) && (!walked || abs(x) > 4)) {
      const q = world(x, -4.3);
      lampPost(s, q.x, quay, q.z, r(k, 1));
    }
  for (let k = 0; k < half / 5; k++) {
    const x = (k % 2 ? 1 : -1) * (24 + (half - 24) * r(k, 2));
    if (!dry(x) || abs(x) < walked) continue;
    const q = world(x, -3.4);
    const store = shelf(s, r(k, 0x5a));
    store.m.place(q.x, q.z, port.headingRad, () => cargo(store, 0, quay, 0, r(k, 3)));
  }

  const crowd = floor([0, 110, 72, 40, 20][rank]! * bustle);
  for (let k = 0; k < crowd; k++) {
    const x = (2 * r(k, 4) - 1) * half;
    const open = abs(x) < 31;
    const z = open ? -4 + 11 * r(k, 5) ** 1.4 : -4 + 2.6 * r(k, 5);
    if (!dry(x) || abs(x) < walked) continue;
    const u = r(k, 6),
      reach = min(half - abs(x), abs(x) - walked, 4 + 12 * r(k, 7)),
      across = open && u > 0.72;
    const q = world(x, z);
    const loaded = u < 0.05;
    const tier = tierOf(r(k, 8)),
      figure = r(k, 9);
    if (reach < 4 || (u > 0.5 && u < 0.72))
      s.cast.add(tier, 'stand', [q.x, quay, q.z], r(k, 10), [0, 0, 0, 0], (f) => person(f, figure, p.banner));
    else {
      const long = across ? 4 : reach;
      if (canal && abs(x - canal.x) < canal.width / 2 + long + 1) continue;
      const [dx, dz] = across ? [n * long, c * long] : [c * long, -n * long];
      s.cast.add(
        tier,
        loaded ? 'roll' : 'walk',
        [q.x, quay, q.z],
        r(k, 10),
        [dx, 0, dz, (loaded ? 0.17 : 0.25) / long],
        (f) => (loaded ? cart(f, figure, p.banner) : person(f, figure, p.banner)),
      );
    }
  }

  // The sailing approach comes in over the middle: boats and ships lie to either side of it.
  for (let k = 0; k < (half - 20) / 2.1; k++) {
    const side = k % 2 ? 1 : -1,
      x = side * (23 + 2.1 * k + 1.4 * r(k, 11));
    if (abs(x) > half || r(k, 12) > 0.8 * bustle) continue;
    // The piers.
    if (abs(abs(x) - 29) < 8 || (rank < 3 && abs(abs(x) - 46) < 8)) continue;
    const boat = localCraft(custom, r(k, 13));
    if (!deep(x, -7 - boat.length)) continue;
    const q = world(x, -7.4 - boat.length / 2);
    s.cast.add(tierOf(r(k, 14)), 'moored', [q.x, 0.05, q.z], r(k, 15), [port.headingRad + PI, 0.04, 0, 0], (f) =>
      craft(f, boat),
    );
  }
  const ships = floor([0, 5, 2, 0, 0][rank]! * min(1, 2 * bustle));
  for (let k = 0, berth = half + 14; k < ships * 4 && berth < half + 260; k++) {
    const side = k % 2 ? 1 : -1,
      length = 27 + 9 * r(k, 16);
    if (k % 2 === 0 && k) berth += 24;
    if (r(k, 17) > 0.62) continue;
    const x = side * (berth + 10 * r(k, 18));
    // Lies to an anchor where there is water enough all round her.
    const z = -34 - 40 * r(k, 19);
    if (![-1, 0, 1].every((t) => deep(x + t * 20, z, 2.4) && deep(x, z + t * 20, 2.4))) continue;
    const q = world(x, z);
    s.cast.add(
      k < 5 ? 0 : 1,
      'moored',
      [q.x, 0, q.z],
      r(k, 20),
      [port.headingRad + PI / 2 + 0.5 * (r(k, 21) - 0.5), 0.014, 0, 0],
      (f) => squareRigger(f, length, k % 3 ? 0xc7913f : 0x9a3b2c, p.banner, r(k, 22) < 0.4),
    );
  }

  // Ferries, fishermen and lateen boats going about their business.
  // A fever keeps the bay empty.
  const traffic = floor([0, 9, 6, 3, 2][rank]! * bustle);
  for (let k = 0; k < traffic * 3; k++) {
    if (k % 3 && r(k, 23) > 0.5) continue;
    const side = k % 2 ? 1 : -1,
      x = side * (74 + 210 * r(k, 24)),
      z = -44 - 90 * r(k, 25);
    const long = 26 + 42 * r(k, 26),
      short = 8 + 12 * r(k, 27),
      turn = 0.5 * (r(k, 28) - 0.5);
    const rim = [0, 1, 2, 3, 4, 5, 6, 7].every((i) => {
      const a = (i * PI) / 4,
        u = long * cos(a),
        v = short * sin(a);
      return deep(x + u * cos(turn) + v * sin(turn), z - u * sin(turn) + v * cos(turn), 1.2);
    });
    if (!rim) continue;
    const q = world(x, z),
      a = port.headingRad + turn;
    const rows = r(k, 29) < 0.45,
      look = localCraft(custom, r(k, 30));
    const boat: Craft = rows
      ? { ...look, length: 6.4, beam: 1.9, rail: 0.75, rig: 'oars' }
      : { ...look, length: 8 + 3 * r(k, 31), rail: 1.1, beam: 2.8, masts: 1, rig: 'sailing' };
    s.cast.add(
      k < 6 ? 0 : 1,
      'sail',
      [q.x, 0.05, q.z],
      r(k, 32),
      [long * cos(a), -long * sin(a), short, (rows ? 1.3 : 2.1) / long],
      (f) => craft(f, boat),
    );
  }
  const flock = [0, 34, 24, 16, 10][rank]!;
  for (let k = 0; k < flock; k++) {
    const q = world((2 * r(k, 33) - 1) * (half + 40), -40 + 70 * r(k, 34));
    const wide = 12 + 34 * r(k, 35);
    s.cast.add(
      tierOf(r(k, 36)),
      'fly',
      [q.x, 9 + 32 * r(k, 37) ** 1.5, q.z],
      r(k, 38),
      [wide, 6 * r(k, 39), wide * 0.62, (k % 3 ? 7 : -7) / wide],
      (f) => bird(f, 2.3, 0xf4f3ee, 0x8d9399),
    );
  }
  if (rank < 3)
    for (const [dx, dz, size] of [
      [0, 90, 1],
      [-0.55, 60, 0.7],
      [0.6, 70, 0.75],
    ] as const) {
      const q = world(dx * half * 2.4, dz);
      s.glows.add('haze', [q.x, 26, q.z], (rank === 1 ? 420 : 240) * size, rank === 1 ? 0.26 : 0.18, size);
    }
}

/** Carts and travellers on the roads out of town, near enough to be seen. */
export function roadLife(s: QuayStage, roads: readonly Vec2[][], within: number) {
  for (const road of roads)
    for (let i = 2; i < road.length - 2; i += 2) {
      const a = road[i - 2]!,
        b = road[i + 2]!,
        x = (a.x + b.x) / 2 - s.center.x,
        z = (a.z + b.z) / 2 - s.center.z;
      const r = roll(Math.round(road[i]!.x), Math.round(road[i]!.z), 0x7a);
      if (r > 0.6 || hypot(x, z) > within) continue;
      const long = hypot(b.x - a.x, b.z - a.z) / 2,
        low = s.surface(a.x - s.center.x, a.z - s.center.z),
        high = s.surface(b.x - s.center.x, b.z - s.center.z);
      const mid = max((low + high) / 2, s.surface(x, z)) + 0.12;
      if (mid < 0.8 || long < 6) continue;
      const loaded = r < 0.2;
      s.cast.add(
        tierOf(r / 0.6),
        loaded ? 'roll' : 'walk',
        [x, mid, z],
        (r * 91) % 1,
        [(b.x - a.x) / 2, (high - low) / 2, (b.z - a.z) / 2, (loaded ? 0.17 : 0.24) / long],
        (f) => (loaded ? cart(f, (r * 37) % 1, s.palette.banner) : person(f, (r * 37) % 1, s.palette.banner)),
      );
    }
}
