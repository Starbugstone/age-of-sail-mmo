import type { Observation } from './marketBook';
import rules from '@shared/data/economy/coastal-markets.json';
import { availableUnits, costShare, nthUnit, publicQuote, quote, type Band, type Line } from './markets';

/**
 * Trade leads: where a good bought here, or a stack already aboard, sells for the most. One pure
 * algorithm, mirrored by the server's MarketLeads (PHP) and pinned by leads-parity.json, so solo
 * play and the online endpoint rank the same buyers for the same inputs. Integers only, in soldi.
 *
 * The destination is priced along its own curve (a big sale earns less per unit) and capped by
 * the room left below twice its reserve. New purchases leave room for competing deliveries. Held cargo
 * keeps the full quantity whose last unit still pays.
 */
export const leadRules = rules.leads;

export type Listing = { line: Line; stock: number };
/** The goods side of the trade: buying here (live stock, purse and hold cap) or a stack aboard. */
export type Origin =
  { kind: 'buy'; listing: Listing; cap: number } | { kind: 'held'; units: number; cost: number | null };
export type Candidate = { port: string; km: number; listing: Listing };
/** Units and the whole-sale proceeds at the buyer for that many, ascending. */
export type Ladder = [units: number, proceeds: number][];
export type Buyer = Partial<Observation> & {
  port: string;
  km: number;
  /** Posted price of the next unit sold there. */
  sell: number;
  roomBand: Band;
  /** The quantity the lead proposes. */
  units: number;
  /** Last profitable unit at observation time. Older books omit this. */
  profitableUnits?: number;
  /** What those units cost here, or what was paid for them; null when the stack's cost is unrecorded. */
  cost: number | null;
  proceeds: number;
  /** proceeds − cost; null when the cost is unrecorded. */
  profit: number | null;
  /** The most units that buyer has room for, within the origin cap. */
  cap: number;
  ladder: Ladder;
};

/**
 * Whether selling the n-th unit for `gain` beats what it cost here. Bought: the n-th unit's own
 * price. Held: the stack's exact average (gain × units > paid), not its rounded cost share, whose
 * cent steps would make the margin rise and fall and mislead the search below.
 */
function pays(origin: Origin, n: number, gain: number | null): boolean {
  if (gain === null) return false;
  if (origin.kind === 'held') return origin.cost === null ? gain > 0 : gain * origin.units > origin.cost;
  const cost = nthUnit(origin.listing.line, origin.listing.stock, 'buy', n);
  return cost !== null && gain > cost;
}
function costOf(origin: Origin, n: number): number | null {
  if (origin.kind === 'buy') return quote(origin.listing.line, origin.listing.stock, 'buy', n);
  return costShare(origin.cost, origin.units, n);
}
function originCap(origin: Origin) {
  return origin.kind === 'buy'
    ? Math.min(origin.cap, availableUnits(origin.listing.line, origin.listing.stock))
    : origin.units;
}

/** Ladder quantities: 1, 2, 5, 10, 20, 50 … up to the cap, plus the proposed quantity and the cap. */
export function ladderUnits(cap: number, units: number, profitableUnits = 0): number[] {
  const set = new Set<number>();
  for (let step = 1; step <= cap; step *= 10) for (const k of [1, 2, 5]) if (k * step <= cap) set.add(k * step);
  if (units >= 1) set.add(units);
  if (profitableUnits >= 1) set.add(profitableUnits);
  if (cap >= 1) set.add(cap);
  return [...set].sort((a, b) => a - b);
}

/**
 * Proceeds for n units read from a ladder: exact on a rung, a straight line between rungs (below
 * the concave curve, so never more than the buyer pays) and flat past the last rung, where the
 * buyer has no more room. 0 for n < 1.
 */
export function ladderProceeds(ladder: Ladder, n: number): number {
  if (n < 1 || !ladder.length) return 0;
  let lo: [number, number] = [0, 0];
  for (const rung of ladder) {
    if (rung[0] === n) return rung[1];
    if (rung[0] > n) return lo[1] + Math.floor(((rung[1] - lo[1]) * (n - lo[0])) / (rung[0] - lo[0]));
    lo = rung;
  }
  return lo[1];
}

