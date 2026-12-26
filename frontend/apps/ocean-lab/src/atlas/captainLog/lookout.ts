import { pointsOfInterest } from '../pointsOfInterest';
import { placesPercent } from '../company/companyRules';
import type { Reading } from '../sailing';
import { entryKey, has, isGreatPort, sight, type Deed, type EntryKind, type LogState } from './logRules';

const DAY = 86_400_000;
/** An older sighting has swum off, or comes from another voyage: the server would not find it. */
const FRESH_MS = 180_000;
type Watch = Pick<Reading, 'pos' | 'speed' | 'range' | 'nearby' | 'phase' | 'utcMs' | 'sightings' | 'hands'>;

/**
 * What the ship's own lookout sees that the log does not have yet, or that a commission waits for. Mirrors App\Log\Lookout. Solo
 * these are deeds; online they only tell the page when to ask the server, which looks for itself.
 */
export function lookout(ship: Watch, docked: string | null, log: LogState, wanted: readonly string[] = []): Deed[] {
  const deeds: Deed[] = [];
  const news = (kind: EntryKind, id: string) => !has(log, kind, id) || wanted.includes(entryKey(kind, id));
  const port = ship.nearby.town.id;
  const further = placesPercent(ship.hands ?? 0, ship.phase === 'Night') / 100;
  if (docked) {
    if (news('port', docked)) deeds.push({ type: 'port', id: docked });
  } else {
    if (ship.speed >= sight.underWayKn && !log.counters.sailed) deeds.push({ type: 'sail' });
    const night = Math.floor((ship.utcMs - DAY / 2) / DAY);
    if (ship.phase === 'Night' && ship.range > sight.clearOfPortM && log.counters.nightDay !== night)
      deeds.push({ type: 'night' });
  }
  if (ship.range < sight.landmarkM * further && isGreatPort(port) && news('landmark', port))
    deeds.push({ type: 'landmark', id: port });
  for (const { id, pos } of pointsOfInterest)
    if (Math.hypot(pos.x - ship.pos.x, pos.z - ship.pos.z) <= sight.placeM * further && news('place', id))
      deeds.push({ type: 'place', id });
  for (const { speciesId, lastSeenMs } of ship.sightings)
    if (ship.utcMs - lastSeenMs < FRESH_MS && !has(log, 'species', speciesId))
      deeds.push({ type: 'species', id: speciesId });
  return deeds;
}
/** One thing in sight, however often it is reported. */
export const deedKey = (deed: Deed) => deed.type + ('id' in deed ? ':' + deed.id : '');
