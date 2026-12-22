import { tau, type Masonry } from '../port/masonry';
import type { Style } from '../port/district';
import { cypress, flag, iron, panel, timber } from './townArchitecture';
import { manners } from './regions';
import { mix, occlusion, type Palette } from './townStyles';

/**
 * Everything that stands on the shore outside the streets of a town: lights, watchtowers,
 * forts, temples, monasteries, mills, farms, fishing beaches and salt pans. Each is drawn
 * at the origin with its back towards +z, into the batch of the houses around it.
 */
export interface Stand {
  m: Masonry;
  /** Lamplight, drawn with the lit windows of the town. */
  glass: Masonry;
  palette: Palette;
  style: Style;
  /** Drawn height of the ground at a local offset, against the ground at the origin. */
  readonly ground: (x: number, z: number) => number;
  /** 0 close by, 1 across a bay, 2 on the horizon. */
  lod: 0 | 1 | 2;
  seed: number;
  /** Records a lamp for the glow of the night: local position and strength. */
  readonly lamp: (x: number, y: number, z: number, power: number) => void;
}

const lime = 0xf5efe2,
  glow = 0xffd68a;

/** A box without the underside nobody can see. */
export function slab(
  m: Masonry,
  color: number,
  x: number,
  z: number,
  w: number,
  l: number,
  low: number,
  high: number,
  shade = 1,
) {
  const u = x - w / 2,
    v = x + w / 2,
    f = z - l / 2,
    k = z + l / 2;
  m.face(color, [u, low, f], [v, low, f], [v, high, f], [u, high, f], shade);
  m.face(color, [v, low, k], [u, low, k], [u, high, k], [v, high, k], shade);
  m.face(color, [u, high, f], [v, high, f], [v, high, k], [u, high, k], shade);
  m.face(color, [u, low, k], [u, low, f], [u, high, f], [u, high, k], shade);
  m.face(color, [v, low, f], [v, low, k], [v, high, k], [v, high, f], shade);
}

/** Walls darker at the foot and under the eave: two rungs where the near houses take three. */
export function shell(
  m: Masonry,
  color: number,
  w: number,
  l: number,
  foot: number,
  top: number,
  shade: number,
  eave: number,
  seen: (face: number) => boolean = () => true,
) {
  const mid = foot + (top - foot) * 0.6;
  const low = [occlusion.foot, occlusion.foot, 1, 1],
    high = [1, 1, eave, eave];
  for (let face = 0; face < 4; face++) {
    if (!seen(face)) continue;
    const half = (face % 2 ? l : w) / 2,
      out = -(face % 2 ? w : l) / 2;
    m.place(0, 0, (face * Math.PI) / 2, () => {
      m.face(color, [-half, foot, out], [half, foot, out], [half, mid, out], [-half, mid, out], shade, low);
      m.face(color, [-half, mid, out], [half, mid, out], [half, top, out], [-half, top, out], shade, high);
    });
  }
}

/** Two slopes and two gables, the ridge along x. */
export function gable(
  m: Masonry,
  tile: number,
  wall: number,
  w: number,
  l: number,
  eave: number,
  rise: number,
  shade: number,
) {
  const slope = [occlusion.roofEave, occlusion.roofEave, 1, 1];
  for (const dir of [-1, 1]) {
    const f = (dir * l) / 2,
      a = (dir * w) / 2;
    m.face(
      tile,
      [a, eave, f + dir * 0.35],
      [-a, eave, f + dir * 0.35],
      [-a, eave + rise, 0],
      [a, eave + rise, 0],
      shade,
      slope,
    );
    m.face(wall, [a, eave, f], [a, eave + rise, 0], [a, eave, -f], [a, eave, f], shade);
  }
}

/** Four slopes to a short ridge along x. */
export function hip(m: Masonry, tile: number, w: number, l: number, eave: number, rise: number, shade: number) {
  const a = w / 2 + 0.35,
    f = l / 2 + 0.35,
    r = Math.max(0.2, a - f * 0.8);
  const slope = [occlusion.roofEave, occlusion.roofEave, 1, 1];
  const y = eave + rise;
  m.face(tile, [-a, eave, -f], [a, eave, -f], [r, y, 0], [-r, y, 0], shade, slope);
  m.face(tile, [a, eave, f], [-a, eave, f], [-r, y, 0], [r, y, 0], shade * 0.9, slope);
  m.face(tile, [a, eave, -f], [a, eave, f], [r, y, 0], [r, y, 0], shade * 0.95, slope);
  m.face(tile, [-a, eave, f], [-a, eave, -f], [-r, y, 0], [-r, y, 0], shade * 0.95, slope);
}

/** A wall that follows the ground in level steps, as dry-stone builders lay it. */
function run(
  { m, ground }: Stand,
  color: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  height: number,
  thick: number,
  pitch = 7,
) {
  const span = Math.hypot(bx - ax, bz - az),
    n = Math.max(1, Math.round(span / pitch)),
    yaw = Math.atan2(-(bz - az), bx - ax);
  for (let i = 0; i < n; i++) {
    const at = (t: number) => [ax + (bx - ax) * t, az + (bz - az) * t] as const;
    const [x, z] = at((i + 0.5) / n);
    const a = ground(...at(i / n)),
      b = ground(...at((i + 1) / n));
    m.place(x, z, yaw, () =>
      slab(m, color, 0, 0, span / n + 0.05, thick, Math.min(a, b) - 0.6, (a + b) / 2 + height, 0.88 + 0.05 * (i % 3)),
    );
  }
}

function drum(
  m: Masonry,
  color: number,
  x: number,
  z: number,
  foot: number,
  profile: [number, number][],
  sides: number,
  shade = 0.95,
) {
  const first = profile[0]!;
  m.turn(color, x, z, [[foot, first[1]], ...profile], sides, shade, [
    occlusion.foot,
    ...profile.map((_, i) => (i ? 1 : 0.86)),
  ]);
}

function merlons(m: Masonry, color: number, r: number, y: number, count: number, size = 1) {
  for (let i = 0; i < count; i++)
    m.place(0, 0, (i * tau) / count, () => slab(m, color, 0, -r, 1.25 * size, 0.7 * size, y, y + 1.2 * size));
}

function battlement(m: Masonry, color: number, w: number, y: number, size = 1) {
  const n = Math.max(3, Math.round(w / (2.5 * size)));
  for (let side = 0; side < 4; side++)
    m.place(0, 0, (side * Math.PI) / 2, () => {
      for (let i = 0; i < n; i++)
        slab(m, color, w * ((i + 0.5) / n - 0.5), -w / 2 + 0.3, 0.55 * (w / n), 0.6, y, y + 1.15 * size);
    });
}

function dome(m: Masonry, color: number, x: number, z: number, y: number, r: number, sides: number, tall = 1) {
  const profile: [number, number][] = [];
  const steps = sides > 10 ? 5 : 3;
  for (let i = 0; i <= steps; i++) {
    const a = (i * Math.PI) / 2 / steps;
    profile.push([y + r * tall * Math.sin(a), r * Math.cos(a)]);
  }
  m.turn(color, x, z, profile, sides);
}

