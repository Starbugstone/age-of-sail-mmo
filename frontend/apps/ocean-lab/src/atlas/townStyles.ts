import type { Style } from '../port/district';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';

export interface Palette {
  plaster: number[];
  stone: number;
  tiles: number;
  paving: number;
  slate: number;
  shutter: number;
  banner: number;
  copper: number;
  flatRoof: number;
}

// Metres in local quay axes. The terrain worker keeps the same space clear
// for the walkable district and its terraced backdrop.
export function districtExtent(rank: number) {
  const terraces = [0, 5, 4, 3, 2][rank]!;
  const halfWidth = [0, 106, 83, 66, 50][rank]!;
  return { terraces, halfWidth, back: 34 + terraces * 14 };
}

export const styles: Record<Style, Palette> = {
  venetian: {
    plaster: [0xd99c8c, 0xf7eccf, 0xe8c999, 0xb97156, 0xf0dfbb, 0xf3cdc0],
    stone: 0xf5dfc2,
    tiles: 0xb16a49,
    paving: 0xb19d87,
    slate: 0x5c655f,
    shutter: 0x204d4a,
    banner: 0xb02e2b,
    copper: 0x5e9480,
    flatRoof: 0.06,
  },
  ligurian: {
    plaster: [0xd69c72, 0xe8beaa, 0xe5c68e, 0xf4e7d3, 0xf2dcb4, 0xc48976],
    stone: 0xefdfc6,
    tiles: 0x71777a,
    paving: 0xcdb99c,
    slate: 0x6d7270,
    shutter: 0x2f6a4e,
    banner: 0xb83629,
    copper: 0x5f8f7c,
    flatRoof: 0.04,
  },
  provencal: {
    plaster: [0xf3e4c6, 0xebcb95, 0xe9c4a6, 0xf1e8d8, 0xdfb07b, 0xf0d8b8],
    stone: 0xf5ead3,
    tiles: 0xc87f57,
    paving: 0xdccbae,
    slate: 0x8d8372,
    shutter: 0x7d9db0,
    banner: 0x35588c,
    copper: 0x6b8d86,
    flatRoof: 0.05,
  },
  catalan: {
    plaster: [0xdfc391, 0xe8d2a8, 0xcc9c6b, 0xd9ae7d, 0xc8875c, 0xefe0c0],
    stone: 0xecd6ab,
    tiles: 0xb2663e,
    paving: 0xcfb58f,
    slate: 0x857565,
    shutter: 0x4d5d3f,
    banner: 0xb0332a,
    copper: 0x4f7f77,
    flatRoof: 0.3,
  },
  andalusian: {
    plaster: [0xfcf8ee, 0xfbf5e8, 0xf7f1e6, 0xf4e2bd, 0xefc777, 0xfdfaf3],
    stone: 0xf0d9b0,
    tiles: 0xb9683e,
    paving: 0xd8bf98,
    slate: 0x8b7561,
    shutter: 0x2c5a41,
    banner: 0xb8372c,
    copper: 0x5a7f6c,
    flatRoof: 0.64,
  },
  tyrrhenian: {
    plaster: [0xf0c464, 0xc95f47, 0xe8a68b, 0xf3e3c4, 0xd8bb8c, 0xf1cfa4],
    stone: 0xe6d2ae,
    tiles: 0xb5593a,
    paving: 0xbfae97,
    slate: 0x6f6862,
    shutter: 0x35604f,
    banner: 0xa93b2c,
    copper: 0x5a8f62,
    flatRoof: 0.58,
  },
  sicilian: {
    plaster: [0xe3bf82, 0xedd09c, 0xd8a868, 0xf1dfbb, 0xdc9b7a, 0xe9c68f],
    stone: 0xefd6a4,
    tiles: 0xb98352,
    paving: 0xd3bb92,
    slate: 0x8b7658,
    shutter: 0x46684f,
    banner: 0xa4402a,
    copper: 0xb8503c,
    flatRoof: 0.46,
  },
  maltese: {
    plaster: [0xf0d9a6, 0xe8cc92, 0xf4e4bc, 0xe0c18b, 0xf1ddb2, 0xead3a0],
    stone: 0xf3dfb2,
    tiles: 0xc9a368,
    paving: 0xdcc79b,
    slate: 0x94815f,
    shutter: 0x2f6e5b,
    banner: 0xb03024,
    copper: 0xb65742,
    flatRoof: 1,
  },
  dalmatian: {
    plaster: [0xefe8da, 0xe3dbc9, 0xf5efe2, 0xd9cdb7, 0xecdcc0, 0xe6e0d3],
    stone: 0xf2ebdc,
    tiles: 0xcb5a31,
    paving: 0xdcd3c2,
    slate: 0x8a857c,
    shutter: 0x2f5f4c,
    banner: 0x944038,
    copper: 0x54826f,
    flatRoof: 0,
  },
  aegean: {
    plaster: [0xfdfcf7, 0xfbfaf5, 0xfefdf9, 0xf8f4ea, 0xfdfbf4, 0xf5efe0],
    stone: 0xf4ecda,
    tiles: 0xbfb39a,
    paving: 0xd8d0c0,
    slate: 0x8a8880,
    shutter: 0x2661a5,
    banner: 0x2b7f9d,
    copper: 0x2a69b6,
    flatRoof: 0.96,
  },
  hellenic: {
    plaster: [0xf5e5c0, 0xf0ca8b, 0xe9b28f, 0xf8f2e4, 0xdccfb4, 0xefdcb0],
    stone: 0xf0e2c4,
    tiles: 0xc0643a,
    paving: 0xcfc0a2,
    slate: 0x847b6c,
    shutter: 0x2d5f86,
    banner: 0x2a6f94,
    copper: 0x3a749c,
    flatRoof: 0.16,
  },
  ottoman: {
    plaster: [0xc4604a, 0xe8cb92, 0x9a6a48, 0xdcd5c0, 0xa3b2a2, 0xebdfc5],
    stone: 0xe6d9c0,
    tiles: 0xa34b32,
    paving: 0xbbaa8f,
    slate: 0x6c6459,
    shutter: 0x5f3f31,
    banner: 0x98303a,
    copper: 0x8c9aa3,
    flatRoof: 0.03,
  },
  levantine: {
    plaster: [0xe9d1a2, 0xf1deb6, 0xddba88, 0xf3e8cf, 0xe2b183, 0xe6cc9c],
    stone: 0xf0dcb2,
    tiles: 0xc5623b,
    paving: 0xd4b98d,
    slate: 0x8c795f,
    shutter: 0x2f7a80,
    banner: 0xb04b24,
    copper: 0x4d8b78,
    flatRoof: 0.68,
  },
  maghrebi: {
    plaster: [0xfefcf5, 0xfcf9f0, 0xfefdf8, 0xf6f0e2, 0xfdfaf2, 0xf3e6cf],
    stone: 0xf4e6ca,
    tiles: 0x2f7d5b,
    paving: 0xd9c4a0,
    slate: 0x8a7b68,
    shutter: 0x2b7a6e,
    banner: 0xb44a26,
    copper: 0x2d8464,
    flatRoof: 0.96,
  },
  tunisian: {
    plaster: [0xfffdf7, 0xfdfbf4, 0xfefcf6, 0xfaf5e9, 0xfffdf8, 0xf2e4c6],
    stone: 0xf1dfb8,
    tiles: 0x3c8a64,
    paving: 0xdcc8a2,
    slate: 0x93826a,
    shutter: 0x1f6fb8,
    banner: 0xa83a34,
    copper: 0x3c8c66,
    flatRoof: 0.98,
  },
  egyptian: {
    plaster: [0xcda06b, 0xdcb782, 0xe8cd99, 0xbd8a5a, 0xf0dfb6, 0xd6aa74],
    stone: 0xeed3a0,
    tiles: 0xc98f55,
    paving: 0xcfae7e,
    slate: 0x8d6d50,
    shutter: 0x6b4a32,
    banner: 0xb5522a,
    copper: 0x5b8a80,
    flatRoof: 0.99,
  },
};

