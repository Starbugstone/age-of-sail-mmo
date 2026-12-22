import type { Vec2 } from '@aos/contracts';
import { towns } from './directory';
import { distance } from './geography';
import { pointsOfInterest } from './pointsOfInterest';
import type { Reading } from './sailing';

/** A course ends at a town when its last mark is off that town's quay. */
const quayM = 900;

/** The port a mark lies off, if any. */
export function portAt(mark: Vec2) {
  let town: (typeof towns)[number] | null = null,
    nearest = quayM;
  for (const t of towns) {
    const metres = distance(t.approach, mark);
    if (metres < nearest) {
      nearest = metres;
      town = t;
    }
  }
  return town;
}

/** The named light, fort or ruin a course was set for, if any. */
export const sightBound = (mark: Vec2) => pointsOfInterest.find((p) => distance(p.approach, mark) < 1);

/** Where the pilot is taking the ship, in the words of the helm: a port, a landmark, a fishing ground or open water. */
export function boundFor(ship: Pick<Reading, 'legs' | 'following' | 'contacts' | 'bank' | 'offshoreBank'>) {
  if (ship.following !== null)
    return { name: ship.contacts.find((c) => c.id === ship.following)?.name ?? 'a ship', town: null };
  const end = ship.legs.at(-1);
  if (!end) return null;
  for (const ground of [ship.bank, ship.offshoreBank])
    if (Math.hypot(ground.x - end.x, ground.z - end.z) < 1) return { name: ground.name, town: null };
  const sight = sightBound(end);
  if (sight) return { name: sight.name, town: null };
  const town = portAt(end);
  return { name: town?.name ?? 'open water', town };
}

/** The whole way still to sail, along the plotted marks. */
export function remainingM(from: Vec2, legs: readonly Vec2[]) {
  let at = from;
  return legs.reduce((sum, leg) => {
    const metres = distance(at, leg);
    at = leg;
    return sum + metres;
  }, 0);
}
