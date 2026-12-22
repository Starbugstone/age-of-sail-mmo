import wardrobe from './wardrobe.json';

/** Three texels a joint: the rows of a 3x4 matrix from the modelled stance to ship space. */
export const JOINTS: readonly string[] = wardrobe.joints;
export const JOINT_FLOATS = 12;
export type JointName = keyof typeof wardrobe.pivots | 'post' | 'wheel' | 'tiller';
export const joint = (name: JointName) => JOINTS.indexOf(name);

/** Where a hand should be, in ship metres. */
export interface Hand {
  /** Middle of the closed fist when holding, the wrist when free. */
  x: number;
  y: number;
  z: number;
  /** Direction of the bar, rope or tool through the fist. */
  ux: number;
  uy: number;
  uz: number;
  /** The way the palm faces. */
  px: number;
  py: number;
  pz: number;
  /** The way the elbow points. */
  ex: number;
  ey: number;
  ez: number;
  /** 0 hangs free from the wrist, 1 holds the point. */
  hold: number;
  curl: number;
}

/** One sole on the planks. A positive pitch rolls onto the ball of the foot, a negative one onto the heel. */
export interface Sole {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  slopeX: number;
  slopeZ: number;
}

export interface Turn {
  yaw: number;
  pitch: number;
  roll: number;
}

/** Everything the solver needs for one man. Angles are radians: yaw to his right, pitch forward, roll right. */
export interface Stance {
  /** The plank between his feet and his bearing, in ship space. */
  root: { x: number; y: number; z: number; yaw: number };
  /** Displacement and turn of the pelvis from standing. */
  hips: Turn & { x: number; y: number; z: number };
  /** The spine's bend above the pelvis. */
  back: Turn;
  /** The head's bearing from the root, so a gaze holds steady while the body works. */
  head: Turn;
  left: Hand;
  right: Hand;
  feet: { port: Sole; starboard: Sole };
  /** Sway of loose tails, sash ends and queue. */
  loose: { x: number; z: number };
  /** Size of each tool in the hand, 0 when put away. */
  tools: { coil: number; mallet: number; iron: number; cutlass: number; glass: number };
}

const hand = (): Hand => ({
  x: 0,
  y: 0,
  z: 0,
  ux: 0,
  uy: 1,
  uz: 0,
  px: 0,
  py: -1,
  pz: 0,
  ex: 0,
  ey: -1,
  ez: 0,
  hold: 0,
  curl: 0,
});
const sole = (): Sole => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, slopeX: 0, slopeZ: 0 });
export const createStance = (): Stance => ({
  root: { x: 0, y: 0, z: 0, yaw: 0 },
  hips: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
  back: { yaw: 0, pitch: 0, roll: 0 },
  head: { yaw: 0, pitch: 0, roll: 0 },
  left: hand(),
  right: hand(),
  feet: { port: sole(), starboard: sole() },
  loose: { x: 0, z: 0 },
  tools: { coil: 0, mallet: 0, iron: 0, cutlass: 0, glass: 0 },
});