/** Shade painted into the town's colours where the sky is hidden. The same from every
 * side, so it is right at any hour: no sun direction is baked in. Tuning defaults. */
export const occlusion = {
  /** Where a wall meets the ground: the shade at the foot and the height it fades over. */
  foot: 0.7,
  footHeight: 2,
  /** Under the overhang of a tiled roof, and under the shallower lip of a flat one. */
  eave: 0.5,
  parapet: 0.78,
  eaveDepth: 1.7,
  /** A tiled slope at its eave, against 1 at the ridge. */
  roofEave: 0.8,
  /** An arcade is lit from its floor: lifted there, as deep as before under the vault. */
  arcade: 0x493c32,
  arcadeFloor: 1.42,
  arcadeVault: 0.74,
};

/** Share of the regional stone in the retaining walls under the terraces: dressed slate
 * courses, not one dark slab behind the houses. */
export const bankStone = 0.5;

/** Light a wall in shade takes from sunlit paving, sand and sea, as a share of full sun.
 * Warm, so a backlit town keeps its limewash colours and does not turn grey. */
export const bounce = { r: 0.18, g: 0.125, b: 0.055 };

/** Fill shaded walls with the light of sunlit paving. It fades as the lamps come on. */
export function fillLight(
  paint: StandardMaterial,
  lighting: { readonly lampLevel: number; readonly directDaylight?: number },
) {
  const sun = (lighting.directDaylight ?? 0) * (1 - lighting.lampLevel);
  paint.emissiveColor.set(bounce.r * sun, bounce.g * sun, bounce.b * sun);
}

