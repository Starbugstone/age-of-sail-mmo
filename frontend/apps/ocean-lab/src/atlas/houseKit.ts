import type { Style } from '../port/district';
import type { Masonry } from '../port/masonry';
import { coat } from './facadePaint';
import { gable, hip, slab } from './shoreArt';
import { iron, panel, timber } from './townArchitecture';
import { mix, type Palette } from './townStyles';

interface Tradition {
  /** Width of the main block as a fraction of its plot, and pitch in metres per metre of depth. */
  width: number;
  pitch: number;
  floors: [number, number];
  extra?: number;
  gable?: boolean;
  crown?: 'altana' | 'genoise' | 'mirador' | 'vault' | 'dormer' | 'dovecote' | 'dome' | 'wind';
  windows:
    | 'pointed'
    | 'bands'
    | 'shutters'
    | 'gallery'
    | 'grille'
    | 'loggia'
    | 'corbels'
    | 'small'
    | 'wood'
    | 'triple'
    | 'tall';
  bay?: 'painted' | 'timber' | 'casbah' | 'screen';
  sparse?: boolean;
  stairs?: boolean;
  blue?: boolean;
}
export const traditions: Record<Style, Tradition> = {
  venetian: { width: 0.86, pitch: 0.16, floors: [2, 5], extra: 1, crown: 'altana', windows: 'pointed' },
  ligurian: { width: 0.83, pitch: 0.21, floors: [4, 6], extra: 2, windows: 'bands' },
  provencal: { width: 0.98, pitch: 0.18, floors: [2, 4], gable: true, crown: 'genoise', windows: 'shutters' },
  catalan: { width: 0.97, pitch: 0.14, floors: [2, 4], gable: true, windows: 'gallery' },
  andalusian: { width: 0.81, pitch: 0.17, floors: [1, 3], crown: 'mirador', windows: 'grille', sparse: true },
  tyrrhenian: { width: 0.9, pitch: 0.19, floors: [2, 4], crown: 'vault', windows: 'loggia', stairs: true },
  sicilian: { width: 0.96, pitch: 0.15, floors: [2, 4], windows: 'corbels' },
  maltese: { width: 0.94, pitch: 0, floors: [2, 4], windows: 'small', bay: 'painted' },
  dalmatian: { width: 0.82, pitch: 0.34, floors: [3, 5], gable: true, crown: 'dormer', windows: 'shutters' },
  aegean: {
    width: 0.8,
    pitch: 0.12,
    floors: [1, 2],
    crown: 'dovecote',
    windows: 'small',
    sparse: true,
    stairs: true,
    blue: true,
  },
  hellenic: { width: 0.98, pitch: 0.24, floors: [2, 2], windows: 'wood' },
  ottoman: { width: 0.86, pitch: 0.155, floors: [2, 3], windows: 'tall', bay: 'timber' },
  levantine: { width: 0.95, pitch: 0.28, floors: [2, 3], windows: 'triple', crown: 'dome' },
  maghrebi: { width: 0.92, pitch: 0.16, floors: [1, 3], windows: 'small', bay: 'casbah', sparse: true },
  tunisian: {
    width: 0.87,
    pitch: 0.12,
    floors: [1, 3],
    windows: 'small',
    bay: 'screen',
    crown: 'vault',
    sparse: true,
    blue: true,
  },
  egyptian: { width: 0.96, pitch: 0.15, floors: [2, 4], windows: 'small', bay: 'screen', crown: 'wind', sparse: true },
};
export function storeys(t: Tradition, n: number) {
  return Math.max(t.floors[0], Math.min(t.floors[1], n + (t.extra ?? 0)));
}
export function pitch(t: Tradition, d: number, r: number) {
  return Math.min(3.8, d * t.pitch * (0.85 + 0.3 * r));
}