/** Dark openings on all four fronts of a square tower. */
function slits(m: Masonry, w: number, levels: readonly number[], width = 0.8, height = 1.7) {
  for (let side = 0; side < 4; side++)
    m.place(0, 0, (side * Math.PI) / 2, () => {
      for (const y of levels) panel(m, iron, 0, y, -w / 2 - 0.06, width, height);
    });
}

/** The lit room at the head of a lighthouse: glazing bars by day, a warm core by night. */
function lantern(s: Stand, y: number, r: number, power: number, cap: number) {
  const { m, glass } = s;
  const h = r * 1.9;
  const sides = s.lod === 2 ? 6 : 8;
  m.turn(
    mix(s.palette.stone, 0x4a5a5c, 0.5),
    0,
    0,
    [
      [y, r * 1.2],
      [y + 0.35, r * 1.2],
      [y + 0.35, 0],
    ],
    sides,
  );
  m.turn(
    0x8d9a92,
    0,
    0,
    [
      [y + 0.35, r * 0.86],
      [y + h, r * 0.86],
    ],
    sides,
    0.9,
  );
  for (let i = 0; i < sides && s.lod < 2; i++)
    m.place(0, 0, (i * tau) / sides, () => slab(m, iron, 0, -r * 0.93, 0.16, 0.16, y + 0.35, y + h));
  m.turn(
    cap,
    0,
    0,
    [
      [y + h, r * 1.22],
      [y + h + r * 0.65, r * 0.62],
      [y + h + r * 1.1, 0],
    ],
    sides,
  );
  glass.turn(
    glow,
    0,
    0,
    [
      [y + 0.45, r * 0.9],
      [y + h - 0.1, r * 0.9],
    ],
    sides,
  );
  s.lamp(0, y + 0.35 + h / 2, 0, power);
}

export type LightForm = 'lanterna' | 'round' | 'square' | 'castle' | 'beacon';

/** A light tower `height` metres tall from its foot to the top of the lantern. */
export function lighthouse(s: Stand, form: LightForm, height: number, foot: number) {
  const { m, palette: p } = s;
  const sides = s.lod === 0 ? 16 : 10;
  // Rock and a rough plinth keep the foot dry where the drawn shore runs lower than the real one.
  drum(
    m,
    mix(p.slate, 0x9b8b74, 0.6),
    0,
    0,
    foot - 2,
    [
      [Math.min(0, foot * 0.4), 9.6],
      [0.5, 7.6],
      [0.5, 0],
    ],
    9,
    0.86,
  );
  if (form === 'lanterna') {
    // Two square shafts, one on the other, each under its own balustraded platform.
    const a = height * 0.115,
      lower = height * 0.53;
    const upper = height * 0.9;
    m.walls(
      p.stone,
      0,
      0,
      a * 1.25,
      a * 1.25,
      [
        [-2, 0.7],
        [3, 1],
        [6, 1],
      ],
      0.86,
    );
    m.walls(
      p.stone,
      0,
      0,
      a,
      a,
      [
        [5.8, 0.85],
        [lower * 0.5, 1],
        [lower - 2, 1],
        [lower, 0.72],
      ],
      0.97,
    );
    slab(m, p.stone, 0, 0, a * 1.24, a * 1.24, lower, lower + 1.1);
    m.walls(
      p.stone,
      0,
      0,
      a * 0.74,
      a * 0.74,
      [
        [lower + 1, 0.8],
        [upper * 0.8, 1],
        [upper - 2, 1],
        [upper, 0.72],
      ],
      1,
    );
    slab(m, p.stone, 0, 0, a * 0.98, a * 0.98, upper, upper + 0.9);
    slits(m, a, [lower * 0.3, lower * 0.6, lower * 0.86], 0.9, 2);
    slits(m, a * 0.74, [lower + 8, upper - 9], 0.9, 2);
    // The arms of the city on the lower shaft.
    m.place(0, 0, Math.PI, () => {
      panel(m, lime, 0, lower * 0.42, -a / 2 - 0.09, a * 0.5, a * 0.62);
      panel(m, 0xb1332b, 0, lower * 0.42, -a / 2 - 0.13, a * 0.12, a * 0.62);
      panel(m, 0xb1332b, 0, lower * 0.42 + a * 0.25, -a / 2 - 0.13, a * 0.5, a * 0.12);
    });
    if (s.lod === 0) {
      m.place(0, 0, 0, () => battlement(m, p.stone, a * 1.2, lower + 1.1, 0.8));
      battlement(m, p.stone, a * 0.95, upper + 0.9, 0.7);
    }
    lantern(s, upper + 0.9, Math.max(1.7, height * 0.028), 1.25, p.copper);
    return;
  }
  if (form === 'square' || form === 'beacon') {
    const w = form === 'beacon' ? 4.6 : Math.max(5.4, height * 0.24),
      top = height - 4.4;
    m.walls(
      p.plaster[1]!,
      0,
      0,
      w,
      w,
      [
        [-2, 0.7],
        [2, 0.98],
        [top - 1.6, 1],
        [top, 0.75],
      ],
      0.97,
    );
    slab(m, p.stone, 0, 0, w * 1.24, w * 1.24, top, top + 0.7);
    slits(m, w, form === 'beacon' ? [2.6] : [3, top * 0.5, top - 3.5], 0.8, 1.5);
    if (s.lod === 0) battlement(m, p.stone, w * 1.2, top + 0.7, 0.7);
    if (form === 'beacon') keeper(s, w * 0.5 + 3.4, 0);
    lantern(s, top + 0.7, form === 'beacon' ? 1.15 : 1.6, form === 'beacon' ? 0.72 : 1, p.copper);
    return;
  }
  if (form === 'castle') {
    // A tower on a small fort: the light belongs to its garrison.
    const r = 17,
      wall = 7.5;
    for (let i = 0; i < 6; i++) {
      const a = (i * tau) / 6,
        b = ((i + 1) * tau) / 6;
      const P = (t: number, k: number, y: number): [number, number, number] => [k * Math.sin(t), y, k * Math.cos(t)];
      m.face(
        p.stone,
        P(b, r * 1.08, foot - 2),
        P(a, r * 1.08, foot - 2),
        P(a, r, wall),
        P(b, r, wall),
        0.88,
        [0.72, 0.72, 1, 1],
      );
      m.face(p.paving, P(b, r, wall), P(a, r, wall), P(a, 0, wall), P(b, 0, wall), 0.94);
      m.place(P(a, r - 1.4, 0)[0], P(a, r - 1.4, 0)[2], 0, () =>
        drum(
          m,
          p.stone,
          0,
          0,
          foot - 2,
          [
            [0, 3.4],
            [wall + 1.6, 3],
            [wall + 1.6, 0],
          ],
          8,
          0.92,
        ),
      );
    }
    drum(
      m,
      p.stone,
      0,
      0,
      wall - 1,
      [
        [wall, 3.6],
        [height - 5, 2.9],
        [height - 5, 3.6],
        [height - 4.2, 3.6],
        [height - 4.2, 0],
      ],
      sides,
    );
    flag(m, 9, wall, 4, 1.4, p.banner);
    lantern(s, height - 4.2, 1.6, 1, p.copper);
    return;
  }
  // A round tower in two drums, like the Pisan light of Livorno.
  const r = Math.max(3.4, height * 0.13),
    waist = height * 0.52,
    top = height - 4.6;
  drum(
    m,
    p.stone,
    0,
    0,
    foot - 2,
    [
      [0, r * 1.18],
      [3, r * 1.04],
      [waist, r],
      [waist, r * 1.16],
      [waist + 1.3, r * 1.16],
      [waist + 1.3, r * 0.7],
    ],
    sides,
  );
  m.turn(
    p.stone,
    0,
    0,
    [
      [waist + 1.2, r * 0.74],
      [top, r * 0.68],
      [top, r * 0.88],
      [top + 1, r * 0.88],
      [top + 1, 0],
    ],
    sides,
    0.99,
  );
  if (s.lod === 0) {
    merlons(m, p.stone, r * 1.12, waist + 1.3, 14);
    merlons(m, p.stone, r * 0.84, top + 1, 10, 0.8);
  }
  for (let i = 0; i < 4; i++)
    m.place(0, 0, (i * Math.PI) / 2 + 0.4, () => {
      panel(m, iron, 0, waist * 0.45, -r * 1.03, 0.9, 1.9);
      panel(m, iron, 0, waist + 4.4, -r * 0.75, 0.8, 1.6);
    });
  lantern(s, top + 1, 1.7, 1.05, p.copper);
}

