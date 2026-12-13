import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TAU } from '@aos/contracts';
import { Paint, type Point } from './distressBoat';
import { portrait } from './portrait';

export const stations = [
  { x: -0.24, z: 0.85, yaw: 2.71, shirt: 0x518598, skin: 0xc48157, cap: 0xd7aa64, sash: 0xaf4335, trousers: 0x343d49 },
  { x: 0.23, z: -1.23, yaw: -0.67, shirt: 0xeec889, skin: 0x965235, cap: 0x2b5266, sash: 0x274358, trousers: 0x71463a },
  { x: 0.02, z: 0.07, yaw: 0.93, shirt: 0xfbe8c7, skin: 0xd59366, cap: 0xad3025, sash: 0xae3f29, trousers: 0x394f64 },
];
export const armPivot: Point = [0.187, 1.498, 0];
export const rungPitch = 0.34;
export const gripOffset = 0.3;
export const reach = 0.34;
export type Pose = 'waiting' | 'standing' | -1 | 1;
type Ring = [centre: Vector3, width: number, depth: number, light?: number];
const leather = 0x523429,
  sole = 0x302525,
  linen = 0xffedc8;
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);

// The same section order in every pose lets the elbows and knees flex without
// detaching the cuffs or changing vertex count during a step.
function sweep(b: Paint, col: number, rings: Ring[], n = 9, crease = 0, upright = false) {
  const first = b.xyz.length / 3;
  for (let k = 0; k < rings.length; k++) {
    const [centre, w, d, value = 1] = rings[k]!;
    const start = rings[Math.max(0, k - 1)]![0],
      end = rings[Math.min(rings.length - 1, k + 1)]![0];
    const axis = upright ? Vector3.UpReadOnly : end.subtract(start).normalize();
    const forward = Vector3.Cross(Vector3.Right(), axis).normalize();
    const across = Vector3.Cross(axis, forward).normalize();
    for (let j = 0; j < n; j++) {
      const angle = (TAU * j) / n;
      const wrinkle = crease * Math.sin(angle * 4 + k * 0.85);
      const x = Math.cos(angle) * w * (1 + wrinkle),
        z = Math.sin(angle) * d * (1 + wrinkle);
      b.vertex(
        [
          centre.x + across.x * x + forward.x * z,
          centre.y + across.y * x + forward.y * z,
          centre.z + across.z * x + forward.z * z,
        ],
        col,
        value * (1 + 1.6 * wrinkle),
      );
    }
  }
  b.join(first, rings.length, n);
}

function shoe(b: Paint, foot: Vector3, s: number) {
  const layers = [
    [0, 0.054, 0.127, 0.056, sole],
    [0.018, 0.056, 0.129, 0.056, sole],
    [0.023, 0.056, 0.128, 0.056, leather],
    [0.055, 0.054, 0.124, 0.057, leather],
    [0.073, 0.052, 0.109, 0.043, leather],
    [0.098, 0.048, 0.077, 0.016, leather],
    [0.134, 0.046, 0.057, 0, leather],
    [0.146, 0.05, 0.058, 0, leather],
  ] as const;
  const start = b.xyz.length / 3;
  for (const [h, w, d, dz, color] of layers)
    for (let j = 0; j < 12; j++) {
      const a = (TAU * j) / 12,
        longitudinal = Math.sin(a);
      const z = dz + d * longitudinal,
        x = w * Math.cos(a) * (1 + 0.12 * longitudinal);
      b.vertex([foot.x + x + 0.1 * s * z, foot.y + h, foot.z + z], color, 0.76 + 2 * h);
    }
  b.join(start, layers.length, 12);
}