// Half-cylinder with a closed lunette at either end.
function vault(m: Masonry, c: number, x: number, y: number, w: number, d: number) {
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI) / 5,
      b = ((i + 1) * Math.PI) / 5;
    const at = (theta: number, z: number): [number, number, number] => [
      x - w * Math.cos(theta),
      y + w * 0.74 * Math.sin(theta),
      z,
    ];
    m.face(c, at(a, -d), at(b, -d), at(b, d), at(a, d));
    for (const s of [-1, 1])
      m.face(c, [x, y, s * d], at(s < 0 ? a : b, s * d), at(s < 0 ? b : a, s * d), [x, y, s * d]);
  }
}

/** The ends of the rafters under an overhanging roof: a dark line that gives the eave its depth. */
function soffit(m: Masonry, w: number, d: number, y: number, back: number, gabled: boolean) {
  const a = w / 2 + (gabled ? 0 : 0.35),
    f = d / 2 + 0.35;
  for (const dir of [-1, 1]) {
    const z = dir * f - back;
    m.face(0x5b4234, [dir * a, y - 0.2, z], [-dir * a, y - 0.2, z], [-dir * a, y + 0.01, z], [dir * a, y + 0.01, z]);
    if (gabled) continue;
    const x = dir * a;
    m.face(
      0x5b4234,
      [x, y - 0.2, -dir * f - back],
      [x, y - 0.2, dir * f - back],
      [x, y + 0.01, dir * f - back],
      [x, y + 0.01, -dir * f - back],
      0.9,
    );
  }
}

