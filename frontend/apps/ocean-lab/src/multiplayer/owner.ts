/**
 * Applies the owner's reconciliation (reconcileOwner from @aos/net-sync) to the lab simulator's
 * state. Only position and heading move: speed, sails, oars, anchor and contact stay the local
 * simulator's. The browser never sends this position anywhere.
 */
import type { ShipMotionState } from '@aos/contracts';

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
