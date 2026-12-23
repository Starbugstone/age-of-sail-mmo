import type { LogState } from '../captainLog/logRules';
import { distance, ports } from '../geography';
import type { Reading } from '../sailing';
import { gunPairs } from '../armament';
import { sunlight } from '../sun';
import {
  asleep,
  atWork,
  berthRenown,
  darkBelowDeg,
  hintFor,
  officerById,
  officers,
  skill,
  terms,
  wages,
  type Company,
  type Officer,
  type OfficerId,
} from './companyRules';

/** What the wardroom reads off the ship. */
export type Watch = Pick<Reading, 'hands' | 'loadFraction' | 'refits' | 'speed' | 'utcMs' | 'pos'>;

/** Why this officer does nothing for the ship as she is now, or an empty string. */
export function idle(company: Company, id: OfficerId, ship: Watch, sharedGuest: boolean): string {
  const s = skill(company, id);
  if (!s) return 'Unpaid. Does nothing until the debt is settled.';
  if (sharedGuest && (id === 'pilot' || id === 'boatswain'))
    return 'No help to a guest: the shared sea sails your ship itself.';
  if (id === 'pilot' && s.daylight && (ship.hands ?? 0) & asleep) return 'In his bunk. Make sail by day to wake him.';
  if (id === 'boatswain' && !atWork(ship.hands ?? 0, id)) return `Arms folded: she is loaded past ${s.maxLoad! / 10}%.`;
  const pairs = gunPairs(ship.refits ?? []);
  if (pairs < (s.minPairs ?? 0)) return 'No guns to work. A shipyard mounts them.';
  if (pairs > (s.maxPairs ?? 99)) return s.maxPairs ? 'Too many guns aboard.' : 'Not while there is a gun aboard.';
  if (id === 'naturalist' && ship.speed > s.maxKn!) return `Too fast to look: she needs ${s.maxKn} kn or less.`;
  if (id === 'cartographer' && s.byDay && sunlight(ship.utcMs, ship.pos).elevationDeg < darkBelowDeg)
    return 'Waiting for daylight.';
  if (id === 'cook' && company.crew.length === 1) return 'Nobody else to feed yet.';
  return '';
}

/** What a payday at this place would come to, with everything owed. The cook counts on food in the hold. */
export function due(company: Company, at: { readonly x: number; readonly z: number }) {
  const from = ports.find((p) => p.town.id === company.port)?.town.pos ?? at;
  if (company.unpaid) return company.owed;
  const longest = (185_200 * terms.maxPaydayNmi) / 100;
  return company.owed + wages(company, Math.min(longest, Math.floor(distance(from, at))), true);
}

/** Where someone found before can be signed on, nearest first. */
export const nearestTavern = (officer: Officer, at: { readonly x: number; readonly z: number }) =>
  ports
    .filter((p) => officer.taverns.includes(p.town.id))
    .map((p) => ({ name: p.town.name, at: p.town.approach, range: distance(p.town.pos, at) }))
    .sort((a, b) => a.range - b.range)[0]!;

/** Everyone not aboard: waiting in this port, found before, heard of, and how many are not even that. */
export function ashore(company: Company, log: LogState, port: string | undefined) {
  const away = officers.filter((o) => !company.crew.includes(o.id));
  const here = away.filter((o) => port && o.taverns.includes(port));
  const known = away.filter((o) => company.met.includes(o.id) && !here.includes(o));
  const strangers = away.filter((o) => !here.includes(o) && !known.includes(o));
  const rumours = strangers.flatMap((o) => {
    const text = hintFor(o, log);
    return text ? [{ id: o.id, text }] : [];
  });
  return { here, known, rumours, unheard: strangers.length - rumours.length };
}

/** How far to the next level, in what this officer learns from. */
export function growth(company: Company, id: OfficerId) {
  const { levels } = officerById.get(id)!;
  const xp = company.xp[id] ?? 0;
  const next = levels.find((need) => xp < need);
  return { xp, next, share: next ? xp / next : 1 };
}
export const learns = {
  miles: 'miles sailed',
  sales: 'cargoes sold at a profit',
  crates: 'crates of fish hauled',
  parleys: 'tolls and signals settled',
  outposts: 'outposts supplied',
  finds: 'log entries found',
  bargains: 'bargains in small ports',
} as const;
export const grades = ['New aboard', 'Settled in', 'Master of the post'] as const;

/** The berths still closed at this renown, and how far off each is. */
export const closedBerths = (renown: number) =>
  berthRenown.flatMap((need, i) => (need > renown ? [{ rank: terms.berthRanks[i]!, more: need - renown }] : []));
