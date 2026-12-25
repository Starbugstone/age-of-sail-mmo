import { groundKindLabel, nearestBank } from '../fishing';
import { distance, ports } from '../geography';
import { goodsById } from '../markets';
import { pointsOfInterest } from '../pointsOfInterest';
import { landmarks } from '../town';
import { QUAY_RANGE_M, quayPoint, silver } from '../tradeDesk';
import { toCrew, type Bearings, type Step } from '../captainLog/logGuide';
import {
  legsOf,
  needed,
  payFor,
  portOf,
  spans,
  turning,
  workById,
  type CallingRecord,
  type LegKind,
  type Offer,
  type Task,
} from './callingRules';

/** What the tracker and the chart say about a commission, and the page with them. Every figure comes from the rules. */

const towns = new Map(ports.map(({ town }) => [town.id, town]));
const places = new Map(pointsOfInterest.map((p) => [p.id, p]));
export const townName = (id: string) => towns.get(id)?.name ?? id;

/** Where a course to this port or place of note ends. */
function spotOf(id: string) {
  const { name, approach } = towns.get(id) ?? places.get(id)!;
  return { name, at: approach };
}
/** What stands there to be looked at. A great port's is its landmark. */
const sightName = (id: string) => landmarks[id]?.name ?? places.get(id)?.name ?? townName(id);
/**
 * Whether this page knows the work and every name on the paper, and the paper has all that the work
 * needs. A later release may bring others, and a solo save may be damaged.
 */
export function understood({ work, span, home, there, near, good }: Offer) {
  const asked = workById.get(work);
  if (!asked || !spans.some((s) => s.id === span)) return false;
  const { legs, ends } = asked;
  return (
    towns.has(home) &&
    (towns.has(there) || (asked.there === 'sight' && places.has(there))) &&
    (near === null ? !legs.includes('near') && ends.every((e) => e.to !== 'near') : towns.has(near)) &&
    (good === null ? !legs.includes('sell') : goodsById.has(good))
  );
}
export const goodName = (id: string | null) => (id ? (goodsById.get(id)?.name ?? id).toLowerCase() : '');

/** A patron's words with this paper's names in them. */
export function say(text: string, offer: Offer) {
  const work = workById.get(offer.work)!;
  const names: Record<string, string> = {
    home: townName(offer.home),
    there: work.there === 'sight' ? sightName(offer.there) : townName(offer.there),
    near: offer.near ? townName(offer.near) : '',
    good: goodName(offer.good),
  };
  // A sentence may begin with the name of a good.
  return text.replaceAll(/\{(\w+)\}/g, (_, key: string) => names[key]!).replace(/^./, (c) => c.toUpperCase());
}

export const workTitle = (offer: Offer) => say(workById.get(offer.work)!.title, offer);

/** One leg as a line to tick off. */
export function legText(offer: Offer, leg: LegKind): string {
  const count = needed(offer, leg);
  switch (leg) {
    case 'sell':
      return `Sell ${count} ${goodName(offer.good)} in ${townName(offer.there)}`;
    case 'call':
      return 'Dock at ' + townName(offer.there);
    case 'near':
      return 'Dock at ' + townName(offer.near!);
    case 'sight':
      return 'Sail close to ' + sightName(offer.there);
    case 'catch':
      return `Bring up ${count} crates of fish`;
    case 'hail':
      return `Hail ${count} ships`;
  }
}
const counted: Partial<Record<LegKind, string>> = { sell: 'sold', catch: 'in the net', hail: 'hailed' };
export function legCount(task: Task, leg: LegKind) {
  const word = counted[leg];
  return word && task.count ? `${task.count} of ${needed(task, leg)} ${word}` : '';
}

/** What to do next about the commission in hand, and where. */
export function nextLeg(task: Task, record: CallingRecord, ship: Bearings): Step {
  const to = (id: string, text: string): Step => {
    const { name, at } = spotOf(id);
    return { text, place: { name, at, range: distance(at, ship.pos) } };
  };
  /** Off the quay there is no course left to set, as with a goal of the log. */
  const toQuay = (id: string, text: string): Step =>
    distance(quayPoint(towns.get(id)!), ship.pos) < QUAY_RANGE_M ? { text } : to(id, text);
  if (turning(task)) {
    if (task.end === null) return { text: 'All done. Now choose how it ends.' };
    const port = portOf(task, task.end);
    return toQuay(port, `Dock at ${townName(port)}. ${silver(payFor(task, task.end, record))} silver waits there.`);
  }
  const leg = legsOf(task)[task.leg]!;
  const count = legCount(task, leg);
  const line = legText(task, leg) + (count ? '. ' + count[0]!.toUpperCase() + count.slice(1) : '') + '.';
  switch (leg) {
    case 'sell':
    case 'call':
      return toQuay(task.there, line);
    case 'near':
      return toQuay(task.near!, line);
    case 'sight':
      return to(task.there, line);
    case 'hail': {
      const crew = toCrew(ship, null, 'to hail her', task.crews);
      return { ...crew, text: (count || legText(task, leg)) + '. ' + crew.text };
    }
    case 'catch': {
      const bank = nearestBank(ship.pos, ship.utcMs);
      if (bank.inside) return { text: line + ' ' + bank.name + ' lies under the keel: set the nets.' };
      return {
        text: line + ' ' + groundKindLabel(bank.kind) + ' at ' + bank.name + '.',
        place: { name: bank.name, at: bank, range: bank.range },
      };
    }
  }
}
/** What the lookout must report again for the leg in hand, though the log has it (captainLog/lookout.ts). */
export function wantedDeeds(task: Task | null): readonly string[] {
  const leg = task && legsOf(task)[task.leg];
  if (leg === 'call') return ['port:' + task!.there];
  if (leg === 'near') return ['port:' + task!.near];
  return leg === 'sight' ? ['place:' + task!.there, 'landmark:' + task!.there] : [];
}
