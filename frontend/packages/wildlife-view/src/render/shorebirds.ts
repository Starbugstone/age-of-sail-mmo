/**
 * Birds of the shore: the Mediterranean shag and the grey heron. Both use the seabirds' builder
 * (birds.ts) with a neck and, for the heron, legs. Life size from field-guide measurements
 * (docs/provenance/wildlife.md); the shapes are original.
 *
 * - Shag: flies with the neck out. Second pose: wings folded and the neck raised, for a bird
 *   floating low. Third pose: perched upright and propped on its tail, the neck in an S, the wings
 *   held half open and hanging from the shoulders to dry.
 * - Heron: flies with the neck drawn back and the legs trailing. Second pose: the body stood up,
 *   the neck raised in its S and the legs down, for a bird standing or stalking.
 */
import { ramp } from '@aos/contracts';
import type { BirdSpec } from './birds';
import { mixRgb, type Point, type Rgb, type TubePoint } from './model';

const at = (y: number, z: number, r: number, x = 0): TubePoint => ({ x, y, z, r });

/* -------------------------------------------------------- Mediterranean shag */

const SHAG_DARK: Rgb = [0.115, 0.14, 0.13];
const SHAG_BELLY: Rgb = [0.17, 0.17, 0.15];
const SHAG_WING: Rgb = [0.2, 0.19, 0.16];
const SHAG_TIP: Rgb = [0.07, 0.08, 0.08];
const SHAG_GAPE: Rgb = [0.74, 0.65, 0.3];
const SHAG_BILL: Rgb = [0.33, 0.3, 0.22];

/**
 * A perched shag stands this upright, turned about a point in the middle of its body. From the rump
 * back the tail does not follow: it lies along the rock behind the bird and props it.
 */
const PERCH_RAD = 1.2;
const PERCH_PIVOT_Z = -0.05;
const TAIL_HINGE_Z = -0.2,
  TAIL_HINGE_Y = 0.004,
  TAIL_RAD = 0.25;
const turn = (y: number, z: number, rad: number): [number, number] => [
  y * Math.cos(rad) + z * Math.sin(rad),
  z * Math.cos(rad) - y * Math.sin(rad),
];
const perchBody = (x: number, y: number, z: number): Point => {
  if (z >= TAIL_HINGE_Z) {
    const [up, ahead] = turn(y, z - PERCH_PIVOT_Z, PERCH_RAD);
    return [x, up, PERCH_PIVOT_Z + ahead];
  }
  const [hingeUp, hingeAhead] = turn(TAIL_HINGE_Y, TAIL_HINGE_Z - PERCH_PIVOT_Z, PERCH_RAD);
  const [up, ahead] = turn(y - TAIL_HINGE_Y, z - TAIL_HINGE_Z, TAIL_RAD);
  return [x, hingeUp + up, PERCH_PIVOT_Z + hingeAhead + ahead];
};
/** A point of the perched neck: metres up and ahead of the origin as the bird stands. */
const perched = (up: number, ahead: number, r: number): TubePoint => ({ x: 0, y: up, z: ahead, r });

