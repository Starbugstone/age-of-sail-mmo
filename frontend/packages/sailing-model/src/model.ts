/**
 * Portable horizontal sailing model. Pure TypeScript: no Babylon, DOM or wall clock.
 * Written so it can be ported line-for-line to PHP for server-side validation.
 * Owner: sea & physics. Baseline implementation; tune against the art/sailing doc.
 */
import {
  angleDelta,
  clamp,
  headingToVector,
  wrapAngle,
  type HelmInput,
  type HullDefinition,
  type ShipMotionState,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';

export interface SailingConditions {
  readonly hull: HullDefinition;
  readonly wind: WindState;
  /** 0 = empty, 1 = full cargo. */
  readonly loadFraction: number;
  readonly world?: WorldQuery;
}

const SAIL_POWER: Record<HelmInput['sails'], number> = { furled: 0, reefed: 0.6, full: 1 };

/** Interpolated polar speed factor for a true wind angle (0 = head to wind, π = dead downwind). */
export function polarFactor(hull: HullDefinition, twaRad: number): number {
  const deg = Math.abs((twaRad * 180) / Math.PI);
  const { twaDeg, speedFactor } = hull.polar;
  for (let i = 1; i < twaDeg.length; i++) {
    const a = twaDeg[i - 1]!;
    const b = twaDeg[i]!;
    if (deg <= b) {
      const t = (deg - a) / (b - a || 1);
      return speedFactor[i - 1]! + (speedFactor[i]! - speedFactor[i - 1]!) * t;
    }
  }
  return speedFactor[speedFactor.length - 1] ?? 0;
}

/** True wind angle off the bow, 0..π. */
export function trueWindAngle(headingRad: number, wind: WindState): number {
  return Math.abs(angleDelta(headingRad, wind.fromRad));
}

export function currentDraft(hull: HullDefinition, loadFraction: number): number {
  return hull.draftEmptyM + (hull.draftLoadedM - hull.draftEmptyM) * clamp(loadFraction, 0, 1);
}

/** Advance one fixed step. Deterministic for identical inputs. */
export function stepShip(
  state: ShipMotionState,
  input: HelmInput,
  cond: SailingConditions,
  dtSec: number,
): ShipMotionState {
  const { hull, wind } = cond;
  const load = clamp(cond.loadFraction, 0, 1);
  const twa = trueWindAngle(state.headingRad, wind);
  const fill = polarFactor(hull, twa) > 0 ? SAIL_POWER[input.sails] : 0;

  // Target speed from polar, sail plan and cargo. Heavier ships are a little slower and much lazier.
  const target = Math.min(
    hull.maxSpeedMs,
    polarFactor(hull, twa) * wind.speedMs * SAIL_POWER[input.sails] * (1 - 0.12 * load),
  );
  const tau = hull.accelTimeSec * (1 + 0.6 * load) * (target < state.speedMs ? 0.7 : 1);
  let speed = state.speedMs + (target - state.speedMs) * (1 - Math.exp(-dtSec / tau));

  // Rudder authority grows with speed; a little steerage way remains when nearly stopped.
  const authority = clamp(0.15 + speed / (0.35 * hull.maxSpeedMs), 0, 1);
  const yawTarget = (clamp(input.rudder, -1, 1) * hull.maxYawRateRadS * authority) / (1 + 0.4 * load);
  const maxDeltaYaw = (hull.yawAccelRadS2 / (1 + 0.5 * load)) * dtSec;
  const yawRate = state.yawRateRadS + clamp(yawTarget - state.yawRateRadS, -maxDeltaYaw, maxDeltaYaw);
  const heading = wrapAngle(state.headingRad + yawRate * dtSec);

  const dir = headingToVector(heading);
  const next = { x: state.pos.x + dir.x * speed * dtSec, z: state.pos.z + dir.z * speed * dtSec };

  let grounded = false;
  let pos = next;
  if (cond.world && cond.world.elevationAt(next.x, next.z) > -currentDraft(hull, load)) {
    grounded = true;
    pos = state.pos;
    speed = 0;
  }

  return {
    pos,
    headingRad: heading,
    speedMs: speed,
    yawRateRadS: yawRate,
    sails: input.sails,
    sailFill: fill,
    grounded,
  };
}
