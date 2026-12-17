import { towns } from './directory';
import type { MarketBook } from './marketBook';
import { posted, soloMarket, type Board } from './markets';
import type { SoloStore } from './soloStore';

// A guest trades in a page-local economy. The session supplies the visit times.
// Freeze the guest's own curves before any local order can move that visit's prices.
const snapshots = new WeakMap<SoloStore, Record<string, Board>>();
const byId = new Map(towns.map((t) => [t.id, t]));
export function guestMarkets(data: MarketBook, store: SoloStore) {
  const saved = snapshots.get(store) ?? {};
  const markets: Record<string, Board> = {};
  for (const [id, entry] of Object.entries(data.entries)) {
    const town = byId.get(id);
    if (!town) continue;
    const previous = saved[id];
    const snapshot =
      previous?.observedAt === entry.observedAt ? previous : soloMarket(store, town, undefined, entry.observedAt);
    const board = { ...snapshot, observedAt: entry.observedAt, source: entry.source, serverTimeMs: data.serverTimeMs };
    markets[id] = board;
    entry.goods = Object.fromEntries(Object.keys(board.lines ?? {}).map((good) => [good, posted(board, good)!]));
  }
  snapshots.set(store, markets);
  return markets;
}