/** The shorter way round from one bearing to another. */
function swing(from: number, to: number) {
  const d = to - from;
  return d > -Math.PI && d < Math.PI ? d : Math.atan2(Math.sin(d), Math.cos(d));
}
// Written out field by field: this runs several times a frame for each man in sight.
function mixTurn(o: Turn, p: Turn, q: Turn, t: number) {
  o.yaw = p.yaw + swing(p.yaw, q.yaw) * t;
  o.pitch = p.pitch + (q.pitch - p.pitch) * t;
  o.roll = p.roll + (q.roll - p.roll) * t;
}
type Place = { x: number; y: number; z: number };
function mixPlace(o: Place, p: Place, q: Place, t: number) {
  o.x = p.x + (q.x - p.x) * t;
  o.y = p.y + (q.y - p.y) * t;
  o.z = p.z + (q.z - p.z) * t;
}
function mixHand(o: Hand, p: Hand, q: Hand, t: number) {
  mixPlace(o, p, q, t);
  o.ux = p.ux + (q.ux - p.ux) * t;
  o.uy = p.uy + (q.uy - p.uy) * t;
  o.uz = p.uz + (q.uz - p.uz) * t;
  o.px = p.px + (q.px - p.px) * t;
  o.py = p.py + (q.py - p.py) * t;
  o.pz = p.pz + (q.pz - p.pz) * t;
  o.ex = p.ex + (q.ex - p.ex) * t;
  o.ey = p.ey + (q.ey - p.ey) * t;
  o.ez = p.ez + (q.ez - p.ez) * t;
  o.hold = p.hold + (q.hold - p.hold) * t;
  o.curl = p.curl + (q.curl - p.curl) * t;
}
function mixSole(o: Sole, p: Sole, q: Sole, t: number) {
  mixPlace(o, p, q, t);
  o.yaw = p.yaw + swing(p.yaw, q.yaw) * t;
  o.pitch = p.pitch + (q.pitch - p.pitch) * t;
  o.slopeX = p.slopeX + (q.slopeX - p.slopeX) * t;
  o.slopeZ = p.slopeZ + (q.slopeZ - p.slopeZ) * t;
}
/** out = a + (b - a) t for every number of a stance. Bearings take the shorter way round. */
export function mixStance(out: Stance, a: Stance, b: Stance, t: number) {
  mixPlace(out.root, a.root, b.root, t);
  out.root.yaw = a.root.yaw + swing(a.root.yaw, b.root.yaw) * t;
  mixPlace(out.hips, a.hips, b.hips, t);
  mixTurn(out.hips, a.hips, b.hips, t);
  mixTurn(out.back, a.back, b.back, t);
  mixTurn(out.head, a.head, b.head, t);
  mixHand(out.left, a.left, b.left, t);
  mixHand(out.right, a.right, b.right, t);
  mixSole(out.feet.port, a.feet.port, b.feet.port, t);
  mixSole(out.feet.starboard, a.feet.starboard, b.feet.starboard, t);
  out.loose.x = a.loose.x + (b.loose.x - a.loose.x) * t;
  out.loose.z = a.loose.z + (b.loose.z - a.loose.z) * t;
  const tools = out.tools,
    from = a.tools,
    to = b.tools;
  tools.coil = from.coil + (to.coil - from.coil) * t;
  tools.mallet = from.mallet + (to.mallet - from.mallet) * t;
  tools.iron = from.iron + (to.iron - from.iron) * t;
  tools.cutlass = from.cutlass + (to.cutlass - from.cutlass) * t;
  tools.glass = from.glass + (to.glass - from.glass) * t;
}
/** Copy a stance without sharing any part of it. */
export const copyStance = (out: Stance, from: Stance) => mixStance(out, from, from, 0);

