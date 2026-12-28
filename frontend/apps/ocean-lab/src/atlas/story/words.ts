import { goodsById } from '../markets';
import { coins } from '../quest/coins';
import { portName } from '../captainLog/moments';
import { sightName } from './sights';
import { aboard, officerById, type Company } from '../company/companyRules';
import type { Choice, Goods } from './storyData';
import type { Means, Thread } from './storyRules';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;

export const count = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's');
export const signed = (n: number, words: string | number = Math.abs(n)) => (n > 0 ? '+' : '−') + words;
export const lot = (id: string, units: number) => Math.abs(units) + ' ' + (goodsById.get(id)?.name ?? id).toLowerCase();
export const lots = (goods: Goods) => Object.entries(goods).map(([id, units]) => lot(id, units));
/** Standing is a side, not a mark: every change says which way it goes. */
export const standing = (n: number) =>
  'Fleet standing ' + signed(n) + (n > 0 ? ', towards Merchants' : ', towards Pirates');

/** The same without its size, for the page before a choice: a fleet on the Pirates' side loses by the first. */
export const sides = (moves: readonly number[]) => {
  const [up, down] = [moves.some((n) => n > 0), moves.some((n) => n < 0)];
  if (up && down) return 'It will please one side and annoy the other.';
  if (!up && !down) return '';
  const will = moves.includes(0) ? 'may' : 'will';
  return `It ${will} please ${up ? 'Merchants and annoy Pirates' : 'Pirates and annoy Merchants'}.`;
};

/** The silver and goods a choice takes for certain. */
export const price = ({ pays }: Choice): string[] => [
  ...(pays?.silverMinor ? [coins(pays.silverMinor)] : []),
  ...lots(pays?.goods ?? {}),
];
/** What the captain is short of for it, or nothing. */
export function shortOf({ pays }: Choice, means: Pick<Means, 'silverMinor' | 'hold'>) {
  const silver = (pays?.silverMinor ?? 0) - means.silverMinor;
  const goods = Object.entries(pays?.goods ?? {}).flatMap(([id, units]) => {
    const more = units - (means.hold[id] ?? 0);
    return more > 0 ? [lot(id, more)] : [];
  });
  const all = [...(silver > 0 ? [coins(silver)] : []), ...goods];
  return all.length ? 'You are short of ' + all.join(' and ') + '.' : '';
}
/** Waits and deadlines run in real time, not in sailing days. */
export function span(ms: number) {
  if (ms >= 2 * DAY) return count(Math.floor(ms / DAY), 'real day');
  return ms >= HOUR ? count(Math.floor(ms / HOUR), 'real hour') : count(Math.max(1, Math.floor(ms / MINUTE)), 'minute');
}
/** Who would do it, or why nobody can. */
export function hand({ needs }: Choice, company: Company) {
  const officer = needs?.officer && officerById.get(needs.officer);
  if (!officer) return '';
  if (aboard(company, officer.id)) return officer.name + ' can do this';
  const post = officer.post.toLowerCase();
  return company.crew.includes(officer.id)
    ? 'Your ' + post + ' is waiting to be paid.'
    : 'You have no ' + post + ' aboard.';
}
/** Where a promise leads and how long it holds. */
export function whither(thread: Thread, now: number) {
  const where = thread.place
    ? 'Off ' + sightName(thread.place)
    : thread.port
      ? 'At ' + portName(thread.port)
      : 'At any quay';
  const wait = thread.from > now ? ', in ' + span(thread.from - now) : '';
  const left =
    thread.until === null ? '' : thread.until > now ? ' · ' + span(thread.until - now) + ' left' : ' · too late';
  return where + wait + left;
}
