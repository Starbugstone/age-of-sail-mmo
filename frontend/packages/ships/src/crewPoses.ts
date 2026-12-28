import { clamp, ramp, type Vec3 } from '@aos/contracts';
import type { DeckStation } from './crew';
import { copyStance, createStance, mixStance, turned, type Hand, type Stance } from './figure';
import { plant, type Tread } from './gait';
import helm from './wardrobe.json';

/** What a pose may depend on. Time is simulation time, so a paused or replayed ship repeats itself. */
export interface Beat {
  readonly time: number;
  /** 0 to 1, fixed for one man on one ship. */
  readonly seed: number;
  readonly calm: boolean;
  readonly size: number;
  /** Lean that keeps a man upright on a heeling deck, in ship axes. */
  readonly brace: { readonly x: number; readonly z: number };
  /** Push of the apparent wind along ship axes, about one in a fresh breeze. */
  readonly wind: { readonly x: number; readonly z: number };
}

/** A line worked by one man, from its lead to its end on the planks. Zero radius stows it. */
/** A point that a pose may still move. */
export type Point = { -readonly [axis in keyof Vec3]: number };
export interface Line {
  radius: number;
  readonly nodes: Point[];
}
export const LINE_NODES = 16;
export const createLine = (): Line => ({
  radius: 0,
  nodes: Array.from({ length: LINE_NODES }, () => ({ x: 0, y: 0, z: 0 })),
});
const LINE_RADIUS = 0.0135;

const TAU = 2 * Math.PI;
/** One repeatable draw from a man's seed. */
export function draw(seed: number, n: number): number {
  const x = Math.sin((seed * 97.13 + n * 12.9898) % TAU) * 43758.5453;
  return x - Math.floor(x);
}

/** A held value that jumps to the next draw quickly and rests there, as eyes and weight do. */
function drift(beat: Beat, channel: number, hold: number, quick: number) {
  if (beat.calm) return draw(beat.seed, channel) * 2 - 1;
  const t = beat.time / hold + beat.seed * 7.3 + channel * 0.37;
  const k = Math.floor(t);
  const a = draw(beat.seed + channel, k),
    b = draw(beat.seed + channel, k + 1);
  return 2 * (a + (b - a) * ramp(1 - quick, 1, t - k)) - 1;
}
const clock = (beat: Beat, sec: number, offset = 0) =>
  beat.calm ? 0.3 : (((beat.time / sec + beat.seed * 5.1 + offset) % 1) + 1) % 1;
const wave = (beat: Beat, sec: number, offset = 0) =>
  beat.calm ? 0 : Math.sin(TAU * (beat.time / sec + beat.seed * 3.7 + offset));

/** Places hands and feet of one stance in the man's own space. Made once and taken up for each man in turn. */
export class Poser {
  private s = 0;
  private c = 1;
  private readonly chest = turned(0, 0, 0);
  p!: Stance;
  beat!: Beat;

  take(p: Stance, beat: Beat) {
    this.p = p;
    this.beat = beat;
    return this;
  }

  /** Stand easy at a station with nothing in the hands. */
  stand(at: DeckStation, width = 0.115, stagger = 0.02) {
    const { p } = this;
    const yaw = (at.yaw * Math.PI) / 180;
    this.s = Math.sin(yaw);
    this.c = Math.cos(yaw);
    const { root, hips, back, head, tools } = p;
    root.x = at.x;
    root.y = at.y;
    root.z = at.z;
    root.yaw = yaw;
    hips.x = hips.z = hips.yaw = hips.pitch = hips.roll = 0;
    hips.y = -0.022;
    back.yaw = back.pitch = back.roll = 0;
    head.yaw = head.pitch = head.roll = 0;
    tools.coil = tools.mallet = tools.iron = tools.cutlass = tools.glass = 0;
    plant(p.feet.port, at, -1, width, -stagger);
    plant(p.feet.starboard, at, 1, width, stagger);
    const { wind, time, seed, calm } = this.beat;
    const gust = calm ? 0.42 : 0.42 + 0.1 * Math.sin(time * 2.3 + 9 * seed) + 0.05 * Math.sin(time * 5.9 + 4 * seed);
    p.loose.x = -gust * (wind.x * this.c - wind.z * this.s);
    p.loose.z = -gust * (wind.x * this.s + wind.z * this.c);
    return this;
  }

  /** Take over the bearing and the bent torso of another poser working on the same man. */
  like(other: Poser) {
    this.s = other.s;
    this.c = other.c;
    this.chest.set(other.chest);
    return this;
  }

  foot(side: number, x: number, z: number, at: DeckStation, turn = 0.14) {
    plant(side < 0 ? this.p.feet.port : this.p.feet.starboard, at, side, x, z, turn);
  }

  /** Upright against the ship's roll and pitch: hips over the feet, shoulders over the hips, head level. */
  balance(share = 1) {
    const { hips, back, head } = this.p;
    const { x, z } = this.beat.brace;
    const aside = share * (x * this.c - z * this.s),
      ahead = share * (x * this.s + z * this.c);
    hips.x += 0.78 * aside;
    hips.z += 0.78 * ahead;
    hips.y -= 0.16 * Math.hypot(aside, ahead);
    back.roll += 1.1 * aside;
    back.pitch += 0.9 * ahead;
    head.roll += 0.8 * aside;
    return this;
  }

  /** Slow breath and small corrections keep a standing man from turning to wood. */
  live(amount = 1) {
    const { hips, back, head } = this.p;
    const breath = wave(this.beat, 3.9);
    back.pitch -= 0.014 * amount * breath;
    head.pitch += 0.008 * amount * breath;
    hips.x += 0.007 * amount * wave(this.beat, 5.3, 0.2);
    hips.z += 0.006 * amount * wave(this.beat, 4.3, 0.6);
    return this;
  }

