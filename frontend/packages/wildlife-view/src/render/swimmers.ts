/**
 * The Mediterranean monk seal and the fin whale: lofted bodies with thin flippers, a fin and flukes,
 * built like the dolphin (dolphin.ts) from one description each. Life size: a 2.4 m seal and a 20 m
 * whale (docs/wildlife.md §9.6). The shapes are original.
 *
 * Animation weights per vertex: x = position along the body (-1 at the tail, +1 at the nose),
 * y = how much the point pitches with the flukes or hind flippers.
 * The seal has a second pose: hauled out, lying on its belly with its head up.
 */
import {
  ModelBuilder,
  mix,
  mixRgb,
  sectionAt,
  smooth,
  type ModelData,
  type Point,
  type Rgb,
  type Section,
} from './model';

interface Fin {
  readonly outline: readonly Point[];
  readonly normal: Point;
  readonly thickness: readonly number[];
  readonly colour: Rgb;
  /** 1 on the flukes. */
  readonly flukes: number;
  /** The fin in the second pose: its outline, point for point, and its normal there. */
  readonly rest?: { readonly outline: readonly Point[]; readonly normal: Point };
}

export interface SwimmerSpec {
  /** Half the body's length: the animation's unit along the body. */
  readonly half: number;
  readonly sections: readonly Section[];
  readonly skin: (s: Section, up: number) => Rgb;
  readonly fins: readonly Fin[];
  /** Where a point of the body goes in the second pose, for an animal that hauls out. */
  readonly rest?: (x: number, y: number, z: number) => Point;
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
    spec.rest,
  );
  for (const fin of spec.fins)
    b.sheet(
      fin.outline,
      BLADE,
      fin.normal,
      fin.thickness,
      fin.colour,
      (p) => [p[2] / spec.half, fin.flukes, 0, 0],
      fin.rest,
    );
  return b.build();
}

const pair = (make: (side: number) => Fin): Fin[] => [make(-1), make(1)];

/* ------------------------------------------------------ Mediterranean monk seal */

const SEAL_BACK: Rgb = [0.17, 0.145, 0.125];
const SEAL_FLANK: Rgb = [0.3, 0.26, 0.22];
const SEAL_BELLY: Rgb = [0.6, 0.55, 0.47];
const SEAL_MUZZLE: Rgb = [0.42, 0.38, 0.33];
const SEAL_FLIPPER: Rgb = [0.15, 0.13, 0.115];

export const SEAL_LENGTH_M = 2.42;
/** A hauled-out seal's origin is this far above the rock it lies on. */
export const SEAL_LIES_M = 0.2;

const SEAL_SECTIONS: readonly Section[] = [
  { z: 1.2, rx: 0, top: 0, bottom: 0, cy: 0.02 },
  { z: 1.16, rx: 0.055, top: 0.045, bottom: 0.045, cy: 0.02 },
  { z: 1.08, rx: 0.1, top: 0.09, bottom: 0.08, cy: 0.03 },
  { z: 0.96, rx: 0.13, top: 0.125, bottom: 0.11, cy: 0.03 },
  { z: 0.82, rx: 0.115, top: 0.115, bottom: 0.115, cy: 0.015 },
  { z: 0.6, rx: 0.215, top: 0.18, bottom: 0.2, cy: 0 },
  { z: 0.3, rx: 0.27, top: 0.235, bottom: 0.26, cy: 0 },
  { z: 0, rx: 0.29, top: 0.25, bottom: 0.27, cy: 0 },
  { z: -0.3, rx: 0.26, top: 0.225, bottom: 0.24, cy: 0 },
  { z: -0.6, rx: 0.19, top: 0.17, bottom: 0.18, cy: 0 },
  { z: -0.85, rx: 0.12, top: 0.11, bottom: 0.11, cy: 0 },
  { z: -1.02, rx: 0.075, top: 0.06, bottom: 0.06, cy: 0 },
  { z: -1.1, rx: 0, top: 0, bottom: 0, cy: 0 },
];