function leg(b: Paint, i: number, pose: Pose, s: number, hip: number, sitting: boolean) {
  const { trousers } = stations[i]!;
  const climbing = typeof pose === 'number',
    raised = pose === s;
  const foot = vec(0.128 * s, 0.14 + (raised ? rungPitch : 0), climbing ? reach - 0.134 : sitting ? 0.346 : 0.061 * s);
  const ankle = foot.add(vec(0, 0.098, 0));
  const knee = climbing
    ? vec(s * (raised ? 0.233 : 0.152), raised ? 0.89 : 0.63, raised ? 0.26 : 0.222)
    : sitting
      ? vec(0.178 * s, 0.672, 0.395)
      : vec(0.109 * s, 0.625, 0.056 + 0.034 * s);
  const thigh = vec(0.09 * s, hip, 0.008);
  const calf = (t: number) => Vector3.Lerp(ankle, knee, t);
  const above = (t: number) => Vector3.Lerp(knee, thigh, t);
  shoe(b, foot, s);
  sweep(b, i === 0 ? 0xc1aa87 : i === 1 ? 0x383b42 : 0x9f8464, [
    [calf(0), 0.038, 0.041, 0.72],
    [calf(0.19), 0.039, 0.042, 0.86],
    [calf(0.44), 0.049, 0.057],
    [calf(0.68), 0.061, 0.066],
    [calf(0.87), 0.057, 0.058, 0.8],
    [calf(0.948), 0.049, 0.053, 0.62],
  ]);
  sweep(
    b,
    trousers,
    [
      [calf(0.79), 0.065, 0.066, 0.79],
      [calf(0.84), 0.07, 0.07, 1.08],
      [calf(0.87), 0.069, 0.069, 0.72],
      [calf(0.91), 0.082, 0.081],
      [calf(0.97), 0.079, 0.077, 0.86],
      [knee, 0.077, 0.082],
      [above(0.13), 0.082, 0.083, 0.92],
      [above(0.21), 0.09, 0.088],
      [above(0.4), 0.088, 0.095, 0.91],
      [above(0.7), 0.095, 0.107],
      [above(0.94), 0.099, 0.11, 0.93],
      [above(1.13), 0.088, 0.095, 0.81],
    ],
    10,
    0.046,
  );
}

/** Hinge a fixed-length upper arm and forearm outwards, clear of the ladder.
 * The hands follow the rope even when the shoulders are above a grip. */
function bentElbow(shoulder: Vector3, wrist: Vector3, side: number) {
  const delta = wrist.subtract(shoulder);
  const reach = delta.length();
  const axis = delta.scale(1 / reach);
  const upper = 0.305,
    lower = 0.265;
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const pole = vec(side * 0.76, -1.7, -0.5);
  const bend = pole.subtract(axis.scale(Vector3.Dot(axis, pole))).normalize();
  return shoulder.add(axis.scale(along)).add(bend.scale(Math.sqrt(Math.max(0, upper * upper - along * along))));
}

