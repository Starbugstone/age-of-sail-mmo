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
  sweepsOrdered,
  wrapAngle,
  type HelmInput,
  type HullDefinition,
  type ShipMotionState,
  type SeaStateId,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';

import { advanceSweeps } from './rowing';
import { cruisingYawRate, smoothWeight, travelScale, yawAcceleration } from './turning';
import { stepAtAnchor } from './anchor';
import { bottomDrag, shallowest, squatAt, terrainContact } from './contact';
import weather from '@shared/data/ocean/weather.json';
import voyage from '@shared/data/sailing/voyage.json';
import movement from '@shared/data/sailing/movement.json';

export const VOYAGE_SCALE = voyage.groundScale;

export interface SailingConditions {
  /** Opposed sweeps turn a near-stationary ship without forward thrust. */
  readonly backOars?: boolean;
  readonly seaState?: SeaStateId;
  readonly hull: HullDefinition;
  readonly wind: WindState;
  /** 0 = empty, 1 = full cargo. */
  readonly loadFraction: number;
  readonly world?: WorldQuery;
}

const SAIL_POWER: Record<HelmInput['sails'], number> = { furled: 0, reefed: 0.6, full: 1 };

/**
 * Wind speed the sails drive with. Real light air would leave ships crawling, so the speed is
 * lifted to at least sailingWindFloorMs and the lift fades linearly to nothing at
 * sailingWindFullMs. Direction is untouched; sea state, gale and drift keep the real speed.
 */
export function sailingWindMs(realMs: number): number {
  const floor = voyage.sailingWindFloorMs;
  const full = voyage.sailingWindFullMs;
  const real = Math.max(0, realMs);
  return real >= full ? real : floor + (1 - floor / full) * real;
}

/** The same wind with its speed lifted for sailing, for sails, heel and the helm display. */
export function sailingWind<W extends WindState>(wind: W): W {
  return { ...wind, speedMs: sailingWindMs(wind.speedMs) };
}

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

export function polarNoGoHalfAngle(polar: HullDefinition['polar']): number {
  const first = polar.speedFactor.findIndex((factor) => factor > 0);
  return first === -1 ? Math.PI : ((polar.twaDeg[first - 1] ?? 0) * Math.PI) / 180;
}

/** Deep-water equilibrium for the given polar factor. Step and tack recovery share this target. */
export function passageTarget(cond: SailingConditions, sails: HelmInput['sails'], polar: number): number {
  const { hull, wind } = cond;
  const massRatio = 1 + (clamp(cond.loadFraction, 0, 1) * hull.cargoCapacityKg) / hull.massEmptyKg;
  const gale = smoothWeight((wind.speedMs - 12) / 10);
  const efficiency = sails === 'full' ? 1 - 0.48 * gale : 1 - 0.12 * gale;
  return (
    (weather.passageSpeedFactor[cond.seaState ?? 'breeze'] *
      efficiency *
      Math.min(hull.maxSpeedMs, polar * sailingWindMs(wind.speedMs) * SAIL_POWER[sails])) /
    Math.pow(massRatio, 0.22)
  );
}

function inertiaFactor(massRatio: number): number {
  return 1 + 0.65 * (massRatio - 1);
}

function responseTimeSec(hull: HullDefinition, inertia: number, sails: HelmInput['sails'], slowing: boolean): number {
  const coast = hull.coastTimeSec * (sails === 'furled' ? voyage.furledCoastFactor : 1);
  return (slowing ? coast : hull.accelTimeSec) * inertia;
}

/** Straight run-out under furled canvas. Integral of the same exponential decay as stepShip. */
export function stoppingDistanceM(ship: ShipMotionState, cond: SailingConditions, stopSpeedMs: number): number {
  const { hull } = cond;
  const massRatio = 1 + (clamp(cond.loadFraction, 0, 1) * hull.cargoCapacityKg) / hull.massEmptyKg;
  const tau = responseTimeSec(hull, inertiaFactor(massRatio), 'furled', true);
  // Pull eases to zero over the first part of shipping the sweeps, averaging half a stroke.
  const catchSec = Math.max(0, (ship.rowing?.deployment ?? 0) - voyage.firstSweepCatch) * voyage.shipSweepsSec;
  return VOYAGE_SCALE * (Math.max(0, ship.speedMs - stopSpeedMs) * tau + 0.5 * catchSec * hull.rowingSpeedMs);
}