function keeper(s: Stand, x: number, z: number) {
  const { m, palette: p } = s;
  m.place(x, z, 0, () => {
    shell(m, p.plaster[2]!, 7, 6, -3, 3.4, 0.95, 0.72);
    if (p.flatRoof > 0.4) slab(m, p.stone, 0, 0, 7.4, 6.4, 3.4, 3.8);
    else hip(m, p.tiles, 7, 6, 3.4, 1.7, 1);
    panel(m, 0x503932, -1.4, 0, -3.06, 1.1, 2.1);
    panel(m, p.shutter, 1.5, 1, -3.06, 1, 1.2);
  });
}

/** Round and battered along the Genoese, Spanish and Barbary coasts; square and scarped
 * where the viceroys of Naples built, and in Malta. */
export function watchtower(s: Stand, square: boolean, foot: number, height = 13) {
  const { m, palette: p } = s;
  const stone = mix(p.stone, 0xa8926f, 0.45);
  if (square) {
    const w = 9.4;
    m.face(
      stone,
      [-w * 0.66, foot - 1, -w * 0.66],
      [w * 0.66, foot - 1, -w * 0.66],
      [w * 0.5, 6, -w * 0.5],
      [-w * 0.5, 6, -w * 0.5],
      0.95,
      [0.7, 0.7, 1, 1],
    );
    for (let i = 1; i < 4; i++)
      m.place(0, 0, (i * Math.PI) / 2, () =>
        m.face(
          stone,
          [-w * 0.66, foot - 1, -w * 0.66],
          [w * 0.66, foot - 1, -w * 0.66],
          [w * 0.5, 6, -w * 0.5],
          [-w * 0.5, 6, -w * 0.5],
          0.95,
          [0.7, 0.7, 1, 1],
        ),
      );
    m.walls(
      stone,
      0,
      0,
      w,
      w,
      [
        [6, 1],
        [height - 1.8, 1],
        [height, 0.72],
      ],
      1,
    );
    slab(m, stone, 0, 0, w * 1.12, w * 1.12, height, height + 1.4);
    slab(m, stone, 1.4, 1.2, 3.2, 3, height + 1.4, height + 3.6, 0.95);
    slits(m, w, [7.2], 1, 1.5);
    // Machicolation over the door, on the landward side.
    m.place(0, 0, Math.PI, () => {
      panel(m, iron, 0, 5.4, -w / 2 - 0.05, 1.3, 2.1);
      m.box(stone, 0, height - 0.4, -w / 2 - 0.7, 2.6, 1.8, 1.2, 0.9);
    });
    if (s.lod === 0) battlement(m, stone, w * 1.08, height + 1.4, 0.8);
  } else {
    const r = 4.7,
      sides = s.lod === 0 ? 16 : 9;
    drum(
      m,
      stone,
      0,
      0,
      foot - 1,
      [
        [0, r * 1.22],
        [height * 0.42, r],
        [height * 0.42 + 0.3, r * 1.03],
        [height * 0.42 + 0.6, r],
        [height - 1.6, r * 0.95],
        [height - 0.6, r * 1.14],
        [height + 1, r * 1.14],
        [height + 1, 0],
      ],
      sides,
    );
    if (s.lod === 0) merlons(m, stone, r * 1.08, height + 1, 11);
    m.place(1.2, 1, 0.4, () => slab(m, stone, 0, 0, 2.6, 2.6, height + 1, height + 3.2, 0.94));
    for (let i = 0; i < 4; i++)
      m.place(0, 0, (i * Math.PI) / 2, () => panel(m, iron, 0, height * 0.56, -r - 0.04, 0.8, 1.4));
  }
  if (s.seed > 0.45) flag(m, 0, height + 1.4, 0, 1.3, p.banner);
}