// Rolled sleeves surround the elbow. Below them the forearm narrows towards a
// separate wrist, knuckles and the four fingers curling around a line.
function arm(b: Paint, i: number, s: number, pose: Pose, shoulder: Vector3, sitting: boolean) {
  const { skin, shirt } = stations[i]!;
  const climbing = typeof pose === 'number',
    raised = pose === s;
  const waving = pose === 'waiting' && i === 2 && s > 0;
  const wrist = climbing
    ? vec(s * gripOffset, 0.14 + (raised ? 4 : 5) * rungPitch - 0.047, reach - 0.083)
    : sitting
      ? vec(0.162 * s, shoulder.y - 0.424, 0.337)
      : vec((waving ? 0.281 : 0.22) * s, shoulder.y - 0.548, waving ? 0.058 : 0.112);
  const elbow = climbing
    ? bentElbow(shoulder, wrist, s)
    : sitting
      ? vec(0.269 * s, shoulder.y - 0.303, 0.123)
      : vec(0.249 * s, shoulder.y - 0.291, 0.021);
  const fore = (f: number) => Vector3.Lerp(wrist, elbow, f);
  const upper = (f: number) => Vector3.Lerp(elbow, shoulder, f);
  sweep(b, skin, [
    [fore(-0.07), 0.026, 0.028, 0.75],
    [fore(0.05), 0.031, 0.028, 0.93],
    [fore(0.36), 0.038, 0.036],
    [fore(0.69), 0.047, 0.048],
    [fore(0.9), 0.041, 0.046, 0.8],
    [elbow, 0.041, 0.046, 0.71],
    [upper(0.17), 0.042, 0.044, 0.72],
  ]);
  sweep(
    b,
    shirt,
    [
      [fore(0.86), 0.059, 0.063, 0.76],
      [fore(0.92), 0.071, 0.076, 0.99],
      [fore(0.98), 0.067, 0.07, 0.87],
      [upper(0.03), 0.073, 0.076, 1.08],
      [upper(0.07), 0.074, 0.074, 0.79],
      [upper(0.1), 0.065, 0.071, 0.86],
      [upper(0.16), 0.079, 0.086, 1.04],
      [upper(0.28), 0.075, 0.079, 0.97],
      [upper(0.54), 0.069, 0.073, 0.98],
      [upper(0.79), 0.077, 0.079],
      [upper(0.956), 0.072, 0.077],
      [upper(1.063), 0.055, 0.061],
      [upper(1.114), 0.024, 0.031],
    ],
    10,
    0.052,
  );
  const direction = climbing
    ? vec(0, 0.52, 0.85)
    : sitting
      ? vec(-0.25 * s, -0.29, 0.91)
      : vec(-s * 0.126, -0.977, 0.15);
  const spread = Vector3.Cross(direction, Vector3.Right()).normalize();
  const hand = (d: number, z = 0, x = 0) =>
    wrist
      .add(direction.scale(d))
      .add(spread.scale(z))
      .add(vec(s * x, 0, 0));
  sweep(
    b,
    skin,
    [
      [hand(-0.016), 0.021, 0.024, 0.84],
      [hand(0.018), 0.027, 0.033],
      [hand(0.061), 0.021, 0.044],
      [hand(0.092), 0.017, 0.041],
      [hand(0.1), 0.012, 0.025, 0.92],
    ],
    8,
  );
  for (let f = 0; f < 4; f++) {
    const z = (f - 1.5) * 0.019;
    const length = [0.147, 0.162, 0.169, 0.158][f]!;
    const curl = climbing ? -0.041 : waving ? 0.005 : -0.018;
    sweep(
      b,
      skin,
      [
        [hand(0.081, z), 0.012, 0.011],
        [hand(0.111, z * 1.03, -0.002), 0.011, 0.0105],
        [hand(length - 0.012, z * (waving ? 1.39 : 1), curl * 0.6), 0.009, 0.009],
        [hand(length, z * (waving ? 1.56 : 1), curl), 0.006, 0.007, 0.84],
      ],
      5,
    );
  }
  sweep(
    b,
    skin,
    [
      [hand(0.018, 0.014), 0.018, 0.016],
      [hand(0.043, 0.037, -0.009), 0.016, 0.016],
      [hand(0.072, 0.052, -0.021), 0.013, 0.013],
      [hand(0.093, 0.05, -0.03), 0.01, 0.01, 0.88],
    ],
    6,
  );
}

