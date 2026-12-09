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
import gear from '@shared/data/sailing/anchor.json';
import voyage from '@shared/data/sailing/voyage.json';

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
  const speed = Math.max(0, state.speedMs - (gear.brakeMs2 * dt) / (1 + 0.25 * load));
  const windPressure = clamp(wind.speedMs / 6, 0, 1);
  const maxTurn = gear.windTurnRadS * windPressure * dt;
  const turn = clamp(angleDelta(state.headingRad, wind.fromRad), -maxTurn, maxTurn);
  const heading = wrapAngle(state.headingRad + turn);
  const travel = (state.speedMs + speed) * 0.5 * dt * (state.grounded || state.scraping ? 1 : voyage.groundScale);
  let x = state.pos.x + Math.sin(heading) * travel;
  let z = state.pos.z + Math.cos(heading) * travel;
  if (speed === 0) {
    // At rest the centre settles one hull length to leeward. Changes of wind move it gradually.
    const blend = -Math.expm1((-windPressure * dt) / gear.settleSec);
    x += (anchor.point.x - hull.lengthM * Math.sin(wind.fromRad) - x) * blend;
    z += (anchor.point.z - hull.lengthM * Math.cos(wind.fromRad) - z) * blend;
  }
  const dx = x - anchor.point.x;
  const dz = z - anchor.point.z;
  const distance = Math.hypot(dx, dz);
  const radius = anchorRadiusM(hull);
  const taut = distance > radius;
  const nextSpeed = taut ? 0 : speed;
  const remaining = Math.max(0, anchor.weighRemainingSec - dt);
  const weighing = anchor.phase === 'weighing';
  return {
    ...state,
    rowing: advanceSweeps(state.rowing, false, dt),
    pos: taut
      ? { x: anchor.point.x + (dx * radius) / distance, z: anchor.point.z + (dz * radius) / distance }
      : { x, z },
    speedMs: nextSpeed,
    headingRad: heading,
    yawRateRadS: turn / dt,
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