/** A resting seal lies a little curved: both ends lie this far to one side. */
const curl = (z: number): number => 0.09 * (z / 1.2) ** 2;
/**
 * Hauled out. The body sags onto the rock, lower and wider with a flat belly; the neck comes up
 * from the chest and carries the head clear; the hind end tapers along the rock.
 */
const hauled = (x: number, y: number, z: number): Point => {
  const s = sectionAt(SEAL_SECTIONS, z);
  const depth = s.top + s.bottom;
  // 0 on the belly line, 1 on the back; the lowest eighth lies flat on the rock.
  const t = depth > 0 ? (y - (s.cy - s.bottom)) / depth : 0.5;
  const neck = smooth(0.5, 1.12, z);
  const sag = mix(0.84, 1, neck);
  const lift = 0.3 * neck + 0.025 * smooth(-0.8, -1.1, z);
  return [
    x * (1 + 0.16 * (1 - neck) * (1 - t)) + curl(z),
    -SEAL_LIES_M + lift + depth * sag * Math.max(0, (t - 0.12) / 0.88),
    z - 0.07 * neck,
  ];
};

/** Monk seal: a round head on a thick neck, a heavy body tapering to two hind flippers. */
export const SEAL: SwimmerSpec = {
  half: 1.2,
  sections: SEAL_SECTIONS,
  rest: hauled,
  skin(s, up) {
    // Dark grey-brown above, with the pale belly patch that marks the species; a paler muzzle.
    const upper = mixRgb(SEAL_FLANK, SEAL_BACK, smooth(-0.3, 0.45, up));
    const patch = smooth(-0.35, -0.85, up) * smooth(0.95, 0.55, s.z) * smooth(-0.95, -0.6, s.z);
    return mixRgb(mixRgb(upper, SEAL_BELLY, patch), SEAL_MUZZLE, 0.7 * smooth(1.02, 1.16, s.z));
  },
  fins: [
    ...pair((side) => ({
      // Fore flipper: short, low on the flank, swept back. Hauled out it lies flat on the rock, out to the side.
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
      rest: {
        outline: [
          [side * 0.25 + curl(0.55), -0.13, 0.55],
          [side * 0.43 + curl(0.5), -0.175, 0.5],
          [side * 0.6 + curl(0.3), -0.185, 0.29],
          [side * 0.43 + curl(0.3), -0.185, 0.3],
          [side * 0.27 + curl(0.4), -0.14, 0.4],
        ],
        normal: [side * 0.2, 0.98, 0],
      },
    })),
    ...pair((side) => ({
      // Hind flipper: one of the pair that trails and sweeps. Hauled out the two lie spread on the rock.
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
      rest: {
        outline: [
          [curl(-1.0), -0.13, -1.0],
          [side * 0.14 + curl(-1.07), -0.155, -1.07],
          [side * 0.28 + curl(-1.2), -0.17, -1.2],
          [side * 0.12 + curl(-1.2), -0.175, -1.21],
          [curl(-1.12), -0.15, -1.12],
        ],
        normal: [0, 1, 0],
      },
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

/* ---------------------------------------------------------------- bluefin tuna */

const TUNA_BACK: Rgb = [0.07, 0.1, 0.19];
const TUNA_FLANK: Rgb = [0.5, 0.56, 0.62];
const TUNA_BELLY: Rgb = [0.86, 0.87, 0.85];
const TUNA_FIN: Rgb = [0.1, 0.12, 0.17];
/** The second dorsal and the anal fin are dusky, not the back's blue-black. */
const TUNA_SICKLE: Rgb = [0.34, 0.27, 0.17];

export const TUNA_LENGTH_M = 2;
/** The tail stock ends here, metres ahead of the origin; the tail fin swings about it. */
export const TUNA_TAIL_Z = -0.88;

const TUNA_SECTIONS: readonly Section[] = [
  { z: 1, rx: 0, top: 0, bottom: 0, cy: -0.01 },
  { z: 0.95, rx: 0.035, top: 0.04, bottom: 0.04, cy: -0.01 },
  { z: 0.82, rx: 0.09, top: 0.11, bottom: 0.11, cy: 0 },
  { z: 0.62, rx: 0.145, top: 0.19, bottom: 0.2, cy: 0 },
  { z: 0.35, rx: 0.175, top: 0.245, bottom: 0.26, cy: 0 },
  { z: 0.1, rx: 0.18, top: 0.26, bottom: 0.27, cy: 0 },
  { z: -0.15, rx: 0.16, top: 0.235, bottom: 0.24, cy: 0 },
  { z: -0.4, rx: 0.115, top: 0.175, bottom: 0.175, cy: 0 },
  { z: -0.62, rx: 0.065, top: 0.1, bottom: 0.1, cy: 0 },
  { z: -0.78, rx: 0.03, top: 0.045, bottom: 0.045, cy: 0 },
  { z: -0.88, rx: 0.018, top: 0.028, bottom: 0.028, cy: 0 },
  { z: -0.93, rx: 0, top: 0, bottom: 0, cy: 0 },
];
const tunaBack = (z: number): number => {
  const s = sectionAt(TUNA_SECTIONS, z);
  return s.cy + s.top;
};
const tunaBelly = (z: number): number => {
  const s = sectionAt(TUNA_SECTIONS, z);
  return s.cy - s.bottom;
};

/**
 * Atlantic bluefin tuna: a deep, stiff, spindle-shaped body, blue-black above and silver below,
 * a low first dorsal, sickle-shaped second dorsal and anal fins, short pectorals and a tall
 * crescent of a tail on a narrow stock. It swims with the tail alone, from side to side.
 */
export const BLUEFIN: SwimmerSpec = {
  half: 1,
  sections: TUNA_SECTIONS,
  skin(_s, up) {
    return mixRgb(mixRgb(TUNA_FLANK, TUNA_BACK, smooth(0.1, 0.55, up)), TUNA_BELLY, smooth(-0.1, -0.6, up));
  },
  fins: [
    {
      // First dorsal: tall at the front, falling away aft.
      outline: [
        [0, tunaBack(0.42) - 0.02, 0.42],
        [0, tunaBack(0.36) + 0.15, 0.33],
        [0, tunaBack(0.2) + 0.1, 0.16],
        [0, tunaBack(0.08) + 0.03, 0.04],
        [0, tunaBack(0.02) - 0.02, 0],
      ],
      normal: [1, 0, 0],
      thickness: [0.008, 0.005, 0, 0.003, 0.006],
      colour: TUNA_FIN,
      flukes: 0,
    },
    {
      // Second dorsal: a sickle, raked back.
      outline: [
        [0, tunaBack(-0.06) - 0.02, -0.06],
        [0, tunaBack(-0.14) + 0.13, -0.17],
        [0, tunaBack(-0.2) + 0.24, -0.33],
        [0, tunaBack(-0.22) + 0.08, -0.24],
        [0, tunaBack(-0.28) - 0.02, -0.28],
      ],
      normal: [1, 0, 0],
      thickness: [0.008, 0.005, 0, 0.003, 0.006],
      colour: TUNA_SICKLE,
      flukes: 0,
    },
    {
      // Anal fin: the same sickle below.
      outline: [
        [0, tunaBelly(-0.16) + 0.02, -0.16],
        [0, tunaBelly(-0.24) - 0.12, -0.27],
        [0, tunaBelly(-0.3) - 0.22, -0.43],
        [0, tunaBelly(-0.32) - 0.07, -0.34],
        [0, tunaBelly(-0.38) + 0.02, -0.38],
      ],
      normal: [1, 0, 0],
      thickness: [0.008, 0.005, 0, 0.003, 0.006],
      colour: TUNA_SICKLE,
      flukes: 0,
    },
    ...pair((side) => ({
      // Pectoral: short, held out and back from behind the gill.
      outline: [
        [side * 0.14, -0.06, 0.58],
        [side * 0.25, -0.09, 0.5],
        [side * 0.33, -0.13, 0.3],
        [side * 0.24, -0.1, 0.36],
        [side * 0.15, -0.07, 0.48],
      ],
      normal: [side * 0.3, 0.95, 0] as Point,
      thickness: [0.008, 0.005, 0, 0.003, 0.006],
      colour: TUNA_FIN,
      flukes: 0,
    })),
    ...pair((lobe) => ({
      // One lobe of the tail: a tall, narrow crescent in the fish's upright plane.
      outline: [
        [0, lobe * 0.01, -0.84],
        [0, lobe * 0.17, -0.9],
        [0, lobe * 0.31, -1],
        [0, lobe * 0.13, -0.93],
        [0, 0, -0.9],
      ],
      normal: [1, 0, 0] as Point,
      thickness: [0.008, 0.005, 0, 0.003, 0.005],
      colour: TUNA_FIN,
      flukes: 0,
    })),
  ],
  lods: [
    { sides: 12, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
    { sides: 6, sections: [0, 2, 3, 4, 6, 8, 10, 11] },
  ],
};

/** Sperm whale: a raised, blunt forehead, a low hump instead of the fin and broad flukes.
 * Reuse the fin whale's tapered tail, scaled to a 15 m animal. */
export const SPERM_WHALE: SwimmerSpec = {
  half: 7.5,
  sections: [
    { z: 7.5, rx: 0, top: 0, bottom: 0, cy: 0.3 },
    { z: 7.4, rx: 0.76, top: 0.92, bottom: 0.83, cy: 0.3 },
    { z: 7.0, rx: 1.06, top: 1.12, bottom: 1.18, cy: 0.25 },
    { z: 5.3, rx: 1.22, top: 1.28, bottom: 1.27, cy: 0.12 },
    { z: 3.5, rx: 1.28, top: 1.24, bottom: 1.29, cy: 0.04 },
    { z: 1.5, rx: 1.28, top: 1.19, bottom: 1.26, cy: 0 },
    { z: 0, rx: 1.16, top: 1.12, bottom: 1.18, cy: 0 },
    { z: -1.9, rx: 1.01, top: 1.09, bottom: 1.01, cy: 0 },
    { z: -2.7, rx: 0.87, top: 1.38, bottom: 0.9, cy: 0 },
    ...WHALE_SECTIONS.slice(9).map(({ z, rx, top, bottom, cy }) => ({
      z: z * 0.75,
      rx: rx * 0.75,
      top: top * 0.75,
      bottom: bottom * 0.75,
      cy: cy * 0.75,
    })),
  ],
  skin(s, up) {
    return mixRgb([0.19, 0.21, 0.23], [0.48, 0.5, 0.51], smooth(-0.4, -0.95, up) * smooth(0, 7, s.z));
  },
  fins: [
    ...pair((side) => ({
      // Short paddles start behind the jaw. Keep both roots well inside the chest.
      outline: [
        [side * 0.92, -0.55, 2.85],
        [side * 1.53, -0.78, 2.44],
        [side * 1.68, -0.85, 1.76],
        [side * 1.42, -0.76, 1.55],
        [side * 0.92, -0.55, 2.1],
      ],
      normal: [side * 0.38, 0.92, 0],
      thickness: [0.09, 0.09, 0.045, 0.04, 0.08],
      colour: WHALE_FLANK,
      flukes: 0,
    })),
    ...pair((side) => ({
      // Broad triangular blades with a notch at the centre.
      outline: [
        [0, 0.04, -6.68],
        [side * 1.06, 0.04, -6.94],
        [side * 2.36, 0.18, -7.52],
        [side * 0.84, 0.04, -7.55],
        [0, 0.04, -7.1],
      ],
      normal: [0, 1, 0],
      thickness: [0.1, 0.08, 0.01, 0.03, 0.065],
      colour: WHALE_BACK,
      flukes: 1,
    })),
  ],
  lods: [FIN_WHALE.lods[0], { sides: 6, sections: [0, 1, 2, 3, 5, 7, 8, 9, 11, 13] }],
};

/** Local dorsal tip used by the painted model, the range meshes and the wake test. */
export const SHARK_DORSAL_Y = 0.416;
export const SHARK_DORSAL_Z = -0.15;
const SHARK_BLUE: Rgb = [0.035, 0.14, 0.25];
/** A slender, pointed blue shark. The dorsal and the long upper tail lobe break the surface. */
export const BLUE_SHARK: SwimmerSpec = {
  half: 1.5,
  sections: [
    { z: 1.5, rx: 0, top: 0, bottom: 0, cy: 0 },
    { z: 1.3, rx: 0.1, top: 0.065, bottom: 0.05, cy: 0 },
    { z: 1.1, rx: 0.155, top: 0.12, bottom: 0.095, cy: 0 },
    { z: 0.8, rx: 0.19, top: 0.17, bottom: 0.15, cy: 0 },
    { z: 0.45, rx: 0.21, top: 0.19, bottom: 0.18, cy: 0 },
    { z: 0.15, rx: 0.19, top: 0.18, bottom: 0.16, cy: 0 },
    { z: -0.13, rx: 0.16, top: 0.16, bottom: 0.14, cy: 0 },
    { z: -0.5, rx: 0.11, top: 0.12, bottom: 0.1, cy: 0 },
    { z: -0.75, rx: 0.07, top: 0.085, bottom: 0.065, cy: 0 },
    { z: -0.94, rx: 0.042, top: 0.06, bottom: 0.05, cy: 0 },
    { z: -1.09, rx: 0.03, top: 0.045, bottom: 0.04, cy: 0.03 },
    { z: -1.21, rx: 0, top: 0, bottom: 0, cy: 0.15 },
  ],
  skin(_s, up) {
    const flank = mixRgb([0.32, 0.63, 0.74], SHARK_BLUE, smooth(0.06, 0.86, up));
    return mixRgb(flank, [0.86, 0.89, 0.89], smooth(-0.25, -0.65, up));
  },
  fins: [
    {
      outline: [
        [0, 0.11, 0.263],
        [0, 0.318, 0.086],
        [0, SHARK_DORSAL_Y, SHARK_DORSAL_Z],
        [0, 0.264, -0.107],
        [0, 0.11, -0.167],
      ],
      normal: [1, 0, 0],
      thickness: [0.022, 0.012, 0, 0.006, 0.016],
      colour: SHARK_BLUE,
      flukes: 0,
    },
    ...pair((side) => ({
      outline: [
        [side * 0.14, -0.07, 0.79],
        [side * 0.47, -0.13, 0.51],
        [side * 0.78, -0.18, 0.08],
        [side * 0.44, -0.14, 0.3],
        [side * 0.15, -0.09, 0.53],
      ],
      normal: [side * 0.15, 0.99, 0],
      thickness: [0.018, 0.01, 0, 0.006, 0.015],
      colour: SHARK_BLUE,
      flukes: 0,
    })),
    // Low second dorsal and anal fins just ahead of the tail stock.
    ...pair((side) => ({
      outline: [
        [0, side * 0.07, -0.67],
        [0, side * 0.13, -0.76],
        [0, side * 0.165, -0.82],
        [0, side * 0.09, -0.8],
        [0, side * 0.045, -0.83],
      ],
      normal: [1, 0, 0],
      thickness: [0.009, 0.006, 0, 0.003, 0.006],
      colour: SHARK_BLUE,
      flukes: 0,
    })),
    ...pair((side) => ({
      outline: [
        [side * 0.07, -0.07, -0.33],
        [side * 0.17, -0.1, -0.46],
        [side * 0.21, -0.12, -0.57],
        [side * 0.14, -0.09, -0.53],
        [side * 0.065, -0.06, -0.52],
      ],
      normal: [side * 0.3, 0.95, 0],
      thickness: [0.01, 0.006, 0, 0.003, 0.007],
      colour: SHARK_BLUE,
      flukes: 0,
    })),
    ...pair((lobe) => ({
      outline: [
        [0, 0, -0.91],
        [0, 0.22 * lobe, -1.16],
        [0, lobe > 0 ? 0.386 : -0.231, lobe > 0 ? -1.5 : -1.3],
        [0, 0.16 * lobe, -1.22],
        [0, 0, -1.1],
      ],
      normal: [1, 0, 0],
      thickness: [0.02, 0.01, 0, 0.004, 0.016],
      colour: SHARK_BLUE,
      flukes: 0,
    })),
  ],
  lods: [BLUEFIN.lods[0], { sides: 6, sections: [0, 2, 3, 4, 6, 8, 9, 10, 11] }],
};