type V = [number, number, number];
type M = [number, number, number, number, number, number, number, number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Math.hypot guards against overflow at many times the cost of a plain root.
const size3 = (a: V) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const along = (a: V, d: V, k: number): V => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
function unit(a: V, spare: V): V {
  const n = size3(a);
  return n > 1e-6 ? [a[0] / n, a[1] / n, a[2] / n] : spare;
}
/** The part of a square to the unit axis. */
function square(a: V, axis: V): V {
  const d = dot(a, axis);
  const x = a[0] - axis[0] * d,
    y = a[1] - axis[1] * d,
    z = a[2] - axis[2] * d;
  const n = Math.sqrt(x * x + y * y + z * z);
  if (n > 1e-4) return [x / n, y / n, z / n];
  // Any perpendicular will do when the hint runs along the limb.
  return unit(cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), [1, 0, 0]);
}
const apply = (m: M, v: V): V => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
function times(a: M, b: M): M {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}
/** Yaw, then pitch, then roll about the turned axes. */
export function turned(yaw: number, pitch: number, roll: number): M {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  return [
    cy * cr - sy * sp * sr,
    cy * sr + sy * sp * cr,
    sy * cp,
    -cp * sr,
    cp * cr,
    -sp,
    -sy * cr - cy * sp * sr,
    -sy * sr + cy * sp * cr,
    cy * cp,
  ];
}
/** The rotation taking one right-angled pair of unit axes to another. */
function carry(a: V, b: V, toA: V, toB: V): M {
  const c = cross(a, b),
    toC = cross(toA, toB);
  const row = (i: 0 | 1 | 2, j: 0 | 1 | 2) => toA[i] * a[j] + toB[i] * b[j] + toC[i] * c[j];
  return [row(0, 0), row(0, 1), row(0, 2), row(1, 0), row(1, 1), row(1, 2), row(2, 0), row(2, 1), row(2, 2)];
}
/** Half way between two turns, squared up again. */
function between(a: M, b: M): M {
  const y = unit([a[1] + b[1], a[4] + b[4], a[7] + b[7]], [0, 1, 0]);
  const z = square([a[2] + b[2], a[5] + b[5], a[8] + b[8]], y);
  const x = cross(y, z);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

const pivot = wardrobe.pivots as unknown as Record<string, V>;
const { upper: UPPER, fore: FORE, grip: GRIP, thigh: THIGH, shin: SHIN, ankle: ANKLE } = wardrobe.limbs;
const [GRIP_ALONG, GRIP_DEEP] = GRIP as [number, number];
const LEG = 0.996 * (THIGH + SHIN);
const ARM = 0.996 * (UPPER + FORE);
/** Ball and heel ahead of the ankle. */
export const BALL = 0.115,
  HEEL = -0.05;
const armLine = (side: string) => unit(sub(pivot['hand' + side]!, pivot['upper' + side]!), [0, -1, 0]);
const lines = { L: armLine('L'), R: armLine('R') };
const palms = { L: square([1, 0, 0], lines.L), R: square([-1, 0, 0], lines.R) };
const DOWN: V = [0, -1, 0],
  AHEAD: V = [0, 0, 1],
  ASTERN: V = [0, 0, -1];

/** Two rigid bones from a to as near b as they reach, bending towards the pole. */
function bend(a: V, b: V, first: number, second: number, pole: V) {
  const gap = sub(b, a);
  const line = unit(gap, DOWN);
  const d = Math.min(0.9985 * (first + second), Math.max(Math.abs(first - second) + 0.02, size3(gap)));
  const t = (first * first - second * second + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, first * first - t * t));
  const side = square(pole, line);
  const middle = along(along(a, line, t), side, out);
  const end = along(a, line, d);
  return { middle, end, side, first: unit(sub(middle, a), line), second: unit(sub(end, middle), line) };
}

const at = (name: JointName) => JOINT_FLOATS * joint(name);
const slot = Object.fromEntries(JOINTS.map((name) => [name, at(name as JointName)]));

/** Ankle over a planted, rolled or lifted sole. */
function ankle(foot: Sole, size: number): { at: V; turn: M } {
  // Bed the sole on the crowned, sheered planks before rolling it.
  const s = Math.sin(foot.yaw),
    c = Math.cos(foot.yaw);
  const ahead = Math.atan(foot.slopeX * s + foot.slopeZ * c),
    aside = Math.atan(foot.slopeX * c - foot.slopeZ * s);
  const turn = turned(foot.yaw, foot.pitch - ahead, -aside);
  const hinge = foot.pitch > 0 ? BALL : HEEL;
  const flat = turned(foot.yaw, -ahead, -aside);
  const toe = apply(flat, [0, 0, hinge * size]);
  const up = apply(turn, [0, ANKLE * size, -hinge * size]);
  return { at: [foot.x + toe[0] + up[0], foot.y + toe[1] + up[1], foot.z + toe[2] + up[2]], turn };
}