/** Origin at the centre of the plot. Across the bay retain the roof profile and lose the fittings. */
export function roof(
  m: Masonry,
  t: Tradition,
  p: Palette,
  wall: number,
  tile: number,
  w: number,
  d: number,
  y: number,
  flat: boolean,
  r: number,
  tone: number,
  lod: number,
  detail = false,
) {
  const rise = pitch(t, d, r),
    c = t.crown,
    x = (r < 0.5 ? -1 : 1) * 0.21 * w;
  if (flat) {
    slab(m, p.stone, 0, 0, w + 0.18, d + 0.18, y - 0.08, y + 0.38, tone);
    m.recoat(m.quads - 3, coat.terrace);
    if (lod && r < 0.62) return;
    const base = y + 0.38;
    if (c === 'wind') {
      for (let i = -3; i <= 3; i++) panel(m, wall, i * w * 0.14, base, -d / 2 - 0.14, w * 0.081, 0.91, tone);
      if (r < 0.4) return;
      slab(m, wall, x, 0, 1.8, 1.7, base, base + 2.6, tone);
      panel(m, iron, x, base + 1.4, -0.9, 1.52, 1.09);
      m.face(timber, [x - 1, base + 2.9, -1], [x + 1, base + 2.9, -1], [x + 1, base + 2.6, 1], [x - 1, base + 2.6, 1]);
    } else if (!lod && (c === 'vault' || c === 'dome') && r < 0.29) {
      m.turn(
        p.stone,
        x,
        0,
        [
          [base, 1.62],
          [base + 1, 1.26],
          [base + 1.5, 0.62],
          [base + 1.58, 0],
        ],
        8,
      );
    } else if (!lod && (c === 'vault' || c === 'dovecote') && r < 0.58) {
      vault(m, p.stone, x, base, w * 0.245, d * 0.44);
    } else if (r > 0.43) {
      const h = base + (c === 'mirador' ? 3.45 : c === 'dovecote' ? 1.54 : 2.25),
        a = w * (c === 'mirador' ? 0.32 : 0.44);
      slab(m, wall, x, 0, a, d * 0.48, base, h, tone);
      if (!lod) {
        if (c === 'mirador') {
          hip(m, tile, a, d * 0.48, h, 0.82, tone);
          for (const j of [-1, 1]) panel(m, iron, x + j * a * 0.21, h - 1.96, -d * 0.24 - 0.05, a * 0.22, 1.51);
        } else if (c === 'dovecote') {
          for (let i = -2; i <= 2; i++) panel(m, iron, x + i * a * 0.16, h - 0.7, -d * 0.24 - 0.04, 0.24, 0.28);
        } else panel(m, t.bay === 'casbah' ? p.tiles : p.stone, x, h - 0.18, -d * 0.24 - 0.06, a + 0.14, 0.26);
      }
    }
    return;
  }
  const e = t.bay === 'timber' ? 0.65 : 0;
  if (t.gable) gable(m, tile, wall, w, d, y, rise, tone);
  else if (e) m.place(0, -e / 2, 0, () => hip(m, tile, w + e, d + e, y, rise, tone));
  else hip(m, tile, w, d, y, rise, tone);
  if (lod) return;
  soffit(m, w + e, d + e, y, e / 2, Boolean(t.gable));
  if (detail) {
    const a = t.gable ? w / 2 : (w + e) / 2 + 0.35,
      b = (d + e) / 2 + 0.35;
    const ridge = t.gable ? a : Math.max(0.2, a - b * 0.8);
    for (const dir of [-1, 1]) {
      const z = dir * b - e / 2;
      for (let i = 0; i < Math.floor(w * 3); i++) {
        const u = dir * (1 - (2 * i) / Math.floor(w * 3));
        m.face(
          tile,
          [a * u, y + 0.006, z],
          [a * u - dir * 0.073, y + 0.046, z],
          [ridge * u - dir * 0.035, y + rise + 0.046, -e / 2],
          [ridge * u, y + rise + 0.006, -e / 2],
          1.14 + 0.09 * Math.sin(i * 18),
        );
      }
    }
    m.box(tile, 0, y + rise, -e / 2, ridge * 2, 0.14, 0.21, 1.09);
  }
  if (c === 'genoise')
    for (let i = 0; i < 3; i++)
      panel(m, i === 1 ? p.stone : tile, 0, y - 0.36 + i * 0.12, -d / 2 - 0.1 - i * 0.1, w, 0.13, 0.78 + i * 0.1);
  if (c === 'dormer' && r > 0.3) {
    slab(m, wall, x, -d * 0.25, 1.72, d * 0.34, y + rise * 0.15, y + rise * 0.78, tone);
    panel(m, p.shutter, x, y + rise * 0.26, -d * 0.42 - 0.03, 0.81, rise * 0.44);
    m.place(x, -d * 0.25, Math.PI / 2, () => gable(m, tile, wall, d * 0.38, 1.72, y + rise * 0.78, 0.69, tone));
  } else if (c === 'altana' && r > 0.69) {
    const a = w * 0.43,
      b = y + rise + 0.25;
    slab(m, timber, 0, 0, a, 2.4, b - 0.19, b);
    for (const s of [-1, 1]) {
      panel(m, timber, 0, b + 0.8, s * 1.14, a, 0.14);
      for (const u of [-0.47, 0, 0.47])
        panel(m, timber, u * a, y + rise * 0.53, s * 1.14, 0.14, b + 0.86 - y - rise * 0.53);
    }
  } else if (c === 'altana' || r > 0.52) {
    const top = y + rise + 0.78;
    slab(m, wall, x, 0, 0.73, 0.77, y, top, tone);
    if (c === 'altana')
      m.turn(
        tile,
        x,
        0,
        [
          [top - 0.14, 0.39],
          [top + 0.64, 0.73],
          [top + 0.8, 0.74],
          [top + 0.81, 0],
        ],
        5,
      );
    else slab(m, tile, x, 0, 0.91, 0.94, top - 0.12, top + 0.11, tone);
  }
}

export function columns(t: Tradition, n: number) {
  if (t.windows === 'gallery') return 5;
  if (t.windows === 'triple' || t.windows === 'pointed' || t.windows === 'wood') return 3;
  return t.sparse ? 2 : n;
}
export function opening(t: Tradition, w: number, n: number, i: number) {
  const cluster = t.windows === 'triple' || t.windows === 'pointed';
  return w * ((i + 0.5) / n - 0.5) * (cluster ? 0.51 : 0.91);
}
export function hasBay(t: Tradition, r: number) {
  return t.bay && (t.bay !== 'casbah' || r > 0.49);
}