function tunic(b: Paint, i: number, hip: number, shoulder: Vector3) {
  const { skin, shirt, sash, trousers } = stations[i]!;
  const build = [0.95, 1.065, 1][i]!;
  const centre = (h: number, z = 0) => vec(0, hip + h, (shoulder.z * h) / 0.504 + z);
  sweep(
    b,
    trousers,
    [
      [centre(-0.111, -0.037), 0.09, 0.042, 0.74],
      [centre(-0.075, -0.023), 0.154, 0.093, 0.88],
      [centre(-0.028, -0.012), 0.181, 0.119, 0.97],
      [centre(0.018), 0.191, 0.129],
      [centre(0.093), 0.166, 0.108],
    ],
    14,
    0,
    true,
  );
  sweep(
    b,
    shirt,
    [
      [centre(0.063), 0.154 * build, 0.103, 0.77],
      [centre(0.113), 0.161 * build, 0.114, 0.74],
      [centre(0.15), 0.19 * build, 0.122, 0.86],
      [centre(0.172), 0.191 * build, 0.136],
      [centre(0.19), 0.177 * build, 0.124, 0.84],
      [centre(0.219), 0.182 * build, 0.129],
      [centre(0.257), 0.168 * build, 0.119, 0.9],
      [centre(0.317), 0.179 * build, 0.124],
      [centre(0.39), 0.204 * build, 0.137],
      [centre(0.447), 0.207 * build, 0.124],
      [centre(0.487), 0.219, 0.109],
      [centre(0.519), 0.187, 0.093],
      [centre(0.539), 0.14, 0.083],
      [centre(0.555), 0.078, 0.077, 0.8],
    ],
    18,
    0.043,
  );
  sweep(
    b,
    sash,
    [
      [centre(0.039), 0.191 * build, 0.137, 0.74],
      [centre(0.047), 0.198 * build, 0.141],
      [centre(0.077), 0.195 * build, 0.14, 0.93],
      [centre(0.087), 0.19 * build, 0.135, 0.78],
      [centre(0.099), 0.193 * build, 0.137, 1.04],
      [centre(0.134), 0.188 * build, 0.134, 0.93],
      [centre(0.147), 0.183 * build, 0.125, 0.86],
    ],
    16,
    0.014,
  );
  const knot = i === 1 ? -1 : 1;
  sweep(
    b,
    sash,
    [
      [vec(0.129 * knot, hip - 0.124, 0.148), 0.023, 0.014, 0.78],
      [vec(0.148 * knot, hip - 0.036, 0.123), 0.028, 0.018],
      [vec(0.142 * knot, hip + 0.052, 0.112), 0.019, 0.025, 0.84],
      [vec(0.137 * knot, hip + 0.091, 0.105), 0.042, 0.039],
      [vec(0.132 * knot, hip + 0.132, 0.099), 0.029, 0.026, 0.87],
    ],
    7,
    0.07,
  );
  sweep(
    b,
    skin,
    [
      [centre(0.518), 0.077, 0.071, 0.65],
      [centre(0.56), 0.059, 0.058, 0.81],
      [centre(0.61, 0.008), 0.055, 0.058, 0.76],
      [centre(0.654, 0.018), 0.051, 0.052, 0.72],
      [centre(0.68, 0.019), 0.043, 0.04, 0.7],
    ],
    11,
  );
  const cloth = i === 2 ? 0x315062 : linen;
  sweep(
    b,
    cloth,
    [
      [centre(0.465, 0.095), 0.037, 0.033, 0.78],
      [centre(0.494, 0.076), 0.063, 0.055, 0.89],
      [centre(0.518, 0.052), 0.075, 0.073, 0.98],
      [centre(0.533, 0.019), 0.108, 0.099, 0.89],
      [centre(0.55), 0.116, 0.107, 1.03],
      [centre(0.563), 0.111, 0.098, 0.9],
      [centre(0.571), 0.101, 0.093, 1.04],
      [centre(0.579), 0.062, 0.068, 0.92],
    ],
    14,
    0.015,
    true,
  );
  for (const sign of [-1, 1]) {
    sweep(
      b,
      cloth,
      [
        [centre(0.365 + sign * 0.026, 0.141).add(vec(sign * 0.039, 0, 0)), 0.019, 0.008, 0.87],
        [centre(0.424, 0.143).add(vec(sign * 0.023, 0, 0)), 0.019, 0.012],
        [centre(0.482, 0.131).add(vec(sign * 0.008, 0, 0)), 0.014, 0.016, 0.9],
        [centre(0.499, 0.139), 0.029, 0.028],
        [centre(0.517, 0.129), 0.021, 0.02],
      ],
      7,
      0.09,
    );
  }
}

const heads: ReturnType<typeof makeHead>[] = [];

