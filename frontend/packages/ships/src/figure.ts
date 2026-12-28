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

// The solver runs for every man on every frame, so its vectors and matrices are made once and
// each helper writes its answer into the first argument, which may also be one of the others.
type V = Float64Array;
type M = Float64Array;
const vec = (x = 0, y = 0, z = 0): V => Float64Array.of(x, y, z);
const matrix = (): M => new Float64Array(9);
function set(o: V, x: number, y: number, z: number): V {
  o[0] = x;
  o[1] = y;
  o[2] = z;
  return o;
}
const dot = (a: V, b: V) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (o: V, a: V, b: V) =>
  set(o, a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!);
// Math.hypot guards against overflow at many times the cost of a plain root.
const size3 = (a: V) => Math.sqrt(a[0]! * a[0]! + a[1]! * a[1]! + a[2]! * a[2]!);
const sub = (o: V, a: V, b: V) => set(o, a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const along = (o: V, a: V, d: V, k: number) => set(o, a[0]! + d[0]! * k, a[1]! + d[1]! * k, a[2]! + d[2]! * k);
/** a k + b h */
const blend = (o: V, a: V, k: number, b: V, h: number) =>
  set(o, a[0]! * k + b[0]! * h, a[1]! * k + b[1]! * h, a[2]! * k + b[2]! * h);
function unit(o: V, a: V, spare: V): V {
  const n = size3(a);
  return n > 1e-6 ? set(o, a[0]! / n, a[1]! / n, a[2]! / n) : set(o, spare[0]!, spare[1]!, spare[2]!);
}
const UP = vec(0, 1, 0),
  DOWN = vec(0, -1, 0),
  AHEAD = vec(0, 0, 1),
  ASTERN = vec(0, 0, -1),
  STARBOARD = vec(1, 0, 0),
  PORT = vec(-1, 0, 0),
  HERE = vec();
/** The part of a square to the unit axis. */
function square(o: V, a: V, axis: V): V {
  const d = dot(a, axis);
  const x = a[0]! - axis[0]! * d,
    y = a[1]! - axis[1]! * d,
    z = a[2]! - axis[2]! * d;
  const n = Math.sqrt(x * x + y * y + z * z);
  if (n > 1e-4) return set(o, x / n, y / n, z / n);
  // Any perpendicular will do when the hint runs along the limb.
  return unit(o, cross(o, axis, Math.abs(axis[1]!) < 0.9 ? UP : STARBOARD), STARBOARD);
}
function apply(o: V, m: M, v: V) {
  const x = v[0]!,
    y = v[1]!,
    z = v[2]!;
  return set(
    o,
    m[0]! * x + m[1]! * y + m[2]! * z,
    m[3]! * x + m[4]! * y + m[5]! * z,
    m[6]! * x + m[7]! * y + m[8]! * z,
  );
}
function times(o: M, a: M, b: M): M {
  const b0 = b[0]!,
    b1 = b[1]!,
    b2 = b[2]!,
    b3 = b[3]!,
    b4 = b[4]!,
    b5 = b[5]!,
    b6 = b[6]!,
    b7 = b[7]!,
    b8 = b[8]!;
  for (let i = 0; i < 9; i += 3) {
    const x = a[i]!,
      y = a[i + 1]!,
      z = a[i + 2]!;
    o[i] = x * b0 + y * b3 + z * b6;
    o[i + 1] = x * b1 + y * b4 + z * b7;
    o[i + 2] = x * b2 + y * b5 + z * b8;
  }
  return o;
}
/** Yaw, then pitch, then roll about the turned axes. */
export function turned(yaw: number, pitch: number, roll: number, o = matrix()): M {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw),
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  o[0] = cy * cr - sy * sp * sr;
  o[1] = cy * sr + sy * sp * cr;
  o[2] = sy * cp;
  o[3] = -cp * sr;
  o[4] = cp * cr;
  o[5] = -sp;
  o[6] = -sy * cr - cy * sp * sr;
  o[7] = -sy * sr + cy * sp * cr;
  o[8] = cy * cp;
  return o;
}
const third = vec(),
  toThird = vec();