/** Local front at z=0. One enclosed balcony, or a full projecting upper room on brackets. */
export function oriel(
  m: Masonry,
  t: Tradition,
  p: Palette,
  wall: number,
  w: number,
  y: number,
  top: number,
  r: number,
  detail: boolean,
) {
  const timbered = t.bay === 'timber',
    blind = t.bay === 'casbah',
    screen = t.bay === 'screen';
  const a = w * (timbered ? 0.79 : blind ? 0.63 : 0.42),
    h = timbered || blind ? top - y - 0.18 : 2.42;
  const paint = blind
    ? wall
    : timbered
      ? mix(wall, timber, 0.45)
      : r < 0.3 && t.bay === 'painted'
        ? p.banner
        : p.shutter;
  m.box(paint, 0, y + h / 2, -0.51, a, h, 1.08);
  panel(m, blind ? p.tiles : timber, 0, y + h - 0.12, -1.1, a + 0.29, 0.2);
  for (const s of [-1, 1]) {
    const u = s * a * 0.38;
    m.face(timber, [u, y - 1.04, 0], [u, y, -1.07], [u, y, -0.8], [u, y - 0.7, 0]);
  }
  const count = blind ? 1 : timbered ? 5 : 3;
  for (let j = 0; j * 3.1 + 2 < h; j++) {
    for (let i = 0; i < count; i++) {
      const u = a * ((i + 0.5) / count - 0.5),
        b = blind ? 0.54 : Math.min(0.94, (a / count) * 0.77),
        v = y + j * 3.1 + 0.63;
      panel(m, iron, u, v, -1.09, b, blind ? 0.75 : 1.5);
      if (detail && !blind) {
        for (const s of screen ? [-0.32, -0.16, 0, 0.16, 0.32] : [0]) panel(m, paint, u + s * b, v, -1.13, 0.052, 1.51);
        for (const k of screen ? [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4] : [0.86]) panel(m, paint, u, v + k, -1.14, b, 0.05);
      }
    }
    if (!blind) panel(m, timber, 0, y + j * 3.1 + 0.46, -1.11, a + 0.12, 0.14);
  }
}

/** Painted reveals and shutters. At distance keep the arch as a single tapered head. */
export function lights(
  m: Masonry,
  t: Tradition,
  p: Palette,
  w: number,
  n: number,
  y: number,
  last: boolean,
  detail: boolean,
) {
  const kind = t.windows,
    point = kind === 'pointed',
    gallery = kind === 'gallery' && last;
  const arched = point || gallery || kind === 'triple' || kind === 'loggia';
  const width = Math.min(t.sparse ? 0.66 : arched ? 0.95 : 1.04, (w / n) * (arched ? 0.41 : 0.52));
  const h = point ? 1.32 : gallery ? 0.81 : t.sparse ? 0.93 : kind === 'tall' ? 1.88 : 1.49;
  const sill = y + (gallery ? 0.61 : t.sparse ? 0.35 : 0);
  if (kind === 'bands' || kind === 'tall') panel(m, kind === 'bands' ? p.stone : timber, 0, y - 0.78, -0.056, w, 0.21);
  if (point) {
    for (const side of [-1, 1]) {
      const x = side * w * 0.374;
      panel(m, p.stone, x, sill - 0.08, -0.09, 0.92, h + 0.23);
      panel(m, iron, x, sill, -0.13, 0.68, h);
    }
  }
  if (arched) panel(m, p.stone, 0, sill - 0.16, -0.09, Math.abs(opening(t, w, n, 0)) * 2 + width + 0.42, 0.21);
  for (let i = 0; i < n; i++) {
    const u = opening(t, w, n, i),
      a = width / 2,
      b = sill + h;
    if (detail || arched || kind === 'bands')
      panel(m, kind === 'grille' ? 0xcd9144 : p.stone, u, sill - 0.1, -0.06, width + 0.24, h + 0.24);
    m.face(
      t.blue ? p.shutter : 0x33403e,
      [u - a, sill, -0.12],
      [u + a, sill, -0.12],
      [u + a, b, -0.12],
      [u - a, b, -0.12],
      1,
      detail ? [1.15, 1, 0.65, 0.56] : undefined,
    );
    if (arched) {
      const head = (r: number, z: number, c: number) => {
        const count = detail ? 6 : 2;
        for (let k = 0; k < count; k++) {
          const at = (j: number): [number, number, number] => {
            const v = (2 * j) / count - 1;
            return [u + v * r, b + r * (point ? 1.56 * (1 - Math.abs(v) ** 1.35) : Math.sqrt(1 - v * v)), z];
          };
          const left = at(k),
            right = at(k + 1);
          if (k === count - 1) m.face(c, [left[0], b, z], right, left, left);
          else m.face(c, [left[0], b, z], [right[0], b, z], right, left);
        }
      };
      if (detail) head(a + 0.14, -0.095, p.stone);
      head(a, -0.13, 0x26302e);
    } else if (!t.sparse && (detail || kind === 'shutters' || kind === 'bands')) {
      for (const s of [-1, 1]) panel(m, p.shutter, u + s * (a + 0.24), sill, -0.14, 0.39, h, 0.91 + s * 0.08);
    }
    if (detail) {
      panel(m, p.stone, u, sill - 0.15, -0.19, width + 0.36, 0.15);
      for (const j of kind === 'grille' ? [-0.3, 0, 0.3] : [0]) panel(m, iron, u + j * width, sill, -0.16, 0.06, h);
      panel(m, iron, u, sill + h * 0.68, -0.17, width, 0.07);
    }
  }
}