/** A bastioned enclosure `r` metres across the half, its parapet level on broken ground. */
export function fort(s: Stand, r: number, corners: number) {
  const { m, palette: p, ground } = s;
  const stone = mix(p.stone, 0xb59b75, 0.3);
  let high = 0,
    low = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i * tau) / 12;
    const h = ground(r * Math.sin(a), r * Math.cos(a));
    high = Math.max(high, h);
    low = Math.min(low, h);
  }
  const wall = Math.min(high, 14) + 8.5;
  const deep = low - 2.5;
  const P = (t: number, k: number, y: number): [number, number, number] => [k * Math.sin(t), y, k * Math.cos(t)];
  const step = tau / corners;
  for (let i = 0; i < corners; i++) {
    const a = i * step + step / 2,
      b = a + step;
    // Each corner throws out an arrow-headed bastion; the curtain runs back between two of them.
    const tip = 1.3,
      wide = 0.24;
    const line = [
      P(a - wide * 0.6, r * 0.97, 0),
      P(a - wide, r * 1.12, 0),
      P(a, r * tip, 0),
      P(a + wide, r * 1.12, 0),
      P(a + wide * 0.6, r * 0.97, 0),
      P(b - wide * 0.6, r * 0.97, 0),
    ];
    for (let k = 1; k < line.length; k++) {
      const [ax, , az] = line[k - 1]!,
        [bx, , bz] = line[k]!;
      // A battered scarp, a rounded cordon in paler stone and an upright parapet over it.
      const out = 1.06,
        cordon = wall - 3.1,
        lip = 1.012,
        tone = 0.84 + 0.05 * (k % 3);
      m.face(
        stone,
        [bx * out, deep, bz * out],
        [ax * out, deep, az * out],
        [ax, cordon, az],
        [bx, cordon, bz],
        tone,
        [0.62, 0.62, 1, 1],
      );
      m.face(
        p.stone,
        [bx * lip, cordon - 0.3, bz * lip],
        [ax * lip, cordon - 0.3, az * lip],
        [ax * lip, cordon + 0.35, az * lip],
        [bx * lip, cordon + 0.35, bz * lip],
        1.04,
      );
      m.face(stone, [bx, cordon, bz], [ax, cordon, az], [ax, wall, az], [bx, wall, bz], tone * 1.04, [0.8, 0.8, 1, 1]);
      m.face(p.stone, [bx, wall, bz], [ax, wall, az], [ax * 0.93, wall, az * 0.93], [bx * 0.93, wall, bz * 0.93], 1);
      m.face(
        stone,
        [ax * 0.93, wall, az * 0.93],
        [bx * 0.93, wall, bz * 0.93],
        [bx * 0.93, wall - 2, bz * 0.93],
        [ax * 0.93, wall - 2, az * 0.93],
        0.8,
      );
      m.face(
        p.paving,
        [bx * 0.93, wall - 2, bz * 0.93],
        [ax * 0.93, wall - 2, az * 0.93],
        [0, wall - 2, 0],
        [0, wall - 2, 0],
        0.9,
      );
      // Embrasures along the faces that look over the water.
      if (s.lod < 2 && k > 1) {
        const span = Math.hypot(bx - ax, bz - az),
          n = Math.floor(span / 7);
        const yaw = Math.atan2(-(ax + bx) / 2, -(az + bz) / 2);
        for (let e = 0; e < n; e++) {
          const t = (e + 0.5) / n;
          m.place((ax + (bx - ax) * t) * 1.008, (az + (bz - az) * t) * 1.008, yaw, () =>
            panel(m, iron, 0, wall - 1.9, -0.1, 1.1, 1.2),
          );
        }
      }
    }
    m.place(line[2]![0] * 0.97, line[2]![2] * 0.97, 0, () => {
      m.turn(
        p.stone,
        0,
        0,
        [
          [wall - 1.6, 0.6],
          [wall, 1.15],
          [wall + 2.4, 1.15],
          [wall + 3.8, 0],
        ],
        7,
      );
    });
  }
  // Barracks along the back, a keep and a chapel in the middle.
  const yard = wall - 2;
  m.place(0, r * 0.42, 0, () => {
    shell(m, p.plaster[1]!, r * 0.95, 8, yard, yard + 6.6, 0.95, 0.72);
    if (p.flatRoof > 0.5) slab(m, p.stone, 0, 0, r * 0.97, 8.5, yard + 6.6, yard + 7.2);
    else gable(m, p.tiles, p.plaster[1]!, r * 0.97, 8, yard + 6.6, 2.6, 0.95);
    for (let i = -3; i <= 3; i++) panel(m, p.shutter, (i * r * 0.9) / 7, yard + 3.6, -4.08, 1.2, 1.6);
  });
  m.place(-r * 0.22, -r * 0.08, 0.1, () => {
    m.walls(
      p.stone,
      0,
      0,
      11,
      11,
      [
        [yard, 0.75],
        [yard + 3, 1],
        [yard + 11, 1],
        [yard + 13, 0.75],
      ],
      0.94,
    );
    slab(m, p.stone, 0, 0, 12, 12, yard + 13, yard + 14.2);
    slits(m, 11, [yard + 4, yard + 8.4], 1.1, 1.8);
    if (s.lod === 0) battlement(m, p.stone, 11.6, yard + 14.2);
    flag(m, 0, yard + 14.2, 0, 2, p.banner);
  });
}

/** Doric, six columns by `along`, some fallen: `standing` is the share still upright. */
export function temple(s: Stand, along: number, standing: number) {
  const { m, ground } = s;
  // Honey-coloured limestone in Magna Graecia, white marble round the Aegean.
  const gold = s.style === 'sicilian' || s.style === 'tyrrhenian' ? 0xe2c08c : 0xefe6d2;
  const pitch = 3.7,
    w = 5 * pitch,
    l = (along - 1) * pitch,
    h = 8.2;
  let top = 0,
    low = 0;
  for (const x of [-w / 2 - 2, 0, w / 2 + 2])
    for (const z of [-l / 2 - 2, 0, l / 2 + 2]) {
      top = Math.max(top, ground(x, z));
      low = Math.min(low, ground(x, z));
    }
  const y = top + 1.3;
  slab(m, gold, 0, 0, w + 5.2, l + 5.2, low - 1, y - 0.9, 0.8);
  slab(m, gold, 0, 0, w + 4, l + 4, y - 1, y - 0.45, 0.9);
  slab(m, gold, 0, 0, w + 2.8, l + 2.8, y - 0.5, y, 1);
  const sides = s.lod === 0 ? 10 : 6;
  const stand: boolean[] = [];
  const places: [number, number][] = [];
  for (let i = 0; i < 6; i++) places.push([i * pitch - w / 2, -l / 2]);
  for (let j = 1; j < along; j++) places.push([w / 2, j * pitch - l / 2]);
  for (let i = 4; i >= 0; i--) places.push([i * pitch - w / 2, l / 2]);
  for (let j = along - 2; j > 0; j--) places.push([-w / 2, j * pitch - l / 2]);
  for (const [i, [x, z]] of places.entries()) {
    // Columns fell in runs, not one by one.
    const fate = 0.5 + 0.34 * Math.sin(i * 0.42 + 6 * s.seed) + 0.16 * Math.sin(i * 2.3 + 9 * s.seed);
    const up = fate < standing;
    stand.push(up);
    const height = up ? h : h * Math.max(0.06, 0.55 * (1 - fate));
    m.turn(
      gold,
      x,
      z,
      [
        [y, 0.98],
        [y + height * 0.5, 0.92],
        [y + height, 0.76],
      ],
      sides,
      0.94 + 0.06 * Math.sin(i * 7),
    );
    if (up) {
      m.turn(
        gold,
        x,
        z,
        [
          [y + h, 0.78],
          [y + h + 0.55, 1.2],
        ],
        sides,
        0.86,
      );
      slab(m, gold, x, z, 2.4, 2.4, y + h + 0.55, y + h + 1);
    } else
      m.turn(
        gold,
        x,
        z,
        [
          [y + height, 0.76],
          [y + height, 0],
        ],
        sides,
        1.05,
      );
  }
  for (const [i, [x, z]] of places.entries()) {
    const j = (i + 1) % places.length;
    if (!stand[i] || !stand[j]) continue;
    const [u, v] = places[j]!;
    const alongX = Math.abs(u - x) > Math.abs(v - z);
    slab(
      m,
      gold,
      (x + u) / 2,
      (z + v) / 2,
      alongX ? pitch + 1.6 : 1.7,
      alongX ? 1.7 : pitch + 1.6,
      y + h + 1,
      y + h + 2.9,
      0.96,
    );
  }
  if (s.lod === 0)
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4,
        r = 5 + i * 2.6;
      const x = r * Math.sin(a),
        z = r * Math.cos(a);
      m.place(x, z, a * 1.7, () => m.box(gold, 0, Math.max(y, ground(x, z)) + 0.4, 0, 1.9, 1.1, 1.3, 0.84));
    }
}

