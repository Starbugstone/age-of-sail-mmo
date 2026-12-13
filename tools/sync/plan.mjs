// Plan evaluation and comparison for the headless sync trial (docs/movement-sync.md#trajectory).
// evaluatePlan is a copy of tools/sailing/trajectory-parity.mjs, which cannot be imported because
// it verifies its fixture at module load. plan.test.mjs replays the shared fixture against this copy.
const TAU = 2 * Math.PI;
const wrap = (h) => ((h % TAU) + TAU) % TAU;

/** ∫0^T e^{(−a + iω)s} ds as [re, im]. */
function integral(a, w, T) {
  const cr = -a;
  const ci = w;
  if (Math.hypot(cr, ci) * T < 1e-6) return [T + (cr * T * T) / 2, (ci * T * T) / 2];
  const e = Math.exp(cr * T);
  const nr = e * Math.cos(ci * T) - 1;
  const ni = e * Math.sin(ci * T);
  const d = cr * cr + ci * ci;
  return [(nr * cr + ni * ci) / d, (ni * cr - nr * ci) / d];
}

function advance(p, leg, T) {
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
    h: wrap(p.h + leg.w * T),
    v: leg.vt + dv * Math.exp(-T / leg.tau),
  };
}

export function evaluatePlan(plan, tMs) {
  const endMs = plan.t0 + plan.legs.reduce((sum, leg) => sum + leg.ms, 0);
  let remaining = Math.min(Math.max(tMs - plan.t0, 0), endMs - plan.t0);
  let p = { ...plan.start };
  for (const leg of plan.legs) {
    if (remaining <= 0) break;
    const ms = Math.min(remaining, leg.ms);
    p = advance(p, leg, ms / 1000);
    remaining -= ms;
  }
  return tMs >= endMs ? { ...p, v: 0, moving: false } : { ...p, moving: true };
}

/** Smallest absolute angle between two headings, in degrees (0–180). */
export function headingGapDeg(h1, h2) {
  const d = Math.abs(wrap(h1) - wrap(h2));
  return (Math.min(d, TAU - d) * 180) / Math.PI;
}

export const radToDeg = (h) => (wrap(h) * 180) / Math.PI;

/** Distance in metres and heading gap in degrees between two poses. */
export function poseGap(a, b) {
  return { m: Math.hypot(a.x - b.x, a.z - b.z), deg: headingGapDeg(a.h, b.h) };
}

/** Gap between two plans evaluated at the same server instant. */
export function planGapAt(planA, planB, tMs) {
  return poseGap(evaluatePlan(planA, tMs), evaluatePlan(planB, tMs));
}

/** Gap between two views of one ship: each side evaluates its plan at its own estimate of server time. */
export function viewGap(truthPlan, truthServerMs, seenPlan, seenServerMs) {
  return poseGap(evaluatePlan(truthPlan, truthServerMs), evaluatePlan(seenPlan, seenServerMs));
}

/** Orders plans by (epoch, rev). Negative when a is older than b. */
export function comparePlanKeys(a, b) {
  return a.epoch - b.epoch || a.rev - b.rev;
}

/** Structural problems of one plan, as short strings. Empty when the plan is well formed. */
export function planProblems(plan) {
  const problems = [];
  if (!plan || !Array.isArray(plan.legs) || !plan.start) return ['not a plan'];
  const sum = plan.legs.reduce((s, leg) => s + leg.ms, 0);
  if (plan.endMs !== plan.t0 + sum) problems.push(`endMs ${plan.endMs} != t0 + legs ${plan.t0 + sum}`);
  for (const [i, leg] of plan.legs.entries()) {
    if (!Number.isInteger(leg.ms) || leg.ms <= 0) problems.push(`leg ${i} ms ${leg.ms}`);
    if (!(leg.tau > 0)) problems.push(`leg ${i} tau ${leg.tau}`);
  }
  if (!(plan.start.h >= 0 && plan.start.h < TAU)) problems.push(`start heading ${plan.start.h}`);
  return problems;
}

/**
 * The plans one observer receives for one ship, in arrival order. accept() classifies each arrival:
 * first, newer, same, regressed (an older (epoch, rev) after a newer one) or mutated (same key,
 * different trajectory). Regressed and mutated plans are counted and not adopted.
 */
export class PlanStream {
  plan = null;
  violations = [];
  switches = [];

  accept(plan, receivedServerMs) {
    if (this.plan === null) {
      this.plan = plan;
      return { kind: 'first' };
    }
    const order = comparePlanKeys(plan, this.plan);
    if (order < 0) {
      this.violations.push({ kind: 'regressed', had: key(this.plan), got: key(plan), receivedServerMs });
      return { kind: 'regressed' };
    }
    if (order === 0) {
      if (trajectoryKey(plan) !== trajectoryKey(this.plan)) {
        this.violations.push({ kind: 'mutated', had: key(this.plan), got: key(plan), receivedServerMs });
        return { kind: 'mutated' };
      }
      return { kind: 'same' };
    }
    const previous = this.plan;
    this.plan = plan;
    // atT0 is the server's own continuity; atReceipt is what a viewer drawing the old plan must blend away.
    const change = {
      from: key(previous),
      to: key(plan),
      receivedServerMs,
      ageMs: receivedServerMs - plan.t0,
      atT0: planGapAt(previous, plan, plan.t0),
      atReceipt: planGapAt(previous, plan, receivedServerMs),
    };
    this.switches.push(change);
    return { kind: 'newer', previous, change };
  }
}

const key = (plan) => ({ epoch: plan.epoch, rev: plan.rev });
const trajectoryKey = (plan) => JSON.stringify([plan.t0, plan.start, plan.legs]);
