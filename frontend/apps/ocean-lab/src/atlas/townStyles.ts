import type { Style } from '../port/district';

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
  lagoon: {
    plaster: [0xd5856a, 0xede0c5, 0xe7a977, 0xcc714a, 0xe4c38e, 0xf3cdc0],
    stone: 0xf5dfc2,
    tiles: 0xae4a31,
    paving: 0xb19d87,
    slate: 0x5c655f,
    shutter: 0x204d4a,
    banner: 0xb02e2b,
    copper: 0x5e9480,
    flatRoof: 0.06,
  },
  riviera: {
    plaster: [0xe3aa64, 0xd68364, 0xf3d4a7, 0xeac187, 0xe2cbb9, 0xceb294],
    stone: 0xefdbbd,
    tiles: 0xc16640,
    paving: 0xdbc29e,
    slate: 0x847465,
    shutter: 0x476c78,
    banner: 0xb83629,
    copper: 0x638d76,
    flatRoof: 0.07,
  },
  ochre: {
    plaster: [0xc67851, 0xf5d697, 0xc98e69, 0xe8c5a2, 0xe9a455, 0xeed4b7],
    stone: 0xf3d3a7,
    tiles: 0xb5512e,
    paving: 0xd1ae85,
    slate: 0x8c644f,
    shutter: 0x415c48,
    banner: 0x9d3f29,
    copper: 0xa4553c,
    flatRoof: 0.15,
  },
  island: {
    plaster: [0xf8e9d4, 0xe4c9a1, 0xf2eee6, 0xf2d594, 0xf3e7d0, 0xd5cfb6],
    stone: 0xf1dfbf,
    tiles: 0xb45839,
    paving: 0xc8bbab,
    slate: 0x797e82,
    shutter: 0x235786,
    banner: 0x288695,
    copper: 0x3676a0,
    flatRoof: 0.51,
  },
  adriatic: {
    plaster: [0xf1d1a3, 0xd8b493, 0xe7cead, 0xd8baa1, 0xc9bea8, 0xdbc29b],
    stone: 0xe4d5ba,
    tiles: 0x9f4b35,
    paving: 0xcdbca2,
    slate: 0x80766b,
    shutter: 0x305b50,
    banner: 0x944038,
    copper: 0x54826f,
    flatRoof: 0.06,
  },
  straits: {
    plaster: [0xefd5b0, 0xd2a77a, 0xb97650, 0xe4cb90, 0xc4c5ab, 0xe4bc96],
    stone: 0xe3d2b9,
    tiles: 0x974933,
    paving: 0xbbaa8f,
    slate: 0x696052,
    shutter: 0x644337,
    banner: 0x942839,
    copper: 0x69948a,
    flatRoof: 0.26,
  },
  courtyard: {
    plaster: [0xffe6bc, 0xe4bc84, 0xf6e2cb, 0xe2b883, 0xe0cfa6, 0xe6a16e],
    stone: 0xfbe0b1,
    tiles: 0x99573e,
    paving: 0xd6ac7d,
    slate: 0x896750,
    shutter: 0x166c74,
    banner: 0xb04b24,
    copper: 0x3e8270,
    flatRoof: 0.91,
  },
};

export function localStyle(country: string): Style {
  if (['MA', 'TN', 'LY', 'EG', 'IL', 'PS', 'DZ', 'LB', 'SY'].includes(country)) return 'courtyard';
  if (['HR', 'AL', 'ME', 'SI', 'BA'].includes(country)) return 'adriatic';
  if (['GR', 'CY', 'MT'].includes(country)) return 'island';
  if (country === 'TR') return 'straits';
  if (['FR', 'MC'].includes(country)) return 'riviera';
  return 'ochre';
}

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