/** One nave, a bell tower and, where the coast builds so, a dome. `size` scales the parish. */
export function church(s: Stand, w: number, l: number, foot: number) {
  const { m, palette: p } = s;
  const white = s.style === 'aegean';
  const wall = white ? lime : p.plaster[1]!;
  const h = w * 0.82;
  shell(m, wall, w, l, foot, h, 0.97, 0.7);
  if (white || p.flatRoof > 0.6) {
    slab(m, wall, 0, 0, w + 0.3, l + 0.3, h, h + 0.5);
    m.turn(
      wall,
      0,
      l * 0.12,
      [
        [h + 0.4, w * 0.36],
        [h + 2, w * 0.36],
      ],
      10,
    );
    dome(m, white ? p.shutter : p.copper, 0, l * 0.12, h + 2, w * 0.37, s.lod ? 8 : 12);
  } else m.place(0, 0, Math.PI / 2, () => gable(m, p.tiles, wall, l + 0.5, w, h, w * 0.3, 1));
  // A cornice and shallow buttresses break up the long side walls.
  slab(m, p.stone, 0, 0, w + 0.5, l + 0.2, h - 0.75, h - 0.25, 0.92);
  if (!s.lod)
    for (const side of [-1, 1])
      for (const t of [-0.42, -0.14, 0.14, 0.42]) slab(m, p.stone, (side * w) / 2, t * l, 0.7, 1, foot, h - 0.7, 0.94);
  // A gabled front, a round window and a door towards the street.
  const f = -l / 2 - 0.35;
  m.face(p.stone, [-w / 2, foot, f], [w / 2, foot, f], [w / 2, h + 0.6, f], [-w / 2, h + 0.6, f], 1, [0.7, 0.7, 1, 1]);
  m.face(p.stone, [-w / 2, h + 0.6, f], [w / 2, h + 0.6, f], [0, h + w * 0.42, f], [0, h + w * 0.42, f], 1);
  panel(m, 0x4a352a, 0, 0, f - 0.08, w * 0.2, h * 0.42);
  panel(m, iron, 0, h * 0.72, f - 0.08, w * 0.15, w * 0.15);
  if (s.lod < 2)
    for (const side of [-1, 1])
      m.place(0, 0, (side * Math.PI) / 2, () => {
        for (const t of [-0.28, 0, 0.28]) panel(m, iron, t * l, h * 0.45, -w / 2 - 0.08, 0.9, 2.2);
      });
  const t = w * 0.36,
    high = h * (1.9 + 0.7 * s.seed);
  m.place((s.seed > 0.5 ? 1 : -1) * (w / 2 + t / 2), l * 0.24, 0, () => {
    m.walls(
      wall,
      0,
      0,
      t,
      t,
      [
        [foot, 0.7],
        [2, 1],
        [high - 1.4, 1],
        [high, 0.76],
      ],
      0.98,
    );
    slab(m, p.stone, 0, 0, t * 1.16, t * 1.16, high, high + 0.4);
    slits(m, t, [high - t * 0.95], t * 0.42, t * 0.66);
    if (white || p.flatRoof > 0.6) dome(m, white ? p.shutter : p.copper, 0, 0, high + 0.4, t * 0.5, 8);
    else
      m.turn(
        s.seed > 0.7 ? p.copper : p.tiles,
        0,
        0,
        [
          [high + 0.4, t * 0.76],
          [high + t * (0.8 + s.seed), 0],
        ],
        4,
        0.95,
      );
  });
  if (asleepLess(s)) panel(s.glass, glow, 0, h * 0.72, f - 0.16, w * 0.13, w * 0.13);
}
const asleepLess = (s: Stand) => s.seed > 0.3;

/** Whitewashed prayer hall. Square minarets in the west, round ones under a lead cone in the east. */
export function mosque(s: Stand, foot: number) {
  const { m, palette: p } = s;
  const west = manners[s.style].lime;
  const w = 13,
    h = west ? 6.4 : 8.4,
    wall = west ? lime : p.stone;
  shell(m, wall, w, w, foot, h, 0.96, 0.78);
  slab(m, wall, 0, 0, w + 0.5, w + 0.5, h, h + 0.6);
  m.turn(
    wall,
    0,
    0,
    [
      [h + 0.5, w * 0.36],
      [h + 2.2, w * 0.36],
    ],
    s.lod ? 8 : 12,
  );
  dome(m, west ? lime : p.copper, 0, 0, h + 2.2, w * 0.37, s.lod ? 10 : 16, west ? 1.05 : 0.86);
  for (let side = 0; side < 4 && s.lod < 2; side++)
    m.place(0, 0, (side * Math.PI) / 2, () => {
      for (const u of [-0.3, 0, 0.3])
        panel(m, u || side ? p.shutter : 0x4a352a, u * w, u || side ? 2 : 0, -w / 2 - 0.08, 1.4, 2.6);
    });
  const side = (s.seed > 0.5 ? 1 : -1) * (w / 2 + 1.4),
    high = 19 + 7 * s.seed;
  m.place(side, w * 0.3, 0, () => {
    if (west) {
      m.walls(
        wall,
        0,
        0,
        3.8,
        3.8,
        [
          [foot, 0.7],
          [2, 1],
          [high - 1, 1],
          [high, 0.8],
        ],
        0.99,
      );
      slab(m, p.copper, 0, 0, 4.1, 4.1, high - 3.2, high - 2.5);
      slab(m, wall, 0, 0, 1.9, 1.9, high, high + 3.6);
      slits(m, 3.8, [high * 0.45, high * 0.7], 0.7, 1.6);
      dome(m, p.copper, 0, 0, high + 3.6, 1.1, 8);
    } else {
      drum(
        m,
        p.stone,
        0,
        0,
        foot,
        [
          [0, 1.9],
          [4, 1.8],
          [5, 1.15],
          [high, 1.05],
          [high, 1.8],
          [high + 0.9, 1.8],
          [high + 0.9, 0.95],
          [high + 4, 0.92],
        ],
        8,
        1,
      );
      m.turn(
        p.slate,
        0,
        0,
        [
          [high + 4, 1.2],
          [high + 9.5, 0],
        ],
        8,
      );
    }
  });
  // The ring of lamps on the gallery, for the evening prayer.
  const r = west ? 1.4 : 1;
  s.glass.turn(
    glow,
    side,
    w * 0.3,
    [
      [high + 0.8, r],
      [high + 1.3, r],
    ],
    6,
  );
}

/** The tomb of a holy man: a white cube, a dome and a low white wall, alone on its rise. */
export function koubba({ m, lod }: Stand, foot: number) {
  shell(m, lime, 5.6, 5.6, foot, 4.2, 1, 0.84);
  slab(m, lime, 0, 0, 5.8, 5.8, 4.2, 4.6);
  for (const x of [-1, 1]) for (const z of [-1, 1]) slab(m, lime, x * 2.5, z * 2.5, 0.7, 0.7, 4.6, 5.5);
  m.turn(
    lime,
    0,
    0,
    [
      [4.5, 2.4],
      [5.2, 2.4],
    ],
    8,
  );
  dome(m, lime, 0, 0, 5.2, 2.4, lod ? 8 : 12, 1.1);
  panel(m, 0x2f5a4e, 0, 0, -2.88, 1.3, 2.3);
}

