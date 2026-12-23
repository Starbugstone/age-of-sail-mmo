import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';

/**
 * What each shore of the Mediterranean is made of and what grows on it. Every place blends the
 * nearest entries, so the rock, the scrub and the sand change gradually along a voyage. Visual
 * only: nothing here moves the coast or the water. Colours and shares are tuning defaults
 * painted by eye from the character of each coast, not surveyed geology.
 */
type Colour = readonly [number, number, number];

export interface Country {
  /** Sunlit face and shaded joint of the rock, and the odd bed between them. */
  pale: Colour;
  deep: Colour;
  vein: Colour;
  /** How strongly the beds change colour up a cliff: 0 massive, 1 striped. */
  banded: number;
  /** Dry grass, green cover, and the crowns of the woods. */
  straw: Colour;
  sage: Colour;
  wood: Colour;
  sand: Colour;
  /** Broken rock along the shore and on steep faces, 0–1. */
  craggy: number;
  /** Share of the open ground under trees, scrub and terraces: 0 leaves the common share. */
  wooded: number;
  scrubby: number;
  tilled: number;
  /** Relative number of each tree. */
  olive: number;
  pine: number;
  cypress: number;
  palm: number;
}

const common: Country = {
  pale: [0.91, 0.827, 0.681],
  deep: [0.38, 0.345, 0.31],
  vein: [0.78, 0.6, 0.42],
  banded: 0.3,
  straw: [0.76, 0.63, 0.37],
  sage: [0.43, 0.45, 0.26],
  wood: [0.2, 0.275, 0.16],
  sand: [0.94, 0.84, 0.67],
  craggy: 0.6,
  wooded: 0,
  scrubby: 0,
  tilled: 0,
  olive: 0.42,
  pine: 0.42,
  cypress: 0.16,
  palm: 0,
};

interface Anchor {
  lat: number;
  lon: number;
  /** Kilometres over which this character holds. */
  reach: number;
  country: Country;
}
const at = (lat: number, lon: number, reach: number, own: Partial<Country>): Anchor => ({
  lat,
  lon,
  reach,
  country: { ...common, ...own },
});

const karst: Partial<Country> = {
  pale: [0.9, 0.875, 0.81],
  deep: [0.42, 0.415, 0.415],
  vein: [0.74, 0.64, 0.5],
  straw: [0.7, 0.62, 0.42],
  sage: [0.4, 0.45, 0.29],
  wood: [0.165, 0.255, 0.165],
  sand: [0.93, 0.89, 0.79],
  craggy: 0.8,
  scrubby: 0.12,
  pine: 0.5,
  cypress: 0.22,
};
const lava: Partial<Country> = {
  pale: [0.5, 0.45, 0.42],
  deep: [0.14, 0.125, 0.135],
  vein: [0.55, 0.27, 0.18],
  banded: 0.8,
  sand: [0.38, 0.35, 0.34],
  craggy: 0.95,
};
const desert: Partial<Country> = {
  pale: [0.9, 0.75, 0.52],
  deep: [0.45, 0.35, 0.25],
  vein: [0.76, 0.52, 0.32],
  straw: [0.86, 0.72, 0.47],
  sage: [0.52, 0.49, 0.29],
  wood: [0.27, 0.32, 0.15],
  sand: [0.95, 0.83, 0.6],
  craggy: 0.35,
  wooded: -0.32,
  scrubby: -0.25,
  olive: 0.35,
  pine: 0.05,
  cypress: 0.05,
  palm: 0.55,
};

