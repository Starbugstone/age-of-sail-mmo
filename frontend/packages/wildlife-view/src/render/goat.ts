/**
 * A belled goat of the island headlands: a barrel body, four legs, a neck and head with swept-back
 * horns, a beard and a short raised tail. About 1.2 m from muzzle to rump and 0.7 m at the
 * shoulder, an ordinary Mediterranean landrace size; the shape is original.
 *
 * The origin is the middle of the barrel; the hooves are `GOAT_STANDS_M` below it.
 * Animation weights per vertex: x = how far the point swings in a walk (metres; diagonal legs share
 * a sign, the body is 0), y = 1 on the head, which nods while the animal grazes, z and w = on a leg,
 * how far its hip is ahead and to the right of the origin, so the shader can hang the leg plumb and
 * set its hoof on sloping ground.
 * The second pose lowers the neck and head to the ground.
 */
import { ramp } from '@aos/contracts';
import { ModelBuilder, mixRgb, type ModelData, type Rgb, type Section, type TubePoint } from './model';

const COAT: Rgb = [0.37, 0.3, 0.23];
const DARK: Rgb = [0.15, 0.125, 0.105];
const PALE: Rgb = [0.67, 0.61, 0.51];
const HORN: Rgb = [0.31, 0.28, 0.23];
const BELL: Rgb = [0.5, 0.4, 0.2];

export const GOAT_STANDS_M = 0.55;
export const GOAT_LENGTH_M = 1.17;
/** A hoof swings this far each way at a walk. */
export const GOAT_STRIDE_M = 0.1;
/** The hips' height above the origin (they are below it), and the leg's length from there to the hoof. */
export const GOAT_HIP_Y = -0.1;
export const GOAT_LEG_M = GOAT_STANDS_M + GOAT_HIP_Y;

const BARREL: readonly Section[] = [
  { z: 0.42, rx: 0, top: 0, bottom: 0, cy: 0.02 },
  { z: 0.38, rx: 0.09, top: 0.11, bottom: 0.13, cy: 0 },
  { z: 0.28, rx: 0.14, top: 0.15, bottom: 0.18, cy: -0.005 },
  { z: 0.1, rx: 0.16, top: 0.15, bottom: 0.2, cy: -0.01 },
  { z: -0.1, rx: 0.165, top: 0.15, bottom: 0.2, cy: -0.01 },
  { z: -0.28, rx: 0.15, top: 0.155, bottom: 0.17, cy: 0 },
  { z: -0.4, rx: 0.1, top: 0.13, bottom: 0.12, cy: 0.01 },
  { z: -0.46, rx: 0, top: 0, bottom: 0, cy: 0.03 },
];

const at = (y: number, z: number, r: number, x = 0): TubePoint => ({ x, y, z, r });

/** Neck and head with the head up, and with the muzzle at the grass. */
const NECK_UP = [
  at(0.02, 0.32, 0.1),
  at(0.2, 0.44, 0.07),
  at(0.31, 0.5, 0.062),
  at(0.3, 0.58, 0.05),
  at(0.26, 0.67, 0.032),
  at(0.25, 0.7, 0),
];
const NECK_DOWN = [
  at(0.02, 0.32, 0.1),
  at(-0.1, 0.5, 0.07),
  at(-0.3, 0.57, 0.062),
  at(-0.38, 0.6, 0.05),
  at(-0.47, 0.63, 0.032),
  at(-0.5, 0.635, 0),
];
const NECK_WEIGHT = [0, 0.4, 1, 1, 1, 1];

/** Where a point given in the head's own frame (right, up, forward of the poll) lies in each pose. */
function head(pose: readonly TubePoint[]) {
  const poll = pose[2]!,
    muzzle = pose[4]!;
  const length = Math.hypot(muzzle.y - poll.y, muzzle.z - poll.z);
  const fy = (muzzle.y - poll.y) / length,
    fz = (muzzle.z - poll.z) / length;
  return (right: number, up: number, forward: number, r: number): TubePoint => ({
    x: right,
    y: poll.y + forward * fy + up * fz,
    z: poll.z + forward * fz - up * fy,
    r,
  });
}
const UP = head(NECK_UP),
  DOWN = head(NECK_DOWN);

