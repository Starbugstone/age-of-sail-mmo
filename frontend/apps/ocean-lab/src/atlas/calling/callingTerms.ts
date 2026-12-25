import { paths } from '../captainLog/logRules';
import type { Trait } from '../company/traits';
import { portRange } from '../portSearch';
import { silver } from '../tradeDesk';
import { goodName, townName } from './callingGuide';
import {
  callings,
  endOf,
  lengthKm,
  levelOf,
  levels,
  needed,
  payFor,
  portOf,
  rates,
  spanOf,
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

/** What choosing this end does, line by line, worked out from the rules. */
export interface Outcome {
  readonly pay: string;
  /** Where the silver is, and how far that is from the last leg. */
  readonly where: string;
  readonly lines: readonly { readonly good: boolean; readonly text: string }[];
}
/** `renown` is what the log adds, for a patron it does not have yet. */
export function outcome(offer: Offer, end: 0 | 1, record: CallingRecord, renown = 0): Outcome {
  const work = workById.get(offer.work)!;
  const { to, friend, crosses, calling = work.calling } = endOf(offer, end);
  const port = townName(portOf(offer, end));
  const last = work.legs.includes('near') ? 'near' : 'there';
  const away = to === last ? 0 : last === 'near' || to === 'near' ? offer.nearKm : offer.km;
  const lines = [{ good: true, text: `${spanOf(offer.span).xp} experience as ${callingName(calling).toLowerCase()}` }];
  const regard = (id: string) => record.regard[id] ?? 0;
  const first = (id: string) => patronById.get(id)!.name.replace(/ .*/, '');
  const share = rates.regardPercent + '%';
  if (renown) lines.push({ good: true, text: `${renown} renown, for your first work with ${first(work.patron)}` });
  if (friend)
    lines.push({
      good: true,
      text: first(friend) + (regard(friend) > 0 ? ' stays your friend' : ` becomes a friend, and pays ${share} more`),
    });
  if (crosses)
    lines.push({
      good: false,
      text: first(crosses) + (regard(crosses) < 0 ? ' stays cross with you' : ` is let down, and pays ${share} less`),
    });
  return {
    pay: silver(payFor(offer, end, record)),
    where: away ? port + ', ' + passage(away) : 'Right here in ' + port,
    lines,
  };
}

/** What a paper on the board promises: both ends, the way there and what it teaches. */
export function terms(offer: Offer, record: CallingRecord) {
  const pays = [payFor(offer, 0, record), payFor(offer, 1, record)] as const;
  const [low, high] = [Math.min(...pays), Math.max(...pays)];
  return {
    pay: low === high ? silver(low) : silver(low) + ' to ' + silver(high),
    way: passage(offer.km),
    km: Math.min(lengthKm(offer, 0), lengthKm(offer, 1)),
    xp: spanOf(offer.span).xp,
  };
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