/** The rotation taking one right-angled pair of unit axes to another. */
function carry(o: M, a: V, b: V, toA: V, toB: V): M {
  const c = cross(third, a, b),
    toC = cross(toThird, toA, toB);
  for (let i = 0; i < 3; i++) {
    const x = toA[i]!,
      y = toB[i]!,
      z = toC[i]!;
    for (let j = 0; j < 3; j++) o[3 * i + j] = x * a[j]! + y * b[j]! + z * c[j]!;
  }
  return o;
}
const midX = vec(),
  midY = vec(),
  midZ = vec();
/** Half way between two turns, squared up again. */
function between(o: M, a: M, b: M): M {
  const y = unit(midY, set(midY, a[1]! + b[1]!, a[4]! + b[4]!, a[7]! + b[7]!), UP);
  const z = square(midZ, set(midZ, a[2]! + b[2]!, a[5]! + b[5]!, a[8]! + b[8]!), y);
  const x = cross(midX, y, z);
  for (let i = 0; i < 3; i++) {
    o[3 * i] = x[i]!;
    o[3 * i + 1] = y[i]!;
    o[3 * i + 2] = z[i]!;
  }
  return o;
}

const pivot = Object.fromEntries(
  Object.entries(wardrobe.pivots).map(([name, [x, y, z]]) => [name, vec(x, y, z)]),
) as Record<string, V>;
const { upper: UPPER, fore: FORE, grip: GRIP, thigh: THIGH, shin: SHIN, ankle: ANKLE } = wardrobe.limbs;
const [GRIP_ALONG, GRIP_DEEP] = GRIP as [number, number];
const LEG = 0.996 * (THIGH + SHIN);
const ARM = 0.996 * (UPPER + FORE);
/** Ball and heel ahead of the ankle. */
export const BALL = 0.115,
  HEEL = -0.05;

const at = (name: JointName) => JOINT_FLOATS * joint(name);
const slot = Object.fromEntries(JOINTS.map((name) => [name, at(name as JointName)]));

/** Where a joint is written and the point it turns about. */
const part = (name: string, from = pivot[name]!) => ({ slot: slot[name]!, from });
/** The way from one joint to the next in the modelled stance. */
const link = (a: string, b: string) => sub(vec(), pivot[b]!, pivot[a]!);

interface Limb {
  middle: V;
  end: V;
  side: V;
  first: V;
  second: V;
}
const limb = (): Limb => ({ middle: vec(), end: vec(), side: vec(), first: vec(), second: vec() });
const span = vec(),
  straight = vec();
/** Two rigid bones from a to as near b as they reach, bending towards the pole. */
function bend(o: Limb, a: V, b: V, first: number, second: number, pole: V) {
  const gap = sub(span, b, a);
  const d = Math.min(0.9985 * (first + second), Math.max(Math.abs(first - second) + 0.02, size3(gap)));
  const line = unit(straight, gap, DOWN);
  const t = (first * first - second * second + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, first * first - t * t));
  square(o.side, pole, line);
  along(o.middle, along(o.middle, a, line, t), o.side, out);
  along(o.end, a, line, d);
  unit(o.first, sub(o.first, o.middle, a), line);
  unit(o.second, sub(o.second, o.end, o.middle), line);
}

const flat = matrix(),
  toe = vec();
/** Ankle over a planted, rolled or lifted sole. */
function ankle(o: { at: V; turn: M }, foot: Sole, size: number) {
  // Bed the sole on the crowned, sheered planks before rolling it.
  const s = Math.sin(foot.yaw),
    c = Math.cos(foot.yaw);
  const ahead = Math.atan(foot.slopeX * s + foot.slopeZ * c),
    aside = Math.atan(foot.slopeX * c - foot.slopeZ * s);
  turned(foot.yaw, foot.pitch - ahead, -aside, o.turn);
  const hinge = foot.pitch > 0 ? BALL : HEEL;
  apply(toe, turned(foot.yaw, -ahead, -aside, flat), set(toe, 0, 0, hinge * size));
  const up = apply(o.at, o.turn, set(o.at, 0, ANKLE * size, -hinge * size));
  set(o.at, foot.x + toe[0]! + up[0]!, foot.y + toe[1]! + up[1]!, foot.z + toe[2]! + up[2]!);
}