/** A cylinder tower with a thatched cap. Twelve jib sails round an Aegean mill, four
 * latticed sails on a western one; the canvas is furled on some. */
export function windmill(s: Stand, foot: number) {
  const { m, palette: p } = s;
  const jibs = manners[s.style].mill === 'jib';
  const sides = s.lod === 0 ? 14 : 8;
  const wall = jibs ? lime : p.plaster[1]!;
  drum(
    m,
    wall,
    0,
    0,
    foot,
    [
      [0, 3.5],
      [8.2, 3.05],
    ],
    sides,
    0.99,
  );
  m.turn(
    jibs ? 0x9a8357 : p.slate,
    0,
    0,
    [
      [8.1, 3.5],
      [9.4, 2.4],
      [11.2, 0],
    ],
    sides,
    0.98,
  );
  panel(m, 0x503932, 0, 0, -3.55, 1.2, 2.2);
  panel(m, iron, 0, 4.7, -3.36, 0.8, 1);
  const hub = 8.7,
    z = -4.9,
    r = jibs ? 5.6 : 7;
  m.box(timber, 0, hub, -3.6, 0.35, 0.35, 3.2);
  const spars = jibs ? (s.lod ? 8 : 10) : 4;
  const turn = 0.9 * s.seed;
  const at = (a: number, k: number, back = 0): [number, number, number] => [
    k * Math.sin(a),
    hub + k * Math.cos(a),
    z + back,
  ];
  for (let i = 0; i < spars; i++) {
    const a = turn + (i * tau) / spars,
      n = 0.12 / r;
    m.face(timber, at(a - n * 6, 0.3), at(a + n * 6, 0.3), at(a + n, r), at(a - n, r));
    const next = turn + ((i + 1) * tau) / spars;
    if (jibs) {
      if ((i * 7 + Math.floor(s.seed * 10)) % 5)
        m.face(0xf1e4c4, at(a, r * 0.98), at(a, r * 0.2), at(next - 0.12, r * 0.72, 0.5), at(a, r * 0.98), 0.98);
    } else {
      const side = (k: number, off: number): [number, number, number] => {
        const [x, y, d] = at(a, k);
        return [x + off * Math.cos(a), y - off * Math.sin(a), d + 0.1];
      };
      m.face(0xe6d5ae, side(r * 0.24, 0.1), side(r * 0.24, 1.5), side(r * 0.97, 1.5), side(r * 0.97, 0.1), 0.95);
    }
  }
}

/** Walls round a court, cells against them, a domed church in the middle and one high tower. */
export function monastery(s: Stand, size: number) {
  const { m, palette: p, ground } = s;
  const white = s.style === 'aegean';
  const wall = mix(p.stone, 0xbfa784, 0.35);
  const w = size,
    l = size * 0.8;
  let high = 0,
    low = 0;
  for (const x of [-w / 2, 0, w / 2])
    for (const z of [-l / 2, 0, l / 2]) {
      high = Math.max(high, ground(x, z));
      low = Math.min(low, ground(x, z));
    }
  const yard = Math.min(high, 12) + 0.4,
    foot = low - 2,
    top = yard + 8.4;
  slab(m, p.paving, 0, 0, w - 1, l - 1, foot, yard, 0.92);
  for (let side = 0; side < 4; side++) {
    const long = side % 2 ? l : w,
      off = (side % 2 ? w : l) / 2 - 3;
    m.place(0, 0, (side * Math.PI) / 2, () => {
      m.place(0, -off, 0, () => {
        shell(m, side === 1 ? p.plaster[2]! : wall, long, 6.4, foot, top, 0.94, 0.7);
        if (p.flatRoof > 0.7) slab(m, p.stone, 0, 0, long + 0.4, 6.9, top, top + 0.5);
        else hip(m, p.tiles, long, 6.4, top, 1.9, 0.98);
        const n = Math.floor(long / 5);
        for (let i = 0; i < n; i++)
          for (const y of [yard + 5.6]) panel(m, iron, long * ((i + 0.5) / n - 0.5), y, -3.28, 0.9, 1.5);
        if (!side) panel(m, 0x4a352a, 0, yard, -3.3, 2.6, 3.8);
      });
    });
  }
  m.place(0, l * 0.06, 0, () => {
    const c = white ? lime : p.plaster[1]!;
    shell(m, c, 9, 15, yard, yard + 8, 0.98, 0.75);
    m.place(0, 0, Math.PI / 2, () => gable(m, p.tiles, c, 15.4, 9, yard + 8, 2.7, 1));
    m.turn(
      c,
      0,
      1,
      [
        [yard + 8, 3],
        [yard + 12.6, 3],
      ],
      8,
    );
    dome(m, white ? p.shutter : p.copper, 0, 1, yard + 12.6, 3.2, s.lod ? 8 : 12);
  });
  m.place(-w / 2 + 5, l / 2 - 5, 0, () => {
    m.walls(
      wall,
      0,
      0,
      7.4,
      7.4,
      [
        [foot, 0.7],
        [yard + 4, 1],
        [yard + 21, 1],
        [yard + 23, 0.74],
      ],
      0.97,
    );
    slab(m, p.stone, 0, 0, 8.3, 8.3, yard + 23, yard + 24);
    slits(m, 7.4, [yard + 12, yard + 18], 0.9, 1.8);
    if (s.lod === 0) battlement(m, p.stone, 8, yard + 24);
  });
  for (const x of [-0.3, 0.32]) cypress(m, x * w, yard - 0.3, -l * 0.22, 11 + 4 * s.seed, 1);
}

