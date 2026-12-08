/**
 * Seabirds: a lofted body and two wings, each a top and a bottom sheet so the upperwing and the
 * underwing carry their own colours. Dimensions are life size from field-guide measurements
 * (docs/provenance/wildlife.md); the shapes are original.
 *
 * Animation weights per vertex: x = wing side (-1 left, +1 right, 0 body), y = 1 beyond the wrist,
 * z = how far a leg swings in a walk (metres, signed by side).
 * The second pose folds the wings along the flanks for a bird on the water or on a rock. A heron's
 * also stands the body up, raises the neck and puts the legs down; a shag's raises the neck.
 * A shag has a third pose as well: perched upright with its wings held half open to dry.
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
  type TubePoint,
} from './model';

export interface WingStation {
  /** Distance from the centreline, metres. */
  readonly x: number;
  /** Quarter-chord line, metres ahead of the model origin. */
  readonly z: number;
  readonly chord: number;
  /** Height in a glide: the wing's own dihedral or bow. */
  readonly y: number;
  readonly camber: number;
}

export interface BirdSpec {
  readonly sections: readonly Section[];
  readonly stations: readonly WingStation[];
  /** Index of the wrist in `stations`. */
  readonly wrist: number;
  readonly body: (z: number, up: number) => Rgb;
  /** `u` runs 0 at the shoulder to 1 at the tip; `chord` 0 at the leading edge to 1 at the trailing edge. */
  readonly upperwing: (u: number, chord: number) => Rgb;
  readonly underwing: (u: number, chord: number) => Rgb;
  /** Where the folded wing tip ends, metres ahead of the origin (negative: behind). */
  readonly foldedTipZ: number;
  /**
   * Where a point of the body goes in the second pose, for a bird that stands up to rest. The
   * folded wings follow it. Without it the body rests as it flies.
   */
  readonly stand?: (x: number, y: number, z: number) => Point;
  /** A long neck and head, and legs: each as it is held in flight and in the second pose. */
  readonly limbs?: readonly BirdLimb[];
  /** A bird that perches upright with its wings held out: its third pose. */
  readonly perch?: BirdPerch;
  /** Its own levels of detail, for a bird that spends triangles on a neck and legs. */
  readonly lods?: readonly [BirdLod, BirdLod];
}

export interface BirdLimb {
  readonly flight: readonly TubePoint[];
  readonly rest: readonly TubePoint[];
  readonly colour: (index: number, up: number) => Rgb;
  /** Legs stride when the bird walks: metres of swing at each point, signed by side. */
  readonly stride?: readonly number[];
  /** How a perched bird holds it, in the frame the perched bird is drawn in; needs `BirdSpec.perch`. */
  readonly perch?: readonly TubePoint[];
  /** Sides of the tube at the full and the simplified level, and the points the simplified one keeps. */
  readonly sides: readonly [number, number];
  readonly simple: readonly number[];
}

export interface BirdPerch {
  /**
   * Where a point of the body goes when the bird stands up. The wings are laid out half open in
   * the model's own frame and stood up with it.
   */
  readonly body: (x: number, y: number, z: number) => Point;
  /** How far the arm and the hand hang back from straight out, radians: the hand hangs steeply. */
  readonly armDroop: number;
  readonly handDroop: number;
  /** The wing's chord against its spread chord: half-open feathers overlap. */
  readonly chord: number;
  /** How far the wing comes forward of the back's plane per metre of span. */
  readonly cup: number;
}

export interface BirdLod {
  readonly sides: number;
  /** Which sections and wing stations this level keeps. */
  readonly sections: readonly number[];
  readonly stations: readonly number[];
  /** Points across the wing, 0 at the leading edge to 1 at the trailing edge. */
  readonly chords: readonly number[];
}

