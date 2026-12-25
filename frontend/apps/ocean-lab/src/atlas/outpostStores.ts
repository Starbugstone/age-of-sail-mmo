import type { InjectionKey } from 'vue';
import { computed, shallowRef } from 'vue';
import tuning from '@shared/data/economy/coastal-markets.json';
import { goodsById, costAfter, costShare, quote, soloInventory, type Board, type Receipt, type Saved } from './markets';
import { noteDeed } from './captainLog/soloLog';
import { gunPairs } from './armament';
import { haggleOffshore } from './company/companyRules';
import { crewWorked, readSoloCompany } from './company/soloCompany';
import { read } from './marketRequest';
import { eaten, leanStock, outpostLines, outposts, storeState, type Outpost, type OutpostState } from './outposts';
import { since } from './marketBook';
import { together, type SoloStore } from './soloStore';
import { readTrade, writeTrade } from './soloTrade';

/** Provisions for one outpost: an outpost only buys, so a sale carries the least it may earn. */
export type ProvisionOrder = { commandId: string; commodity: string; units: number; epoch: number; minTotal: number };
type Provisions = Pick<ProvisionOrder, 'commodity' | 'units' | 'minTotal'>;
type Quantities = Record<string, number>;
export type Sighting = { observedAt: number; stock: Quantities };

const tickOf = (now: number) => Math.floor(now / 1000 / tuning.tickSeconds);

/** Mirrors OutpostStore::project: each store eaten down from its last sale, or at its unsupplied level. */
export function soloStores(outpost: Outpost, saved: Saved['outposts'], now: number): Quantities {
  return Object.fromEntries(
    Object.entries(outpostLines(outpost)).map(([good, line]) => {
      const lean = leanStock(outpost, good, line);
      const row = saved?.[outpost.id + '/' + good];
      return [good, row ? eaten(line, Math.min(2 * line.target, row.units), lean, row.tick, tickOf(now)) : lean];
    }),
  );
}

/** Mirrors OutpostService::sell for a solo or guest voyage: one save holds purse, hold and stores. */
export function soloOutpost(store: SoloStore, outpost: Outpost, order?: Provisions, now = Date.now()) {
  return together(store, (draft) => landingAt(draft, outpost, order, now));
}
function landingAt(
  store: SoloStore,
  outpost: Outpost,
  order: Provisions | undefined,
  now: number,
): Board & { receipt?: Receipt } {
  const haggle = haggleOffshore(readSoloCompany(store), gunPairs(soloInventory(store).refits ?? []));
  let receipt: Receipt | undefined;
  if (order) {
    if (outpost.closed) throw Error(outpost.closed);
    const save = readTrade(store);
    const { commodity: good, units, minTotal } = order;
    const name = goodsById.get(good)?.name.toLowerCase() ?? good;
    const line = outpostLines(outpost)[good];
    if (!line) throw Error(outpost.name + ' does not buy ' + name + '.');
    const aboard = save.hold[good] ?? 0;
    if (aboard < units)
      throw Error(aboard ? 'Only ' + aboard + ' of ' + name + ' aboard.' : 'There is no ' + name + ' aboard.');
    const stock = soloStores(outpost, save.outposts, now)[good]!;
    const total = quote({ ...line, haggle }, stock, 'sell', units);
    if (total === null) {
      const room = Math.max(0, 2 * line.target - stock);
      throw Error(
        room
          ? outpost.crew + ' has room for only ' + room + ' more of ' + name + '. Check the new quote.'
          : outpost.crew + ' has all the ' + name + ' it can store.',
      );
    }
    if (total < minTotal) throw Error('The price moved beyond your limit. Check the new quote.');
    save.cost ??= { hold: {}, entrepot: {} };
    const paid = costShare(save.cost.hold[good] ?? null, aboard, units);
    save.cost.hold[good] = costAfter(save.cost.hold[good] ?? null, aboard, -units);
    save.hold[good] = aboard - units;
    save.purse += total;
    (save.outposts ??= {})[outpost.id + '/' + good] = { units: stock + units, tick: tickOf(now) };
    writeTrade(store, save);
    const profit = paid === null ? null : total - paid;
    noteDeed(store, { type: 'outpost', id: outpost.id, good, profit }, now);
    crewWorked(store, 'outpost', { total, profit });
    receipt = { total };
  }
  const saved = readTrade(store).outposts;
  const { cost, ...held } = soloInventory(store);
  return {
    ...held,
    ...(haggle && { haggle }),
    cost: { hold: cost?.hold ?? {}, entrepot: {} },
    lines: outpostLines(outpost),
    stock: soloStores(outpost, saved, now),
    observedAt: now,
    serverTimeMs: now,
    receipt,
  };
}