export const countries: Readonly<Record<string, Anchor>> = {
  venice: at(45.3, 12.6, 90, {
    pale: [0.8, 0.73, 0.57],
    straw: [0.66, 0.62, 0.35],
    sage: [0.36, 0.45, 0.22],
    craggy: 0.1,
    wooded: 0.1,
    tilled: 0.25,
    cypress: 0.25,
  }),
  istria: at(45.0, 13.8, 60, { ...karst, wooded: 0.22, sage: [0.35, 0.44, 0.24] }),
  dalmatia: at(43.4, 16.4, 150, karst),
  montenegro: at(42.3, 18.7, 60, { ...karst, wooded: 0.14, deep: [0.38, 0.39, 0.4] }),
  epirus: at(40.0, 19.8, 90, { ...karst, wooded: 0.16, sage: [0.36, 0.46, 0.24], cypress: 0.3 }),
  ionian: at(38.3, 20.6, 80, {
    ...karst,
    pale: [0.95, 0.925, 0.83],
    deep: [0.5, 0.46, 0.42],
    wooded: 0.15,
    cypress: 0.34,
    sand: [0.96, 0.93, 0.85],
  }),
  peloponnese: at(37.0, 22.4, 110, {
    pale: [0.9, 0.83, 0.7],
    straw: [0.78, 0.66, 0.41],
    wooded: -0.08,
    cypress: 0.26,
  }),
  attica: at(37.9, 23.8, 60, { pale: [0.9, 0.84, 0.74], wooded: -0.05, pine: 0.55 }),
  thessaly: at(39.9, 23.4, 110, { pale: [0.84, 0.79, 0.68], sage: [0.36, 0.44, 0.24], wooded: 0.25, pine: 0.6 }),
  cyclades: at(37.0, 25.2, 90, {
    pale: [0.85, 0.755, 0.61],
    deep: [0.37, 0.31, 0.28],
    vein: [0.68, 0.49, 0.37],
    straw: [0.79, 0.67, 0.44],
    sage: [0.49, 0.46, 0.31],
    craggy: 0.85,
    wooded: -0.38,
    scrubby: -0.08,
    tilled: 0.18,
    olive: 0.7,
    pine: 0.05,
    cypress: 0.25,
  }),
  santorini: at(36.4, 25.4, 20, {
    ...lava,
    pale: [0.77, 0.68, 0.58],
    vein: [0.54, 0.2, 0.145],
    banded: 1,
    straw: [0.7, 0.6, 0.42],
    wooded: -0.5,
    scrubby: -0.2,
    tilled: 0.2,
  }),
  crete: at(35.2, 24.6, 110, {
    pale: [0.89, 0.8, 0.655],
    deep: [0.4, 0.345, 0.3],
    vein: [0.72, 0.51, 0.37],
    straw: [0.8, 0.66, 0.4],
    craggy: 0.85,
    wooded: -0.16,
    olive: 0.62,
    pine: 0.18,
    palm: 0.06,
  }),
  troad: at(39.4, 26.6, 100, { pale: [0.8, 0.71, 0.57], sage: [0.4, 0.45, 0.26], wooded: 0.12 }),
  marmara: at(40.8, 28.6, 120, {
    pale: [0.71, 0.66, 0.55],
    straw: [0.68, 0.61, 0.36],
    sage: [0.34, 0.43, 0.23],
    wooded: 0.22,
    craggy: 0.4,
    cypress: 0.3,
  }),
  ionia: at(37.4, 27.4, 80, { pale: [0.84, 0.75, 0.61], wooded: 0.05, olive: 0.55 }),
  lycia: at(36.3, 29.8, 110, {
    pale: [0.91, 0.85, 0.74],
    deep: [0.42, 0.39, 0.36],
    sage: [0.36, 0.42, 0.24],
    wood: [0.15, 0.24, 0.145],
    craggy: 0.9,
    wooded: 0.3,
    pine: 0.72,
    olive: 0.2,
    cypress: 0.08,
  }),
  cilicia: at(36.4, 33.6, 130, { pale: [0.89, 0.8, 0.65], wooded: 0.18, pine: 0.6 }),
  cyprus: at(34.9, 33.0, 100, {
    pale: [0.95, 0.91, 0.81],
    deep: [0.5, 0.45, 0.39],
    straw: [0.83, 0.7, 0.44],
    wooded: -0.12,
  }),
  levant: at(34.3, 35.7, 100, {
    pale: [0.9, 0.84, 0.71],
    deep: [0.43, 0.385, 0.335],
    vein: [0.76, 0.53, 0.35],
    straw: [0.75, 0.62, 0.37],
    sage: [0.38, 0.43, 0.24],
    wooded: 0.1,
    tilled: 0.35,
    pine: 0.46,
    cypress: 0.2,
    palm: 0.08,
  }),
  palestine: at(32.0, 34.7, 110, {
    ...desert,
    pale: [0.88, 0.745, 0.52],
    wooded: -0.12,
    olive: 0.5,
    palm: 0.28,
    tilled: 0.15,
  }),
  delta: at(31.4, 31.0, 160, {
    ...desert,
    sage: [0.34, 0.47, 0.18],
    straw: [0.74, 0.66, 0.36],
    craggy: 0.05,
    wooded: -0.08,
    scrubby: -0.3,
    tilled: 0.5,
    olive: 0.08,
    palm: 0.84,
  }),
  marmarica: at(31.3, 26.5, 200, desert),
  cyrenaica: at(32.8, 21.8, 120, {
    ...desert,
    pale: [0.88, 0.76, 0.57],
    vein: [0.7, 0.42, 0.27],
    sage: [0.43, 0.46, 0.26],
    craggy: 0.6,
    wooded: 0,
    scrubby: 0.05,
    cypress: 0.3,
    palm: 0.1,
  }),
  tripolitania: at(32.5, 14.0, 230, desert),
  tunisia: at(35.9, 10.7, 130, {
    ...desert,
    pale: [0.87, 0.745, 0.54],
    wooded: -0.1,
    olive: 0.62,
    palm: 0.28,
    tilled: 0.2,
  }),
  kroumirie: at(37.0, 9.0, 80, {
    pale: [0.79, 0.65, 0.46],
    deep: [0.34, 0.265, 0.21],
    sage: [0.37, 0.43, 0.22],
    wooded: 0.24,
    olive: 0.62,
    pine: 0.3,
    cypress: 0.02,
    palm: 0.06,
  }),
  kabylia: at(36.8, 4.8, 150, {
    pale: [0.77, 0.635, 0.465],
    deep: [0.31, 0.25, 0.21],
    vein: [0.62, 0.38, 0.25],
    straw: [0.74, 0.59, 0.34],
    sage: [0.36, 0.42, 0.21],
    wood: [0.17, 0.25, 0.13],
    craggy: 0.8,
    wooded: 0.22,
    scrubby: 0.12,
    olive: 0.62,
    pine: 0.3,
    cypress: 0.02,
    palm: 0.06,
  }),
  oran: at(35.8, -0.7, 130, {
    pale: [0.79, 0.655, 0.48],
    deep: [0.34, 0.27, 0.23],
    vein: [0.62, 0.36, 0.25],
    wooded: -0.16,
    palm: 0.1,
  }),
  rif: at(35.3, -4.3, 130, {
    pale: [0.77, 0.665, 0.52],
    deep: [0.33, 0.29, 0.255],
    vein: [0.6, 0.42, 0.31],
    craggy: 0.8,
    wooded: -0.04,
    palm: 0.05,
  }),
  andalusia: at(36.7, -4.2, 130, {
    pale: [0.82, 0.7, 0.54],
    deep: [0.37, 0.295, 0.245],
    vein: [0.63, 0.44, 0.33],
    straw: [0.8, 0.66, 0.4],
    wooded: -0.14,
    olive: 0.66,
    pine: 0.22,
    cypress: 0.06,
    palm: 0.06,
  }),
  gata: at(36.78, -2.05, 38, {
    ...lava,
    pale: [0.68, 0.52, 0.39],
    deep: [0.225, 0.18, 0.17],
    vein: [0.76, 0.57, 0.31],
    straw: [0.8, 0.66, 0.42],
    sage: [0.52, 0.48, 0.3],
    sand: [0.86, 0.75, 0.57],
    wooded: -0.48,
    scrubby: -0.2,
    olive: 0.4,
    pine: 0.05,
    palm: 0.5,
  }),
  valencia: at(38.9, -0.3, 120, { pale: [0.89, 0.79, 0.61], wooded: 0, tilled: 0.2, pine: 0.5, palm: 0.08 }),
  balearics: at(39.6, 2.9, 90, {
    pale: [0.94, 0.86, 0.7],
    deep: [0.45, 0.385, 0.32],
    vein: [0.8, 0.58, 0.4],
    craggy: 0.95,
    wooded: 0.18,
    pine: 0.66,
    tilled: 0.2,
    sand: [0.97, 0.92, 0.79],
  }),
  catalonia: at(41.7, 2.9, 75, {
    pale: [0.87, 0.7, 0.5],
    deep: [0.4, 0.29, 0.225],
    vein: [0.74, 0.48, 0.32],
    banded: 0.1,
    sage: [0.37, 0.44, 0.23],
    craggy: 0.95,
    wooded: 0.36,
    pine: 0.78,
    olive: 0.1,
    cypress: 0.12,
    sand: [0.92, 0.79, 0.57],
  }),
  creus: at(42.33, 3.28, 24, {
    pale: [0.62, 0.565, 0.49],
    deep: [0.235, 0.22, 0.22],
    vein: [0.46, 0.36, 0.28],
    banded: 0.6,
    craggy: 1,
    wooded: -0.25,
    tilled: 0.3,
    olive: 0.8,
    pine: 0.12,
  }),
  languedoc: at(43.4, 3.9, 80, {
    pale: [0.86, 0.79, 0.65],
    straw: [0.74, 0.66, 0.4],
    sage: [0.42, 0.47, 0.27],
    craggy: 0.15,
    tilled: 0.2,
  }),
  provence: at(43.15, 5.8, 65, {
    pale: [0.965, 0.93, 0.845],
    deep: [0.51, 0.47, 0.43],
    vein: [0.86, 0.73, 0.54],
    banded: 0.2,
    sage: [0.42, 0.47, 0.29],
    wood: [0.2, 0.3, 0.17],
    craggy: 1,
    wooded: 0.08,
    pine: 0.78,
    olive: 0.14,
    cypress: 0.08,
    sand: [0.95, 0.91, 0.81],
  }),
  esterel: at(43.42, 6.9, 22, {
    pale: [0.83, 0.47, 0.315],
    deep: [0.37, 0.175, 0.135],
    vein: [0.67, 0.3, 0.205],
    banded: 0.25,
    sage: [0.35, 0.42, 0.21],
    craggy: 1,
    wooded: 0.26,
    pine: 0.85,
    olive: 0.08,
  }),
  riviera: at(43.75, 7.6, 40, { pale: [0.88, 0.83, 0.72], wooded: 0.14, tilled: 0.4, craggy: 0.85 }),
  liguria: at(44.2, 9.2, 80, {
    pale: [0.7, 0.65, 0.555],
    deep: [0.27, 0.265, 0.275],
    vein: [0.54, 0.43, 0.33],
    banded: 0.55,
    straw: [0.69, 0.62, 0.35],
    sage: [0.35, 0.44, 0.22],
    wood: [0.155, 0.25, 0.14],
    craggy: 0.9,
    wooded: 0.24,
    scrubby: 0.1,
    tilled: 0.8,
    pine: 0.5,
    cypress: 0.2,
  }),
  tuscany: at(42.5, 11.0, 90, {
    pale: [0.8, 0.71, 0.55],
    straw: [0.75, 0.65, 0.36],
    sage: [0.38, 0.45, 0.23],
    wooded: 0.14,
    pine: 0.6,
    cypress: 0.24,
  }),
  latium: at(41.4, 12.8, 80, { pale: [0.84, 0.74, 0.57], pine: 0.7, wooded: 0.05 }),
  amalfi: at(40.6, 14.5, 48, {
    pale: [0.925, 0.845, 0.68],
    deep: [0.395, 0.355, 0.32],
    vein: [0.81, 0.61, 0.42],
    sage: [0.36, 0.44, 0.23],
    wood: [0.165, 0.255, 0.145],
    craggy: 0.95,
    wooded: 0.22,
    scrubby: 0.12,
    tilled: 0.75,
    cypress: 0.2,
  }),
  calabria: at(39.0, 16.2, 100, {
    pale: [0.79, 0.685, 0.54],
    deep: [0.34, 0.285, 0.24],
    wooded: 0.12,
    tilled: 0.2,
    olive: 0.56,
  }),
  puglia: at(41.0, 17.3, 110, { pale: [0.95, 0.885, 0.73], craggy: 0.5, tilled: 0.3, olive: 0.8, pine: 0.12 }),
  sicily: at(37.8, 13.6, 110, {
    pale: [0.905, 0.785, 0.565],
    deep: [0.42, 0.335, 0.25],
    vein: [0.78, 0.55, 0.34],
    straw: [0.82, 0.68, 0.38],
    wooded: -0.12,
    olive: 0.6,
    palm: 0.08,
  }),
  etna: at(37.68, 15.17, 26, { ...lava, pale: [0.46, 0.43, 0.42], sage: [0.35, 0.44, 0.2], wooded: 0.1, tilled: 0.3 }),
  aeolian: at(38.6, 15.0, 38, { ...lava, sage: [0.42, 0.45, 0.24], wooded: -0.2 }),
  malta: at(35.95, 14.4, 45, {
    pale: [0.935, 0.81, 0.565],
    deep: [0.49, 0.395, 0.28],
    straw: [0.83, 0.69, 0.42],
    craggy: 0.8,
    wooded: -0.35,
    tilled: 0.3,
  }),
  gallura: at(41.2, 9.3, 32, {
    pale: [0.92, 0.75, 0.6],
    deep: [0.46, 0.345, 0.28],
    vein: [0.83, 0.6, 0.45],
    banded: 0,
    craggy: 1,
    wooded: 0.02,
    scrubby: 0.2,
    sand: [0.98, 0.93, 0.83],
  }),
  sardinia: at(39.9, 9.0, 100, { pale: [0.85, 0.745, 0.59], wooded: 0.05, scrubby: 0.16, craggy: 0.75 }),
  corsica: at(42.3, 8.7, 50, {
    pale: [0.85, 0.58, 0.42],
    deep: [0.4, 0.235, 0.18],
    vein: [0.7, 0.4, 0.27],
    banded: 0.05,
    sage: [0.36, 0.42, 0.22],
    craggy: 1,
    wooded: 0.18,
    scrubby: 0.25,
    pine: 0.66,
  }),
};

