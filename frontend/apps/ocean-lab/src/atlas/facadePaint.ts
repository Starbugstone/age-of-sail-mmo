import type { Style } from '../port/district';
import type { Masonry } from '../port/masonry';

/**
 * How a wall says what is painted on it. Every quad of masonry carries one byte beside its
 * colour, its coat: a floor of a house front, a repeating material, or bare limewash. The
 * shader in `facadeMaterial.ts` picks the picture. `tools/world/paint_facades.py` paints them.
 */

/** Rows of the painted sheet. */
export const facadeStyles: readonly Style[] = [
  'venetian',
  'ligurian',
  'provencal',
  'catalan',
  'andalusian',
  'tyrrhenian',
  'sicilian',
  'maltese',
  'dalmatian',
  'aegean',
  'hellenic',
  'ottoman',
  'levantine',
  'maghrebi',
  'tunisian',
  'egyptian',
];
const rowOf = Object.fromEntries(facadeStyles.map((style, row) => [style, row])) as Record<Style, number>;

export const bare = 255;
/** Which floors of which side a quad shows. Three bits. */
export const band = { ground: 0, middle: 1, top: 2, sideGround: 3, side: 4 } as const;
export const frontCoat = (style: Style, floor: keyof typeof band) => rowOf[style] * 8 + band[floor];

/** Materials that repeat every four metres, from 128 up. */
export const coat = {
  pantiles: 128,
  slates: 129,
  glazed: 130,
  terrace: 131,
  ashlar: 132,
  blocks: 133,
  brick: 134,
  rubble: 135,
  flags: 136,
  planks: 137,
  cloth: 138,
  lead: 139,
  sacking: 140,
  weed: 141,
  /** The same canvas on a flagpole: it waves the more, the farther it is from the pole. */
  bunting: 142,
  /** Limewashed plaster seen from the street, worn down to its bricks: `port/streetLight.ts`.
   * The coats from here to 254 carry the width of the wall: see `plasterCoat`. */
  plaster: 143,
} as const;

/** Plaster on a wall this many metres wide, to an eighth of a metre between 2 and 15.9. The
 * shader finds the corners and the space under the windows from it. */
export const plasterCoat = (width: number) =>
  Math.min(bare - 1, coat.plaster + Math.max(0, Math.round((width - 2) * 8)));

/** Where the shaders find the picture of a material: the last column of its row. */
export const stuffLayer = (material: number) => (material - 128) * 16 + 15;

const channels = (color: number) => [color >> 16, (color >> 8) & 255, color & 255] as const;

/** Fired clay is laid in rows of half-round tiles, grey roofs are slate and green ones glazed. */
export function roofCoat(color: number) {
  const [r, g, b] = channels(color);
  if (g > r + 8) return coat.glazed;
  return r - b < 26 ? coat.slates : coat.pantiles;
}

/** Red walls are brick, white ones limewashed, pale ones dressed stone and the rest rubble. */
export function stoneCoat(color: number) {
  const [r, g, b] = channels(color);
  if (r - g > 42) return coat.brick;
  const light = r + g + b;
  return light > 690 ? bare : light > 520 ? coat.ashlar : coat.rubble;
}

export const storey = 3.1;
/** Bays of a front this wide. A house has fewer than eight, so that it owns its hash cell. */
export const baysOf = (width: number) => Math.max(1, Math.min(6, Math.round(width / 2.9)));

export interface Front {
  style: Style;
  color: number;
  shade: number;
  /** Half the width of the wall, and its distance in front of the origin. */
  half: number;
  out: number;
  /** Height of the lowest floor, and of the eave. */
  base: number;
  top: number;
  floors: number;
  bays: number;
  /** Two whole numbers that belong to the house: they choose its windows. */
  key: readonly [number, number];
  side: boolean;
  foot: number;
  eave: number;
  /** How much of the sky the next house takes from this wall, 0 to 1. */
  hemmed?: number;
  /** Level of detail. At 1 the top floor looks like those below it, as it always
   * does on a side wall, and at 2 all of them do. */
  lod?: 0 | 1 | 2;
}

/** One wall of a house in at most three quads, fewer from afar, whatever number of windows it has. */
export function facade(m: Masonry, f: Front) {
  const { half, out, base, top, floors, bays, side, style, hemmed = 0 } = f;
  // Bay 0 of a front carries the door: it moves with the house.
  const door = side ? 0 : f.key[0] % bays;
  const u = 8 * f.key[0] - door,
    v = 8 * f.key[1];
  const wall = (from: number, to: number, low: number, high: number, name: keyof typeof band, a: number, b: number) =>
    m.bays(
      f.color,
      [-half, low, out],
      [half, low, out],
      [half, high, out],
      [-half, high, out],
      [u, v + from, u + bays, v + to],
      frontCoat(style, name),
      f.shade,
      [a, a, b, b],
    );
  const floor = (n: number) => (n === floors ? top : base + n * storey);
  const deep = 1 - 0.46 * hemmed,
    lifted = 1 - 0.26 * hemmed;
  if (f.lod === 2) {
    wall(0, floors, base, top, side ? 'side' : 'middle', f.foot * deep, f.eave);
    return;
  }
  wall(0, 1, base, floor(1), side ? 'sideGround' : 'ground', f.foot * deep, floors > 1 ? lifted : f.eave);
  if ((f.lod || side) && floors > 1) {
    wall(1, floors, floor(1), top, side ? 'side' : 'middle', lifted, f.eave);
    return;
  }
  if (floors > 2) wall(1, floors - 1, floor(1), floor(floors - 1), side ? 'side' : 'middle', lifted, 1);
  if (floors > 1)
    wall(floors - 1, floors, floor(floors - 1), top, side ? 'side' : 'top', floors > 2 ? 1 : lifted, f.eave);
}

/** Whole numbers for `Front.key` from a place on the chart: the same on every tile. */
export const houseKey = (x: number, z: number): [number, number] => [
  ((Math.floor(x) % 509) + 509) % 509,
  ((Math.floor(z) % 503) + 503) % 503,
];