const legs = (['L', 'R'] as const).map((side) => ({
  thigh: part('thigh' + side),
  shin: part('shin' + side),
  foot: part('foot' + side),
  tail: part('tail' + side),
  toHip: link('pelvis', 'thigh' + side),
  toTail: link('pelvis', 'tail' + side),
  hip: vec(),
  ankle: { at: vec(), turn: matrix() },
}));
const arms = (['L', 'R'] as const).map((side) => {
  const line = unit(vec(), link('upper' + side, 'hand' + side), DOWN);
  return {
    clavicle: part('clavicle' + side),
    upper: part('upper' + side),
    fore: part('fore' + side),
    hand: part('hand' + side),
    fingers: part('fingers' + side),
    toCollar: link('chest', 'clavicle' + side),
    toShoulder: link('chest', 'upper' + side),
    toUpper: link('clavicle' + side, 'upper' + side),
    toFingers: link('hand' + side, 'fingers' + side),
    outwards: side === 'L' ? PORT : STARBOARD,
    line,
    palm: square(vec(), side === 'L' ? STARBOARD : PORT, line),
    elbow: square(vec(), ASTERN, line),
  };
});
const body = {
  pelvis: part('pelvis'),
  spine: part('spine'),
  chest: part('chest'),
  neck: part('neck'),
  head: part('head'),
  queue: part('queue'),
  knot: part('knot'),
  ends: part('ends'),
};
const gear = {
  coil: part('coil', HERE),
  iron: part('iron', HERE),
  mallet: part('mallet', HERE),
  cutlass: part('cutlass', HERE),
  glass: part('glass', HERE),
};
const toSpine = link('pelvis', 'spine'),
  toChest = link('spine', 'chest'),
  toNeck = link('chest', 'neck'),
  toHead = link('neck', 'head'),
  toQueue = link('head', 'queue'),
  toKnot = link('chest', 'knot'),
  toEnds = link('pelvis', 'ends');

const stand = matrix(),
  pelvisTurn = matrix(),
  spineTurn = matrix(),
  chestTurn = matrix(),
  headTurn = matrix(),
  neckTurn = matrix(),
  handTurn = matrix(),
  collarTurn = matrix(),
  m = matrix(),
  n = matrix();
const pelvis = vec(),
  spine = vec(),
  chest = vec(),
  neck = vec(),
  head = vec(),
  collar = vec(),
  shoulder = vec(),
  point = vec(),
  pole = vec(),
  bar = vec(),
  facing = vec(),
  fingers = vec(),
  inward = vec(),
  resting = vec(),
  reached = vec(),
  tips = vec(),
  fist = vec(),
  u = vec(),
  v = vec(),
  w = vec();
const leg = limb(),
  arm = limb();

/** What is left of a head that would stand in the captain's own view. */
const HEAD_AWAY = 0.02;