  look(yaw: number, pitch: number) {
    this.p.head.yaw = yaw;
    this.p.head.pitch = pitch;
    // The shoulders follow a wide look.
    this.p.back.yaw += 0.3 * yaw;
    this.p.hips.yaw += 0.1 * yaw;
    return this;
  }

  private to(out: { x: number; y: number; z: number }, x: number, y: number, z: number) {
    const { root } = this.p;
    const { size } = this.beat;
    out.x = root.x + size * (x * this.c + z * this.s);
    out.y = root.y + size * y;
    out.z = root.z + size * (-x * this.s + z * this.c);
  }
  /** Ship space of a point given in the man's own standing space. */
  point(x: number, y: number, z: number): Point {
    const out = { x: 0, y: 0, z: 0 };
    this.to(out, x, y, z);
    return out;
  }
  /** The same direction in ship space. */
  way(x: number, y: number, z: number): Vec3 {
    return { x: x * this.c + z * this.s, y, z: -x * this.s + z * this.c };
  }
  /** Ship space back to the man's own space. */
  own(q: Vec3): Vec3 {
    const { root } = this.p;
    const { size } = this.beat;
    const dx = (q.x - root.x) / size,
      dz = (q.z - root.z) / size;
    return { x: dx * this.c - dz * this.s, y: (q.y - root.y) / size, z: dx * this.s + dz * this.c };
  }
  /** Freeze the torso so that free hands can be placed relative to it. Call after the body is set. */
  torso() {
    const { hips, back } = this.p;
    turned(hips.yaw + back.yaw, hips.pitch + back.pitch, hips.roll + back.roll, this.chest);
    return this;
  }
  /** Carry a point modelled on the standing chest along with the bent body. */
  worn(x: number, y: number, z: number): Vec3 {
    const { hips } = this.p;
    const m = this.chest;
    const h = y - 1.02;
    return {
      x: m[0]! * x + m[1]! * h + m[2]! * z + hips.x,
      y: m[3]! * x + m[4]! * h + m[5]! * z + 1.02 + hips.y,
      z: m[6]! * x + m[7]! * h + m[8]! * z + hips.z,
    };
  }

  private hand(side: number): Hand {
    return side < 0 ? this.p.left : this.p.right;
  }
  private aim(h: Hand, key: 'u' | 'p' | 'e', x: number, y: number, z: number) {
    const v = this.way(x, y, z);
    h[`${key}x`] = v.x;
    h[`${key}y`] = v.y;
    h[`${key}z`] = v.z;
  }

  /** A free hand at a point of the torso. X counts outwards from the middle on either side. */
  rest(side: number, at: Vec3, palm: Vec3, elbow: Vec3, curl = 0.25) {
    const h = this.hand(side);
    const q = this.worn(side * at.x, at.y, at.z);
    this.to(h, q.x, q.y, q.z);
    this.aim(h, 'u', 0, 1, 0);
    this.aim(h, 'p', side * palm.x, palm.y, palm.z);
    this.aim(h, 'e', side * elbow.x, elbow.y, elbow.z);
    h.hold = 0;
    h.curl = curl;
  }
  /** An arm hanging from the shoulder, swinging ahead by some metres. */
  hang(side: number, swing = 0, out = 0) {
    const h = this.hand(side);
    const q = this.worn(side * 0.17, 1.348, 0);
    const lift = 0.35 * Math.abs(swing) + 0.4 * out;
    this.to(h, q.x + side * (0.055 + out), q.y - 0.505 + 0.16 * lift, q.z + 0.03 + swing);
    this.aim(h, 'u', 0, 1, 0);
    this.aim(h, 'p', -side, 0, -0.25);
    this.aim(h, 'e', side * 0.35, 0, -1);
    h.hold = 0;
    h.curl = 0.3;
  }
  /** A fist round a bar, line or tool at a point in ship space. */
  hold(side: number, at: Vec3, bar: Vec3, palm: Vec3, elbow: Vec3) {
    const h = this.hand(side);
    h.x = at.x;
    h.y = at.y;
    h.z = at.z;
    h.ux = bar.x;
    h.uy = bar.y;
    h.uz = bar.z;
    this.aim(h, 'p', palm.x, palm.y, palm.z);
    this.aim(h, 'e', side * elbow.x, elbow.y, elbow.z);
    h.hold = 1;
    h.curl = 1;
  }
}

const poser = new Poser(),
  /** For a second pose blended over the first. */
  spare = new Poser();

