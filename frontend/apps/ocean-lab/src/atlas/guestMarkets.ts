import { food } from '@shared/data/economy/rumours.json';
import { foods } from './foodStores';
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
    const board = {
      ...snapshot,
      observedAt: entry.observedAt,
      source: entry.source,
      sourceRef: entry.sourceRef ?? null,
      serverTimeMs: data.serverTimeMs,
    };
    markets[id] = board;
    // The session supplies visit times only. Severity belongs to the guest's own frozen stalls.
    const staples = foods.filter((good) => board.lines?.[good]);
    delete entry.severeFood;
    if (
      staples.length &&
      staples.every((good) => 100 * board.stock[good]! < food.urgentPercent * board.lines![good]!.target)
    )
      entry.severeFood = true;
    entry.goods = Object.fromEntries(Object.keys(board.lines ?? {}).map((good) => [good, posted(board, good)!]));
  }
  snapshots.set(store, markets);
  return markets;
}

// The finder shows the open board separately and lists only observed destinations.
export function guestOffers(markets: Record<string, Board>, good: string) {
  return Object.entries(markets).flatMap(([port, market]) => {
    const quote = posted(market, good);
    const { source, sourceRef, observedAt, serverTimeMs } = market;
    return quote ? [{ port, ...quote, source, sourceRef, observedAt, serverTimeMs }] : [];
  });
}