/** Keep the lamp on the outside of an enclosed bay, between the glazing bars. */
export function bayLight(glass: Masonry, t: Tradition, w: number, y: number, i: number, color: number) {
  const blind = t.bay === 'casbah',
    timbered = t.bay === 'timber',
    n = blind ? 1 : timbered ? 5 : 3;
  const a = w * (timbered ? 0.79 : blind ? 0.63 : 0.42);
  const u = a * (((i % n) + 0.5) / n - 0.5);
  panel(glass, color, u, y + 0.73, -1.105, blind ? 0.42 : Math.min(0.73, (a / n) * 0.66), blind ? 0.54 : 1.26);
}

/** A flight up the side of a whitewashed house, with the landing in front of the upper door. */
export function steps(m: Masonry, wall: number, door: number, w: number, y: number) {
  const dx = w * 0.027;
  for (let j = 0; j < 13; j++) {
    const high = y + (j + 1) * 0.25,
      x = w * 0.064 + j * dx;
    panel(m, wall, x, y, -1.08, dx + 0.004, high - y, 0.91);
    m.face(wall, [x - dx / 2, high, -1.08], [x + dx / 2, high, -1.08], [x + dx / 2, high, 0], [x - dx / 2, high, 0]);
    m.face(
      wall,
      [x - dx / 2, high - 0.25, 0],
      [x - dx / 2, high - 0.25, -1.08],
      [x - dx / 2, high, -1.08],
      [x - dx / 2, high, 0],
      0.74,
    );
  }
  m.box(wall, w * 0.447, y + 1.625, -0.54, w * 0.092, 3.25, 1.08);
  panel(m, door, w * 0.428, y + 3.25, -0.21, Math.min(w * 0.13, 1.12), 2.21);
}

/** Splayed mud-brick buttresses soften the corners at the foot of the wall. */
export function batter(m: Masonry, wall: number, w: number, d: number, y: number, top: number) {
  for (const s of [-1, 1]) {
    const x = (s * w) / 2;
    m.face(
      wall,
      [x - 0.31, y, -0.33],
      [x + 0.31, y, -0.33],
      [x + 0.09, top, -0.01],
      [x - 0.09, top, -0.01],
      1,
      [0.65, 0.65, 0.95, 0.95],
    );
    m.face(
      wall,
      [x + s * 0.31, y, -0.33],
      [x + s * 0.31, y, d],
      [x + s * 0.09, top, d],
      [x + s * 0.09, top, -0.01],
      0.88,
    );
  }
}
