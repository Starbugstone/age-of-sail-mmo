import { goodsById } from '../markets';
import { portName } from '../captainLog/moments';
import { sightName } from './sights';
import { aboard, officerById, type Company } from '../company/companyRules';
import type { Choice, Goods } from './storyData';
import type { Thread } from './storyRules';

const DAY = 86_400_000;
const HOUR = 3_600_000;

export const coins = (minor: number) => (minor / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 }) + ' silver';
const count = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's');
const lots = (goods: Goods) =>
  Object.entries(goods).map(([id, units]) => Math.abs(units) + ' × ' + (goodsById.get(id)?.name ?? id).toLowerCase());

/** What a choice costs for certain, in a word or two each. */
export function price({ pays }: Choice): string[] {
  if (!pays) return [];
  return [
    ...(pays.silverMinor ? [coins(pays.silverMinor)] : []),
    ...lots(pays.goods ?? {}),
    ...(pays.hours ? [count(pays.hours, 'hour') + ' before the next tale'] : []),
    ...(pays.standing ? [(pays.standing > 0 ? '+' : '−') + Math.abs(pays.standing) + ' fleet standing'] : []),
  ];
}
export function gained(told: { silverMinor: number; standing: number; goods: Goods }) {
  const sign = (n: number) => (n > 0 ? '+' : '−');
  return [
    ...(told.silverMinor ? [sign(told.silverMinor) + coins(Math.abs(told.silverMinor))] : []),
    ...Object.entries(told.goods).flatMap(([id, units]) => (units ? [sign(units) + lots({ [id]: units })[0]!] : [])),
    ...(told.standing ? [sign(told.standing) + Math.abs(told.standing) + ' fleet standing'] : []),
  ];
}
export function span(ms: number) {
  if (ms >= 2 * DAY) return count(Math.floor(ms / DAY), 'day');
  return ms >= HOUR ? count(Math.floor(ms / HOUR), 'hour') : 'less than an hour';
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
      : 'At the next quay you lie at';
  const wait = thread.from > now ? ', in ' + span(thread.from - now) : '';
  const left =
    thread.until === null ? '' : thread.until > now ? ' · ' + span(thread.until - now) + ' left' : ' · too late';
  return where + wait + left;
}