/** One buyer's best trade for this origin, or null when not one unit pays. */
export function evaluate(origin: Origin, buyer: Candidate): Buyer | null {
  const { line, stock } = buyer.listing;
  const cap = Math.max(0, Math.min(originCap(origin), 2 * line.target - stock));
  if (cap < 1) return null;
  // The margin of the n-th unit only falls: binary search for the last one that pays.
  let lo = 0,
    hi = cap;
  while (lo < hi) {
    const m = Math.ceil((lo + hi) / 2);
    if (pays(origin, m, nthUnit(line, stock, 'sell', m))) lo = m;
    else hi = m - 1;
  }
  if (lo < 1) return null;
  const profitableUnits = lo;
  if (origin.kind === 'buy') {
    const here = origin.listing.line.target;
    if (Math.min(here, line.target) * rules.thinMarketRatio <= Math.max(here, line.target))
      lo = Math.ceil(lo / rules.suggestedLoadDivisor);
  }
  const proceeds = quote(line, stock, 'sell', lo)!;
  const cost = origin.kind === 'held' && origin.cost === null ? null : costOf(origin, lo);
  const posted = publicQuote(line, stock);
  return {
    port: buyer.port,
    km: buyer.km,
    sell: posted.sell,
    roomBand: posted.roomBand,
    units: lo,
    profitableUnits,
    cost,
    proceeds,
    profit: cost === null ? null : proceeds - cost,
    cap,
    ladder: ladderUnits(cap, lo, profitableUnits).map((n) => [n, quote(line, stock, 'sell', n)!]),
  };
}

const value = (b: Buyer) => b.profit ?? b.proceeds;
/** Best first: more silver, then nearer, then port id; nothing that loses money. */
function byValue(a: Buyer, b: Buyer) {
  return value(b) - value(a) || a.km - b.km || (a.port < b.port ? -1 : a.port > b.port ? 1 : 0);
}
/** Silver per km, compared without division (km of 0 counts as 1). */
function byRate(a: Buyer, b: Buyer) {
  return value(b) * Math.max(1, a.km) - value(a) * Math.max(1, b.km) || byValue(a, b);
}

/**
 * Which candidates to price: in range, then the `evaluate` best posted sell prices above the
 * first unit's cost here, plus the `nearby` nearest of those, so a short hop is never dropped for
 * a dearer port across the sea. Candidates arrive with their straight-line km to this quay.
 */
export function shortlist(origin: Origin, candidates: Candidate[], limits = leadRules): Candidate[] {
  const priced = candidates
    .filter((c) => c.km <= limits.rangeKm)
    .map((c) => ({ c, sell: nthUnit(c.listing.line, c.listing.stock, 'sell', 1) }))
    .filter((x): x is { c: Candidate; sell: number } => pays(origin, 1, x.sell));
  const tie = (a: Candidate, b: Candidate) => a.km - b.km || (a.port < b.port ? -1 : a.port > b.port ? 1 : 0);
  const dear = [...priced].sort((a, b) => b.sell - a.sell || tie(a.c, b.c)).slice(0, limits.evaluate);
  const near = [...priced].sort((a, b) => tie(a.c, b.c)).slice(0, limits.nearby);
  const out = new Map<string, Candidate>();
  for (const { c } of [...dear, ...near]) out.set(c.port, c);
  return [...out.values()].sort(tie);
}

/**
 * The buyers a market shows for one good: the `keep` most profitable, then the best silver per km
 * if it is not already among them (a short hop). Held stacks with no recorded cost rank by proceeds.
 */
export function bestBuyers(origin: Origin, candidates: Candidate[], limits = leadRules): Buyer[] {
  const priced = shortlist(origin, candidates, limits)
    .map((c) => evaluate(origin, c))
    .filter((b): b is Buyer => b !== null && value(b) > 0);
  const top = [...priced].sort(byValue).slice(0, limits.keep);
  const hop = [...priced].sort(byRate)[0];
  return hop && !top.some((b) => b.port === hop.port) ? [...top, hop] : top;
}

/** Straight-line km between two towns' positions, as the server measures it (settlement pos). */
export function townKm(a: { pos: { x: number; z: number } }, b: { pos: { x: number; z: number } }) {
  return Math.round(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) / 1000);
}

/** Every other town that lists `id`, with its km from `here`; `listing` reads its line and stock. */
export function candidatesFor<T extends { id: string; pos: { x: number; z: number } }>(
  here: T,
  towns: readonly T[],
  lists: (town: T) => boolean,
  listing: (town: T) => Listing,
  limits = leadRules,
): Candidate[] {
  const out: Candidate[] = [];
  for (const town of towns) {
    if (town.id === here.id || !lists(town)) continue;
    const km = townKm(here, town);
    if (km <= limits.rangeKm) out.push({ port: town.id, km, listing: listing(town) });
  }
  return out;
}