/** A house, a barn and a yard with a wall round it. Two or three cypresses mark the gate. */
export function farm(s: Stand, w: number, l: number, foot: number) {
  const { m, palette: p, ground } = s;
  const wall = p.plaster[Math.floor(s.seed * 97) % p.plaster.length]!;
  const flat = s.seed < p.flatRoof;
  const blind = p.flatRoof > 0.8;
  shell(m, wall, w, l, foot, 6.6, 0.95, flat ? 0.8 : 0.66);
  if (flat) {
    slab(m, p.stone, 0, 0, w + 0.4, l + 0.4, 6.6, 7.1);
    slab(m, wall, w * 0.24, 0.6, w * 0.36, l * 0.6, 7.1, 9.2, 0.97);
  } else hip(m, p.tiles, w, l, 6.6, 1.45 + s.seed, 1);
  if (s.lod < 2)
    for (let face = 0; face < 4; face++) {
      const span = face % 2 ? l : w,
        out = -(face % 2 ? w : l) / 2 - 0.08;
      m.place(0, 0, (face * Math.PI) / 2, () => {
        for (const u of face % 2 ? [-0.22, 0.22] : [-0.34, 0, 0.34]) {
          if (!blind || !u) panel(m, p.shutter, u * span, 4, out, blind ? 0.62 : 1, blind ? 0.85 : 1.4);
          if (blind && face) continue;
          panel(
            m,
            u || face ? p.shutter : 0x503932,
            u * span,
            u || face ? 0.9 : 0,
            out,
            u || face ? 1.1 : 1.6,
            u || face ? 1.3 : 2.4,
          );
        }
      });
    }
  if (s.seed > 0.35) panel(s.glass, glow, -0.34 * w, 1, -l / 2 - 0.16, 0.9, 1.1);
  const side = s.seed > 0.5 ? 1 : -1;
  const bx = side * (w / 2 + 7),
    bz = -3;
  const b = ground(bx, bz);
  m.place(bx, bz, Math.PI / 2, () => {
    shell(m, mix(wall, p.stone, 0.5), 10, 6, Math.min(foot, b - 3), b + 3.8, 0.9, 0.7);
    if (flat) slab(m, p.stone, 0, 0, 10.3, 6.3, b + 3.8, b + 4.2);
    else gable(m, p.tiles, wall, 10.4, 6, b + 3.8, 1.8, 0.93);
  });
  if (s.lod === 2) return;
  const stone = mix(p.slate, p.stone, 0.7);
  const x0 = -w / 2 - 9,
    x1 = w / 2 + 14,
    z0 = -l / 2 - 17,
    z1 = l / 2 + 4;
  run(s, stone, x0, z0, -2.4, z0, 1.7, 0.6);
  run(s, stone, 2.4, z0, x1, z0, 1.7, 0.6);
  run(s, stone, x0, z1, x1, z1, 1.7, 0.6);
  run(s, stone, x0, z0, x0, z1, 1.7, 0.6);
  run(s, stone, x1, z0, x1, z1, 1.7, 0.6);
  for (const [x, z, h] of [
    [-3.6, z0 - 2, 12],
    [3.6, z0 - 2, 10.5],
    [x0 + 3, z1 - 2, 9],
  ] as const)
    cypress(m, x, ground(x, z) - 0.4, z, h + 3 * s.seed, 0.95);
}

export function chapel(s: Stand, w: number, l: number, foot: number) {
  const { m, palette: p } = s;
  const white = manners[s.style].lime;
  const wall = white ? lime : p.plaster[1]!,
    h = 4.6;
  shell(m, wall, w, l, foot, h, 0.99, 0.74);
  if (s.style === 'aegean' && s.seed > 0.4) {
    slab(m, wall, 0, 0, w + 0.2, l + 0.2, h, h + 0.4);
    m.turn(
      wall,
      0,
      0.8,
      [
        [h + 0.4, 2.3],
        [h + 1.5, 2.3],
      ],
      8,
    );
    dome(m, p.shutter, 0, 0.8, h + 1.5, 2.4, s.lod ? 8 : 12);
  } else m.place(0, 0, Math.PI / 2, () => gable(m, white ? 0xe8dcc6 : p.tiles, wall, l + 0.5, w, h, 2, 1));
  // A wall belfry over the door, one bell in its arch.
  const f = -l / 2 - 0.2;
  slab(m, wall, 0, f, w * 0.92, 0.6, h - 1, h + 2);
  slab(m, wall, -0.75, f, 0.5, 0.6, h + 2, h + 4);
  slab(m, wall, 0.75, f, 0.5, 0.6, h + 2, h + 4);
  slab(m, wall, 0, f, 2.2, 0.7, h + 4, h + 4.6);
  m.box(0x8a6b35, 0, h + 3, f, 0.6, 0.8, 0.5);
  panel(m, 0x503932, 0, 0, f - 0.36, 1.3, 2.3);
  cypress(m, w / 2 + 2.6, s.ground(w / 2 + 2.6, 2) - 0.4, 2, 9 + 4 * s.seed, 1);
}

/** Dry-stone sheepfold with a shepherd's stone hut. */
export function fold(s: Stand) {
  const { m, ground, palette: p } = s;
  const stone = mix(p.slate, 0xc4b79c, 0.7);
  const n = 9;
  const P = (i: number) => {
    const a = (i * tau) / n,
      r = 9 + 2.4 * Math.sin(i * 2.1 + 7 * s.seed);
    return [r * 1.2 * Math.sin(a), r * Math.cos(a)] as const;
  };
  for (let i = 0; i < n - 1; i++) run(s, stone, ...P(i), ...P(i + 1), 1.5, 0.7, 9);
  const [x, z] = P(n - 1);
  const y = ground(x, z);
  m.turn(
    stone,
    x,
    z,
    [
      [y - 2, 2.7],
      [y + 2.2, 2.5],
      [y + 3.2, 1.7],
      [y + 4.3, 0],
    ],
    7,
    0.94,
  );
}

/** An open boat hauled up on the sand, bow to the sea, propped level. */
function hauled(m: Masonry, x: number, y: number, z: number, yaw: number, paint: number, len: number) {
  const sections = 5;
  m.place(
    x,
    z,
    yaw,
    () => {
      const P = (i: number, side: number, top: boolean): [number, number, number] => {
        const t = (2 * i) / sections - 1;
        const beam = len * 0.17 * (1 - 0.92 * t * t);
        return [side * beam * (top ? 1 : 0.42), (top ? 0.95 : 0.1) + 0.42 * t * t, (t * len) / 2];
      };
      for (let i = 0; i < sections; i++)
        for (const side of [-1, 1]) {
          m.face(timber, P(i, side, false), P(i + 1, side, false), P(i + 1, side, true), P(i, side, true), 0.95);
          const strake = (j: number): [[number, number, number], [number, number, number]] => {
            const [a, b, c] = P(j, side, true);
            return [
              [a * 1.03, b - 0.26, c],
              [a * 1.05, b + 0.03, c],
            ];
          };
          const [a, b] = strake(i),
            [c, d] = strake(i + 1);
          m.face(paint, a, c, d, b);
        }
      for (let i = 0; i < sections; i++)
        m.face(0x5d4028, P(i, -1, false), P(i + 1, -1, false), P(i + 1, 1, false), P(i, 1, false));
      for (const t of [-0.2, 0.18]) m.box(0x9a6c42, 0, 0.8, t * len, len * 0.31, 0.09, 0.32);
    },
    y,
  );
}

/** Drawn-up boats, nets drying on poles and a plank hut above the tide. */
export function fishingBeach(s: Stand) {
  const { m, ground, palette: p } = s;
  const paints = [p.banner, p.shutter, 0xe6d3a4, 0x3b6d85, 0xb6572f];
  const count = 3 + Math.floor(3.9 * s.seed);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 5.6 + 1.6 * Math.sin(i * 5 + 9 * s.seed),
      z = -3.4 + 1.8 * Math.sin(i * 3.3 + 4 * s.seed);
    hauled(
      m,
      x,
      Math.max(0.5, ground(x, z) + 0.12),
      z,
      Math.PI + 0.3 * Math.sin(i * 4.1 + s.seed),
      paints[(i + Math.floor(s.seed * 5)) % 5]!,
      6 + (i % 3) * 0.8,
    );
  }
  if (s.lod === 2) return;
  for (const [k, x] of [-13, 11].entries()) {
    const z = 6 + 2 * k;
    for (let i = 0; i < 4; i++) {
      const u = x + i * 3.2 - 5,
        y = ground(u, z);
      m.box(timber, u, y + 1, z, 0.14, 3.4, 0.14);
      if (i === 3) continue;
      const next = ground(u + 3.2, z);
      m.face(0xa89270, [u, y + 0.75, z], [u + 3.2, next + 0.75, z], [u + 3.2, next + 2.5, z], [u, y + 2.5, z], 0.9);
    }
  }
  const y = ground(0, 11);
  m.place(0, 11, 0.08, () => {
    slab(m, 0xae9068, 0, 0, 5.4, 4, y - 1.5, y + 2.5, 0.92);
    gable(m, 0x857052, 0xae9068, 5.8, 4.2, y + 2.5, 1.3, 0.95);
    panel(m, iron, 1, y, -2.06, 1.1, 1.9);
  });
}