export function buildBird(spec: BirdSpec, level: 0 | 1): ModelData {
  const lod = (spec.lods ?? BIRD_LODS)[level];
  const b = new ModelBuilder();
  const sections = lod.sections.map((i) => spec.sections[i]!);
  const perch = spec.perch;
  b.loft(sections, lod.sides, (s, up) => spec.body(s.z, up), undefined, spec.stand, perch?.body);
  for (const limb of spec.limbs ?? []) {
    const keep = level === 0 ? limb.flight.map((_, i) => i) : limb.simple;
    b.tube(
      keep.map((i) => limb.flight[i]!),
      limb.sides[level],
      (i, up) => limb.colour(keep[i]!, up),
      (i) => [0, 0, limb.stride?.[keep[i]!] ?? 0, 0],
      keep.map((i) => limb.rest[i]!),
      limb.perch && perch ? keep.map((i) => limb.perch![i]!) : undefined,
    );
  }

  const stations = lod.stations.map((i) => spec.stations[i]!);
  const root = stations[0]!,
    tip = stations[stations.length - 1]!;
  const wristX = spec.stations[spec.wrist]!.x;
  for (const side of [-1, 1]) {
    for (const top of [true, false]) {
      const rows: number[][] = [];
      for (const st of stations) {
        const u = (st.x - root.x) / (tip.x - root.x);
        const row: number[] = [];
        for (const chord of lod.chords) {
          const z = st.z + st.chord * (0.3 - chord);
          // Thickest a third of the way back, like any wing.
          const arch = st.camber * (top ? 1 : 0.35) * Math.sin(Math.PI * Math.sqrt(chord)) ** 1.5;
          // Folded: the wing lies along the flank, leading edge low, primaries crossing over the tail.
          const fz = mix(root.z + 0.02, spec.foldedTipZ, u) + (0.3 - chord) * st.chord * 0.25;
          const flank = sectionAt(spec.sections, Math.max(fz, spec.sections[spec.sections.length - 1]!.z));
          const high = mix(-0.35, 0.92, chord) * (1 - 0.35 * u);
          const fx = flank.rx * Math.sqrt(Math.max(0.05, 1 - high * high)) + (top ? 0.006 : 0.002);
          const fy = flank.cy + (high > 0 ? flank.top : flank.bottom) * high + (top ? 0.004 : 0);
          const folded: Point = spec.stand ? spec.stand(side * fx, fy, fz) : [side * fx, fy, fz];
          let held: Point | undefined;
          if (perch) {
            // Held out to dry: the arm slopes back from the shoulder and the hand hangs from the
            // wrist, each feather's chord square to its own bone.
            const along = st.x - root.x,
              arm = Math.min(along, wristX - root.x),
              hand = along - arm;
            const droop =
              Math.abs(st.x - wristX) < 1e-6
                ? (perch.armDroop + perch.handDroop) / 2
                : hand > 0
                  ? perch.handDroop
                  : perch.armDroop;
            const edge = st.chord * perch.chord * (0.3 - chord);
            const out =
              root.x + arm * Math.cos(perch.armDroop) + hand * Math.cos(perch.handDroop) + edge * Math.sin(droop);
            const ahead =
              root.z - arm * Math.sin(perch.armDroop) - hand * Math.sin(perch.handDroop) + edge * Math.cos(droop);
            held = perch.body(side * out, root.y + arch + (top ? 0.004 : 0) - perch.cup * along, ahead);
          }
          row.push(
            b.vertex(
              side * st.x,
              st.y + arch,
              z,
              top ? spec.upperwing(u, chord) : spec.underwing(u, chord),
              [side, st.x > wristX + 1e-6 ? 1 : 0, 0, 0],
              folded,
              held,
            ),
          );
        }
        rows.push(row);
      }
      for (let i = 0; i + 1 < rows.length; i++)
        for (let k = 0; k + 1 < lod.chords.length; k++)
          b.quad(rows[i]![k]!, rows[i]![k + 1]!, rows[i + 1]![k + 1]!, rows[i + 1]![k]!, 0, top ? 1 : -1, 0);
    }
  }
  return b.build();
}