const metres = 111320;
const spread = Math.cos((manifest.originLat * Math.PI) / 180);
const anchors = Object.values(countries).map(({ lat, lon, reach, country }) => ({
  x: (lon - manifest.originLon) * metres * spread,
  z: (lat - manifest.originLat) * metres,
  reach: 1000 * reach,
  country,
}));

/** The character of the land around a point of the chart. */
export function countryAt({ x, z }: Vec2): Country {
  const blend = { ...common } as { -readonly [K in keyof Country]: number | [number, number, number] };
  let total = 0;
  const weights = anchors.map((a) => {
    const near = ((x - a.x) ** 2 + (z - a.z) ** 2) / (a.reach * a.reach);
    const weight = 1 / (0.02 + near) ** 3;
    total += weight;
    return weight;
  });
  for (const key of Object.keys(common) as (keyof Country)[]) {
    if (typeof common[key] === 'number') {
      let sum = 0;
      for (const [i, a] of anchors.entries()) sum += weights[i]! * (a.country[key] as number);
      blend[key] = sum / total;
    } else {
      const sum: [number, number, number] = [0, 0, 0];
      for (const [i, a] of anchors.entries())
        for (let c = 0; c < 3; c++) sum[c]! += (weights[i]! * (a.country[key] as Colour)[c]!) / total;
      blend[key] = sum;
    }
  }
  return blend as unknown as Country;
}