/** The live board and, after a sale, its receipt. */
export async function requestOutpost(id: string, order?: ProvisionOrder) {
  return read<{ board: Board; receipt?: Receipt | null }>('outposts/' + id, order);
}

/**
 * What the captain saw on each visit: nothing about a place never visited, and nothing newer than
 * the last look. Online the fleet's visits are kept by the server; a solo or guest voyage keeps
 * its own beside its purse.
 */
export const outpostBookKey: InjectionKey<OutpostBook> = Symbol('outposts');
export type OutpostBook = ReturnType<typeof createOutpostBook>;
const soloKey = 'maestrale.mediterranean.outposts.v1';

export function createOutpostBook(online: boolean, store: SoloStore) {
  const seen = shallowRef<Readonly<Record<string, Sighting>>>({});
  function merge(entries: Record<string, Sighting>) {
    const next = { ...seen.value };
    for (const [id, entry] of Object.entries(entries))
      if (entry.observedAt >= (next[id]?.observedAt ?? 0))
        next[id] = { observedAt: entry.observedAt, stock: entry.stock };
    seen.value = next;
  }
  if (!online) {
    try {
      merge(JSON.parse(store.getItem(soloKey) ?? '{}') as Record<string, Sighting>);
    } catch {
      // An unreadable log starts empty.
    }
  }
  /** The second line of the name over each place that takes provisions. */
  const captions = computed(
    () =>
      new Map(outposts.flatMap((o) => (o.closed ? [] : [[o.id, outpostNews(o, seen.value[o.id], 0).short] as const]))),
  );
  return {
    seen,
    caption: (id: string) => captions.value.get(id) ?? '',
    async load() {
      if (online) merge((await read<{ entries: Record<string, Sighting> }>('outposts')).entries);
    },
    record(id: string, board: Board) {
      if (!board.lines || board.observedAt === undefined) return;
      merge({ [id]: { observedAt: board.observedAt, stock: board.stock } });
      if (online) return;
      try {
        store.setItem(soloKey, JSON.stringify(seen.value));
      } catch {
        // Browser storage can be full. The log then lasts for the voyage.
      }
    },
  };
}

const lower = (good: string) => goodsById.get(good)!.name.toLowerCase();
const list = (words: string[]) =>
  words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words.at(-1) : (words[0] ?? '');
/** "grain, salted fish, wine and olive oil" */
export const wants = (outpost: Outpost) => list(Object.keys(outpostLines(outpost)).map(lower));

export interface OutpostNews {
  state: OutpostState | 'unknown';
  /** For the name over the place and the chart mark. */
  short: string;
  /** For the chart's place card. */
  text: string;
}
/** What the captain knows of a place's needs, in words. */
export function outpostNews(outpost: Outpost, seen: Sighting | undefined, now: number): OutpostNews {
  if (!seen) return { state: 'unknown', short: 'takes provisions', text: 'Needs unknown. Visit to see its stores.' };
  const lines = Object.entries(outpostLines(outpost));
  const states = lines.map(([good, line]) => storeState(seen.stock[good] ?? 0, 2 * line.target));
  const missing = lines.filter((_, i) => states[i] === 'short').map(([good]) => lower(good));
  const state = missing.length ? 'short' : states.includes('room') ? 'room' : 'stocked';
  const detail = { short: 'Short of ' + list(missing), room: 'Room for more', stocked: 'Well stocked' }[state];
  return {
    state,
    short: {
      short: missing.length > 1 ? 'short of provisions' : 'short of ' + list(missing),
      room: 'takes provisions',
      stocked: 'well stocked',
    }[state],
    text: detail + ' · seen ' + since(seen.observedAt, now),
  };
}
