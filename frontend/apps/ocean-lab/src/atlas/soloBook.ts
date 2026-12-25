import { seedNeighbourRank, seedSpacingKm } from '@shared/data/economy/market-book.json';
import tradeRules from '@shared/data/economy/coastal-markets.json';
import { towns } from './directory';
import type { MarketBook } from './marketBook';
import { posted, soloMarket, soloStocks, type Board } from './markets';
import type { SoloStore } from './soloStore';

/**
 * What a solo captain knows of the world's markets (docs/economy.md#market-book): the quays they
 * docked at and the ports merchants told them about, each frozen at the moment it was seen. The
 * online game keeps the same book on the server.
 */
export const soloBookKey = 'maestrale.mediterranean.market-book.v1';
/** About 2 kB each: the oldest go first, long before browser storage fills. */
const keep = 300;
const home = 'gn-3164603'; // Venice, where a solo voyage begins.

type Source = 'docked' | 'hail' | 'letter' | 'seeded';
type Sighting = { observedAt: number; source: Source; sourceRef: string | null } & Pick<Board, 'lines' | 'stock'>;
type Pages = Record<string, Sighting>;
export type Learned = 'new' | 'newer' | 'known';

const byId = new Map(towns.map((t) => [t.id, t]));
/** The page in use. Browser storage can be full or blocked, and then the book lasts for the voyage. */
const open = new WeakMap<SoloStore, { saved: string | null; pages: Pages }>();

function look(store: SoloStore, port: string, source: Source, observedAt: number, sourceRef: string | null): Sighting {
  const { lines, stock } = soloMarket(store, byId.get(port)!, undefined, observedAt);
  return { observedAt, source, sourceRef, lines, stock };
}

/**
 * The charts a new captain sails with: home, the town next door for a first cargo within the hour,
 * and the nearest three large ports, well apart.
 */
export function startingPorts(from = home) {
  const start = byId.get(from)!;
  const km = (a: typeof start, b: typeof start) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) / 1000;
  const near = towns.filter((t) => t !== start).sort((a, b) => km(a, start) - km(b, start));
  const picked = [start];
  for (const town of near) {
    if (town.rank <= 2 && picked.length < 4 && picked.every((p) => km(p, town) >= seedSpacingKm)) picked.push(town);
  }
  const neighbour = near.find((t) => t.rank <= seedNeighbourRank)!;
  return [...new Set([...picked, neighbour])].map((t) => t.id);
}

function read(store: SoloStore, now: number): Pages {
  let saved: string | null = null;
  try {
    saved = store.getItem(soloBookKey);
  } catch {
    // Storage is blocked. The copy in memory still serves this voyage.
  }
  const had = open.get(store);
  if (had && had.saved === saved) return had.pages;
  let pages: Pages | null = null;
  try {
    pages = JSON.parse(saved ?? 'null') as Pages | null;
  } catch {
    // An unreadable book starts again from the first charts.
  }
  if (!pages || typeof pages !== 'object') {
    pages = Object.fromEntries(startingPorts().map((id) => [id, look(store, id, 'seeded', now, null)]));
    write(store, pages);
  } else open.set(store, { saved, pages });
  return pages;
}

function write(store: SoloStore, pages: Pages) {
  const newest = Object.entries(pages)
    .filter(([id]) => byId.has(id))
    .sort(([, a], [, b]) => b.observedAt - a.observedAt)
    .slice(0, keep);
  const kept = Object.fromEntries(newest);
  const text = JSON.stringify(kept);
  let saved: string | null;
  try {
    store.setItem(soloBookKey, text);
    saved = text;
  } catch {
    try {
      saved = store.getItem(soloBookKey);
    } catch {
      saved = null;
    }
  }
  open.set(store, { saved, pages: kept });
}

/** Writes down a port's prices as they stood at `observedAt`. Older news never replaces newer. */
export function learnPrices(
  store: SoloStore,
  port: string,
  source: 'docked' | 'hail' | 'letter',
  observedAt: number,
  now = observedAt,
  from: string | null = null,
): Learned {
  if (!byId.has(port)) return 'known';
  const pages = read(store, now);
  const had = pages[port];
  if (had && had.observedAt >= observedAt) return 'known';
  // The save keeps one balance per stall, so an order placed since cannot be taken back out of it.
  if (
    Object.entries(soloStocks(store)).some(
      ([id, row]) => id.startsWith(port + '/') && row.tick * tradeRules.tickSeconds * 1000 > observedAt,
    )
  )
    return 'known';
  write(store, { ...pages, [port]: look(store, port, source, observedAt, from) });
  return had ? 'newer' : 'new';
}

/** The book in the shape the chart and the market desk read online. */
export function soloBook(store: SoloStore, now = Date.now()): { book: MarketBook; markets: Record<string, Board> } {
  const book: MarketBook = { serverTimeMs: now, entries: {} };
  const markets: Record<string, Board> = {};
  for (const [id, page] of Object.entries(read(store, now))) {
    const board: Board = { purse: 0, hold: {}, ...page, serverTimeMs: now };
    markets[id] = board;
    book.entries[id] = {
      observedAt: page.observedAt,
      source: page.source,
      sourceRef: page.sourceRef,
      goods: Object.fromEntries(Object.keys(page.lines ?? {}).map((good) => [good, posted(board, good)!])),
    };
  }
  return { book, markets };
}