export interface GoatLod {
  readonly sides: number;
  readonly sections: readonly number[];
  readonly neck: readonly number[];
  readonly neckSides: number;
  readonly legSides: number;
  /** Knees, ears, beard, bell and tail are left out of the simplified level. */
  readonly detail: boolean;
}

export const GOAT_LODS: readonly [GoatLod, GoatLod] = [
  { sides: 8, sections: [0, 1, 2, 3, 4, 5, 6, 7], neck: [0, 1, 2, 3, 4, 5], neckSides: 6, legSides: 5, detail: true },
  { sides: 5, sections: [0, 2, 4, 5, 7], neck: [0, 2, 4, 5], neckSides: 4, legSides: 3, detail: false },
];

export function buildGoat(lod: GoatLod): ModelData {
  const b = new ModelBuilder();
  b.loft(
    lod.sections.map((i) => BARREL[i]!),
    lod.sides,
    // Dun flanks, a pale belly and a dark stripe along the spine.
    (_s, up) => mixRgb(mixRgb(PALE, COAT, ramp(-0.9, -0.3, up)), DARK, ramp(0.8, 0.97, up)),
  );
  b.tube(
    lod.neck.map((i) => NECK_UP[i]!),
    lod.neckSides,
    // A dark face stripe down to a pale muzzle.
    (i, up) => (lod.neck[i]! >= 4 ? PALE : mixRgb(COAT, DARK, lod.neck[i]! >= 2 ? ramp(0.2, 0.8, up) : 0)),
    (i) => [0, NECK_WEIGHT[lod.neck[i]!]!, 0, 0],
    lod.neck.map((i) => NECK_DOWN[i]!),
  );
  const onHead = (points: readonly (readonly [number, number, number, number])[], sides: number, colour: Rgb): void =>
    b.tube(
      points.map((p) => UP(p[0], p[1], p[2], p[3])),
      sides,
      () => colour,
      () => [0, 1, 0, 0],
      points.map((p) => DOWN(p[0], p[1], p[2], p[3])),
    );
  for (const side of [-1, 1]) {
    // Horns: scimitars swept back over the neck.
    const horn: (readonly [number, number, number, number])[] = [
      [side * 0.035, 0.05, 0, 0.02],
      [side * 0.06, 0.18, -0.06, 0.013],
      [side * 0.09, 0.25, -0.17, 0],
    ];
    onHead(lod.detail ? horn : [horn[0]!, horn[2]!], lod.detail ? 4 : 3, HORN);
    if (lod.detail)
      onHead(
        [
          [side * 0.05, 0.02, -0.03, 0.02],
          [side * 0.14, -0.01, -0.05, 0],
        ],
        3,
        COAT,
      );
    // Legs: the fore pair under the shoulders, the hind pair under the hips, with a knee or a hock.
    for (const fore of [true, false]) {
      const z = fore ? 0.27 : -0.3,
        x = side * 0.085;
      // Diagonal legs move together.
      const pair = side > 0 === fore ? -1 : 1;
      const path = [
        at(GOAT_HIP_Y, z, fore ? 0.05 : 0.06, x),
        at(-0.33, z + (fore ? 0.012 : -0.035), 0.028, x),
        at(-GOAT_STANDS_M, z, 0.024, x),
      ];
      const weight = [0, 0.5, 1];
      const keep = lod.detail ? [0, 1, 2] : [0, 2];
      b.tube(
        keep.map((i) => path[i]!),
        lod.legSides,
        (i) => mixRgb(COAT, DARK, keep[i]! / 2),
        (i) => [pair * GOAT_STRIDE_M * weight[keep[i]!]!, 0, z, x],
      );
    }
  }
  if (lod.detail) {
    onHead(
      [
        [0, -0.06, 0.1, 0.015],
        [0, -0.14, 0.08, 0],
      ],
      3,
      DARK,
    );
    // The bell hangs from the throat and swings down with it.
    const bell = (y: number, z: number): TubePoint[] => [
      at(y + 0.035, z, 0),
      at(y + 0.01, z, 0.025),
      at(y - 0.03, z, 0.032),
    ];
    b.tube(
      bell(0.07, 0.46),
      4,
      () => BELL,
      () => [0, 0.4, 0, 0],
      bell(-0.16, 0.43),
    );
    b.tube([at(0.1, -0.44, 0.025), at(0.17, -0.5, 0)], 4, () => DARK);
  }
  return b.build();
}
