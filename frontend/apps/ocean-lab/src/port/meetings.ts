import type { Vec2 } from '@aos/contracts';
import type { Giver } from '../atlas/quest/questMark';
import { quayName } from '../atlas/story/quayName';
import { berth, clearStreet, nearbyStop, validPortPosition, type Stop, type StreetPlan } from './paths';

export interface Meeting extends Vec2 {
  readonly id: 'meeting';
  readonly giver: Giver;
  readonly label: string;
  /** The captain walks to x,z and looks towards the person at this spot. */
  readonly at: Vec2;
}
export type Destination = Stop | Meeting;

export function byUrgency(stories: readonly Giver[], work?: Giver) {
  const all = work ? [...stories, work] : [...stories];
  return all.sort((a, b) => Number(a.mark === 'offer') - Number(b.mark === 'offer'));
}

/** Both sides of the compass rose, then out along the quay. Leave a clear lane up from the gangway. */
function* spots(plan: StreetPlan, taken: Set<number | undefined>) {
  for (let i = 0; i < 17; i++) {
    for (const side of [1, -1]) {
      const at = { x: side * (1.22 + 1.72 * i), z: i ? -1.22 : 0.26 };
      if (taken.has(at.x)) continue;
      const stop = { x: at.x - side * 0.68, z: at.z - 0.94 };
      if (
        [at, stop].every((p) => validPortPosition(p, plan) && !nearbyStop(p, plan)) &&
        clearStreet(stop, at, plan) &&
        clearStreet(berth, stop, plan) &&
        clearStreet(berth, at, plan)
      )
        yield { at, ...stop };
    }
  }
}

export function placeMeetings(plan: StreetPlan, givers: readonly Giver[], previous: readonly Meeting[]): Meeting[] {
  const kept = new Map(previous.map((m) => [m.giver.key, m]));
  const taken = new Set(givers.map((g) => kept.get(g.key)?.at.x));
  const places = spots(plan, taken);
  return givers.flatMap((giver) => {
    const spot = kept.get(giver.key) ?? places.next().value;
    if (!spot) return [];
    const label = giver.from === 'story' ? quayName(giver.id, giver.who) : giver.who;
    return [{ ...spot, id: 'meeting' as const, giver, label }];
  });
}

export function nearMeeting(p: Vec2, meetings: readonly Meeting[]) {
  let nearest: Meeting | undefined;
  let reach = 1.5;
  for (const m of meetings) {
    const distance = Math.hypot(m.at.x - p.x, m.at.z - p.z);
    if (distance < reach) {
      nearest = m;
      reach = distance;
    }
  }
  return nearest;
}

export function sameDestination(a: Destination | undefined, b: Destination) {
  return b.id === 'meeting' ? a?.id === 'meeting' && a.giver.key === b.giver.key : a?.id === b.id;
}