/* ------------------------------------------------------- yellow-legged gull */

const GULL_WHITE: Rgb = [0.93, 0.925, 0.9];
const GULL_SHADE: Rgb = [0.78, 0.79, 0.8];
const GULL_MANTLE: Rgb = [0.5, 0.545, 0.585];
const GULL_BLACK: Rgb = [0.09, 0.09, 0.1];
const GULL_BILL: Rgb = [0.84, 0.66, 0.2];

/** Yellow-legged gull, 0.58 m long with a 1.40 m wingspan. */
export const GULL: BirdSpec = {
  sections: [
    { z: 0.3, rx: 0, top: 0, bottom: 0, cy: 0.006 },
    { z: 0.245, rx: 0.012, top: 0.014, bottom: 0.015, cy: 0.012 },
    { z: 0.2, rx: 0.033, top: 0.036, bottom: 0.03, cy: 0.02 },
    { z: 0.145, rx: 0.037, top: 0.038, bottom: 0.04, cy: 0.012 },
    { z: 0.07, rx: 0.058, top: 0.052, bottom: 0.062, cy: 0 },
    { z: -0.02, rx: 0.066, top: 0.054, bottom: 0.068, cy: -0.002 },
    { z: -0.11, rx: 0.052, top: 0.04, bottom: 0.05, cy: 0 },
    { z: -0.17, rx: 0.04, top: 0.018, bottom: 0.02, cy: 0.006 },
    { z: -0.23, rx: 0.055, top: 0.006, bottom: 0.005, cy: 0.008 },
    { z: -0.28, rx: 0.062, top: 0.003, bottom: 0.003, cy: 0.008 },
  ],
  stations: [
    { x: 0.05, z: 0.06, chord: 0.17, y: 0.025, camber: 0.014 },
    { x: 0.19, z: 0.085, chord: 0.175, y: 0.045, camber: 0.014 },
    { x: 0.34, z: 0.1, chord: 0.155, y: 0.055, camber: 0.011 },
    { x: 0.5, z: 0.055, chord: 0.12, y: 0.045, camber: 0.007 },
    { x: 0.63, z: -0.01, chord: 0.075, y: 0.03, camber: 0.003 },
    { x: 0.7, z: -0.07, chord: 0.02, y: 0.02, camber: 0 },
  ],
  wrist: 2,
  foldedTipZ: -0.33,
  body(z, up) {
    if (z > 0.235) return mixRgb(GULL_BILL, [0.7, 0.5, 0.16], smooth(0.2, -0.6, up));
    const belly = mixRgb(GULL_SHADE, GULL_WHITE, smooth(-1, -0.2, up));
    // The grey saddle runs from the shoulders to the rump; head, neck and tail stay white.
    const saddle = smooth(0.25, 0.75, up) * smooth(0.13, 0.06, z) * smooth(-0.17, -0.1, z);
    return mixRgb(belly, GULL_MANTLE, saddle);
  },
  upperwing(u, chord) {
    const grey = mixRgb(GULL_MANTLE, [0.44, 0.48, 0.52], u);
    // Black outer primaries with a white trailing edge on the inner wing.
    const base = mixRgb(grey, GULL_WHITE, smooth(0.8, 1, chord) * smooth(0.72, 0.55, u));
    return mixRgb(base, GULL_BLACK, smooth(0.66, 0.84, u + 0.1 * chord));
  },
  underwing(u, chord) {
    const pale = mixRgb(GULL_WHITE, [0.8, 0.81, 0.82], smooth(0.3, 0.9, chord) * 0.6);
    return mixRgb(pale, [0.2, 0.2, 0.22], smooth(0.7, 0.88, u + 0.08 * chord));
  },
};

/* ------------------------------------------------------ Scopoli's shearwater */