/** How green the open ground is: 1 after the winter rain, 0 at the end of summer. */
export function springGreen(utcMs: number) {
  const day = (utcMs / 86400000 + 0.25) % 365.25;
  return 0.5 + 0.5 * Math.cos((2 * Math.PI * (day - 51)) / 365.25);
}

/** The shares that decide where the ground is broken, wooded or worked, and by which trees. */
export type Habit = Pick<Country, (typeof habits)[number]>;
const habits = ['craggy', 'wooded', 'scrubby', 'tilled', 'olive', 'pine', 'cypress', 'palm'] as const;
export const bareHabit = (): Habit => ({
  craggy: 0,
  wooded: 0,
  scrubby: 0,
  tilled: 0,
  olive: 0,
  pine: 0,
  cypress: 0,
  palm: 0,
});
const habitCell = 2048;
const known = new Map<string, Country>();

/** Those shares anywhere within `range` metres of a tile. Read from a lattice fixed to the
 * chart, so two tiles agree about the ground they share. */
export function habitsAround(center: Vec2, range: number) {
  const west = Math.floor((center.x - range) / habitCell),
    south = Math.floor((center.z - range) / habitCell);
  const side = Math.ceil((2 * range) / habitCell) + 3;
  const values = new Float32Array(side * side * habits.length);
  if (known.size > 4000) known.clear();
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const at = { x: (west + i) * habitCell, z: (south + j) * habitCell },
        name = at.x + ',' + at.z;
      const country = known.get(name) ?? countryAt(at);
      known.set(name, country);
      for (const [k, key] of habits.entries()) values[(j * side + i) * habits.length + k] = country[key];
    }
  /** Fills in the first `count` shares: the survey needs no trees. */
  return (x: number, z: number, out: Habit, count: number = habits.length) => {
    const u = Math.min(side - 1.001, Math.max(0, x / habitCell - west)),
      v = Math.min(side - 1.001, Math.max(0, z / habitCell - south));
    const i = Math.floor(u),
      j = Math.floor(v),
      s = u - i,
      t = v - j;
    const n = habits.length,
      a = (j * side + i) * n,
      b = a + side * n;
    for (let k = 0; k < count; k++)
      out[habits[k]!] =
        (values[a + k]! * (1 - s) + values[a + n + k]! * s) * (1 - t) +
        (values[b + k]! * (1 - s) + values[b + n + k]! * s) * t;
    return out;
  };
}
