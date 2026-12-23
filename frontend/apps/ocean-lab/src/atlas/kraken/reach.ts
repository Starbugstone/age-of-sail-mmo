import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { angleDelta, clamp, smooth, type Vec2 } from '@aos/contracts';
import tuning from '@shared/data/pve/kraken.json';
import type { Stage } from './action';
import { IMPACT_SEC } from './choreography';
import { gripTug } from './grip';
import { BRIG, fromHull, railHeight, type Hull, type Ship } from './hull';

const wrist = tuning.choreography.wrist;
const WRIST_M = Math.hypot(wrist.x, wrist.z);
const WRIST_BEARING = Math.atan2(wrist.x, wrist.z);
/** Mantle to rail as the blow lands. A grab closes further to spare a coil. */
const RANGE = { slam: 28.5, grab: 27.8 };
/** Mantle to keel, as close as the free arms can swim beside her. */
const ROOM_M = 29.5;
const LUNGE = { back: -4, forward: 13 };

/** The arm lets go of the hull on this rig second. */
export function letGoAt(s: Stage) {
  if (s.holdUntil !== undefined) return Math.max(IMPACT_SEC + 0.25, s.holdUntil);
  return s.aim.struck ? IMPACT_SEC + (s.kind === 'grab' ? 0.55 : 0.36) : undefined;
}

/** Rig seconds since a pass was cut short, or before that, negative. */
function cut(s: Stage) {
  if (s.exitFrom !== undefined) return s.exitAge;
  if (s.releasedAt !== undefined && s.releasedAt < IMPACT_SEC) return s.second - s.releasedAt;
  return -1;
}

/** The arm keeps its own time through an exit, when the body goes straight to the dive. */
const armTime = (s: Stage) => (s.exitFrom === undefined ? s.second : s.exitFrom + s.exitAge);

function strikes(s: Stage) {
  return s.kind !== 'dive' && (s.releasedAt ?? Infinity) >= IMPACT_SEC && (s.exitFrom ?? Infinity) >= IMPACT_SEC;
}

/** How hard the hook is hauling, 0 when nothing is caught. */
export function strain(s: Stage, lag = 0) {
  if (s.holdFrom === undefined || s.holdUntil === undefined) return 0;
  const t = armTime(s);
  const age = (Math.min(t, s.holdUntil) - s.holdFrom) / s.pace - lag;
  return gripTug(age) * smooth((t - IMPACT_SEC) / 0.4) * (1 - smooth((t - s.holdUntil) / 0.5));
}

export interface Footing {
  /** World metres from the breach. */
  x: number;
  z: number;
  yaw: number;
  /** The full throw and its timing, for water already shed along the way. */
  peakX: number;
  peakZ: number;
  gaze: number;
  turn: number;
  back: number;
}

/** Turn to face the ship, then throw the whole body at the landing point. The
 * committed breach stays where it is: this only moves the drawn creature. */
