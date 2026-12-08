/**
 * The Mediterranean monk seal and the fin whale: lofted bodies with thin flippers, a fin and flukes,
 * built like the dolphin (dolphin.ts) from one description each. Life size: a 2.4 m seal and a 20 m
 * whale (docs/wildlife.md §9.6). The shapes are original.
 *
 * Animation weights per vertex: x = position along the body (-1 at the tail, +1 at the nose),
 * y = how much the point pitches with the flukes or hind flippers.
 */
import { ModelBuilder, mixRgb, sectionAt, smooth, type ModelData, type Point, type Rgb, type Section } from './model';

interface Fin {
  readonly outline: readonly Point[];
  readonly normal: Point;
  readonly thickness: readonly number[];
  readonly colour: Rgb;
  /** 1 on the flukes. */
  readonly flukes: number;
}

export interface SwimmerSpec {
  /** Half the body's length: the animation's unit along the body. */
  readonly half: number;
  readonly sections: readonly Section[];
  readonly skin: (s: Section, up: number) => Rgb;
  readonly fins: readonly Fin[];
  /** Sides and sections of the full and the simplified level. */
  readonly lods: readonly [SwimmerLod, SwimmerLod];
}

export interface SwimmerLod {
  readonly sides: number;
  readonly sections: readonly number[];
}

/** Every fin here is the same five-point blade: root, leading edge, tip, trailing edge, root. */
const BLADE: readonly (readonly [number, number, number])[] = [
  [0, 1, 4],
  [1, 3, 4],
  [1, 2, 3],
];

export function buildSwimmer(spec: SwimmerSpec, level: 0 | 1): ModelData {
  const lod = spec.lods[level];
  const b = new ModelBuilder();
  b.loft(
    lod.sections.map((i) => spec.sections[i]!),
    lod.sides,
    spec.skin,
    (s) => [s.z / spec.half, 0, 0, 0],
  );
  for (const fin of spec.fins)
    b.sheet(fin.outline, BLADE, fin.normal, fin.thickness, fin.colour, (p) => [p[2] / spec.half, fin.flukes, 0, 0]);
  return b.build();
}

const pair = (make: (side: number) => Fin): Fin[] => [make(-1), make(1)];

/* ------------------------------------------------------ Mediterranean monk seal */

const SEAL_BACK: Rgb = [0.27, 0.25, 0.235];
const SEAL_FLANK: Rgb = [0.4, 0.375, 0.345];
const SEAL_BELLY: Rgb = [0.67, 0.63, 0.57];
const SEAL_FLIPPER: Rgb = [0.23, 0.215, 0.2];

export const SEAL_LENGTH_M = 2.42;
/** A hauled-out seal's middle is this far above the rock it lies on. */
export const SEAL_LIES_M = 0.26;

