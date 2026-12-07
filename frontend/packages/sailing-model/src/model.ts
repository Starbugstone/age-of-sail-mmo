/**
 * Portable horizontal sailing model. Pure TypeScript: no Babylon, DOM or wall clock.
 * Written so it can be ported line-for-line to PHP for server-side validation.
 * The true-wind polar and displacement belong to the hull definition.
 */
import {
  angleDelta,
  draftAtCargoMass,
  clamp,
  headingToVector,
  wrapAngle,
  type HelmInput,
  type HullDefinition,
  type ShipMotionState,
  type SeaStateId,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';

import { shallowest, squatAt, terrainContact } from './contact';
import weather from '@shared/data/ocean/weather.json';

export interface SailingConditions {
  readonly seaState?: SeaStateId;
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
  return draftAtCargoMass(hull, hull.cargoCapacityKg * clamp(loadFraction, 0, 1));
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
  const polar = polarFactor(hull, twa);
  const area = SAIL_POWER[input.sails];
  const fillTarget = area * clamp(polar / 0.22, 0, 1);
  const fill = state.sailFill + (fillTarget - state.sailFill) * -Math.expm1(-dtSec / 1.8);
  const massRatio = 1 + (load * hull.cargoCapacityKg) / hull.massEmptyKg;
  const gale = clamp((wind.speedMs - 12) / 10, 0, 1);
  const efficiency = input.sails === 'full' ? 1 - 0.48 * gale : 1 - 0.12 * gale;

  // Target speed from polar, sail plan and cargo. Heavier ships are a little slower and much lazier.
  const seaSpeed = weather.passageSpeedFactor[cond.seaState ?? 'breeze'];
  const draft = currentDraft(hull, load);
  const depth = cond.world ? shallowest(cond.world, hull, state.pos, state.headingRad).depth : Infinity;
  const clearance = depth - draft - squatAt(state.speedMs, depth, draft);
  const shoalFactor = 0.32 + 0.68 * clamp(clearance / (2 * draft), 0, 1);
  const target =
    shoalFactor *
    seaSpeed *
    ((Math.min(hull.maxSpeedMs, polar * wind.speedMs * area) * efficiency) / Math.pow(massRatio, 0.22));
  const tau = hull.accelTimeSec * (1 + 0.65 * (massRatio - 1)) * (target < state.speedMs ? 1.2 : 1);
  let speed = state.speedMs + (target - state.speedMs) * (1 - Math.exp(-dtSec / tau));

  if (clearance < 0.12) speed *= Math.exp(-dtSec * 0.8);

  // Rudder authority grows with speed; a little steerage way remains when nearly stopped.
  const authority = clamp((state.grounded || state.scraping ? 0.32 : 0.04) + speed / (0.49 * hull.maxSpeedMs), 0, 1);
  const yawTarget = (clamp(input.rudder, -1, 1) * hull.maxYawRateRadS * authority) / (1 + 0.27 * load);
  const maxDeltaYaw = (hull.yawAccelRadS2 / (1 + 0.32 * load)) * dtSec;
  const yawRate = state.yawRateRadS + clamp(yawTarget - state.yawRateRadS, -maxDeltaYaw, maxDeltaYaw);
  const heading = wrapAngle(state.headingRad + yawRate * dtSec);

  const dir = headingToVector(heading);
  const next = { x: state.pos.x + dir.x * speed * dtSec, z: state.pos.z + dir.z * speed * dtSec };

  const motion = {
    pos: next,
    headingRad: heading,
    speedMs: speed,
    yawRateRadS: yawRate,
    sails: input.sails,
    sailFill: fill,
    grounded: false,
  };
  return cond.world ? terrainContact(cond.world, hull, state, motion, draft, dtSec) : motion;
}