/** A sagging line through its leads, at even spacing in the parameter. It falls slack beyond the last hand. */
function lay(line: Line, leads: readonly Vec3[], sags: readonly number[], lastHand: number) {
  line.radius = LINE_RADIUS;
  const { nodes } = line;
  const spans = leads.length - 1;
  for (let i = 0; i < LINE_NODES; i++) {
    const node = nodes[i]!;
    const t = (i / (LINE_NODES - 1)) * spans;
    const k = Math.min(spans - 1, Math.floor(t));
    const a = leads[k]!,
      b = leads[k + 1]!,
      u = t - k;
    node.x = a.x + (b.x - a.x) * u;
    node.z = a.z + (b.z - a.z) * u;
    node.y = a.y + (b.y - a.y) * u - 4 * (sags[k] ?? 0) * u * (1 - u);
  }
  // Round the corners of the slack part. The hands keep theirs.
  const slack = Math.ceil((lastHand / spans) * (LINE_NODES - 1)) + 1;
  for (let pass = 0; pass < 3; pass++)
    for (let i = slack; i < LINE_NODES - 1; i++) {
      const a = nodes[i - 1]!,
        node = nodes[i]!,
        b = nodes[i + 1]!;
      node.x = (a.x + 2 * node.x + b.x) / 4;
      node.y = (a.y + 2 * node.y + b.y) / 4;
      node.z = (a.z + 2 * node.z + b.z) / 4;
    }
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const ON_HIP = v(1, 0.1, -0.35);

const EASES = 7;
/** How a man with nothing to do puts his arms. */
function lounge(b: Poser, kind: number) {
  const { p, beat } = b;
  // His favourite leg carries the weight most of the time.
  const side = draw(beat.seed, 3) > 0.42 ? 1 : -1;
  const lean = side * (beat.calm ? 0.8 : clamp(1.4 * drift(beat, 11, 8.5, 0.13) + 0.75, -1, 1));
  p.hips.x += 0.052 * lean;
  p.hips.roll -= 0.075 * lean;
  p.hips.y -= 0.012;
  p.hips.yaw += 0.1 * lean;
  p.back.roll += 0.085 * lean;
  p.back.yaw -= 0.06 * lean;
  b.torso();
  const alt = draw(beat.seed, 5) > 0.5 ? 1 : -1;
  switch (kind) {
    case 0:
      for (const s of [-1, 1]) b.hang(s, 0.02 * s, 0.01);
      break;
    case 1:
      for (const s of [-1, 1]) b.rest(s, v(0.235, 1.0, 0.01), v(-0.3, -1, -0.2), ON_HIP, 1);
      p.back.pitch -= 0.05;
      break;
    case 2:
      b.rest(1, v(0.0, 1.165, 0.215), v(0, -0.3, -1), v(0.8, -0.7, 0.1), 0.35);
      b.rest(-1, v(0.005, 1.115, 0.245), v(0, 0.2, -1), v(0.8, -0.7, 0.1), 0.35);
      break;
    case 3:
      for (const s of [-1, 1]) b.rest(s, v(0.05, 0.945, -0.2 - 0.02 * s), v(0, 0, -1), v(1, 0, -0.45), 0.5);
      p.back.pitch -= 0.045;
      break;
    case 4:
      b.rest(alt, v(0.235, 1.0, 0.01), v(-0.3, -1, -0.2), ON_HIP, 1);
      b.hang(-alt, 0.02, 0.01);
      break;
    case 5:
      // Thumbs hooked in the belt.
      for (const s of [-1, 1]) b.rest(s, v(0.175, 0.985, 0.13), v(-0.3, 0, -1), v(1, -0.2, -0.5), 0.75);
      break;
    default: {
      // Rub the back of the neck or push the cap back.
      const rub = 0.02 * wave(beat, 0.62);
      b.rest(alt, v(0.105, 1.535 + rub, -0.075), v(-0.5, 0, 1), v(0.9, 0.5, 0.35), 0.3);
      b.hang(-alt, 0.02, 0.01);
      p.head.pitch += 0.16;
    }
  }
}

const scratch = createStance();

/** Between orders: weight from leg to leg, arms folded or on the hips, an eye on the sails. */
export function standEasy(p: Stance, at: DeckStation, beat: Beat) {
  const pose = (out: Stance, kind: number) => {
    const b = poser.take(out, beat).stand(at, 0.12, 0.045 * (draw(beat.seed, 2) - 0.5));
    const side = draw(beat.seed, 3) > 0.42 ? 1 : -1;
    // The free foot rests ahead, turned out.
    b.foot(-side, 0.135, 0.09, at, 0.42);
    b.look(0.62 * drift(beat, 1, 2.7, 0.13), -0.05 + 0.1 * drift(beat, 2, 3.4, 0.16));
    b.live().balance();
    lounge(b, kind);
  };
  const t = beat.calm ? 0 : beat.time / 9.4 + beat.seed * 5.7;
  const k = Math.floor(t);
  const kind = (n: number) => Math.floor(draw(beat.seed, 40 + n) * (beat.calm ? EASES - 1 : EASES));
  pose(p, kind(k));
  const swap = beat.calm ? 1 : ramp(0, 0.11, t - k);
  if (swap < 1) {
    pose(scratch, kind(k - 1));
    mixStance(p, scratch, p, swap);
  }
}

/** Arms swing against the legs, shoulders against the hips, and the body rides over the standing leg. */
export function stride(b: Poser, gait: Tread, brisk = 1) {
  const { p } = b;
  const { walking, load, port, starboard } = gait;
  const split = clamp(starboard - port, -0.8, 0.8);
  p.hips.x += 0.05 * walking * (load - 0.5);
  p.hips.y -= 0.018 * walking;
  p.hips.yaw -= 0.22 * split * walking;
  p.hips.roll += 0.05 * walking * (0.5 - load) * 2;
  p.hips.pitch += 0.03 * walking * brisk;
  p.back.yaw += 0.42 * split * walking;
  p.back.pitch += 0.045 * walking * brisk;
  p.back.roll -= 0.04 * walking * (0.5 - load) * 2;
  p.loose.z += 0.08 * walking;
  b.torso();
}
const swing = (b: Poser, gait: Tread, by = 0.62) => {
  b.hang(-1, clamp(by * gait.starboard, -0.24, 0.3) * gait.walking, 0.02 * gait.walking);
  b.hang(1, clamp(by * gait.port, -0.24, 0.3) * gait.walking, 0.02 * gait.walking);
};

/** The watch on its round. He stops at the far end to search the horizon. */
export function patrol(p: Stance, at: DeckStation & Tread & { feet: Stance['feet'] }, beat: Beat) {
  const { walking } = at;
  const b = poser.take(p, beat).stand(at);
  const still = 1 - walking;
  b.look(0.75 * still * drift(beat, 1, 2.2, 0.17), 0.04 * walking - 0.04 + 0.05 * drift(beat, 2, 3.1, 0.2));
  b.live().balance();
  for (const side of ['port', 'starboard'] as const) Object.assign(p.feet[side], at.feet[side]);
  stride(b, at);
  if (draw(beat.seed, 8) > 0.55)
    for (const s of [-1, 1]) b.rest(s, v(0.05, 0.945, -0.2 - 0.02 * s), v(0, 0, -1), v(1, 0, -0.45), 0.5);
  else swing(b, at);
  const shade = still * ramp(0.25, 0.6, 0.5 + 0.5 * drift(beat, 9, 4.6, 0.12));
  if (shade > 0 && !beat.calm) {
    copyStance(scratch, p);
    shadeEyes(spare.take(scratch, beat).like(b));
    mixStance(p, p, scratch, shade);
  }
}

function shadeEyes(b: Poser) {
  b.p.head.pitch -= 0.05;
  b.p.back.pitch += 0.04;
  b.torso();
  b.rest(1, v(0.125, 1.6, 0.165), v(0, -1, 0.15), v(0.95, -0.35, 0.3), 0.05);
}

/** The bow lookout sweeps the horizon with a glass, then with a hand over the eyes. */
export function lookout(p: Stance, at: DeckStation, beat: Beat) {
  const pose = (out: Stance, kind: number) => {
    const b = poser.take(out, beat).stand(at, 0.125, 0.05);
    const pan = 0.62 * (beat.calm ? 0.2 : Math.sin(beat.time * 0.31 + 6 * beat.seed) + 0.35 * drift(beat, 1, 2.9, 0.2));
    b.look(kind === 0 ? 0.8 * pan : pan, kind === 0 ? 0.0 : -0.03);
    b.live().balance();
    if (kind === 0) {
      // Both arms reach the tube only when the shoulders turn with it.
      out.back.yaw += 0.42 * out.head.yaw;
      out.hips.yaw += 0.16 * out.head.yaw;
      out.back.pitch -= 0.03;
      out.hips.z += 0.02;
      b.torso();
      const head = out.head;
      const s = Math.sin(head.yaw),
        c = Math.cos(head.yaw);
      // From the eyepiece along the line of sight.
      const eye = b.worn(0.036, 1.6, 0.0);
      const on = (d: number) => b.point(eye.x + d * s + 0.03 * c, eye.y - 0.012 * d, eye.z + d * c);
      const sight = b.way(s, -0.012, c);
      out.tools.glass = 1;
      b.hold(1, on(0.335), sight, v(-1, 0.25, 0), v(0.7, -0.8, 0));
      b.hold(-1, on(0.52), sight, v(0.5, 1, 0), v(0.25, -1, 0));
    } else {
      out.hips.x += 0.03;
      b.torso();
      if (kind === 1) {
        shadeEyes(b);
        b.rest(-1, v(0.235, 1.0, 0.01), v(-0.3, -1, -0.2), ON_HIP, 1);
      } else {
        b.hang(1, 0.03);
        b.rest(-1, v(0.235, 1.0, 0.01), v(-0.3, -1, -0.2), ON_HIP, 1);
      }
    }
  };
  if (beat.calm) return pose(p, 2);
  const t = beat.time / 7.6 + beat.seed * 3;
  const k = Math.floor(t);
  const kind = (n: number) => ((n % 3) + 3) % 3;
  pose(p, kind(k));
  const swap = ramp(0, 0.12, t - k);
  if (swap < 1) {
    pose(scratch, kind(k - 1));
    mixStance(p, scratch, p, swap);
    p.tools.glass = p.tools.glass > 0.55 ? 1 : 0;
  }
}

const [HUB_X, HUB_Y, HUB_Z] = helm.helm.hub as [number, number, number];
const [PIN_X, , PIN_Z] = helm.helm.pintle as [number, number, number];
/** Wheel and tiller travel at full rudder, radians. */
export const WHEEL_TRAVEL = 2.3;
export const TILLER_TRAVEL = 0.3;

/**
 * Where a hand holds the rim. It turns with a spoke, then slides back for the next one, and the
 * other hand has the wheel meanwhile. Only the wheel's own angle decides, so a steady helm is still.
 */
export function rimAngle(side: number, wheel: number) {
  const span = 0.95;
  const t = wheel / span + (side < 0 ? 0.5 : 0);
  const u = t - Math.floor(t);
  const travel = u < 0.72 ? u / 0.72 - 0.5 : 0.5 - ramp(0.72, 1, u);
  // Clockwise travel carries the port hand up and the starboard hand down.
  return side * (Math.PI / 2 - 0.42) + travel * 0.72 * span;
}

function atHelm(b: Poser, at: DeckStation, rudder: number, tiller: boolean, firm: boolean) {
  const { p } = b;
  const yaw = (at.yaw * Math.PI) / 180;
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  const place = (x: number, y: number, z: number) => v(at.x + x * c + z * s, at.y + y, at.z - x * s + z * c);
  if (tiller) {
    // Starboard helm puts the bar over to port.
    const turn = -TILLER_TRAVEL * rudder;
    const ts = Math.sin(turn),
      tc = Math.cos(turn);
    const bar = (x: number) => {
      const dx = x - PIN_X,
        dz = 0.347 - PIN_Z;
      return place(PIN_X + dx * tc + dz * ts, 1.05, PIN_Z - dx * ts + dz * tc);
    };
    const axis = b.way(tc, 0, -ts);
    p.hips.x += -0.05 - 0.15 * rudder;
    p.hips.z += 0.02;
    p.back.roll -= 0.13 * rudder;
    p.back.pitch += 0.1 + 0.05 * Math.abs(rudder);
    p.back.yaw -= 0.16 * rudder + 0.05;
    b.hold(1, bar(0.07), axis, v(0, -0.6, 1), v(0.6, -1, -0.3));
    b.hold(-1, bar(-0.29), axis, v(0, -0.6, 1), v(0.6, -1, -0.3));
  } else {
    const wheel = WHEEL_TRAVEL * rudder;
    const lean = firm ? 0 : rudder;
    p.hips.x += 0.05 * lean;
    p.hips.z += 0.02;
    p.back.roll += 0.07 * lean;
    p.back.pitch += 0.085;
    for (const side of [-1, 1]) {
      const a = rimAngle(side, wheel);
      const rim = helm.helm.rim;
      b.hold(
        side,
        place(HUB_X + rim * Math.sin(a), HUB_Y + rim * Math.cos(a), HUB_Z),
        b.way(Math.cos(a), -Math.sin(a), 0),
        v(0, -0.25, 1),
        v(0.75, -1, -0.25),
      );
    }
  }
  b.torso();
}

/**
 * The captain steers, watches the luff, the compass and either beam. Seen from his own eyes, which ride the
 * deck, he stands as firm as they do: a lean would bring his neck into the picture.
 */
export function steer(
  p: Stance,
  at: DeckStation,
  beat: Beat,
  rudder: number,
  tiller: boolean,
  firm: boolean,
  bearing?: number,
) {
  const b = poser.take(p, beat).stand(at, 0.15, 0.03);
  const aloft = ramp(0.3, 0.7, drift(beat, 6, 5.2, 0.14));
  if (beat.calm) b.look(0, -0.02);
  else b.look(0.5 * drift(beat, 1, 3.6, 0.12) * (1 - 0.6 * aloft) + 0.18 * rudder, -0.02 - 0.26 * aloft);
  b.live(0.8).balance(firm ? 0 : 0.8);
  atHelm(b, at, rudder, tiller, firm);
  if (bearing === undefined) return;
  // Hail the watch: look and point at the raider, one hand still steering.
  const side = bearing < 0 ? -1 : 1;
  const face = clamp(bearing, -1.05, 1.05);
  p.head.yaw = face + (beat.calm ? 0 : 0.12 * wave(beat, 2.6));
  p.back.yaw += 0.3 * face;
  b.torso();
  const reach = 0.52 + 0.03 * wave(beat, 0.8);
  const from = b.worn(side * 0.17, 1.348, 0);
  const s = Math.sin(clamp(Math.abs(bearing), 0.35, 1.5) * side),
    c = Math.cos(clamp(Math.abs(bearing), 0.35, 1.5));
  const h = side < 0 ? p.left : p.right;
  Object.assign(h, b.point(from.x + reach * s, from.y + 0.06, from.z + reach * c));
  h.hold = 0;
  h.curl = 0.12;
  Object.assign(h, { ux: 0, uy: 1, uz: 0, px: 0, py: -1, pz: 0, ex: 0, ey: -1, ez: 0 });
}

/** Make up a line from the rail: reach out along it, draw in a bight, lay it on the coil. */
export function coil(p: Stance, at: DeckStation, beat: Beat, pin: Vec3, line: Line) {
  const b = poser.take(p, beat).stand(at, 0.13, 0.05);
  // Every fourth turn he settles the coil and looks round.
  const beatSec = 1.75 + 0.4 * draw(beat.seed, 1);
  const turns = beat.calm ? 0.3 : beat.time / beatSec + 9 * beat.seed;
  const pause = Math.floor(turns) % 4 === 3 ? 1 : 0;
  const q = turns - Math.floor(turns);
  const reach = pause ? 0 : ramp(0, 0.34, q) * (1 - ramp(0.42, 0.88, q));
  const scoop = pause ? 0 : Math.sin(Math.PI * clamp((q - 0.42) / 0.5, 0, 1));
  const glance = pause ? Math.sin(Math.PI * q) : 0;
  b.look(0.12 * drift(beat, 1, 2.6, 0.2) * (1 - glance) + 0.8 * glance * drift(beat, 4, 7, 0.1), 0.36 - 0.36 * glance);
  b.live().balance();
  p.hips.y -= 0.03 * reach;
  p.hips.z -= 0.03 * reach;
  p.hips.pitch += 0.12 * reach;
  p.back.pitch += 0.1 + 0.24 * reach;
  p.back.yaw -= 0.22 * reach - 0.12 * scoop;
  p.back.roll += 0.05 * reach;
  p.hips.x -= 0.025 * reach - 0.02 * scoop;
  b.torso();
  const held = b.worn(-0.15, 1.05 + 0.03 * scoop, 0.3);
  const left = b.point(held.x, held.y, held.z);
  const own = b.own(pin);
  const far = v(0.1 + 0.12 * own.x, 0.95, 0.52);
  const near = v(-0.045, held.y + 0.05, held.z + 0.045);
  const t = reach;
  const right = b.point(
    near.x + (far.x - near.x) * t + 0.13 * scoop,
    near.y + (far.y - near.y) * t + 0.12 * scoop,
    near.z + (far.z - near.z) * t + 0.02 * scoop,
  );
  p.tools.coil = 1;
  b.hold(-1, left, b.way(0.35, 0.1, 1), v(0.4, 1, 0), v(0.55, -1, -0.35));
  b.hold(1, right, b.way(0.15, 0.25, 1), v(-0.6, -0.8, 0), v(0.75, -0.8, -0.2));
  const deck = b.point(-0.32, 0.02, 0.26);
  lay(
    line,
    [pin, right, left, b.point(-0.24, 0.45, 0.32), deck, b.point(0.06, 0.02, 0.4)],
    [0.16 - 0.1 * reach, 0.05, 0, 0, 0],
    2,
  );
}

/** Heave: two men's weight in one, hand over hand on a taut fall. */
export function haul(p: Stance, at: DeckStation, beat: Beat, pin: Vec3, line: Line) {
  const b = poser.take(p, beat).stand(at);
  b.foot(-1, 0.13, 0.3, at, 0.1);
  b.foot(1, 0.15, -0.2, at, 0.45);
  const sec = 1.5 + 0.2 * draw(beat.seed, 1);
  const q = clock(beat, sec);
  const heave = beat.calm ? 0.5 : 0.5 - 0.5 * Math.cos(2 * TAU * q);
  b.look(0.1 * drift(beat, 1, 3, 0.2), -0.05 - 0.12 * heave);
  b.balance(0.6);
  p.hips.y -= 0.12 + 0.03 * heave;
  p.hips.z -= 0.08 + 0.07 * heave;
  p.hips.yaw += 0.35;
  p.hips.pitch -= 0.06;
  p.back.pitch += 0.12 - 0.26 * heave;
  p.back.yaw -= 0.16 - 0.24 * Math.cos(TAU * q);
  b.torso();
  const own = b.own(pin);
  const tail = v(0.1, 0.94, -0.06);
  const run = v(tail.x - own.x, tail.y - own.y, tail.z - own.z);
  const length = Math.hypot(run.x, run.y, run.z);
  const on = (d: number) => {
    const k = 1 - d / length;
    return b.point(own.x + run.x * k, own.y + run.y * k, own.z + run.z * k);
  };
  const axis = b.way(run.x / length, run.y / length, run.z / length);
  // Each hand rides in with the line for most of the beat and flies back over the other.
  const pull = (u: number) => {
    const t = u - Math.floor(u);
    return t < 0.64 ? t / 0.64 : 1 - ramp(0.64, 1, t);
  };
  const fist = (offset: number) => {
    const u = q + offset - Math.floor(q + offset);
    const d = 0.37 - 0.32 * pull(u);
    const at = on(d);
    if (u > 0.64) at.y += 0.07 * Math.sin((Math.PI * (u - 0.64)) / 0.36);
    return at;
  };
  const left = fist(0),
    right = fist(0.5);
  b.hold(-1, left, axis, v(0.5, -1, 0), v(0.8, -0.8, -0.3));
  b.hold(1, right, axis, v(-0.5, -1, 0), v(0.8, -0.8, -0.3));
  lay(
    line,
    [pin, on(0.42), on(0), b.point(0.24, 0.3, -0.26), b.point(0.32, 0.02, -0.36), b.point(0.06, 0.02, -0.42)],
    [0, 0, 0.03, 0, 0],
    2,
  );
}

/** Over the bulwark with the net's headrope. */
export function haulNet(p: Stance, at: DeckStation, beat: Beat, pin: Vec3, line: Line) {
  const side = Math.sign(pin.x);
  const near = { ...at, yaw: side * 90 };
  const b = poser.take(p, beat).stand(near);
  b.foot(-1, 0.14, 0.13, near, 0.15);
  b.foot(1, 0.15, -0.17, near, 0.3);
  const q = clock(beat, 2.3 + 0.4 * draw(beat.seed, 1));
  // He bows to each fresh grip, and turns that shoulder down to it.
  const lift = beat.calm ? 0.4 : 0.42 - 0.34 * Math.cos(2 * TAU * q);
  b.look(0.1 * drift(beat, 1, 3, 0.2), 0.5 - 0.25 * lift);
  b.balance(0.7);
  p.hips.y -= 0.1 * (1 - lift) + 0.02;
  p.hips.z -= 0.05 + 0.05 * (1 - lift);
  p.hips.pitch += 0.2 * (1 - lift);
  p.back.pitch += 0.12 + 0.36 * (1 - lift);
  p.back.yaw += beat.calm ? 0 : 0.26 * Math.cos(TAU * q);
  b.torso();
  const outboard = v(pin.x + side * 0.4, pin.y - 0.35, pin.z);
  const over = v(pin.x + side * 0.05, pin.y + 0.05, pin.z);
  const axis = b.way(0, 0.8, 0.6);
  const fist = (s: number, offset: number) => {
    const u = q + offset - Math.floor(q + offset);
    const t = beat.calm ? 0.5 : u < 0.62 ? u / 0.62 : 1 - ramp(0.62, 1, u);
    return b.point(0.07 * s, 0.8 + 0.31 * t, 0.38 - 0.09 * t + (u < 0.62 ? 0 : 0.05));
  };
  const left = fist(-1, 0),
    right = fist(1, 0.5);
  b.hold(-1, left, axis, v(0.8, -0.5, 0), v(0.8, -0.6, -0.4));
  b.hold(1, right, axis, v(-0.8, -0.5, 0), v(0.8, -0.6, -0.4));
  const low = left.y < right.y ? left : right,
    high = low === left ? right : left;
  lay(line, [outboard, over, low, high, b.point(0.05, 0.4, 0.22), b.point(-0.1, 0.02, 0.2)], [0, 0, 0, 0.02, 0], 3);
}

/** Down on one knee, driving oakum into an opened deck seam with an iron and a mallet. */
export function caulk(p: Stance, at: DeckStation, beat: Beat) {
  // The seams run fore and aft. Face along them, whichever way needs the smaller turn.
  const near = { ...at, yaw: Math.abs(at.yaw) > 90 ? 180 : Math.sign(at.yaw) * 14 };
  const b = poser.take(p, beat).stand(near);
  // The raised knee falls outwards and leaves the left arm room to reach the seam.
  b.foot(-1, 0.27, 0.16, near, 0.75);
  b.foot(1, 0.12, -0.36, near, 0.1);
  p.feet.starboard.pitch = 1.15;
  p.hips.y = -0.52;
  p.hips.z = -0.05;
  p.hips.yaw = 0.2;
  // Five blows, then he looks the seam over.
  const t = beat.calm ? 6.4 : (beat.time / 0.92 + 13 * beat.seed) % 8;
  const work = t < 5;
  const q = t - Math.floor(t);
  // Lift slowly, hang for a moment, strike hard and rebound.
  const raised = work
    ? ramp(0.12, 0.55, q) * (1 - ramp(0.66, 0.8, q)) + 0.12 * Math.sin(Math.PI * clamp((q - 0.8) / 0.2, 0, 1))
    : 0.2;
  const check = work ? 0 : Math.sin(Math.PI * clamp((t - 5) / 3, 0, 1));
  b.look(0.4 * check * drift(beat, 1, 2, 0.2), 0.62 - 0.1 * raised - 0.3 * check);
  b.live(0.6).balance(0.6);
  p.hips.pitch += 0.44;
  p.back.pitch += 0.78 - 0.1 * raised - 0.06 * check;
  p.back.yaw += 0.1 + 0.16 * raised;
  p.back.roll += 0.06 * raised;
  b.torso();
  const slope = near.slopeZ * Math.cos((near.yaw * Math.PI) / 180);
  const seam = { x: 0.02, y: 0.38 * slope, z: 0.38 };
  // The iron in his left fist leans towards the mallet, so the blow lands clear of that forearm.
  p.tools.iron = 1;
  const iron = { x: 0.41, y: 0.91, z: 0.09 };
  b.hold(
    -1,
    b.point(seam.x + 0.13 * iron.x, seam.y + 0.13 * iron.y, seam.z + 0.13 * iron.z),
    b.way(iron.x, iron.y, iron.z),
    v(1, 0, 0),
    v(0.5, 0, -1),
  );
  const lift = 1.15 * raised;
  const c = Math.cos(lift),
    s = Math.sin(lift);
  // Swing about the butt of the handle. The head strikes across its own length.
  p.tools.mallet = 1;
  const head = {
    x: seam.x + 0.29 * iron.x + 0.02 + 0.05 * raised,
    y: seam.y + 0.29 * iron.y + 0.32 * raised,
    z: seam.z + 0.29 * iron.z - 0.05 * raised,
  };
  const handle = { x: -0.62 * c, y: 0.12 * c + s, z: 0.78 * c };
  const n = Math.hypot(handle.x, handle.y, handle.z);
  const fist = b.point(
    head.x - (0.235 * handle.x) / n,
    head.y - (0.235 * handle.y) / n,
    head.z - (0.235 * handle.z) / n,
  );
  b.hold(1, fist, b.way(handle.x / n, handle.y / n, handle.z / n), v(-0.6, -0.5, -0.4), v(0.9, -0.5, -0.4));
}

/** Chest down to the bar and drive with the legs. */
export function heave(p: Stance, at: DeckStation, beat: Beat, spindle: Vec3, gait: Tread, feet: Stance['feet']) {
  const b = poser.take(p, beat).stand(at);
  const { walking } = gait;
  Object.assign(p.feet.port, feet.port);
  Object.assign(p.feet.starboard, feet.starboard);
  const surge = clamp(gait.starboard - gait.port, -0.6, 0.6);
  b.look(0.1 * drift(beat, 1, 2.4, 0.2), 0.1);
  p.hips.y -= 0.1 * walking;
  p.hips.z -= 0.1 * walking;
  p.hips.pitch += 0.2 * walking;
  p.hips.yaw -= 0.2 * surge;
  p.hips.x += 0.04 * (gait.load - 0.5);
  p.back.pitch += 0.08 + (0.36 + 0.05 * Math.abs(surge)) * walking;
  p.back.yaw += 0.26 * surge;
  b.torso();
  const own = b.own(spindle);
  // Inboard to outboard along the bar, which lies square across his path.
  const out = Math.sign(-own.x);
  const bar = b.way(1, 0, 0);
  const mid = 0;
  for (const s of [-1, 1])
    b.hold(s, b.point(mid + 0.2 * s, own.y, own.z), bar, v(0, -0.5, 1), v(0.8 + 0.1 * out * s, -1, -0.2));
}

export interface Loom {
  /** Two fists on the sweep's loom, inboard first. */
  readonly inboard: Vec3;
  readonly outboard: Vec3;
}

/** Stand to the sweep: reach aft with straight arms, then throw the hips and shoulders against the loom. */
export function row(
  p: Stance,
  at: DeckStation,
  beat: Beat,
  loom: Loom,
  attendance: number,
  gait: Tread,
  feet: Stance['feet'],
) {
  const b = poser.take(p, beat).stand(at);
  const { inboard, outboard } = loom;
  const settled = ramp(0.75, 1, attendance);
  // Walk to the seat, then brace fore and aft.
  if (attendance < 1) for (const side of ['port', 'starboard'] as const) Object.assign(p.feet[side], feet[side]);
  else {
    b.foot(-1, 0.13, 0.24, at, 0.1);
    b.foot(1, 0.15, -0.2, at, 0.4);
  }
  const middle = b.own({
    x: (inboard.x + outboard.x) / 2,
    y: (inboard.y + outboard.y) / 2,
    z: (inboard.z + outboard.z) / 2,
  });
  const reach = clamp(middle.z - 0.34, -0.45, 0.5) * settled;
  b.look(0, 0.12 + 0.12 * reach);
  b.balance(0.6);
  p.hips.y -= 0.05 + 0.1 * Math.abs(reach);
  p.hips.z += 0.5 * reach - 0.02;
  p.hips.pitch += 0.25 * reach;
  p.back.pitch += 0.12 + 0.75 * reach;
  // While the loom is still low he stoops to it.
  const low = settled * clamp(0.95 - middle.y, 0, 0.3);
  p.hips.y -= low;
  p.back.pitch += 0.6 * low;
  stride(b, gait);
  if (settled <= 0) {
    swing(b, gait);
    return;
  }
  copyStance(scratch, p);
  swing(spare.take(scratch, beat).like(b), gait);
  const own = [b.own(inboard), b.own(outboard)] as const;
  const [left, right] = own[0].x < own[1].x ? [inboard, outboard] : [outboard, inboard];
  const d = v(right.x - left.x, right.y - left.y, right.z - left.z);
  const n = Math.hypot(d.x, d.y, d.z) || 1;
  const axis = v(d.x / n, d.y / n, d.z / n);
  b.hold(-1, left, axis, v(0, -0.8, 0.8), v(0.7, -1, -0.2));
  b.hold(1, right, axis, v(0, -0.8, 0.8), v(0.7, -1, -0.2));
  mixStance(p, scratch, p, settled);
}

/** Cutlass work. The guard is up while waiting, a cut follows a wind-up, a leap tucks the legs. */
export function board(
  p: Stance,
  at: DeckStation,
  beat: Beat,
  gait: Tread | undefined,
  feet: Stance['feet'] | undefined,
  leap: number,
  eager: number,
) {
  const b = poser.take(p, beat).stand(at);
  const q = clock(beat, 1.35 + 0.3 * draw(beat.seed, 1));
  const run = gait?.walking ?? 0;
  const fight = eager * (1 - run) * (1 - leap);
  const windUp = ramp(0, 0.4, q) * (1 - ramp(0.5, 0.64, q)) * fight;
  const cut = ramp(0.5, 0.64, q) * (1 - ramp(0.74, 1, q)) * fight;
  if (feet && run > 0) for (const side of ['port', 'starboard'] as const) Object.assign(p.feet[side], feet[side]);
  else {
    b.foot(-1, 0.16, -0.2, at, 0.6);
    b.foot(1, 0.14, 0.24, at, 0.05);
  }
  b.look(0.2 * drift(beat, 1, 1.6, 0.25), 0.02);
  b.balance(0.7);
  p.hips.y -= 0.07 * (1 - run) + 0.05 * cut;
  p.hips.z += 0.08 * cut - 0.03 * windUp;
  p.hips.yaw -= 0.35 * (1 - run);
  p.back.pitch += 0.1 + 0.16 * cut - 0.08 * windUp + 0.1 * run;
  p.back.yaw += 0.2 + 0.4 * windUp - 0.5 * cut;
  if (gait) stride(b, gait, 2.2);
  if (leap > 0) {
    // Lead with the starboard knee, trail the port toe.
    const { size } = beat;
    const lead = b.point(0.1, 0.34 * leap, 0.34 * leap),
      trail = b.point(-0.1, 0.16 * leap, -0.4 * leap);
    Object.assign(p.feet.starboard, lead, { pitch: -0.2 * leap });
    Object.assign(p.feet.port, trail, { pitch: 0.9 * leap });
    p.hips.y += 0.04 * leap * size;
    p.back.pitch += 0.16 * leap;
  }
  b.torso();
  const fist = b.worn(
    0.27 + 0.05 * windUp - 0.3 * cut,
    1.2 + 0.36 * windUp - 0.12 * cut + 0.2 * leap,
    0.3 - 0.24 * windUp + 0.2 * cut,
  );
  const tilt = 0.95 + 0.7 * windUp - 1.15 * cut;
  p.tools.cutlass = 1;
  b.hold(
    1,
    b.point(fist.x, fist.y, fist.z),
    b.way(-0.15 - 0.5 * cut, Math.sin(tilt), Math.cos(tilt)),
    v(-1, -0.2, 0.2),
    v(0.8, -0.8, -0.3),
  );
  b.rest(
    -1,
    v(0.27 + 0.12 * leap, 1.1 + 0.12 * cut + 0.2 * leap, 0.14 - 0.2 * cut),
    v(-0.5, -0.5, 0.5),
    v(0.8, -0.5, -0.6),
    0.6,
  );
}

/** The bow signalman waves the raider's boats in. */
export function signal(p: Stance, at: DeckStation, beat: Beat, caught: boolean, gait: Tread, feet: Stance['feet']) {
  const b = poser.take(p, beat).stand(at, 0.14, 0.05);
  if (gait.walking > 0) for (const side of ['port', 'starboard'] as const) Object.assign(p.feet[side], feet[side]);
  const sway = wave(beat, 1.36);
  b.look(0.25 * drift(beat, 1, 1.4, 0.3), -0.04);
  b.live().balance();
  p.back.roll += 0.07 * sway;
  p.back.pitch += caught ? 0.1 : 0;
  stride(b, gait);
  b.hang(-1, -0.05);
  b.rest(1, v(0.3 + 0.16 * sway, (caught ? 1.6 : 1.78) - 0.05 * Math.abs(sway), 0.12), v(0, 0, 1), v(1, -0.3, 0), 0.05);
}
