import { paths } from '../captainLog/logRules';
import type { Trait } from '../company/traits';
import { portRange } from '../portSearch';
import { goodName, townName } from './callingGuide';
import {
  callings,
  endOf,
  levelOf,
  levels,
  needed,
  portOf,
  rates,
  workById,
  type CallingId,
  type CallingRecord,
  type Offer,
} from './callingRules';
import { patronById } from './tales';

/** What only the page and the slips say about a commission: its terms, its two ends and the callings. */

export const callingName = (id: CallingId) => paths.find((p) => p.id === id)!.name;
const titlesOf = (id: CallingId) => callings.find((c) => c.id === id)!.titles;
export const titleOf = (id: CallingId, level: number) => titlesOf(id)[level - 1];

/** Kilometres an hour a ship makes on an ordinary day, for a rough time (docs/commissions.md#the-silver). */
const ordinaryKmh = 45;
/** The passage to a place, as a captain would guess it. */
export function passage(km: number) {
  const minutes = Math.max(5, 5 * Math.round((km / ordinaryKmh) * 12));
  const hours = Math.round(minutes / 30) / 2;
  return portRange(km * 1000) + ', about ' + (minutes < 90 ? minutes + ' min' : hours + ' h');
}

/** What a captain has to know before choosing this end: where it leads, and what it costs. What it brings is told when it is done. */
export interface Outcome {
  /** Where it is handed over, and how far that is from the last leg. */
  readonly where: string;
  readonly costs: readonly string[];
}
export const firstName = (patron: string) => patronById.get(patron)!.name.replace(/ .*/, '');
const aCaptain = (id: CallingId) => {
  const name = id === 'merchants' ? 'friend of the merchants' : callingName(id).toLowerCase();
  return (/^[aeiou]/.test(name) ? 'an ' : 'a ') + name;
};
export function outcome(offer: Offer, end: 0 | 1, record: CallingRecord): Outcome {
  const work = workById.get(offer.work)!;
  const { to, crosses, calling = work.calling } = endOf(offer, end);
  const port = townName(portOf(offer, end));
  const last = work.legs.includes('near') ? 'near' : 'there';
  const away = to === last ? 0 : last === 'near' || to === 'near' ? offer.nearKm : offer.km;
  const costs: string[] = [];
  if (crosses)
    costs.push(
      firstName(crosses) +
        ((record.regard[crosses] ?? 0) < 0
          ? ' stays cross with you'
          : ` is let down, and pays you ${rates.regardPercent}% less from then on`),
    );
  // It is no loss, but a captain who follows one calling wants to know.
  if (calling !== work.calling)
    costs.push(`It counts as the work of ${aCaptain(calling)}, not of ${aCaptain(work.calling)}`);
  return { where: away ? port + ', ' + passage(away) : 'Right here in ' + port, costs };
}

/** What a captain must bring that the board's port has: said before the paper is taken. */
export const bring = (offer: Offer) =>
  offer.good ? `Buy ${needed(offer, 'sell')} ${goodName(offer.good)} here first. What they earn is yours.` : '';

/** How far a calling has come: the title held, the next one, and the way there. */
export function growthOf(record: CallingRecord, id: CallingId) {
  const xp = record.xp[id] ?? 0;
  const level = levelOf(record, id);
  const next = levels[level];
  return {
    xp,
    level,
    title: titleOf(id, level),
    next,
    nextTitle: titleOf(id, level + 1),
    share: next ? xp / next : 1,
  };
}

/** Why a trait does nothing on this voyage. */
export function idle({ shared, effects }: Trait, voyage: { readonly solo: boolean; readonly sharedGuest: boolean }) {
  if (shared && voyage.solo) return 'Only of use on the shared sea.';
  // A guest's own lookout works on this page. The hull is sailed by the server, which does not know their traits.
  return voyage.sharedGuest && (effects.closeHauled || effects.gather || effects.turn)
    ? 'No help to a guest: the shared sea sails your ship itself.'
    : '';
}