/** Mediterranean shag, 0.72 m long with a 1.0 m wingspan: slim, dark, long in the neck and tail. */
export const SHAG: BirdSpec = {
  perch: { body: perchBody, armDroop: 0.15, handDroop: 0.9, chord: 0.85, cup: 0.1 },
  sections: [
    { z: 0.16, rx: 0, top: 0, bottom: 0, cy: 0.02 },
    { z: 0.13, rx: 0.032, top: 0.034, bottom: 0.034, cy: 0.015 },
    { z: 0.09, rx: 0.048, top: 0.045, bottom: 0.05, cy: 0.008 },
    { z: 0.03, rx: 0.062, top: 0.052, bottom: 0.062, cy: 0 },
    { z: -0.05, rx: 0.068, top: 0.054, bottom: 0.066, cy: -0.002 },
    { z: -0.13, rx: 0.058, top: 0.046, bottom: 0.054, cy: 0 },
    { z: TAIL_HINGE_Z, rx: 0.04, top: 0.03, bottom: 0.032, cy: TAIL_HINGE_Y },
    { z: -0.25, rx: 0.03, top: 0.012, bottom: 0.012, cy: 0.006 },
    { z: -0.3, rx: 0.042, top: 0.005, bottom: 0.004, cy: 0.006 },
    { z: -0.34, rx: 0.036, top: 0.003, bottom: 0.003, cy: 0.006 },
  ],
  stations: [
    { x: 0.05, z: 0.04, chord: 0.16, y: 0.02, camber: 0.012 },
    { x: 0.15, z: 0.06, chord: 0.165, y: 0.03, camber: 0.012 },
    { x: 0.26, z: 0.07, chord: 0.15, y: 0.035, camber: 0.01 },
    { x: 0.37, z: 0.04, chord: 0.125, y: 0.03, camber: 0.006 },
    { x: 0.46, z: -0.005, chord: 0.08, y: 0.02, camber: 0.003 },
    { x: 0.5, z: -0.045, chord: 0.02, y: 0.014, camber: 0 },
  ],
  wrist: 2,
  foldedTipZ: -0.3,
  body: (_z, up) => mixRgb(SHAG_BELLY, SHAG_DARK, ramp(-0.4, 0.3, up)),
  // Bronze-brown coverts with dark edges against the black-green body: what shows when the wings are held out.
  upperwing: (u, chord) => mixRgb(SHAG_WING, SHAG_TIP, Math.max(ramp(0.5, 0.95, u), 0.7 * ramp(0.45, 0.95, chord))),
  underwing: (u) => mixRgb([0.15, 0.155, 0.15], SHAG_TIP, ramp(0.6, 1, u)),
  limbs: [
    {
      // Neck, head and the thin hooked bill.
      flight: [
        at(0.012, 0.11, 0.034),
        at(0.018, 0.16, 0.027),
        at(0.026, 0.225, 0.023),
        at(0.034, 0.305, 0.027),
        at(0.033, 0.33, 0.015),
        at(0.03, 0.375, 0.006),
        at(0.026, 0.38, 0),
      ],
      rest: [
        at(0.012, 0.11, 0.034),
        at(0.07, 0.146, 0.027),
        at(0.14, 0.168, 0.023),
        at(0.225, 0.185, 0.027),
        at(0.228, 0.21, 0.015),
        at(0.236, 0.255, 0.006),
        at(0.233, 0.26, 0),
      ],
      // Perched: the neck drawn back over the shoulders and forward again in an S, the bill a little raised.
      perch: [
        perched(0.153, -0.003, 0.034),
        perched(0.215, -0.034, 0.027),
        perched(0.285, -0.018, 0.023),
        perched(0.335, 0.022, 0.027),
        perched(0.339, 0.05, 0.015),
        perched(0.351, 0.096, 0.006),
        perched(0.35, 0.102, 0),
      ],
      colour: (i) => (i < 4 ? SHAG_DARK : i === 4 ? SHAG_GAPE : SHAG_BILL),
      sides: [4, 3],
      simple: [0, 3, 6],
    },
  ],
  // Seven sides to the body pay for the second bend in the neck.
  lods: [
    { sides: 7, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], stations: [0, 1, 2, 3, 4, 5], chords: [0, 0.4, 0.8, 1] },
    { sides: 4, sections: [0, 2, 4, 6, 8, 9], stations: [0, 2, 4, 5], chords: [0, 0.45, 1] },
  ],
};

/* ----------------------------------------------------------------- grey heron */

const HERON_GREY: Rgb = [0.56, 0.59, 0.63];
const HERON_DARK: Rgb = [0.2, 0.215, 0.25];
const HERON_PALE: Rgb = [0.84, 0.85, 0.85];
const HERON_WHITE: Rgb = [0.91, 0.91, 0.89];
const HERON_BLACK: Rgb = [0.1, 0.1, 0.12];
const HERON_BILL: Rgb = [0.82, 0.68, 0.3];
const HERON_LEG: Rgb = [0.5, 0.45, 0.32];

/** A standing heron holds its body at this angle; it turns about the hips. */
const STAND_RAD = 0.66;
const HIP_Z = -0.1;
const stand = (x: number, y: number, z: number): Point => {
  const c = Math.cos(STAND_RAD),
    s = Math.sin(STAND_RAD);
  return [x, (z - HIP_Z) * s + y * c, HIP_Z + (z - HIP_Z) * c - y * s];
};
const standing = (p: TubePoint): TubePoint => {
  const q = stand(p.x, p.y, p.z);
  return { x: q[0], y: q[1], z: q[2], r: p.r };
};

/** One leg: trailing behind the tail in flight, down to the ground when standing. */
const heronLeg = (side: number) => {
  const hip = at(-0.045, -0.08, 0.018, side * 0.035);
  const down = standing(hip);
  return {
    flight: [
      hip,
      at(-0.04, -0.3, 0.009, side * 0.03),
      at(-0.035, -0.52, 0.007, side * 0.03),
      at(-0.04, -0.6, 0, side * 0.03),
    ],
    rest: [
      { ...down, x: side * 0.04 },
      at(-0.22, -0.03, 0.009, side * 0.04),
      at(-0.46, -0.055, 0.007, side * 0.04),
      at(-0.47, 0.01, 0, side * 0.04),
    ],
    colour: (): Rgb => HERON_LEG,
    stride: [0, side * 0.4 * HERON_STRIDE_M, side * HERON_STRIDE_M, side * HERON_STRIDE_M],
    sides: [3, 3] as const,
    simple: [0, 3],
  };
};