export function footing(s: Stage): Footing {
  const { anchor, aim } = s;
  const over = cut(s);
  const ended = over < 0 ? 1 : 1 - smooth(over / 1.6);
  const t = over >= 0 && s.exitFrom !== undefined ? s.exitFrom : s.second;
  const release = letGoAt(s);
  const back = release === undefined ? 18.1 : Math.max(18, release + 0.15);
  const strike = s.kind === 'dive' ? 0 : ended * smooth((t - 14.9) / 2.2) * (1 - smooth((t - back - 0.5) / 2.6));
  const watch = ended * smooth((t - 3.2) / 3) * (1 - smooth((t - 22.4) / 1.7));

  const goal = landing(s);
  const range = Math.hypot(goal.x, goal.z);
  const bearing = Math.atan2(goal.x, goal.z);
  const turn = strikeTurn(s);
  const wanted = s.kind === 'dive' ? WRIST_M : WRIST_M + (RANGE[s.kind] - WRIST_M) * aim.hit;
  const lunge = clamp(range - wanted, LUNGE.back, LUNGE.forward);
  const thrown = s.kind === 'dive' ? 0 : ended * smooth((t - 16.05) / 1.38) * (1 - smooth((t - back) / 2.5));
  // Haul against the hook, never towards the ship.
  let reach = lunge * thrown - 1.25 * strain(s);
  // The keel may sail to within the clearance of the breach. Give way.
  const sin = Math.sin(bearing),
    cos = Math.cos(bearing);
  const dx = aim.ship.pos.x - anchor.x,
    dz = aim.ship.pos.z - anchor.z;
  for (let i = 0; i < 26 && reach > 0; i++) {
    if (Math.hypot(dx - sin * reach, dz - cos * reach) >= tuning.clearanceM) break;
    reach = Math.max(0, reach - 0.5);
  }
  // The free arms trail wide. Shy off from a hull that brushes past.
  const px = sin * reach,
    pz = cos * reach;
  const gap = Math.hypot(dx - px, dz - pz) || 1;
  const shy = smooth((s.second - 2.6) / 2) * (1 - smooth((s.second - 24.4) / 2)) * clamp(ROOM_M - gap, 0, 9);
  return {
    x: px - (shy * (dx - px)) / gap,
    z: pz - (shy * (dz - pz)) / gap,
    yaw: aim.gaze * watch * (1 - strike) + turn * strike,
    peakX: s.kind === 'dive' ? 0 : sin * lunge * ended,
    peakZ: s.kind === 'dive' ? 0 : cos * lunge * ended,
    gaze: aim.gaze * ended,
    turn: s.kind === 'dive' ? aim.gaze * ended : turn * ended,
    back,
  };
}

/** The turn of the whole creature as a missed blow lands. */
export function strikeTurn(s: Stage) {
  const goal = landing(s);
  return angleDelta(s.anchor.bearing + WRIST_BEARING, Math.atan2(goal.x, goal.z));
}

/** Where the blow meets the sea or the hull, relative to the breach. */
export function landing(s: Stage): Vec2 {
  const { aim, anchor } = s;
  return {
    x: aim.open.x + (aim.contact.x - aim.open.x) * aim.hit - anchor.x,
    z: aim.open.z + (aim.contact.z - aim.open.z) * aim.hit - anchor.z,
  };
}

/** The drawn hull, in scene metres, with its attitude from the last frame. */
export interface Deck extends Ship {
  heaveM: number;
  rollRad: number;
  pitchRad: number;
}

type Point = [number, number, number];

function curve(a: Vector3, b: Vector3, c: Vector3, d: Vector3, t: number, out: Vector3) {
  const p = t * ((2 - t) * t - 1),
    q = t * t * (3 * t - 5) + 2,
    r = t * ((4 - 3 * t) * t + 1),
    s = (t - 1) * t * t;
  out.set(
    0.5 * (a.x * p + b.x * q + c.x * r + d.x * s),
    0.5 * (a.y * p + b.y * q + c.y * r + d.y * s),
    0.5 * (a.z * p + b.z * q + c.z * r + d.z * s),
  );
}

/** A smooth path through its points. Joints of fixed length walk along it, so
 * no pose can stretch the arm: a spare length always runs out along the tail. */
class Path {
  private p: Vector3[] = [];
  private face: Vector3[] = [];
  private count = 0;
  private knots: Vector3[] = [];
  private cups: Vector3[] = [];
  private used = 0;
  begin() {
    this.used = 0;
  }
  add(p: Vector3, cup: Vector3) {
    const i = this.used++;
    (this.knots[i] ??= new Vector3()).copyFrom(p);
    (this.cups[i] ??= new Vector3()).copyFrom(cup);
  }
  close() {
    const steps = 7;
    this.count = 0;
    for (let i = 0; i < this.used - 1; i++) {
      const a = this.knots[Math.max(0, i - 1)]!,
        b = this.knots[i]!,
        c = this.knots[i + 1]!,
        d = this.knots[Math.min(this.used - 1, i + 2)]!;
      for (let k = 0; k < steps + (i === this.used - 2 ? 1 : 0); k++) {
        const j = this.count++;
        curve(a, b, c, d, k / steps, (this.p[j] ??= new Vector3()));
        Vector3.LerpToRef(this.cups[i]!, this.cups[i + 1]!, k / steps, (this.face[j] ??= new Vector3()));
      }
    }
  }
  /** Lay straight links end to end along the path. */
  walk(lengths: readonly number[], along: Vector3[], cups: Vector3[]) {
    const at = scratch.at.copyFrom(this.p[0]!);
    let j = 1;
    for (let i = 0; i < lengths.length; i++) {
      const length = lengths[i]!;
      while (j < this.count - 1 && Vector3.DistanceSquared(this.p[j]!, at) < length * length) j++;
      // Where the segment leaves a sphere of one link around the last joint.
      const a = this.p[j - 1]!,
        b = this.p[j]!;
      b.subtractToRef(a, scratch.d);
      a.subtractToRef(at, scratch.e);
      const qa = scratch.d.lengthSquared();
      const qb = 2 * Vector3.Dot(scratch.d, scratch.e);
      const qc = scratch.e.lengthSquared() - length * length;
      const u = qa > 1e-9 ? (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa) : 1;
      const next = scratch.next.copyFrom(a).addInPlace(scratch.d.scaleInPlace(Math.max(0, u)));
      next.subtractToRef(at, along[i]!).normalize();
      cups[i]!.copyFrom(this.face[j]!);
      at.addInPlace(scratch.d.copyFrom(along[i]!).scaleInPlace(length));
    }
  }
}
const scratch = { at: new Vector3(), d: new Vector3(), e: new Vector3(), next: new Vector3() };

