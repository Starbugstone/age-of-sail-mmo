/**
 * The manual helm predicts movement locally and corrects position and heading.
 * A server voyage also supplies speed and rig orders. The browser never sends
 * the predicted position to the server.
 */
import type { HelmInput, ShipMotionState, Vec2 } from '@aos/contracts';
import { evaluatePlan, type MovementPlan } from '@aos/net-sync';

export function observerPosition(plan: MovementPlan | null, utcMs: number, local: Vec2): Vec2 {
  if (!plan) return local;
  const pose = evaluatePlan(plan, utcMs);
  return { x: pose.x, z: pose.z };
}

/** Drive the owner's rig from the published voyage, including a bend between polls. */
export function voyageHelm(plan: MovementPlan, now: number): HelmInput {
  let rowing = plan.intent?.rowing ?? false;
  let sails = plan.intent?.sails ?? 'furled';
  let t = plan.t0;
  for (const leg of plan.legs) {
    if (leg.drive) {
      rowing = leg.drive === 'oars';
      sails = leg.drive === 'oars' ? 'furled' : leg.drive;
    }
    t += leg.ms;
    if (now < t) return { rowing, sails, rudder: Math.sign(leg.w) };
  }
  return { rowing: false, sails: 'furled', rudder: 0 };
}

/** An arrival plan is sent in advance. Consume it only at its end and only for the current mark. */
export function reachedStop(plan: MovementPlan | null, mark: Vec2, now: number): OwnerPoseLike | null {
  const stop = plan?.intent?.stopAt;
  if (plan?.end !== 'arrived' || now < plan.endMs || !stop || stop.x !== mark.x || stop.z !== mark.z) return null;
  return evaluatePlan(plan, now);
}

export interface OwnerPoseLike {
  readonly x: number;
  readonly z: number;
  /** Radians clockwise from north. */
  readonly h: number;
}

export function ownerPose(state: ShipMotionState): OwnerPoseLike {
  return { x: state.pos.x, z: state.pos.z, h: state.headingRad };
}

/** The local state moved onto `corrected`, or null when the correction changes nothing. */
export function correctedState(local: ShipMotionState, corrected: OwnerPoseLike): ShipMotionState | null {
  if (corrected.x === local.pos.x && corrected.z === local.pos.z && corrected.h === local.headingRad) return null;
  return { ...local, pos: { x: corrected.x, z: corrected.z }, headingRad: corrected.h };
}

/** Distance between the local ship and its server pose, for the HUD badge and inspection. */
export function correctionGapM(local: ShipMotionState, server: OwnerPoseLike): number {
  return Math.hypot(server.x - local.pos.x, server.z - local.pos.z);
}