/** How far a standing heron's hips are above the ground it stands on, metres. */
export const HERON_STANDS_M = 0.47;
/** How far a wading heron's foot swings in a stride, metres. */
export const HERON_STRIDE_M = 0.1;

const neckBase = at(0.02, 0.15, 0.05);

/** Grey heron, about 0.95 m from bill to toes in flight, with a 1.85 m wingspan; about 1 m tall standing. */
export const HERON: BirdSpec = {
  sections: [
    { z: 0.2, rx: 0, top: 0, bottom: 0, cy: 0.03 },
    { z: 0.17, rx: 0.04, top: 0.04, bottom: 0.04, cy: 0.02 },
    { z: 0.12, rx: 0.06, top: 0.055, bottom: 0.06, cy: 0.01 },
    { z: 0.04, rx: 0.075, top: 0.062, bottom: 0.075, cy: 0 },
    { z: -0.05, rx: 0.078, top: 0.06, bottom: 0.074, cy: 0 },
    { z: -0.13, rx: 0.064, top: 0.048, bottom: 0.056, cy: 0.002 },
    { z: -0.19, rx: 0.045, top: 0.03, bottom: 0.03, cy: 0.006 },
    { z: -0.22, rx: 0.04, top: 0.012, bottom: 0.012, cy: 0.008 },
    { z: -0.245, rx: 0.048, top: 0.005, bottom: 0.004, cy: 0.008 },
    { z: -0.27, rx: 0.04, top: 0.003, bottom: 0.003, cy: 0.008 },
  ],
  stations: [
    { x: 0.06, z: 0.06, chord: 0.28, y: 0.03, camber: 0.03 },
    { x: 0.25, z: 0.1, chord: 0.3, y: 0.07, camber: 0.032 },
    { x: 0.45, z: 0.11, chord: 0.29, y: 0.085, camber: 0.026 },
    { x: 0.66, z: 0.07, chord: 0.25, y: 0.07, camber: 0.016 },
    { x: 0.84, z: 0, chord: 0.17, y: 0.045, camber: 0.006 },
    { x: 0.925, z: -0.07, chord: 0.05, y: 0.03, camber: 0 },
  ],
  wrist: 2,
  foldedTipZ: -0.28,
  stand,
  body: (_z, up) => mixRgb(HERON_PALE, HERON_GREY, ramp(-0.35, 0.3, up)),
  // Grey coverts against dark flight feathers: the two-tone wing that marks a heron in the air.
  upperwing: (u, chord) => mixRgb(HERON_GREY, HERON_DARK, Math.max(ramp(0.45, 0.75, chord), ramp(0.6, 0.9, u))),
  underwing: (u, chord) => mixRgb([0.4, 0.42, 0.46], HERON_DARK, Math.max(ramp(0.5, 0.8, chord), ramp(0.6, 0.9, u))),
  limbs: [
    {
      // Neck (drawn back into the shoulders in flight), head with its dark crest, dagger bill.
      flight: [
        neckBase,
        at(0.085, 0.22, 0.042),
        at(0.1, 0.305, 0.033),
        at(0.095, 0.34, 0.018),
        at(0.086, 0.44, 0.005),
        at(0.084, 0.455, 0),
      ],
      rest: [
        standing(neckBase),
        at(0.33, 0.13, 0.027),
        at(0.53, 0.095, 0.033),
        at(0.528, 0.13, 0.018),
        at(0.514, 0.23, 0.005),
        at(0.511, 0.245, 0),
      ],
      colour: (i, up) =>
        i < 2 ? HERON_WHITE : i === 2 ? mixRgb(HERON_WHITE, HERON_BLACK, ramp(0.1, 0.7, up)) : HERON_BILL,
      sides: [4, 3],
      simple: [0, 2, 5],
    },
    heronLeg(-1),
    heronLeg(1),
  ],
  lods: [
    { sides: 6, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], stations: [0, 1, 2, 3, 4, 5], chords: [0, 0.4, 0.8, 1] },
    { sides: 4, sections: [0, 2, 4, 6, 9], stations: [0, 2, 4, 5], chords: [0, 0.45, 1] },
  ],
};