// Raised between the head and the ship, against open sea and sky, with the tip
// cocked back. In metres from the creature's feet, facing -Z.
const RAISED: Point[] = [
  [4.6, 3, -9],
  [6, 8, -12.4],
  [7, 13.7, -13.4],
  [7.3, 19, -11.8],
  [6.4, 23, -8.2],
  [5.4, 23.6, -5],
  [5.5, 21.6, -3.2],
  [6.7, 20.2, -4.8],
];
// Low and to the side, an open hook with the cups turned to the ship.
const COCKED: Point[] = [
  [6.4, 2.6, -9],
  [11.4, 4.5, -12],
  [16.4, 6, -15.6],
  [19.4, 6.8, -20.4],
  [18.6, 6.6, -25],
  [14.8, 5.8, -26],
  [12.6, 5, -23.2],
  [14.6, 4.6, -21],
];
/** Over the rail, on to the deck edge: outboard, up, along the hull. */
const SLAMMED: Point[] = [
  [0, 0.5, 0],
  [-1.2, 0.42, 0.1],
  [-2.2, 0, 0.5],
  [-2.8, -0.12, 1.4],
  [-2.7, 0, 2.5],
  [-2.2, 0.3, 3.4],
];
/** Two bights around the rail, never through the planking below it. */
const COILED: Point[] = [
  [1.25, -0.5, -0.2],
  [0.8, 0, 0.6],
  [0, 0.68, 1.15],
  [-0.8, 0.12, 1.85],
  [-0.7, 0.02, 2.75],
  [0, 0.56, 3.3],
  [0.72, -0.2, 3.8],
  [0.62, -1, 4.4],
  [0.4, -1.5, 5.2],
  [0.45, -1.3, 6.2],
];
const SPARE = { slam: 3.2, grab: 7.2 };

