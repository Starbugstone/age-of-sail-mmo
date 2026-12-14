/**
 * Player-facing words for offline voyages (docs/movement-sync.md#offline-voyages): the note a
 * captain reads on return, the time left to the waypoint and the reason a route was refused.
 */
import type { Vec2 } from '@aos/contracts';
import { DEFAULT_TUNING, type SyncError, type VoyageReport } from '@aos/net-sync';

/**
 * Splits a plotted course into the stops one voyage carries, at most the server's
 * voyageMaxWaypoints, and the stops left for the voyages sent after it arrives.
 */
export function voyageStops(
  stops: readonly Vec2[],
  max = DEFAULT_TUNING.voyageMaxWaypoints,
): { now: Vec2[]; later: Vec2[] } {
  if (!Number.isInteger(max) || max < 1) throw new RangeError('a voyage carries at least one waypoint');
  const copy = stops.map((p) => ({ x: p.x, z: p.z }));
  return { now: copy.slice(0, max), later: copy.slice(max) };
}

/** "2 h 05 min", "12 min", "under a minute". */
export function sailingTime(seconds: number): string {
  if (seconds < 60) return 'under a minute';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

function nauticalMiles(metres: number): string {
  return `${(metres / 1852).toFixed(1)} nm`;
}

function utcClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

const end = (voyage: VoyageReport) => (voyage.waypoints.length > 1 ? 'its last waypoint' : 'its waypoint');

/**
 * The "While you were away" note for the voyage a join reported, or null when the ship did
 * not sail while its captain was offline.
 */
export function awayNote(voyage: VoyageReport | null): string | null {
  if (voyage === null || voyage.distanceSailedM < 1) return null;
  const sailed = `While you were away your ship sailed ${nauticalMiles(voyage.distanceSailedM)}`;
  switch (voyage.status) {
    case 'arrived':
      return `${sailed} and reached ${end(voyage)}${voyage.arrivedAtMs === undefined ? '' : ` at ${utcClock(voyage.arrivedAtMs)}`}.`;
    case 'stopped':
      return `${sailed} and stopped short of ${end(voyage)}${voyage.arrivedAtMs === undefined ? '' : ` at ${utcClock(voyage.arrivedAtMs)}`}.`;
    case 'sailing':
      return voyage.remainingSeconds === null
        ? `${sailed}. It is still under way.`
        : `${sailed}. ${sailingTime(voyage.remainingSeconds)} to ${voyage.waypoints.length > 1 ? 'the last waypoint' : 'the waypoint'}.`;
    case 'cancelled':
      return null;
  }
}

/** Why the server refused a route, in words the player can act on. */
export function voyageRefusal(error: SyncError): string {
  switch (error.code) {
    case 'route_blocked':
      return 'Land lies across that course. Plot a waypoint in open water; the pilot steers only while you are online.';
    case 'voyage_too_long':
      return 'Too far, or into the wind, for one voyage. The pilot steers only while you are online.';
    case 'registered_only':
      return 'Guests cannot leave a voyage running. The pilot steers only while you are online.';
    default:
      return `The voyage was refused (${error.message}). The pilot steers only while you are online.`;
  }
}
