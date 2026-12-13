/**
 * Keeps the owner's local simulator near its server plan without fighting the helm. Inside the
 * deadband the simulator is left alone; beyond it only the excess closes, so there is no step at
 * the deadband edge; far beyond it the ship snaps.
 */
import { angleDelta, wrapAngle } from './angles';
import { resolveTuning, type NetSyncTuning } from './tuning';

export interface OwnerPose {
  x: number;
  z: number;
  /** Radians clockwise from north. */
  h: number;
}

export interface OwnerCorrection extends OwnerPose {
  /** True when the gap was beyond `ownerSnapM` and the server pose was taken as is. */
  snapped: boolean;
}

export function reconcileOwner(
  local: OwnerPose,
  server: OwnerPose,
  dtSec: number,
  tuning?: Partial<NetSyncTuning>,
): OwnerCorrection {
  const t = resolveTuning(tuning);
  const dx = server.x - local.x;
  const dz = server.z - local.z;
  const dist = Math.hypot(dx, dz);
  if (dist > t.ownerSnapM) return { x: server.x, z: server.z, h: wrapAngle(server.h), snapped: true };

  // Share of the excess error closed in this step. Exact for any step length, so the result does
  // not depend on the frame rate.
  const closed = dtSec > 0 && t.ownerCorrectionSec > 0 ? 1 - Math.exp(-dtSec / t.ownerCorrectionSec) : 0;

  let { x, z, h } = local;
  if (dist > t.ownerDeadbandM) {
    const move = ((dist - t.ownerDeadbandM) * closed) / dist;
    x += dx * move;
    z += dz * move;
  }
  const dh = angleDelta(local.h, server.h);
  const deadbandRad = (t.ownerDeadbandDeg * Math.PI) / 180;
  if (Math.abs(dh) > deadbandRad) h = wrapAngle(h + Math.sign(dh) * (Math.abs(dh) - deadbandRad) * closed);
  return { x, z, h, snapped: false };
}