/** Re-pose the striking arm over the authored take. */
export function createReach(skeleton: Skeleton, root: TransformNode, seek: (t: number) => void, hull: Hull = BRIG) {
  const node = (name: string) => skeleton.bones.find((b) => b.name === name)!.getTransformNode()!;
  const links = Array.from({ length: 22 }, (_, i) => node('Hunter.L.' + String(i).padStart(2, '0')));
  const crown = node('Crown');
  const lengths = links.map((_, i) => (i < links.length - 1 ? links[i + 1]!.position.length() : 0.7));
  const total = lengths.reduce((a, b) => a + b, 0);
  const vectors = () => links.map(() => new Vector3());
  const quats = () => links.map(() => new Quaternion());
  const along = vectors(),
    cups = vectors();
  const wind = quats(),
    grip = quats(),
    authored = quats(),
    take = quats();
  // The arm lifts off the hull into its own flourish, clear of the sea.
  seek(19.05);
  const lifted = links.map((l) => l.rotationQuaternion!.clone());
  const path = new Path();
  const inverse = Matrix.Identity();
  const point = new Vector3(),
    cup = new Vector3(),
    shoulder = new Vector3(),
    first = new Vector3(),
    x = new Vector3(),
    y = new Vector3(),
    z = new Vector3();
  const chain = new Quaternion(),
    parent = new Quaternion(),
    unparent = new Quaternion();

  /** Frames for each link, in the skeleton's own space. */
  function frames(out: Quaternion[]) {
    path.close();
    path.walk(lengths, along, cups);
    for (let i = 0; i < links.length; i++) {
      Vector3.TransformNormalToRef(along[i]!, inverse, y);
      Vector3.TransformNormalToRef(cups[i]!, inverse, z);
      y.normalize();
      z.scaleInPlace(-1);
      z.subtractInPlace(x.copyFrom(y).scaleInPlace(Vector3.Dot(z, y)));
      if (z.lengthSquared() < 1e-6) z.set(y.y, y.z, y.x);
      z.normalize();
      Vector3.CrossToRef(y, z, x);
      Quaternion.RotationQuaternionFromAxisToRef(x, y, z, out[i]!);
    }
  }

  function windup(s: Stage, t: number) {
    const slam = s.kind === 'slam';
    const world = root.getWorldMatrix();
    path.begin();
    path.add(shoulder, cup.set(0, -1, 0));
    // Rear back and hang there for a breath before the throw.
    const rear = smooth((t - 15.2) / 1.1);
    const sway = Math.sin(t * 2.1) * 0.5;
    const points = slam ? RAISED : COCKED;
    let spare = 0;
    if (!slam) {
      // Keep the hook short of the bowsprit when the bow lies this way.
      const c = Math.cos(s.anchor.bearing + root.rotation.y),
        k = Math.sin(s.anchor.bearing + root.rotation.y);
      for (const end of [-0.52, -0.2, 0.2, 0.45, 0.69]) {
        const p = fromHull(s.aim.ship, { x: 0, z: end * hull.lengthM });
        const dx = p.x - s.anchor.x,
          dz = p.z - s.anchor.z;
        spare = Math.max(spare, 14 - Math.hypot(dx * c - dz * k - 16, dx * k + dz * c + 23));
      }
      spare = clamp(spare, 0, 11);
    }
    for (let i = 0; i < points.length; i++) {
      const u = (i + 1) / points.length;
      const [px, py, pz] = points[i]!;
      if (slam) point.set(px + sway * u, py + rear * u * 0.8, pz + 3.4 * rear * u * u);
      else
        point.set(px + (2.2 * rear + 0.35 * spare) * u, py + 0.6 * sway * u + rear * u, pz + (spare + 1.6 * rear) * u);
      Vector3.TransformCoordinatesToRef(point, world, point);
      if (slam) cup.set(0, -0.2, -1);
      else cup.set(-0.55, -0.12, -0.83);
      Vector3.TransformNormalToRef(cup, world, cup);
      path.add(point, cup);
    }
    frames(wind);
  }

  function grasp(s: Stage, origin: Vec2, deck: Deck | undefined) {
    const { rail, contact, ship } = s.aim;
    const side = rail.x < 0 ? -1 : 1;
    const h = deck?.headingRad ?? ship.headingRad;
    const c = Math.cos(h),
      k = Math.sin(h);
    // Rows of the hull's axes on the sea: starboard, then the bow.
    const nx = side * c,
      nz = -side * k;
    // Run the coil towards the waist, away from the head rails.
    const way = rail.z > 0 ? -1 : 1;
    const tx = way * k,
      tz = way * c;
    const roll = deck?.rollRad ?? 0,
      pitch = deck?.pitchRad ?? 0;
    const y0 = railHeight(rail.z, hull);
    const top = (deck?.heaveM ?? 0) + y0 - roll * rail.x + pitch * rail.z;
    // Heeling carries the rail outboard.
    const lean = side * roll * y0;
    const cx = contact.x - origin.x + nx * lean,
      cz = contact.z - origin.z + nz * lean;
    const slam = s.kind === 'slam' || s.holdUntil === undefined;
    const points = slam ? SLAMMED : COILED;
    const place = ([out, up, on]: Point) =>
      point.set(cx + nx * out + tx * on, top + up - side * roll * out + way * pitch * on, cz + nz * out + tz * on);
    first.copyFrom(place(points[0]!));
    path.begin();
    path.add(shoulder, cup.set(0, -1, 0));
    const dx = first.x - shoulder.x,
      dy = first.y - shoulder.y,
      dz = first.z - shoulder.z;
    const span = Math.max(4, Math.hypot(dx, dy, dz));
    // Bow upwards by the length to spare. A hauling body draws it straight.
    const loose = total - SPARE[slam ? 'slam' : 'grab'] - span;
    const rise = clamp(Math.sqrt(Math.max(0, 0.375 * span * loose)), 0.9, 9);
    for (const v of [0.18, 0.38, 0.6, 0.82]) {
      const lift = rise * 4 * v * (1 - v);
      point.set(shoulder.x + dx * v, shoulder.y + dy * v + lift, shoulder.z + dz * v);
      path.add(point, cup.set(0, -1, 0));
    }
    for (const p of points) {
      place(p);
      // Cups press on the timber: down on the rail, inwards on either face.
      const over = clamp(p[0], -1, 1);
      cup.set(-nx * over, -1 + 0.6 * Math.abs(over), -nz * over);
      path.add(point, cup);
    }
    // Whatever is left curls up off the deck.
    path.add(point.addInPlaceFromFloats(tx * 1.4, 0.7, tz * 1.4), cup);
    path.add(point.addInPlaceFromFloats(tx * 0.6 + nx * 0.4, 1.5, tz * 0.6 + nz * 0.4), cup);
    path.add(point.addInPlaceFromFloats(-tx * 1.1, 1.2, -tz * 1.1), cup);
    frames(grip);
  }

  return (s: Stage, origin: Vec2, deck?: Deck) => {
    const over = cut(s);
    const t = armTime(s);
    const release = letGoAt(s);
    const lands = strikes(s);
    const from = s.kind === 'slam' ? 14.1 : 12.2;
    if (s.kind === 'dive' || t < from || (release === undefined ? t > 17.7 && s.aim.hit < 0.01 : t > release + 2.4))
      return;
    const ended = lands || over < 0 ? 1 : 1 - smooth(over / 1.1);
    if (ended <= 0) return;

    root.computeWorldMatrix(true);
    const armature = (crown.parent as TransformNode).computeWorldMatrix(true);
    armature.invertToRef(inverse);
    crown.computeWorldMatrix(true);
    links[0]!.computeWorldMatrix(true);
    shoulder.copyFrom(links[0]!.getAbsolutePosition());

    // World frames of the take, shoulder to tip.
    chain.copyFrom(crown.rotationQuaternion!);
    const lift = release !== undefined && t < 19.05;
    for (let i = 0; i < links.length; i++) {
      take[i]!.copyFrom(lift && t > IMPACT_SEC ? lifted[i]! : links[i]!.rotationQuaternion!);
      chain.multiplyToRef(take[i]!, authored[i]!);
      chain.copyFrom(authored[i]!);
    }
    const early = Math.min(t, 17.4);
    const raise = smooth((t - from) / (s.kind === 'slam' ? 1.5 : 2.3));
    if (t < 17.75) windup(s, early);
    const reaching = lands && s.aim.hit > 0.001 && t > 16.2;
    if (reaching) grasp(s, origin, deck);

    parent.copyFrom(crown.rotationQuaternion!);
    for (let i = 0; i < links.length; i++) {
      const u = i / (links.length - 1);
      // The shoulder goes first and the tip cracks over last.
      const fall = smooth((t - 16.38 - 0.27 * u) / 0.78);
      const q = authored[i]!;
      const up = ended * raise * (1 - fall);
      if (up > 0) Quaternion.SlerpToRef(q, wind[i]!, up, q);
      if (reaching) {
        const hold = s.aim.hit * fall;
        if (hold > 0) Quaternion.SlerpToRef(q, grip[i]!, hold, q);
      }
      parent.conjugateToRef(unparent);
      const local = links[i]!.rotationQuaternion!;
      unparent.multiplyToRef(q, local);
      parent.copyFrom(q);
      // Unroll joint by joint. Neighbouring links differ by little, so no
      // joint can choose the long way round halfway through.
      if (release !== undefined && t > release)
        Quaternion.SlerpToRef(local, take[i]!, smooth((t - release - 0.3 * u) / 1.7), local);
    }
  };
}
