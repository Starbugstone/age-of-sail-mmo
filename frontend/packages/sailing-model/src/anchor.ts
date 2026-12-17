import {
  angleDelta,
  clamp,
  wrapAngle,
  type HullDefinition,
  type ShipMotionState,
  type WindState,
  type WorldQuery,
} from '@aos/contracts';
import { advanceSweeps } from './rowing';
import { cruisingYawRate, smoothWeight, steerageWeight, travelScale, yawAcceleration } from './turning';
import gear from '@shared/data/sailing/anchor.json';

interface AnchorOrderResult {
  state: ShipMotionState;
  refusedDepthM?: number;
  refusedSwing?: boolean;
}

/** A level order is idempotent. Only authoritative terrain and the current bow position set the drop point. */
export function orderAnchor(
  state: ShipMotionState,
  hull: HullDefinition,
  world: WorldQuery,
  down: boolean,
): AnchorOrderResult {
  if (!down) {
    if (!state.anchor || state.anchor.phase === 'weighing') return { state };
    return {
      state: {
        ...state,
        sails: 'furled',
        anchor: { ...state.anchor, phase: 'weighing', weighRemainingSec: gear.weighSec },
      },
    };
  }
  if (state.anchor || state.mooredAt) return { state };
  const bow = hull.lengthM / 2;
  const point = {
    x: state.pos.x + bow * Math.sin(state.headingRad),
    z: state.pos.z + bow * Math.cos(state.headingRad),
  };
  if ((world.distanceToLanding?.(point.x, point.z) ?? Infinity) <= anchorRadiusM(hull) + bow) {
    return { state, refusedSwing: true };
  }
  const depth = -world.elevationAt(point.x, point.z);
  if (!Number.isFinite(depth) || depth > gear.maxDepthM) return { state, refusedDepthM: depth };
  return {
    state: {
      ...state,
      rowing: advanceSweeps(state.rowing, false),
      sails: 'furled',
      anchor: { point, phase: 'setting', weighRemainingSec: 0 },
    },
  };
}

export function anchorRadiusM(hull: HullDefinition): number {
  return hull.lengthM * gear.swingLengths;
}

/** One tethered tick before the normal footprint and fleet contact checks. */
export function stepAtAnchor(
  state: ShipMotionState,
  anchor: NonNullable<ShipMotionState['anchor']>,
  hull: HullDefinition,
  wind: WindState,
  load: number,
  dt: number,
): ShipMotionState {
  const cruisingYaw = cruisingYawRate(hull, load);
  const touching = state.grounded || !!state.scraping;
  const before =
    state.speedMs * travelScale(state.yawRateRadS, cruisingYaw, touching, steerageWeight(hull, state.speedMs));
  // Intersect the forward ray with the swing circle. A turn can leave much
  // more room along the heading than the radial slack in the cable.
  const radius = anchorRadiusM(hull);
  const ox = state.pos.x - anchor.point.x;
  const oz = state.pos.z - anchor.point.z;
  const sin = Math.sin(state.headingRad);
  const cos = Math.cos(state.headingRad);
  const along = ox * sin + oz * cos;
  const across = ox * cos - oz * sin;
  const room = Math.sqrt(Math.max(0, radius ** 2 - across ** 2)) - along;
  // At constant deceleration, chart travel to rest is half the current
  // chart speed times the time to stop. Re-evaluate as the hull swings.
  const brake = gear.brakeMs2 / (1 + 0.25 * load);
  const stopSec = Math.min(state.speedMs / brake, before > 0 ? (2 * Math.max(0, room)) / before : 0);
  const speed = stopSec > dt ? state.speedMs * (1 - dt / stopSec) : 0;

  const windPressure = clamp(wind.speedMs / 6, 0, 1);
  const yawAccel = yawAcceleration(hull, load);
  const limit = gear.windTurnRadS * windPressure;
  const easeSec = Math.max(dt, limit / yawAccel);
  const windYaw = clamp(angleDelta(state.headingRad, wind.fromRad) / easeSec, -limit, limit);
  // Let swing decay more slowly than way. Unwinding faster would restore the
  // straight-line scale fast enough to accelerate the ship while braking.
  const carry = speed > 0 ? Math.sqrt(speed / state.speedMs) : 0;
  const delta = (windYaw - state.yawRateRadS) * (1 - carry);
  const yawRate = state.yawRateRadS + clamp(delta, -yawAccel * dt, yawAccel * dt);
  const heading = wrapAngle(state.headingRad + yawRate * dt);
  const after = speed * travelScale(yawRate, cruisingYaw, touching, steerageWeight(hull, speed));

  // Fade the last bit of way as the cable takes the strain. Start with the
  // ordinary scale even on a slow drop, and restore it before release.
  const remaining = Math.max(0, anchor.weighRemainingSec - dt);
  const weighing = anchor.phase === 'weighing';
  const tether = weighing ? remaining / gear.weighSec : 1;
  const bowDistance = Math.hypot(along + hull.lengthM / 2, across);
  const paidOut = smoothWeight(bowDistance / (gear.driftMs * gear.handoffSec));
  const ease = (v: number) => 1 - paidOut * tether * (1 - smoothWeight(v / (brake * gear.handoffSec)));
  const travel = (before * ease(state.speedMs) + after * ease(speed)) * 0.5 * Math.min(dt, stopSec);
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  let x = state.pos.x + fx * travel;
  let z = state.pos.z + fz * travel;

  // Blend in the sideways and following pull before the hull loses way.
  // Over three drift speeds smoothstep adds at most half the speed we lose.
  const weight = 1 - smoothWeight(travel / (dt * 3 * gear.driftMs));
  if (weight > 0) {
    const tx = anchor.point.x - hull.lengthM * Math.sin(wind.fromRad) - x;
    const tz = anchor.point.z - hull.lengthM * Math.cos(wind.fromRad) - z;
    const driftSec = windPressure * dt * tether * weight;
    const blend = Math.min(
      -Math.expm1(-driftSec / gear.settleSec),
      (gear.driftMs * driftSec) / Math.max(1, Math.hypot(tx, tz)),
    );
    // Defer only the opposing component until stopped. Average the moving
    // and holding velocities on the tick that joins them.
    const holding = speed > 0 ? 0 : state.speedMs > 0 || anchor.phase === 'setting' ? 0.5 : 1;
    const moving = (1 - holding) * paidOut;
    const astern = Math.min(0, tx * fx + tz * fz);
    x += (holding * tx + moving * (tx - astern * fx)) * blend;
    z += (holding * tz + moving * (tz - astern * fz)) * blend;
  }
  const dx = x - anchor.point.x;
  const dz = z - anchor.point.z;
  const distance = Math.hypot(dx, dz);
  const taut = distance > radius;
  const nextSpeed = taut ? 0 : speed;
  return {
    ...state,
    rowing: advanceSweeps(state.rowing, false, dt),
    pos: taut
      ? { x: anchor.point.x + (dx * radius) / distance, z: anchor.point.z + (dz * radius) / distance }
      : { x, z },
    speedMs: nextSpeed,
    headingRad: heading,
    yawRateRadS: yawRate,
    sails: 'furled',
    sailFill: state.sailFill * Math.exp(-dt / 1.8),
    anchor:
      weighing && remaining < 1e-9
        ? undefined
        : {
            point: anchor.point,
            phase: weighing ? 'weighing' : nextSpeed === 0 ? 'holding' : 'setting',
            weighRemainingSec: remaining,
          },
  };
}
