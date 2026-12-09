import { clamp, type ShipAnchor, type Vec3 } from '@aos/contracts';
import gear from '@shared/data/sailing/anchor.json';

export type BowerState = 'stowed' | 'falling' | 'underwater' | 'rising';
export type AnchorWaterEffect = { kind: 'impact' | 'drips'; at: Vec3; age: number };

export interface BowerPose {
  state: BowerState;
  runAge: number | null;
  impactAge: number | null;
  weighAge: number | null;
  eye: Vec3;
  swing: number;
  cable: { from: Vec3; to: Vec3 } | null;
  spray: AnchorWaterEffect | null;
}

function mix(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

export function stowedBower(cathead: Vec3): BowerPose {
  return {
    state: 'stowed',
    runAge: null,
    impactAge: null,
    weighAge: null,
    eye: cathead,
    swing: 0,
    cable: null,
    spray: null,
  };
}

export function fallingBower(
  release: Vec3,
  hawse: Vec3,
  bed: Vec3,
  waterY: number,
  length: number,
  elapsed: number,
): BowerPose {
  const fall = 4.9 * elapsed ** 2;
  const clearance = Math.max(0, release.y - waterY);
  const wet = clamp((fall - clearance) / Math.max(1, waterY - bed.y), 0, 1);
  const eye = { ...mix(release, bed, wet), y: Math.max(bed.y, release.y - fall) };
  const impactSec = Math.sqrt(Math.max(0, clearance - length) / 4.9);
  const age = elapsed - impactSec;
  return {
    runAge: elapsed,
    impactAge: age,
    weighAge: null,
    state: eye.y < waterY - 0.22 ? 'underwater' : 'falling',
    eye,
    swing: clamp(elapsed / 0.48, 0, 1),
    cable: { from: hawse, to: eye },
    spray: age >= 0 && age < 0.76 ? { kind: 'impact', at: { x: release.x, y: waterY, z: release.z }, age } : null,
  };
}

export function weighingBower(
  start: BowerPose,
  cathead: Vec3,
  hawse: Vec3,
  waterY: number,
  length: number,
  anchor: ShipAnchor,
): BowerPose {
  const t = clamp(1 - anchor.weighRemainingSec / gear.weighSec, 0, 1);
  if (t >= 1) return stowedBower(cathead);
  // First heave the cable short, then lift vertically alongside and cat the ring.
  const approach = Math.min(1, t / 0.48);
  const below = { x: cathead.x, y: Math.max(start.eye.y, waterY - length * 0.55), z: cathead.z };
  // An immediate counter-order picks up the iron wherever the crew let go.
  const under = start.state === 'underwater';
  const eye =
    under && t < 0.48
      ? mix(start.eye, below, approach)
      : mix(under ? below : start.eye, cathead, under ? (t - 0.48) / 0.52 : t);
  const swing = start.swing * clamp((1 - t) / 0.25, 0, 1);
  const rising = eye.y > waterY - 0.22;
  return {
    runAge: null,
    impactAge: null,
    weighAge: t * gear.weighSec,
    state: rising ? 'rising' : 'underwater',
    eye,
    swing,
    cable: { from: hawse, to: eye },
    spray:
      rising && eye.y > waterY && t < 0.94
        ? { kind: 'drips', at: { ...eye, y: Math.max(waterY + 0.05, eye.y - length * 0.72) }, age: t * gear.weighSec }
        : null,
  };
}

/** A shallow catenary between the two fairleads. Sag vanishes on a vertical fall. */
export function cablePoint(from: Vec3, to: Vec3, t: number): Vec3 {
  const point = mix(from, to, t);
  const sag = Math.min(0.65, 0.055 * Math.hypot(to.x - from.x, to.z - from.z));
  return { ...point, y: point.y - (sag * (Math.cosh(1) - Math.cosh(2 * t - 1))) / (Math.cosh(1) - 1) };
}