/** One block of roofs was laid together and has weathered together. Each entry is a share
 * of the blocks and how far their tiles have moved from the regional tile colour towards
 * another colour of the same regional palette: bleached to the stone or sooted to the slate. */
export const roofWear: readonly { share: number; towards: 'stone' | 'slate'; by: number }[] = [
  { share: 0.32, towards: 'stone', by: 0 },
  { share: 0.26, towards: 'stone', by: 0.16 },
  { share: 0.22, towards: 'stone', by: 0.32 },
  { share: 0.2, towards: 'slate', by: 0.3 },
];
/** Metres. Houses in one square of this size share a roof tone and a limewash tone. */
export const blockSize = 34;
/** How much one block's limewash is lighter or darker than the next. */
export const washRange = 0.12;

export function mix(a: number, b: number, t: number) {
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) + (((b >> shift) & 255) - ((a >> shift) & 255)) * t) << shift;
  return channel(16) | channel(8) | channel(0);
}

/** The masonry of a retaining wall. */
export function bankTone(palette: Palette) {
  return mix(palette.slate, palette.stone, bankStone);
}

/** Two numbers in [0, 1) for the block of houses around a point. */
export function block(seed: number, x: number, z: number): [number, number] {
  let h = Math.imul(Math.floor(x / blockSize) ^ seed, 0x9e3779b1) ^ Math.imul(Math.floor(z / blockSize), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  const other = Math.imul(h ^ (h >>> 16), 0x297a2d39);
  return [(h >>> 0) / 4294967296, ((other ^ (other >>> 15)) >>> 0) / 4294967296];
}

/** The tile colour of the block of roofs around a point. */
export function roofTone(palette: Palette, seed: number, x: number, z: number) {
  let pick = block(seed, x, z)[0];
  for (const wear of roofWear) {
    if (pick < wear.share) return mix(palette.tiles, palette[wear.towards], wear.by);
    pick -= wear.share;
  }
  return palette.tiles;
}

/** How much lighter or darker than its neighbours a block's limewash has weathered. */
export function washTone(seed: number, x: number, z: number) {
  return 1 + washRange * (block(seed, x, z)[1] - 0.6);
}

/** A long terrace row opens into lanes between its houses, so the eye reaches a sunlit side
 * wall and the row behind instead of one unbroken front. Tuning defaults. */
export const sightline = {
  /** Metres between the two houses, narrowest and widest. */
  min: 4,
  max: 5,
  /** A row shorter than this many lots stays closed. */
  lots: 3,
  /** A longer row opens once for each run of this many lots, counted from one short of it:
   * three or four lots open one lane, five to seven open two, eight open three. */
  every: 3,
  /** Metres along the row that a lane keeps from the lanes of the row below when it can,
   * so that the lanes do not line up into one street up the hill. */
  stagger: 6,
};

/** Lamplight in the windows at dusk. A block of houses keeps similar hours: some blocks
 * are lively and some are nearly asleep. A lit house shows a room or two, with windows
 * that touch, not one window on every floor. Tuning defaults. */
export const lamplight = {
  /** Share of houses with every window dark, in the liveliest block and in the quietest. */
  darkLively: 0.06,
  darkQuiet: 0.5,
  /** Chance that a lit room shows a second window, and then each one after that. */
  second: 0.74,
  more: 0.45,
  /** A long public front is lit by the room, two to four windows each: the share of rooms lit. */
  hall: 0.55,
};

/** Draws in [0, 1) that belong to one house: they depend on the seed and the place, never
 * on the order the town is built in. */
function household(seed: number, x: number, z: number) {
  let state = Math.imul(Math.round(x * 16) ^ seed, 0x9e3779b1) ^ Math.imul(Math.round(z * 16), 0x85ebca6b);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    let v = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d);
    v = Math.imul(v ^ (v >>> 12), 0x297a2d39);
    return ((v ^ (v >>> 15)) >>> 0) / 4294967296;
  };
}