/** Advance one fixed step. Deterministic for identical inputs. */
export function stepShip(
  state: ShipMotionState,
  input: HelmInput,
  cond: SailingConditions,
  dtSec: number,
): ShipMotionState {
  if (state.mooredAt) return { ...state, rowing: advanceSweeps(state.rowing, false, dtSec) };
  const { hull, wind } = cond;
  const load = clamp(cond.loadFraction, 0, 1);
  if (state.anchor) {
    if (dtSec <= 0) return state;
    const anchored = stepAtAnchor(state, state.anchor, hull, wind, load, dtSec);
    return cond.world ? terrainContact(cond.world, hull, state, anchored, currentDraft(hull, load), dtSec) : anchored;
  }
  const twa = trueWindAngle(state.headingRad, wind);
  const polar = polarFactor(hull, twa);
  const fillTarget = SAIL_POWER[input.sails] * clamp(polar / 0.22, 0, 1);
  const fill = state.sailFill + (fillTarget - state.sailFill) * -Math.expm1(-dtSec / 1.8);
  const massRatio = 1 + (load * hull.cargoCapacityKg) / hull.massEmptyKg;
  const draft = currentDraft(hull, load);
  const depth = cond.world ? shallowest(cond.world, hull, state.pos, state.headingRad).depth : Infinity;
  const clearance = depth - draft - squatAt(state.speedMs, depth, draft);
  const shoalFactor = 0.32 + 0.68 * clamp(clearance / (2 * draft), 0, 1);
  const rowing = advanceSweeps(state.rowing, input.rowing ?? sweepsOrdered(state.rowing), dtSec);
  const pull = smoothWeight((rowing.deployment - voyage.firstSweepCatch) / (1 - voyage.firstSweepCatch));
  const sweepTarget = (pull * hull.rowingSpeedMs) / Math.pow(massRatio, 0.22);
  const target = shoalFactor * Math.max(sweepTarget, passageTarget(cond, input.sails, polar));
  const inertia = inertiaFactor(massRatio);
  const tau = responseTimeSec(hull, inertia, input.sails, target < state.speedMs);
  let speed = state.speedMs + (target - state.speedMs) * (1 - Math.exp(-dtSec / tau));

  // Squat can put a moving keel on the bed before static draft blocks the footprint.
  // Once aground, terrainContact constrains the pivot and lets the ship work back into deeper water.
  if (!state.grounded) speed = Math.max(0, speed - bottomDrag(clearance) * dtSec);

  // Rudder authority grows with speed; a little steerage way remains when nearly stopped.
  const edge = polarNoGoHalfAngle(hull.polar);
  const touching = state.grounded || !!state.scraping;
  const recovery = touching
    ? 0
    : (1 - pull) * smoothWeight((edge - twa) / (Math.PI / 180)) * smoothWeight(1 - speed / 0.8);
  // Match the server's opposed sweeps, including a manual turn in a confined berth.
  const backing =
    speed < 0.8 &&
    (cond.backOars ||
      (input.sails === 'furled' &&
        !sweepsOrdered(rowing) &&
        (cond.world?.signedDistance?.(state.pos.x, state.pos.z) ?? -Infinity) > -movement.channelShoreM));
  const sailFloor = backing ? 0.82 : touching ? 0.32 : 0.04 + 0.18 * recovery;
  const floor = sailFloor + pull * (voyage.rowingHelmFloor - sailFloor);
  const steerageSpeed = 0.49 * hull.maxSpeedMs;
  const authority = clamp(floor + speed / steerageSpeed, 0, 1);
  // Hulls have different sectors and cruising yaw rates. Calibrate stalled turning by
  // sector width, so even the trader can bear away on a laden helm without adding drive.
  const recoveryYaw = edge / (0.22 * voyage.ironsRecoverySec);
  const yawScale = hull.maxYawRateRadS + recovery * (recoveryYaw - hull.maxYawRateRadS);
  const yawTarget = (clamp(input.rudder, -1, 1) * yawScale * authority) / (1 + 0.27 * load);
  // Keep the pivot under oars and on the bottom. Under way the hull eases into a
  // turn and carries some swing when the helm centres, within its acceleration limit.
  const way = touching ? 0 : smoothWeight((speed - hull.rowingSpeedMs) / (steerageSpeed - hull.rowingSpeedMs));
  const yawAccel = yawAcceleration(hull, load);
  const yawTau = (voyage.helmEase * way * hull.maxYawRateRadS) / yawAccel;
  const error = yawTarget - state.yawRateRadS;
  const delta = yawTau > 0 && Math.abs(error) > 1e-8 ? error * -Math.expm1(-dtSec / yawTau) : error;
  const yawRate = state.yawRateRadS + clamp(delta, -yawAccel * dtSec, yawAccel * dtSec);
  const heading = wrapAngle(state.headingRad + yawRate * dtSec);

  // Water resistance rises with actual swing squared. A laden hull carries more
  // way through the same change of course, including after the rudder centres.
  const cruisingYaw = cruisingYawRate(hull, load);
  const turnDrag = (voyage.turnDragPerRad * way * yawRate * yawRate) / (cruisingYaw * inertia);
  speed *= Math.exp(-turnDrag * dtSec);

  const dir = headingToVector(heading);
  const travel = speed * dtSec * travelScale(yawRate, cruisingYaw, touching);
  const next = { x: state.pos.x + dir.x * travel, z: state.pos.z + dir.z * travel };

  const motion = {
    rowing,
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