/** Tuna works: the long boat house, a tower to watch for the shoal, black boats and rows of anchors. */
export function tonnara(s: Stand, foot: number) {
  const { m, palette: p, ground } = s;
  const wall = p.plaster[1]!;
  shell(m, wall, 46, 12, foot, 7.4, 0.95, 0.68);
  gable(m, p.tiles, wall, 46.6, 12, 7.4, 3.2, 1);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 5.5;
    panel(m, 0x43342a, x, 0, -6.1, 3.4, 3.4);
    m.face(0x43342a, [x - 1.7, 3.4, -6.1], [x + 1.7, 3.4, -6.1], [x + 0.9, 4.7, -6.1], [x - 0.9, 4.7, -6.1]);
  }
  m.place(30, 6, 0, () => {
    const g = ground(30, 6);
    m.walls(
      p.stone,
      0,
      0,
      8.4,
      8.4,
      [
        [Math.min(foot, g - 2), 0.7],
        [3, 1],
        [14, 1],
        [16, 0.74],
      ],
      0.95,
    );
    slab(m, p.stone, 0, 0, 9.4, 9.4, 16, 17.2);
    slits(m, 8.4, [5, 10], 0.9, 1.7);
    if (s.lod === 0) battlement(m, p.stone, 9.1, 17.2);
  });
  m.place(-29, 3, Math.PI / 2, () => {
    const g = ground(-29, 3);
    shell(m, p.plaster[3]!, 16, 7, Math.min(foot, g - 2), g + 6, 0.95, 0.7);
    hip(m, p.tiles, 16, 7, g + 6, 2, 1);
  });
  for (let i = 0; i < 4; i++) {
    const x = -14 + i * 9;
    hauled(m, x, Math.max(0.5, ground(x, -14) + 0.12), -14, Math.PI + 0.1 * Math.sin(i * 3), 0x2e2a29, 11);
  }
  if (s.lod === 0)
    for (let i = 0; i < 16; i++) {
      const x = 17 + (i % 8) * 1.7,
        z = -9 - Math.floor(i / 8) * 2.6,
        y = ground(x, z);
      m.box(iron, x, y + 0.9, z, 0.16, 1.9, 0.16);
      m.box(iron, x, y + 0.3, z, 1.2, 0.2, 0.16);
    }
}

/** Shallow ponds between low banks, some pink with brine, and the harvest heaped along them. */
export function saltPans(s: Stand, cols: number, rows: number) {
  const { m, ground } = s;
  const brine = [0x9fb4ae, 0xc9a7a0, 0xb8c2b4, 0xd8c3b2, 0x8fa9a8];
  const w = 19,
    l = 13;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = (i - (cols - 1) / 2) * (w + 1.6),
        z = j * (l + 1.6);
      const corners = [
        ground(x - w / 2, z - l / 2),
        ground(x + w / 2, z - l / 2),
        ground(x - w / 2, z + l / 2),
        ground(x + w / 2, z + l / 2),
        ground(x, z),
      ];
      const y = Math.max(...corners) + 0.28,
        low = Math.min(...corners) - 0.8;
      if (y - low > 3.2) continue;
      slab(m, 0xb9a88a, x, z, w + 1.6, l + 1.6, low, y, 0.92);
      const tint = brine[(i * 3 + j * 2 + Math.floor(s.seed * 5)) % 5]!;
      m.face(
        tint,
        [x - w / 2, y + 0.05, z - l / 2],
        [x + w / 2, y + 0.05, z - l / 2],
        [x + w / 2, y + 0.05, z + l / 2],
        [x - w / 2, y + 0.05, z + l / 2],
        1.02,
      );
      if ((i + j) % 2 === 0 && s.lod < 2)
        for (const t of [-0.3, 0, 0.3])
          m.turn(
            0xfaf6ee,
            x + t * w,
            z + l / 2 + 0.4,
            [
              [y, 1.7],
              [y + 1.5, 0],
            ],
            7,
          );
    }
}

/** A run of tall arches, broken off at both ends. */
export function aqueduct(s: Stand, spans: number) {
  const { m, ground } = s;
  const stone = 0xd8bd8f;
  for (let i = 0; i <= spans; i++) {
    const x = (i - spans / 2) * 7.4,
      g = ground(x, 0);
    const broken = i === 0 || i === spans;
    slab(m, stone, x, 0, 2.3, 2.9, g - 2, broken ? 5.4 : 7.4, 0.94);
    if (i === spans) break;
    const mid = x + 3.7;
    // Voussoirs in three straight pieces a side read as an arch from the sea.
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 6,
        b = ((k + 1) * Math.PI) / 6;
      const A = (t: number): [number, number] => [mid - 2.6 * Math.cos(t), 5.6 + 2.6 * Math.sin(t)];
      const [ax, ay] = A(a),
        [bx, by] = A(b);
      for (const z of [-1.45, 1.45]) m.face(stone, [ax, ay, z], [bx, by, z], [bx, 9.4, z], [ax, 9.4, z], 0.97);
      m.face(stone, [ax, ay, -1.45], [bx, by, -1.45], [bx, by, 1.45], [ax, ay, 1.45], 0.62);
    }
    m.face(
      stone,
      [mid - 3.7, 9.4, -1.45],
      [mid + 3.7, 9.4, -1.45],
      [mid + 3.7, 9.4, 1.45],
      [mid - 3.7, 9.4, 1.45],
      1.02,
    );
  }
}

/** Two free columns or a few, on a stepped base: all that is left of a harbour monument. */
export function columns(s: Stand, count: number, height: number, foot: number) {
  const { m } = s;
  const stone = 0xe6d7b8;
  slab(m, stone, 0, 0, 4 + count * 4.4, 7, foot, 0.9, 0.86);
  slab(m, stone, 0, 0, 2.4 + count * 4.4, 5.4, 0.8, 1.6, 0.95);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 4.4;
    slab(m, stone, x, 0, 2.6, 2.6, 1.6, 2.6);
    m.turn(
      stone,
      x,
      0,
      [
        [2.6, 1.05],
        [2.6 + height * 0.5, 1],
        [2.6 + height, 0.82],
      ],
      s.lod ? 7 : 12,
    );
    m.turn(
      stone,
      x,
      0,
      [
        [2.6 + height, 0.85],
        [3.8 + height, 1.35],
      ],
      s.lod ? 7 : 12,
      0.9,
    );
    slab(m, stone, x, 0, 2.9, 2.9, 3.8 + height, 4.5 + height);
  }
}