/** Pose every joint of a man of the given size. Feet and hands come first, the body gives way to them. */
export function solveFigure(p: Stance, size: number, out: Float32Array, offset = 0) {
  function write(name: string, m: M, to: V, scale = size, from: V = pivot[name]!) {
    const o = offset + slot[name]!;
    const [x, y, z] = from;
    for (let i = 0, k = o; i < 9; i += 3, k += 4) {
      const a = scale * m[i]!,
        b = scale * m[i + 1]!,
        c = scale * m[i + 2]!;
      out[k] = a;
      out[k + 1] = b;
      out[k + 2] = c;
      out[k + 3] = to[i / 3]! - a * x - b * y - c * z;
    }
  }
  const { root, hips } = p;
  const stand = turned(root.yaw, 0, 0);
  const pelvisTurn = times(stand, turned(hips.yaw, hips.pitch, hips.roll));
  const port = ankle(p.feet.port, size),
    starboard = ankle(p.feet.starboard, size);
  const pelvis = apply(stand, [size * hips.x, size * (pivot.pelvis![1] + hips.y), size * hips.z]);
  pelvis[0] += root.x;
  pelvis[1] += root.y;
  pelvis[2] += root.z;
  const from = (m: M, origin: V, a: string, b: string): V => along(origin, apply(m, sub(pivot[b]!, pivot[a]!)), size);
  const hipL = from(pelvisTurn, pelvis, 'pelvis', 'thighL'),
    hipR = from(pelvisTurn, pelvis, 'pelvis', 'thighR');
  // Settle until both legs reach the deck.
  let sink = 0;
  for (const [hip, foot] of [
    [hipL, port.at],
    [hipR, starboard.at],
  ] as const) {
    const across = Math.min(0.95 * LEG * size, Math.hypot(hip[0] - foot[0], hip[2] - foot[2]));
    sink = Math.max(sink, hip[1] - foot[1] - Math.sqrt((LEG * size) ** 2 - across * across));
  }
  for (const v of [pelvis, hipL, hipR]) v[1] -= sink;
  write('pelvis', pelvisTurn, pelvis);
  for (const [side, hip, foot, sole] of [
    ['L', hipL, port, p.feet.port],
    ['R', hipR, starboard, p.feet.starboard],
  ] as const) {
    const knees: V = [Math.sin(sole.yaw), 0.12, Math.cos(sole.yaw)];
    const leg = bend(hip, foot.at, THIGH * size, SHIN * size, knees);
    write('thigh' + side, carry(DOWN, AHEAD, leg.first, square(leg.side, leg.first)), hip);
    write('shin' + side, carry(DOWN, AHEAD, leg.second, square(leg.side, leg.second)), leg.middle);
    write('foot' + side, foot.turn, leg.end);
    // Coat tails fall straight, but a raised thigh carries them forward and the stride throws them back.
    const lift = -Math.asin(Math.max(-0.7, Math.min(0.9, dot(leg.first, apply(stand, AHEAD)))));
    const tail = times(pelvisTurn, turned(0, 0.45 * lift - 0.7 * hips.pitch + p.loose.z, 0.5 * p.loose.x));
    write('tail' + side, tail, from(pelvisTurn, pelvis, 'pelvis', 'tail' + side));
  }

  const { back } = p;
  const spineTurn = times(pelvisTurn, turned(0.4 * back.yaw, 0.45 * back.pitch, 0.5 * back.roll));
  const chestTurn = times(spineTurn, turned(0.6 * back.yaw, 0.55 * back.pitch, 0.5 * back.roll));
  const spine = from(pelvisTurn, pelvis, 'pelvis', 'spine');
  const chest = from(spineTurn, spine, 'spine', 'chest');
  write('spine', spineTurn, spine);
  write('chest', chestTurn, chest);
  const headTurn = times(stand, turned(p.head.yaw, p.head.pitch, p.head.roll));
  const neckTurn = between(chestTurn, headTurn);
  const neck = from(chestTurn, chest, 'chest', 'neck');
  const head = from(neckTurn, neck, 'neck', 'head');
  write('neck', neckTurn, neck);
  write('head', headTurn, head);
  const sway = turned(0, 0.8 * p.loose.z, 0.8 * p.loose.x);
  write(
    'queue',
    times(headTurn, turned(0, 0.5 * p.loose.z - 0.4 * p.head.pitch, p.loose.x)),
    from(headTurn, head, 'head', 'queue'),
  );
  write(
    'knot',
    times(chestTurn, turned(0, 0.35 * p.loose.z - 0.5 * back.pitch, 0.5 * p.loose.x)),
    from(chestTurn, chest, 'chest', 'knot'),
  );
  write(
    'ends',
    times(pelvisTurn, times(turned(0, -0.8 * hips.pitch, 0), sway)),
    from(pelvisTurn, pelvis, 'pelvis', 'ends'),
  );

  for (const side of ['L', 'R'] as const) {
    const h = side === 'L' ? p.left : p.right;
    const sign = side === 'L' ? -1 : 1;
    const point: V = [h.x, h.y, h.z];
    const line = lines[side],
      palm = palms[side];
    const collar = from(chestTurn, chest, 'chest', 'clavicle' + side);
    let shoulder = from(chestTurn, chest, 'chest', 'upper' + side);
    // The collarbone follows a long or a high reach.
    const pull = sub(point, shoulder);
    const far = size3(pull);
    const give = size * 0.055 * Math.max(0, Math.min(1, (far / (size * ARM) - 0.72) / 0.4));
    const resting = unit(sub(shoulder, collar), [sign, 0, 0]);
    const raised = along(shoulder, unit(pull, DOWN), give);
    const reached = unit(sub(raised, collar), resting);
    const clavicleTurn = times(carry(resting, square(AHEAD, resting), reached, square(AHEAD, reached)), chestTurn);
    shoulder = from(clavicleTurn, collar, 'clavicle' + side, 'upper' + side);
    write('clavicle' + side, clavicleTurn, collar);

    const pole: V = [h.ex, h.ey, h.ez];
    const bar = unit([h.ux, h.uy, h.uz], [0, 1, 0]);
    const facing: V = [h.px, h.py, h.pz];
    let fingers = unit(sub(point, shoulder), DOWN);
    let inward = palm;
    let arm = bend(shoulder, point, UPPER * size, FORE * size, pole);
    // The fist squares itself to the bar, which moves the wrist, which turns the forearm.
    for (let i = 0; i < 3; i++) {
      const open = square(facing, arm.second);
      const f = square(i ? arm.second : fingers, bar);
      let n = cross(bar, f);
      if (dot(n, facing) < 0) n = [-n[0], -n[1], -n[2]];
      fingers = unit(along(along([0, 0, 0], arm.second, 1 - h.hold), f, h.hold), arm.second);
      inward = square(along(along([0, 0, 0], open, 1 - h.hold), n, h.hold), fingers);
      const wrist = along(along(point, fingers, -h.hold * GRIP_ALONG * size), inward, -h.hold * GRIP_DEEP * size);
      arm = bend(shoulder, wrist, UPPER * size, FORE * size, pole);
    }
    const elbow = square(ASTERN, line);
    write('upper' + side, carry(line, elbow, arm.first, square(arm.side, arm.first)), shoulder);
    const handTurn = carry(line, palm, fingers, inward);
    // The forearm takes half the twist between elbow and wrist.
    const hinge = square(arm.side, arm.second);
    const twisted = square(apply(handTurn, elbow), arm.second);
    const half = unit(along(hinge, twisted, dot(hinge, twisted) > -0.9 ? 0.9 : 0), hinge);
    write('fore' + side, carry(line, elbow, arm.second, square(half, arm.second)), arm.middle);
    write('hand' + side, handTurn, arm.end);
    // Fingers close towards the palm about their own knuckles.
    const c = Math.cos(1.25 * h.curl),
      s = Math.sin(1.25 * h.curl);
    const tips = unit(along(along([0, 0, 0], fingers, c), inward, s), fingers);
    const inner = square(along(along([0, 0, 0], inward, c), fingers, -s), tips);
    write('fingers' + side, carry(line, palm, tips, inner), from(handTurn, arm.end, 'hand' + side, 'fingers' + side));

    const fist = along(along(arm.end, fingers, GRIP_ALONG * size), inward, GRIP_DEEP * size);
    if (side === 'L') {
      // A coil hangs from the fist whatever the arm does.
      write('coil', times(stand, turned(0.5, p.loose.z, p.loose.x)), fist, p.tools.coil, [0, 0, 0]);
      write('iron', carry(AHEAD, [0, 1, 0], bar, square(fingers, bar)), fist, p.tools.iron, [0, 0, 0]);
    } else {
      const held = carry(AHEAD, [0, 1, 0], bar, square(fingers, bar));
      write('mallet', held, fist, p.tools.mallet, [0, 0, 0]);
      write('cutlass', held, fist, p.tools.cutlass, [0, 0, 0]);
      write('glass', held, fist, p.tools.glass, [0, 0, 0]);
    }
  }
}

/** A solved joint's position, for tests and for ropes that leave a hand. */
export function solvedPoint(out: Float32Array, offset: number, name: JointName, rest: readonly number[]) {
  const o = offset + slot[name]!;
  const row = (i: number) =>
    out[o + 4 * i]! * rest[0]! + out[o + 4 * i + 1]! * rest[1]! + out[o + 4 * i + 2]! * rest[2]! + out[o + 4 * i + 3]!;
  return { x: row(0), y: row(1), z: row(2) };
}

/** The middle of a closed fist in the modelled stance. */
export function fistRest(side: 'L' | 'R') {
  return along(along(pivot['hand' + side]!, lines[side], GRIP_ALONG), palms[side], GRIP_DEEP);
}
