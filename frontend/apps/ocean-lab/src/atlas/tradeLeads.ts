import { foods } from './foodStores';
import { shallowRef, ref } from 'vue';
import rules from '@shared/data/economy/coastal-markets.json';
import type { Town } from './chart';
import { towns } from './directory';
import { bestBuyers, candidatesFor, leadRules, type Buyer, type Listing } from './leads';
import { stockId } from './fishCatch';
import {
  cargoLine,
  goodsById,
  lotLimits,
  soloFood,
  soloListing,
  soloStocks,
  soloTradeKey,
  postedLine,
  soloPart,
  trade,
  type Board,
} from './markets';
import type { SoloStore } from './soloStore';

/**
 * The trade leads a market shows (docs/api.md#trade-leads): online the server's answer, solo the
 * same algorithm (leads.ts) over the local save. Either way the ledger only reads this book.
 */
export type LeadBook = {
  /** Buyers for each good bought here, best first. */
  buy: Record<string, Buyer[]>;
  /** Buyers for each stack aboard, best first. */
  held: Record<string, Buyer[]>;
  rangeKm: number;
  /** How old the destination prices were when read (online: the survey's age); null when live. */
  surveyAgeMs: number | null;
  /** When the book was read, browser clock. */
  readAtMs: number;
};

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isBand = (v: unknown): v is Buyer['roomBand'] => v === 'plenty' || v === 'low' || v === 'scarce';
const nullableInt = (v: unknown): v is number | null => v === null || isInt(v);
function parseBuyer(v: unknown): Buyer | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Record<string, unknown>;
  if (
    typeof b.port !== 'string' ||
    !isInt(b.km) ||
    !isInt(b.sell) ||
    !isBand(b.roomBand) ||
    !isInt(b.units) ||
    b.units < 1 ||
    !nullableInt(b.cost) ||
    !isInt(b.proceeds) ||
    !nullableInt(b.profit) ||
    !isInt(b.cap) ||
    !Array.isArray(b.ladder)
  )
    return null;
  const ladder: [number, number][] = [];
  for (const rung of b.ladder as unknown[]) {
    if (!Array.isArray(rung) || rung.length !== 2 || !isInt(rung[0]) || !isInt(rung[1])) return null;
    if (ladder.length && rung[0] <= ladder.at(-1)![0]) return null;
    ladder.push([rung[0], rung[1]]);
  }
  return {
    port: b.port,
    ...(isInt(b.observedAt) && isInt(b.serverTimeMs) && typeof b.source === 'string'
      ? {
          observedAt: b.observedAt,
          serverTimeMs: b.serverTimeMs,
          source: b.source,
          ...(typeof b.sourceRef === 'string' ? { sourceRef: b.sourceRef } : {}),
        }
      : {}),
    km: b.km,
    sell: b.sell,
    roomBand: b.roomBand,
    units: b.units,
    ...(isInt(b.profitableUnits) && b.profitableUnits >= b.units && b.profitableUnits <= b.cap
      ? { profitableUnits: b.profitableUnits }
      : {}),
    cost: b.cost,
    proceeds: b.proceeds,
    profit: b.profit,
    cap: b.cap,
    ladder,
  };
}
function parseLists(v: unknown): Record<string, Buyer[]> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, Buyer[]> = {};
  for (const [good, list] of Object.entries(v)) {
    if (!goodsById.has(good) || !Array.isArray(list)) continue;
    out[good] = list.map(parseBuyer).filter((b): b is Buyer => b !== null);
  }
  return out;
}
/** Check the server's `{leads}` answer; null when it is not one. Unknown goods are dropped. */
export function parseLeads(body: unknown, readAtMs = Date.now()): LeadBook | null {
  const leads = (body as { leads?: unknown } | null)?.leads as Record<string, unknown> | undefined;
  if (!leads || typeof leads !== 'object') return null;
  const buy = parseLists(leads.buy),
    held = parseLists(leads.held);
  if (!buy || !held) return null;
  const limits = leads.limits as { rangeKm?: unknown } | undefined;
  const age =
    isInt(leads.serverTimeMs) && isInt(leads.surveyedAtMs)
      ? Math.max(0, leads.serverTimeMs - leads.surveyedAtMs)
      : null;
  return {
    buy,
    held,
    rangeKm: isInt(limits?.rangeKm) ? limits.rangeKm : leadRules.rangeKm,
    surveyAgeMs: age,
    readAtMs,
  };
}

const tickOf = (now: number) => Math.floor(now / 1000 / rules.tickSeconds);
const listsGood = (town: Town, id: string) => {
  const t = trade(town.id);
  return t.staples.includes(id) || t.makes.includes(id) || t.wants.includes(id);
};
/**
 * Other towns' solo listings, kept per half-hour tick and per saved stock record: a trade here
 * changes only this quay's record, so the buyers' listings survive it.
 */