/** Monk seal: a round head on a thick neck, a heavy body tapering to two hind flippers. */
export const SEAL: SwimmerSpec = {
  half: 1.2,
  sections: [
    { z: 1.2, rx: 0, top: 0, bottom: 0, cy: 0.02 },
    { z: 1.16, rx: 0.05, top: 0.045, bottom: 0.045, cy: 0.02 },
    { z: 1.08, rx: 0.095, top: 0.09, bottom: 0.08, cy: 0.03 },
    { z: 0.96, rx: 0.125, top: 0.125, bottom: 0.11, cy: 0.03 },
    { z: 0.82, rx: 0.13, top: 0.125, bottom: 0.125, cy: 0.015 },
    { z: 0.6, rx: 0.2, top: 0.18, bottom: 0.2, cy: 0 },
    { z: 0.3, rx: 0.27, top: 0.235, bottom: 0.26, cy: 0 },
    { z: 0, rx: 0.29, top: 0.25, bottom: 0.27, cy: 0 },
    { z: -0.3, rx: 0.26, top: 0.225, bottom: 0.24, cy: 0 },
    { z: -0.6, rx: 0.19, top: 0.17, bottom: 0.18, cy: 0 },
    { z: -0.85, rx: 0.12, top: 0.11, bottom: 0.11, cy: 0 },
    { z: -1.02, rx: 0.075, top: 0.06, bottom: 0.06, cy: 0 },
    { z: -1.1, rx: 0, top: 0, bottom: 0, cy: 0 },
  ],
  skin(s, up) {
    // Dark above, with the pale belly patch that marks the species; a paler muzzle.
    const upper = mixRgb(SEAL_FLANK, SEAL_BACK, smooth(-0.1, 0.6, up));
    const patch = smooth(-0.25, -0.8, up) * smooth(0.95, 0.55, s.z) * smooth(-0.95, -0.6, s.z);
    return mixRgb(mixRgb(upper, SEAL_BELLY, patch), SEAL_FLANK, 0.5 * smooth(1.0, 1.15, s.z));
  },
  fins: [
    ...pair((side) => ({
      // Fore flipper: short, low on the flank, swept back.
      outline: [
        [side * 0.2, -0.14, 0.55],
        [side * 0.33, -0.2, 0.45],
        [side * 0.4, -0.25, 0.27],
        [side * 0.3, -0.2, 0.3],
        [side * 0.22, -0.15, 0.42],
      ],
      normal: [side * 0.45, 0.89, 0],
      thickness: [0.014, 0.008, 0, 0.004, 0.012],
      colour: SEAL_FLIPPER,
      flukes: 0,
    })),
    ...pair((side) => ({
      // Hind flipper: one of the pair that trails and sweeps.
      outline: [
        [0, 0, -1.0],
        [side * 0.1, 0, -1.08],
        [side * 0.2, 0, -1.22],
        [side * 0.08, 0, -1.2],
        [0, 0, -1.12],
      ],
      normal: [0, 1, 0],
      thickness: [0.016, 0.01, 0, 0.004, 0.01],
      colour: SEAL_FLIPPER,
      flukes: 0.5,
    })),
  ],
  lods: [
    { sides: 12, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    { sides: 6, sections: [0, 2, 3, 5, 7, 9, 11, 12] },
  ],
};

/* ------------------------------------------------------------------- fin whale */

const WHALE_BACK: Rgb = [0.2, 0.215, 0.24];
const WHALE_FLANK: Rgb = [0.33, 0.35, 0.38];
const WHALE_BELLY: Rgb = [0.82, 0.82, 0.8];

const WHALE_SECTIONS: readonly Section[] = [
  { z: 10, rx: 0, top: 0, bottom: 0, cy: -0.5 },
  { z: 9.6, rx: 0.45, top: 0.25, bottom: 0.35, cy: -0.5 },
  { z: 8.5, rx: 1.0, top: 0.55, bottom: 0.9, cy: -0.35 },
  { z: 7.0, rx: 1.35, top: 0.95, bottom: 1.4, cy: -0.2 },
  { z: 5.0, rx: 1.55, top: 1.3, bottom: 1.6, cy: -0.05 },
  { z: 2.5, rx: 1.6, top: 1.45, bottom: 1.6, cy: 0 },
  { z: 0, rx: 1.55, top: 1.45, bottom: 1.5, cy: 0 },
  { z: -2.5, rx: 1.35, top: 1.35, bottom: 1.35, cy: 0 },
  { z: -4.5, rx: 1.05, top: 1.2, bottom: 1.15, cy: 0.02 },
  { z: -6.2, rx: 0.7, top: 1.0, bottom: 0.9, cy: 0.04 },
  { z: -7.6, rx: 0.4, top: 0.75, bottom: 0.65, cy: 0.05 },
  { z: -8.8, rx: 0.22, top: 0.45, bottom: 0.4, cy: 0.05 },
  { z: -9.5, rx: 0.14, top: 0.2, bottom: 0.18, cy: 0.05 },
  { z: -9.8, rx: 0, top: 0, bottom: 0, cy: 0.05 },
];
const whaleBack = (z: number): number => {
  const s = sectionAt(WHALE_SECTIONS, z);
  return s.cy + s.top;
};

export const WHALE_LENGTH_M = 20.1;
/** The top of the back amidships is this far above the model's origin. */
export const WHALE_BACK_M = 1.45;
/** The blowholes, metres ahead of the origin. */
export const WHALE_BLOWHOLE_Z = 6.6;
export const WHALE_FLUKE_Z = -9.1;

/** Fin whale: long and slender, a flat pointed head, a small hooked fin far aft. */
export const FIN_WHALE: SwimmerSpec = {
  half: 10,
  sections: WHALE_SECTIONS,
  skin(_s, up) {
    return mixRgb(mixRgb(WHALE_FLANK, WHALE_BACK, smooth(0, 0.6, up)), WHALE_BELLY, smooth(-0.35, -0.7, up));
  },
  fins: [
    {
      outline: [
        [0, whaleBack(-4.6) - 0.05, -4.6],
        [0, whaleBack(-5.1) + 0.35, -5.2],
        [0, whaleBack(-5.6) + 0.6, -5.75],
        [0, whaleBack(-5.6) + 0.25, -5.55],
        [0, whaleBack(-5.9) - 0.05, -5.8],
      ],
      normal: [1, 0, 0],
      thickness: [0.08, 0.05, 0, 0.02, 0.06],
      colour: WHALE_BACK,
      flukes: 0,
    },
    ...pair((side) => ({
      outline: [
        [side * 1.3, -1.0, 5.2],
        [side * 2.2, -1.5, 4.6],
        [side * 2.9, -1.9, 3.4],
        [side * 2.1, -1.5, 3.7],
        [side * 1.4, -1.1, 4.4],
      ],
      normal: [side * 0.45, 0.89, 0],
      thickness: [0.08, 0.05, 0, 0.02, 0.07],
      colour: WHALE_FLANK,
      flukes: 0,
    })),
    ...pair((side) => ({
      outline: [
        [0, 0.05, -9.0],
        [side * 1.2, 0.05, -9.5],
        [side * 2.3, 0.05, -10.1],
        [side * 1.1, 0.05, -10.0],
        [0, 0.05, -9.75],
      ],
      normal: [0, 1, 0],
      thickness: [0.1, 0.06, 0, 0.02, 0.06],
      colour: WHALE_BACK,
      flukes: 1,
    })),
  ],
  lods: [
    { sides: 12, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] },
    { sides: 6, sections: [0, 2, 3, 5, 7, 9, 11, 13] },
  ],
};
