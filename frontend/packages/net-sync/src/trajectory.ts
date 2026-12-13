/**
 * Closed-form evaluation of a server-approved plan (docs/movement-sync.md#trajectory).
 * Mirror of the PHP evaluator and of tools/sailing/trajectory-parity.mjs: keep all three in step.
 */
import { wrapAngle } from './angles';
import type { Leg, PlanStart } from './protocol';

/** The part of a plan that decides where the ship is. */
export interface PlanPath {
  t0: number;
  start: PlanStart;
  legs: readonly Leg[];
}

export interface TrajectoryPose {
  x: number;
  z: number;
  /** Radians clockwise from north in [0, 2π). */
  h: number;
  /** Water speed, m/s. 0 once the plan has ended. */
  v: number;
  /** False at or after the plan's end. */
  moving: boolean;
}

/** ∫0^T e^{(−a + iω)s} ds as [re, im]. */
function integral(a: number, w: number, T: number): [number, number] {
  const cr = -a;
  const ci = w;
  if (Math.hypot(cr, ci) * T < 1e-6) return [T + (cr * T * T) / 2, (ci * T * T) / 2];
  const e = Math.exp(cr * T);
  const nr = e * Math.cos(ci * T) - 1;
  const ni = e * Math.sin(ci * T);
  const d = cr * cr + ci * ci;
  return [(nr * cr + ni * ci) / d, (ni * cr - nr * ci) / d];
}

function advance(p: PlanStart, leg: Leg, T: number): PlanStart {
  const [r0, i0] = integral(0, leg.w, T);
  const [r1, i1] = integral(1 / leg.tau, leg.w, T);
  const dv = p.v - leg.vt;
  const sr = leg.vt * r0 + dv * r1;
  const si = leg.vt * i0 + dv * i1;
  const c = Math.cos(p.h);
  const s = Math.sin(p.h);
  return {
    x: p.x + leg.s * (s * sr + c * si),
    z: p.z + leg.s * (c * sr - s * si),
    h: wrapAngle(p.h + leg.w * T),
    v: leg.vt + dv * Math.exp(-T / leg.tau),
  };
}

/** Server time at which the plan stops: `t0 + Σ legs[].ms`. */
export function planEndMs(plan: PlanPath): number {
  return plan.t0 + plan.legs.reduce((sum, leg) => sum + leg.ms, 0);
}

/**
 * Pose of the ship at server time `tMs`. Time is clamped to the plan: before `t0` the ship sits at
 * the start pose, and from the end on it holds the final pose at speed 0. It never extrapolates.
 */
export function evaluatePlan(plan: PlanPath, tMs: number): TrajectoryPose {
  const endMs = planEndMs(plan);
  let remaining = Math.min(Math.max(tMs - plan.t0, 0), endMs - plan.t0);
  let p: PlanStart = { x: plan.start.x, z: plan.start.z, h: plan.start.h, v: plan.start.v };
  for (const leg of plan.legs) {
    if (remaining <= 0) break;
    const ms = Math.min(remaining, leg.ms);
    p = advance(p, leg, ms / 1000);
    remaining -= ms;
  }
  return tMs >= endMs ? { ...p, v: 0, moving: false } : { ...p, moving: true };
}