/** Whether every window of the house at a point stays dark at dusk. */
export function asleep(seed: number, x: number, z: number) {
  const quiet = block(seed ^ 0x6c616d70, x, z)[0];
  return household(seed, x, z)() < lamplight.darkLively + (lamplight.darkQuiet - lamplight.darkLively) * quiet;
}

/** The lit windows of one front of a house that is awake, as `[floor, column]` out of
 * `floors` by `columns` windows: at least one and at most `cap`, each touching another.
 * `front` tells the sides of one house apart. */
export function litRoom(seed: number, x: number, z: number, floors: number, columns: number, cap: number, front = 0) {
  const lit: [number, number][] = [];
  const next = household(seed ^ Math.imul(front + 1, 0x632be5ab), x, z);
  let want = 1;
  if (next() < lamplight.second) for (want = 2; want < cap && next() < lamplight.more;) want++;
  want = Math.min(want, cap, floors * columns);
  if (want < 1) return lit;
  lit.push([Math.floor(next() * floors), Math.floor(next() * columns)]);
  while (lit.length < want) {
    // The window beside a lit one belongs to the same room: twice as likely as the one
    // on the floor above or below.
    const free: [number, number][] = [];
    for (const [floor, column] of lit)
      for (const [f, c] of [
        [floor, column - 1],
        [floor, column + 1],
        [floor, column - 1],
        [floor, column + 1],
        [floor - 1, column],
        [floor + 1, column],
      ] as const)
        if (f >= 0 && f < floors && c >= 0 && c < columns && !lit.some(([a, b]) => a === f && b === c))
          free.push([f, c]);
    if (!free.length) break;
    lit.push(free[Math.floor(next() * free.length)]!);
  }
  return lit;
}

/** The lit windows of a house front: none when the house is asleep. */
export function litWindows(seed: number, x: number, z: number, floors: number, columns: number, cap: number) {
  return asleep(seed, x, z) ? [] : litRoom(seed, x, z, floors, columns, cap);
}

/** One floor of a long public front, window by window: rooms of two to four windows in a
 * row, each lit or dark as a whole. `row` tells the floors of one building apart. */
export function litRuns(seed: number, x: number, z: number, row: number, columns: number) {
  const next = household(seed ^ Math.imul(row + 1, 0x51ed270b), x, z);
  const lit: boolean[] = [];
  while (lit.length < columns) {
    const room = 2 + Math.floor(next() * 3),
      on = next() < lamplight.hall;
    for (let i = 0; i < room && lit.length < columns; i++) lit.push(on);
  }
  return lit;
}