/** Pose every joint of a man of the given size. Feet and hands come first, the body gives way to them. */
export function solveFigure(p: Stance, size: number, out: Float32Array, offset = 0, hideHead = false) {
  function write(joint: { slot: number; from: V }, turn: M, to: V, scale = size) {
    const x = joint.from[0]!,
      y = joint.from[1]!,
      z = joint.from[2]!;
    for (let i = 0, k = offset + joint.slot; i < 3; i++, k += 4) {
      const a = scale * turn[3 * i]!,
        b = scale * turn[3 * i + 1]!,
        c = scale * turn[3 * i + 2]!;
      out[k] = a;
      out[k + 1] = b;
      out[k + 2] = c;
      out[k + 3] = to[i]! - a * x - b * y - c * z;
    }
  }
  /** The next joint along a turned link. */
  const from = (o: V, turn: M, origin: V, way: V) => along(o, origin, apply(o === origin ? w : o, turn, way), size);

  const { root, hips, back, loose } = p;
  turned(root.yaw, 0, 0, stand);
  times(pelvisTurn, stand, turned(hips.yaw, hips.pitch, hips.roll, m));
  ankle(legs[0]!.ankle, p.feet.port, size);
  ankle(legs[1]!.ankle, p.feet.starboard, size);
  apply(pelvis, stand, set(pelvis, size * hips.x, size * (pivot.pelvis![1]! + hips.y), size * hips.z));
  set(pelvis, pelvis[0]! + root.x, pelvis[1]! + root.y, pelvis[2]! + root.z);
  // Settle until both legs reach the deck.
  let sink = 0;
  for (const { hip, toHip, ankle: foot } of legs) {
    from(hip, pelvisTurn, pelvis, toHip);
    const across = Math.min(0.95 * LEG * size, Math.hypot(hip[0]! - foot.at[0]!, hip[2]! - foot.at[2]!));
    sink = Math.max(sink, hip[1]! - foot.at[1]! - Math.sqrt((LEG * size) ** 2 - across * across));
  }
  pelvis[1]! -= sink;
  write(body.pelvis, pelvisTurn, pelvis);
  apply(facing, stand, AHEAD);
  for (let i = 0; i < 2; i++) {
    const { hip, ankle: foot, thigh, shin, foot: sole, tail, toTail } = legs[i]!;
    hip[1]! -= sink;
    const { yaw } = i ? p.feet.starboard : p.feet.port;
    bend(leg, hip, foot.at, THIGH * size, SHIN * size, set(u, Math.sin(yaw), 0.12, Math.cos(yaw)));
    write(thigh, carry(m, DOWN, AHEAD, leg.first, square(u, leg.side, leg.first)), hip);
    write(shin, carry(m, DOWN, AHEAD, leg.second, square(u, leg.side, leg.second)), leg.middle);
    write(sole, foot.turn, leg.end);
    // Coat tails fall straight, but a raised thigh carries them forward and the stride throws them back.
    const lift = -Math.asin(Math.max(-0.7, Math.min(0.9, dot(leg.first, facing))));
    times(m, pelvisTurn, turned(0, 0.45 * lift - 0.7 * hips.pitch + loose.z, 0.5 * loose.x, m));
    write(tail, m, from(u, pelvisTurn, pelvis, toTail));
  }

  times(spineTurn, pelvisTurn, turned(0.4 * back.yaw, 0.45 * back.pitch, 0.5 * back.roll, m));
  times(chestTurn, spineTurn, turned(0.6 * back.yaw, 0.55 * back.pitch, 0.5 * back.roll, m));
  write(body.spine, spineTurn, from(spine, pelvisTurn, pelvis, toSpine));
  write(body.chest, chestTurn, from(chest, spineTurn, spine, toChest));
  from(neck, chestTurn, chest, toNeck);
  if (hideHead) {
    // His collar stays as he wears it. The head shrinks into it, not quite to nothing: its normals still need a way to point.
    write(body.neck, chestTurn, neck);
    write(body.head, chestTurn, neck, HEAD_AWAY);
    write(body.queue, chestTurn, neck, HEAD_AWAY);
  } else {
    times(headTurn, stand, turned(p.head.yaw, p.head.pitch, p.head.roll, m));
    between(neckTurn, chestTurn, headTurn);
    write(body.neck, neckTurn, neck);
    write(body.head, headTurn, from(head, neckTurn, neck, toHead));
    times(m, headTurn, turned(0, 0.5 * loose.z - 0.4 * p.head.pitch, loose.x, m));
    write(body.queue, m, from(u, headTurn, head, toQueue));
  }
  times(m, chestTurn, turned(0, 0.35 * loose.z - 0.5 * back.pitch, 0.5 * loose.x, m));
  write(body.knot, m, from(u, chestTurn, chest, toKnot));
  times(m, turned(0, -0.8 * hips.pitch, 0, m), turned(0, 0.8 * loose.z, 0.8 * loose.x, n));
  write(body.ends, times(m, pelvisTurn, m), from(u, pelvisTurn, pelvis, toEnds));

  for (let i = 0; i < 2; i++) {
    const h = i ? p.right : p.left;
    const joints = arms[i]!;
    const { line, palm, elbow } = joints;
    set(point, h.x, h.y, h.z);
    from(collar, chestTurn, chest, joints.toCollar);
    from(shoulder, chestTurn, chest, joints.toShoulder);
    // The collarbone follows a long or a high reach.
    const pull = sub(u, point, shoulder);
    const far = size3(pull);
    const give = size * 0.055 * Math.max(0, Math.min(1, (far / (size * ARM) - 0.72) / 0.4));
    unit(resting, sub(resting, shoulder, collar), joints.outwards);
    const raised = along(u, shoulder, unit(u, pull, DOWN), give);
    unit(reached, sub(reached, raised, collar), resting);
    carry(m, resting, square(u, AHEAD, resting), reached, square(v, AHEAD, reached));
    times(collarTurn, m, chestTurn);
    from(shoulder, collarTurn, collar, joints.toUpper);
    write(joints.clavicle, collarTurn, collar);

    set(pole, h.ex, h.ey, h.ez);
    unit(bar, set(bar, h.ux, h.uy, h.uz), UP);
    set(facing, h.px, h.py, h.pz);
    unit(fingers, sub(fingers, point, shoulder), DOWN);
    bend(arm, shoulder, point, UPPER * size, FORE * size, pole);
    // The fist squares itself to the bar, which moves the wrist, which turns the forearm.
    for (let turn = 0; turn < 3; turn++) {
      const f = square(u, turn ? arm.second : fingers, bar);
      const across = cross(v, bar, f);
      if (dot(across, facing) < 0) set(across, -across[0]!, -across[1]!, -across[2]!);
      unit(fingers, blend(fingers, arm.second, 1 - h.hold, f, h.hold), arm.second);
      const open = square(u, facing, arm.second);
      square(inward, blend(inward, open, 1 - h.hold, across, h.hold), fingers);
      const wrist = along(u, point, fingers, -h.hold * GRIP_ALONG * size);
      along(wrist, wrist, inward, -h.hold * GRIP_DEEP * size);
      bend(arm, shoulder, wrist, UPPER * size, FORE * size, pole);
    }
    write(joints.upper, carry(m, line, elbow, arm.first, square(u, arm.side, arm.first)), shoulder);
    carry(handTurn, line, palm, fingers, inward);
    // The forearm takes half the twist between elbow and wrist.
    const hinge = square(u, arm.side, arm.second);
    const twisted = square(v, apply(v, handTurn, elbow), arm.second);
    const half = unit(v, along(v, hinge, twisted, dot(hinge, twisted) > -0.9 ? 0.9 : 0), hinge);
    write(joints.fore, carry(m, line, elbow, arm.second, square(v, half, arm.second)), arm.middle);
    write(joints.hand, handTurn, arm.end);
    // Fingers close towards the palm about their own knuckles.
    const c = Math.cos(1.25 * h.curl),
      s = Math.sin(1.25 * h.curl);
    unit(tips, blend(tips, fingers, c, inward, s), fingers);
    const inner = square(u, blend(u, inward, c, fingers, -s), tips);
    write(joints.fingers, carry(m, line, palm, tips, inner), from(v, handTurn, arm.end, joints.toFingers));

    along(fist, along(fist, arm.end, fingers, GRIP_ALONG * size), inward, GRIP_DEEP * size);
    carry(m, AHEAD, UP, bar, square(u, fingers, bar));
    if (i) {
      write(gear.mallet, m, fist, p.tools.mallet);
      write(gear.cutlass, m, fist, p.tools.cutlass);
      write(gear.glass, m, fist, p.tools.glass);
    } else {
      write(gear.iron, m, fist, p.tools.iron);
      // A coil hangs from the fist whatever the arm does.
      write(gear.coil, times(m, stand, turned(0.5, loose.z, loose.x, m)), fist, p.tools.coil);
    }
  }
}

/** A solved joint's position, for tests and for ropes that leave a hand. */
export function solvedPoint(out: Float32Array, offset: number, name: JointName, rest: ArrayLike<number>) {
  const o = offset + slot[name]!;
  const row = (i: number) =>
    out[o + 4 * i]! * rest[0]! + out[o + 4 * i + 1]! * rest[1]! + out[o + 4 * i + 2]! * rest[2]! + out[o + 4 * i + 3]!;
  return { x: row(0), y: row(1), z: row(2) };
}

/** The middle of a closed fist in the modelled stance. */
export function fistRest(side: 'L' | 'R') {
  const { line, palm } = arms[side === 'L' ? 0 : 1]!;
  const out = vec();
  return along(out, along(out, pivot['hand' + side]!, line, GRIP_ALONG), palm, GRIP_DEEP);
}