const listings = new Map<string, { sig: string; listing: Listing }>();
function cachedListing(
  town: Town,
  id: string,
  saved: ReturnType<typeof soloStocks>,
  now: number,
  part: ReturnType<typeof soloPart>,
): Listing {
  const key = town.id + '/' + id;
  const record = saved[key];
  const sig =
    tickOf(now) +
    ':' +
    (part?.met ?? '') +
    ':' +
    JSON.stringify(foods.includes(id) ? foods.map((k) => saved[town.id + '/' + k]) : record);
  const hit = listings.get(key);
  if (hit?.sig === sig) return hit.listing;
  if (listings.size > 40000) listings.clear();
  const { line, stock } = foods.includes(id) ? soloFood(town, saved, now)[id]! : soloListing(town, id, record, now);
  const listing = { line: postedLine(town.id, id, line, part, now), stock };
  listings.set(key, { sig, listing });
  return listing;
}

let memo: { key: string; book: LeadBook } | undefined;
/**
 * The solo lead book for this quay, from the same balances as its board: buying at the board's
 * live stock capped like Max buy, and each stack aboard at its recorded cost. Memoized per tick
 * and save. `pause` lets a caller yield between goods so a large port never blocks a frame.
 */
export async function soloLeadBook(
  store: SoloStore,
  here: Town,
  board: Board,
  now = Date.now(),
  pause: () => Promise<void> = () => Promise.resolve(),
): Promise<LeadBook> {
  const key = here.id + '|' + tickOf(now) + '|' + (store.getItem(soloTradeKey) ?? '');
  const markets = board.known;
  if (!markets && memo?.key === key) return memo.book;
  const saved = soloStocks(store);
  const part = soloPart(store);
  const candidates = (cargo: string) => {
    const id = stockId(cargo);
    return candidatesFor(
      here,
      towns,
      (t) => (markets ? !!markets[t.id]?.lines?.[id] : listsGood(t, id)),
      (t) => {
        const { line, stock } = markets
          ? { line: markets[t.id]!.lines![id]!, stock: markets[t.id]!.stock[id]! }
          : cachedListing(t, id, saved, now, part);
        return { line: cargoLine(line, cargo), stock };
      },
    );
  };
  const buy: Record<string, Buyer[]> = {},
    held: Record<string, Buyer[]> = {};
  let started = performance.now();
  const breathe = async () => {
    if (performance.now() - started < 8) return;
    await pause();
    started = performance.now();
  };
  const origin = board.lines ? board : (markets?.[here.id] ?? board);
  for (const [id, line] of Object.entries(origin.lines ?? {})) {
    const good = goodsById.get(id);
    if (!good) continue;
    const stock = origin.stock[id] ?? line.target;
    const cap = lotLimits({ ...board, stock: origin.stock }, line, good).buy;
    buy[id] = cap < 1 ? [] : bestBuyers({ kind: 'buy', listing: { line, stock }, cap }, candidates(id));
    await breathe();
  }
  for (const [id, units] of Object.entries(board.hold)) {
    if (units < 1 || !goodsById.has(id)) continue;
    held[id] = bestBuyers({ kind: 'held', units, cost: board.cost?.hold[id] ?? null }, candidates(id));
    await breathe();
  }
  const book: LeadBook = { buy, held, rangeKm: leadRules.rangeKm, surveyAgeMs: null, readAtMs: Date.now() };
  if (markets) {
    for (const list of [...Object.values(buy), ...Object.values(held)]) {
      for (const buyer of list) {
        const { observedAt, source, sourceRef, serverTimeMs } = markets[buyer.port]!;
        Object.assign(buyer, { observedAt, source, serverTimeMs, ...(sourceRef ? { sourceRef } : {}) });
      }
    }
  } else memo = { key, book };
  return book;
}

export type LeadStatus = 'idle' | 'loading' | 'ready' | 'unavailable';
/**
 * The market's leads, refreshed by the market after each board read (a fill, the minute refresh).
 * A failed or missing endpoint leaves the ledger without leads; trading never depends on them.
 * Only the newest request lands, so a slow answer never replaces a newer one.
 */
export function useTradeLeads(options: {
  online: boolean;
  store: SoloStore;
  town: Town;
  request: (port: string) => Promise<LeadBook>;
  pause?: () => Promise<void>;
}) {
  const book = shallowRef<LeadBook | null>(null);
  const status = ref<LeadStatus>('idle');
  /** Browser ms spent computing the last solo book, for the verification recipe. */
  const cost = ref<number | null>(null);
  let seq = 0;
  async function refresh(board: Board | undefined) {
    if (!board) return;
    const mine = ++seq;
    if (!book.value) status.value = 'loading';
    try {
      const t0 = performance.now();
      const next = options.online
        ? await options.request(options.town.id)
        : await soloLeadBook(options.store, options.town, board, Date.now(), options.pause);
      if (mine !== seq) return;
      if (!options.online) cost.value = performance.now() - t0;
      book.value = next;
      status.value = 'ready';
    } catch {
      if (mine !== seq) return;
      book.value = null;
      status.value = 'unavailable';
    }
  }
  return { book, status, cost, refresh };
}