const SHEAR_BROWN: Rgb = [0.37, 0.33, 0.29];
const SHEAR_DARK: Rgb = [0.21, 0.19, 0.175];
const SHEAR_HEAD: Rgb = [0.5, 0.465, 0.425];
const SHEAR_WHITE: Rgb = [0.92, 0.91, 0.88];
const SHEAR_BILL: Rgb = [0.8, 0.74, 0.5];

/** Scopoli's shearwater, 0.50 m long with a 1.18 m wingspan: long, narrow, stiff wings held bowed. */
export const SHEARWATER: BirdSpec = {
  sections: [
    { z: 0.25, rx: 0, top: 0, bottom: 0, cy: 0.002 },
    { z: 0.2, rx: 0.01, top: 0.011, bottom: 0.011, cy: 0.008 },
    { z: 0.165, rx: 0.029, top: 0.031, bottom: 0.027, cy: 0.014 },
    { z: 0.115, rx: 0.034, top: 0.034, bottom: 0.036, cy: 0.008 },
    { z: 0.05, rx: 0.05, top: 0.045, bottom: 0.052, cy: 0 },
    { z: -0.03, rx: 0.055, top: 0.046, bottom: 0.056, cy: -0.002 },
    { z: -0.11, rx: 0.043, top: 0.034, bottom: 0.04, cy: 0 },
    { z: -0.17, rx: 0.03, top: 0.014, bottom: 0.015, cy: 0.004 },
    { z: -0.215, rx: 0.036, top: 0.005, bottom: 0.004, cy: 0.005 },
    { z: -0.25, rx: 0.03, top: 0.003, bottom: 0.003, cy: 0.005 },
  ],
  stations: [
    { x: 0.045, z: 0.045, chord: 0.115, y: 0.02, camber: 0.009 },
    { x: 0.16, z: 0.062, chord: 0.112, y: 0.03, camber: 0.009 },
    { x: 0.28, z: 0.07, chord: 0.1, y: 0.03, camber: 0.007 },
    { x: 0.42, z: 0.04, chord: 0.082, y: 0.014, camber: 0.004 },
    { x: 0.53, z: -0.005, chord: 0.055, y: -0.006, camber: 0.002 },
    { x: 0.59, z: -0.045, chord: 0.016, y: -0.018, camber: 0 },
  ],
  wrist: 2,
  foldedTipZ: -0.27,
  body(z, up) {
    if (z > 0.19) return mixRgb(SHEAR_BILL, [0.42, 0.38, 0.3], smooth(0.21, 0.25, z));
    // Dark above, white below, with a soft boundary low on the flank and a paler grey-brown head.
    const above = mixRgb(mixRgb(SHEAR_BROWN, SHEAR_HEAD, smooth(0.06, 0.15, z)), SHEAR_DARK, smooth(-0.14, -0.22, z));
    const below = mixRgb(SHEAR_WHITE, [0.8, 0.8, 0.79], smooth(-0.4, -1, up));
    return mixRgb(below, above, smooth(-0.25, 0.2, up + 0.25 * smooth(-0.16, -0.24, z)));
  },
  upperwing(u, chord) {
    return mixRgb(SHEAR_BROWN, SHEAR_DARK, Math.max(smooth(0.45, 0.95, u), 0.6 * smooth(0.6, 1, chord)));
  },
  underwing(u, chord) {
    // White lining framed by a dark trailing edge and tip.
    const frame = Math.max(
      smooth(0.82, 0.96, u + 0.05 * chord),
      0.85 * smooth(0.85, 1, chord),
      0.3 * smooth(0.1, 0, chord),
    );
    return mixRgb(SHEAR_WHITE, [0.27, 0.25, 0.23], frame);
  },
};

export const BIRD_LODS: readonly [BirdLod, BirdLod] = [
  { sides: 8, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], stations: [0, 1, 2, 3, 4, 5], chords: [0, 0.4, 0.8, 1] },
  { sides: 4, sections: [0, 2, 4, 6, 8, 9], stations: [0, 2, 4, 5], chords: [0, 0.45, 1] },
];