function makeHead(i: number) {
  const { cap, skin } = stations[i]!;
  const head = new Paint();
  const face = portrait({
    skin: '#' + skin.toString(16),
    hair: ['#564233', '#2f2023', '#673b2a'][i]!,
    variant: 4 + i,
    beard: i !== 2,
    covered: true,
    detail: 'sea',
  });
  for (const n of face.positions!) head.xyz.push(n);
  for (const n of face.indices!) head.triangles.push(n);
  for (const n of face.colors!) head.rgba.push(n);
  if (i === 0) {
    // Wide, slightly swept straw brim with a faded ribbon.
    const start = head.xyz.length / 3;
    head.turn(
      0,
      -0.008,
      [
        [0.147, 0.097, 0.119, leather],
        [0.151, 0.189, 0.204, cap],
        [0.16, 0.19, 0.207, cap],
        [0.173, 0.103, 0.119, cap],
        [0.18, 0.101, 0.117, leather],
        [0.204, 0.099, 0.115, leather],
        [0.206, 0.099, 0.115, cap],
        [0.245, 0.09, 0.104, cap],
        [0.258, 0.079, 0.095, cap],
        [0.261, 0.059, 0.067, cap],
      ],
      20,
    );
    for (let k = start + 20; k < start + 60; k++) {
      const a = (TAU * k) / 20;
      head.xyz[3 * k + 1]! += 0.014 * Math.cos(a * 2) - 0.009 * Math.sin(a);
    }
  } else {
    const wool = i === 1;
    const top = wool ? 0.264 : 0.241;
    sweep(
      head,
      cap,
      [
        [vec(0, 0.141, -0.004), 0.086, 0.11, 0.73],
        [vec(0, 0.146, -0.004), 0.093, 0.118, 0.98],
        [vec(0, 0.16, -0.004), 0.096, 0.121, 1.08],
        [vec(0, 0.172, -0.004), 0.092, 0.119, 0.82],
        [vec(0, 0.179, -0.004), 0.095, 0.12, 1.03],
        [vec(0, 0.19, -0.008), 0.091, 0.119, 0.79],
        [vec(-0.004, 0.209, -0.016), 0.093, 0.121],
        [vec(-0.013, top - 0.009, -0.026), 0.078, 0.084],
        [vec(-0.022, top + 0.011, -0.038), 0.039, 0.061, 1.06],
        [vec(-0.027, top + 0.018, -0.044), 0.015, 0.022, 0.97],
      ],
      16,
      0.029,
      true,
    );
    if (!wool) {
      for (const sign of [-1, 1])
        sweep(
          head,
          cap,
          [
            [vec(0.03 * sign, 0.051 + 0.033 * sign, -0.182), 0.021, 0.009, 0.82],
            [vec(0.029 * sign, 0.118, -0.154), 0.022, 0.013],
            [vec(0, 0.151, -0.128), 0.022, 0.016, 0.78],
            [vec(0, 0.172, -0.119), 0.035, 0.028],
            [vec(0, 0.193, -0.111), 0.023, 0.018, 0.92],
          ],
          7,
          0.065,
        );
    }
  }
  return {
    xyz: new Float32Array(head.xyz),
    triangles: new Uint16Array(head.triangles),
    rgba: new Float32Array(head.rgba),
  };
}

function appendHead(b: Paint, i: number, pose: Pose, shoulder: Vector3) {
  const head = (heads[i] ??= makeHead(i));
  const index = b.xyz.length / 3;
  const tilt = typeof pose === 'number' ? -0.25 : pose === 'waiting' ? (i === 2 ? -0.23 : -0.09) : 0.055;
  const turn = typeof pose === 'number' ? 0.075 * pose : [-0.25, 0.29, -0.06][i]!;
  const sin = Math.sin(tilt),
    cos = Math.cos(tilt),
    s = Math.sin(turn),
    c = Math.cos(turn);
  for (let n = 0; n < head.xyz.length; n += 3) {
    const x = head.xyz[n]!,
      y = head.xyz[n + 1]! - 0.038,
      z = head.xyz[n + 2]!;
    const forward = sin * y + cos * z;
    b.xyz.push(c * x + s * forward, shoulder.y + 0.142 + cos * y - sin * z, shoulder.z + 0.024 + c * forward - s * x);
  }
  for (const n of head.triangles) b.triangles.push(index + n);
  for (const n of head.rgba) b.rgba.push(n);
}

/** Keep the signal arm a separate pivot during the wave, then fold it into
 * the passenger batch on deck. Every basis pose has the same topology. */
export function paintSurvivor(i: number, pose: Pose, wavingArm?: Paint) {
  const b = new Paint();
  const sitting = pose === 'waiting' && i !== 2;
  const hip = sitting ? 0.722 : 1.006;
  const shoulder = vec(0, hip + 0.504, sitting ? 0.077 : typeof pose === 'number' ? 0.048 : 0);
  for (const s of [-1, 1]) {
    leg(b, i, pose, s, hip, sitting);
    const sleeve = i === 2 && s === 1 && wavingArm ? wavingArm : b;
    arm(sleeve, i, s, pose, shoulder.add(vec(armPivot[0] * s, -0.012, 0)), sitting);
    if (sleeve !== b) for (let j = 0; j < sleeve.xyz.length; j++) sleeve.xyz[j]! -= armPivot[j % 3]!;
  }
  const limbCoords = b.xyz.length,
    limbIndices = b.triangles.length;
  tunic(b, i, hip, shoulder);
  appendHead(b, i, pose, shoulder);
  return Object.assign(b, { limbCoords, limbIndices });
}
