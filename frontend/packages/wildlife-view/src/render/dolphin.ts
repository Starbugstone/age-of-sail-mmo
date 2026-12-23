/**
 * Bottlenose dolphin: a lofted body with a short beak and a rising melon, a falcate dorsal fin,
 * pectoral flippers and horizontal flukes. Life size at 2.2 m (docs/wildlife.md §9.6).
 *
 * Animation weights per vertex: x = position along the body (-1 at the flukes, +1 at the beak tip),
 * y = 1 on the flukes, which pitch on top of the body wave.
 */
import { ramp } from '@aos/contracts';
import { ModelBuilder, mixRgb, sectionAt, type ModelData, type Rgb, type Section } from './model';

const HALF = 1.1;
const BACK: Rgb = [0.25, 0.29, 0.335];
const FLANK: Rgb = [0.44, 0.49, 0.535];
const BELLY: Rgb = [0.8, 0.785, 0.765];
const FIN: Rgb = [0.21, 0.245, 0.285];

const SECTIONS: readonly Section[] = [
  { z: 1.1, rx: 0, top: 0, bottom: 0, cy: -0.035 },
  { z: 1.03, rx: 0.028, top: 0.02, bottom: 0.026, cy: -0.032 },
  { z: 0.93, rx: 0.052, top: 0.036, bottom: 0.046, cy: -0.024 },
  { z: 0.87, rx: 0.092, top: 0.108, bottom: 0.08, cy: -0.004 },
  { z: 0.74, rx: 0.14, top: 0.152, bottom: 0.126, cy: 0 },
  { z: 0.52, rx: 0.183, top: 0.188, bottom: 0.172, cy: 0 },
  { z: 0.27, rx: 0.205, top: 0.21, bottom: 0.198, cy: 0 },
  { z: 0.02, rx: 0.2, top: 0.206, bottom: 0.194, cy: 0 },
  { z: -0.24, rx: 0.17, top: 0.186, bottom: 0.17, cy: 0.002 },
  { z: -0.5, rx: 0.12, top: 0.15, bottom: 0.134, cy: 0.004 },
  { z: -0.72, rx: 0.07, top: 0.11, bottom: 0.098, cy: 0.006 },
  { z: -0.9, rx: 0.036, top: 0.068, bottom: 0.06, cy: 0.006 },
  { z: -1.01, rx: 0.022, top: 0.032, bottom: 0.028, cy: 0.004 },
  { z: -1.07, rx: 0, top: 0, bottom: 0, cy: 0.004 },
];

function skin(s: Section, up: number): Rgb {
  // Counter-shading: a dark cape over the back, grey flanks and a pale belly that reaches the lower jaw.
  const cape = ramp(-0.05, 0.6, up + 0.25 * ramp(0.9, 0.3, s.z) - 0.2);
  const upper = mixRgb(FLANK, BACK, cape);
  const pale = ramp(-0.25, -0.75, up + 0.3 * ramp(-0.3, -1, s.z));
  return mixRgb(upper, BELLY, pale);
}

/** A thin fin: `outline` in the fin's own plane, extruded by `thickness` at the base to a knife edge. */
function sheet(
  b: ModelBuilder,
  points: readonly (readonly [number, number, number])[],
  rings: readonly (readonly number[])[],
  nx: number,
  ny: number,
  nz: number,
  thickness: readonly number[],
  colour: Rgb,
  flukes: number,
): void {
  for (const face of [1, -1]) {
    const ids = points.map((p, i) =>
      b.vertex(
        p[0] + face * nx * thickness[i]!,
        p[1] + face * ny * thickness[i]!,
        p[2] + face * nz * thickness[i]!,
        colour,
        [p[2] / HALF, flukes, 0, 0],
      ),
    );
    for (const ring of rings) b.tri(ids[ring[0]!]!, ids[ring[1]!]!, ids[ring[2]!]!, face * nx, face * ny, face * nz);
  }
}

export interface DolphinLod {
  readonly sides: number;
  readonly sections: readonly number[];
}

export const DOLPHIN_LODS: readonly [DolphinLod, DolphinLod] = [
  { sides: 12, sections: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] },
  { sides: 6, sections: [0, 2, 3, 5, 7, 9, 11, 13] },
];

export const DOLPHIN_LENGTH_M = 2 * HALF;
/** The flukes hinge here, metres ahead of the origin. */
export const DOLPHIN_FLUKE_Z = -0.98;

function stripedSkin(s: Section, up: number): Rgb {
  const stripe = 1 - ramp(0.03, 0.32, Math.abs(up + 0.25 * ramp(0.7, -0.7, s.z)));
  return mixRgb(skin(s, up), [0.08, 0.14, 0.21], stripe);
}

export function buildDolphin(lod: DolphinLod, striped = false): ModelData {
  const b = new ModelBuilder();
  b.loft(
    lod.sections.map((i) => SECTIONS[i]!),
    lod.sides,
    striped ? stripedSkin : skin,
    (s) => [s.z / HALF, 0, 0, 0],
  );
  const back = (z: number): number => {
    const s = sectionAt(SECTIONS, z);
    return s.cy + s.top;
  };
  // Dorsal fin, falcate: raked leading edge, hooked tip, concave trailing edge.
  sheet(
    b,
    [
      [0, back(0.08) - 0.03, 0.08],
      [0, back(-0.08) + 0.13, -0.09],
      [0, back(-0.2) + 0.235, -0.3],
      [0, back(-0.2) + 0.1, -0.215],
      [0, back(-0.26) - 0.03, -0.25],
    ],
    [
      [0, 1, 4],
      [1, 3, 4],
      [1, 2, 3],
    ],
    1,
    0,
    0,
    [0.016, 0.01, 0, 0.004, 0.012],
    FIN,
    0,
  );
  for (const side of [-1, 1]) {
    // Pectoral flipper: swept back and down from low on the flank.
    sheet(
      b,
      [
        [side * 0.15, -0.11, 0.56],
        [side * 0.3, -0.19, 0.46],
        [side * 0.41, -0.25, 0.25],
        [side * 0.27, -0.19, 0.3],
        [side * 0.16, -0.12, 0.42],
      ],
      [
        [0, 1, 4],
        [1, 3, 4],
        [1, 2, 3],
      ],
      side * 0.45,
      0.89,
      0,
      [0.012, 0.007, 0, 0.004, 0.01],
      FIN,
      0,
    );
    // One fluke lobe; the notch is on the centreline.
    sheet(
      b,
      [
        [0, 0.005, -0.94],
        [side * 0.16, 0.005, -1.02],
        [side * 0.285, 0.005, -1.12],
        [side * 0.13, 0.005, -1.1],
        [0, 0.005, -1.06],
      ],
      [
        [0, 1, 4],
        [1, 3, 4],
        [1, 2, 3],
      ],
      0,
      1,
      0,
      [0.014, 0.008, 0, 0.003, 0.008],
      FIN,
      1,
    );
  }
  return b.build();
}
