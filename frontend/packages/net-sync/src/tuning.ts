/** Client-side movement tuning. Defaults come from shared/data/sailing/movement.json. */
import movement from '@shared/data/sailing/movement.json';

export interface NetSyncTuning {
  /** Poll interval used for the error backoff base, ms. The live cadence comes from the server. */
  pollMs: number;
  /** Poll interval while the tab is hidden, ms. */
  hiddenPollMs: number;
  /** Minimum spacing between two intents, ms. */
  intentMinIntervalMs: number;
  /** Time a remote ship takes to blend onto a new plan, seconds. */
  remoteBlendSec: number;
  /** Gap beyond which a remote ship snaps to its new plan, metres. */
  remoteSnapM: number;
  ownerDeadbandM: number;
  ownerDeadbandDeg: number;
  /** Time constant of the owner's soft correction, seconds. */
  ownerCorrectionSec: number;
  ownerSnapM: number;
  /** Fade-out time of a ship that left the roster, ms. */
  departFadeMs: number;
  /** Most waypoints in one voyage; the server refuses more. */
  voyageMaxWaypoints: number;
  /** Longest voyage the server accepts, ms. */
  voyageMaxMs: number;
  /** A voyage waypoint counts as reached within this distance, world metres. */
  waypointArriveM: number;
}

export const DEFAULT_TUNING: Readonly<NetSyncTuning> = Object.freeze({
  pollMs: movement.pollMs,
  hiddenPollMs: movement.hiddenPollMs,
  intentMinIntervalMs: movement.intentMinIntervalMs,
  remoteBlendSec: movement.remoteBlendSec,
  remoteSnapM: movement.remoteSnapM,
  ownerDeadbandM: movement.ownerDeadbandM,
  ownerDeadbandDeg: movement.ownerDeadbandDeg,
  ownerCorrectionSec: movement.ownerCorrectionSec,
  ownerSnapM: movement.ownerSnapM,
  departFadeMs: movement.departFadeMs,
  voyageMaxWaypoints: movement.voyageMaxWaypoints,
  voyageMaxMs: movement.voyageMaxMs,
  waypointArriveM: movement.waypointArriveM,
});

export function resolveTuning(override?: Partial<NetSyncTuning>): NetSyncTuning {
  return { ...DEFAULT_TUNING, ...override };
}
