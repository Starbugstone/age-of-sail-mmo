import { describe, it, expect, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import parity from '@shared/data/economy/market-parity.json';
import { memoryStore } from './soloStore';
import { findTowns, towns } from './directory';
import {
  commodities,
  costAfter,
  costShare,
  limitFields,
  paidEach,
  profile,
  quote,
  soloMarket,
  trade,
  unitPrice,
} from './markets';
import type { Line } from './markets';
import { balancedMean, mapIndex, nearbyNews, sideOf, soloIndex, survey, tradeClues } from './tradeIndex';
import { createRegionalEvents } from './regionalEvents';

/** Markets with no event in force: the server's calm lines. */
const calm = createRegionalEvents(undefined, false);

const town = (id: string) => towns.find((t) => t.id === id)!;
const SAMPLES = [
  'gn-3164603',
  'gn-3181402',
  'gn-259973',
  'gn-361058',
  'gn-2995469',
  'gn-2509954',
  'gn-2509588',
  'gn-262693',
];
// Quote vectors: one line per sample port (staple or regional good in turn) and two admin-sized
// lines that need the full 64-bit range, at an empty, a third-full, a balanced and a full quay.
// Each row: [line index, stock, side, units, total|null].
const QUOTE_LINES: Line[] = [
  ...SAMPLES.map((id, i) => {
    const market = profile(town(id));
    return market.line(i % 2 ? market.goods[market.goods.length - 1]! : market.goods[0]!);
  }),
  { target: 10000, value: 100000, flow: 500, swing: 65 },
  { target: 2, value: 10, flow: 0, swing: 18 },
];
function quoteVectors() {
  const out: [number, number, 'buy' | 'sell', number, number | null][] = [];
  QUOTE_LINES.forEach((line, i) => {
    for (const stock of [0, Math.floor(line.target / 3), line.target, 2 * line.target])
      for (const side of ['buy', 'sell'] as const)
        for (const units of [1, 7, line.target]) out.push([i, stock, side, units, quote(line, stock, side, units)]);
  });
  return out;
}
/** The map index is pinned at a fixed moment, merchant calls included (MarketIndexTest reads the same instant). */
const PARITY_NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const COSTS: [number | null, number, number, number | null][] = [
  [null, 0, 5, 930],
  [930, 5, 5, 930],
  [1860, 10, -4, 0],
  [1116, 6, -6, 0],
  [null, 3, 2, 400],
  [null, 3, -1, 0],
  [101, 3, -1, 0],
  [0, 4, 3, 0],
  // Adding to a held stack counts an unrecorded side as 0: 6 unrecorded crates + 2 bought for 800.
  [null, 6, 2, 800],
  [null, 4, 3, 0],
  [930, 5, 2, null],
  [null, 5, 2, null],
  [null, 0, 2, null],
  [null, 4, 0, 0],
];

describe('market parity with the server', () => {
  // UPDATE_PARITY=1 npx vitest run tradeIndex rewrites the fixture that MarketParityTest.php reads.
  it('matches the shared fixture for lines, the default map index and cost basis', () => {
    const fixture = {
      note: 'Pinned by frontend/apps/ocean-lab/src/atlas/tradeIndex.test.ts and backend/tests/Unit/Market/MarketParityTest.php. Regenerate with UPDATE_PARITY=1 npx vitest run tradeIndex after an intended rule change.',
      averages: mapIndex(survey({}, PARITY_NOW, calm)).goods,
      lines: Object.fromEntries(
        SAMPLES.map((id) => {
          const market = profile(town(id));
          return [id, Object.fromEntries(market.goods.map((g) => [g, market.line(g)]))];
        }),
      ),
      costs: COSTS.map(([cost, held, delta, paid]) => ({
        cost,
        held,
        delta,
        paid,
        after: costAfter(cost, held, delta, paid),
        share: delta < 0 ? costShare(cost, held, -delta) : null,
      })),
      quoteLines: QUOTE_LINES,
      quotes: quoteVectors(),
    };
    if (process.env.UPDATE_PARITY) {
      const path = new URL('../../../../../shared/data/economy/market-parity.json', import.meta.url);
      // One quote row per line: collapse arrays of plain values.
      const text = JSON.stringify(fixture, null, 2).replace(
        /\[\s*\n((?:\s*(?:-?\d+|null|"[a-z]+"),?\n)+)\s*\]/g,
        (_, items: string) =>
          '[' +
          items
            .split(',')
            .map((v) => v.trim())
            .join(', ') +
          ']',
      );
      writeFileSync(path, text + '\n');
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(fixture);
    }
    expect(fixture).toEqual(parity);
  });
});

describe('regional goods and the map index', () => {
  it('lists only what a town trades and makes every origin cheaper than every buyer', () => {
    const venice = profile(findTowns('Venice')[0]!);
    expect(venice.goods).toContain('glass');
    expect(venice.goods).not.toContain('spices');
    const burano = profile(findTowns('Burano')[0]!);
    expect(burano.goods.filter((g) => !trade('gn-3181402').makes.includes(g)).length).toBeLessThan(7);
    // At the epoch no merchant has called yet, so every line sits at its default.
    const index = mapIndex(survey({}, 0, calm));
    for (const c of commodities) expect(index.goods[c.id]?.ports).toBeGreaterThan(1);
    expect(index.notable).toEqual([]);
    const dearest: Record<string, number> = {},
      cheapest: Record<string, number> = {};
    for (const t of towns) {
      const market = profile(t);
      // Posted prices at the balanced stock.
      const at = (id: string, side: 'buy' | 'sell') => quote(market.line(id), market.line(id).target, side, 1)!;
      for (const id of market.makes) dearest[id] = Math.max(dearest[id] ?? 0, at(id, 'buy'));
      for (const id of market.wants) cheapest[id] = Math.min(cheapest[id] ?? Infinity, at(id, 'sell'));
    }
    for (const c of commodities.filter((c) => c.class !== 'staple')) {
      expect(dearest[c.id]).toBeLessThan(index.goods[c.id]!.average);
      expect(dearest[c.id]! * 1.5).toBeLessThan(cheapest[c.id]!);
    }
  });

  it('balances the map average between the towns that sell a good cheap and the towns that pay dear', () => {
    // Two makers and 58 buyers: the plain mean over towns (3131) would read every buyer as average.
    expect(
      balancedMean([
        [1400 + 1460, 2],
        [0, 0],
        [58 * 3190, 58],
      ]),
    ).toBe(2310);
    // Means 10/3, 7 and 5/2: 77/18 = 4.28. One group alone is the plain mean, rounded half up.
    expect(
      balancedMean([
        [10, 3],
        [7, 1],
        [5, 2],
      ]),
    ).toBe(4);
    expect(balancedMean([[5, 2]])).toBe(3);
    expect(balancedMean([])).toBe(0);
    // At rest every town pays above the map average for what it wants or imports, and sells what
    // it makes or exports below it.
    const index = mapIndex(survey({}, 0, calm));
    const checked = [0, 0, 0];
    for (const t of towns) {
      const market = profile(t);
      for (const id of market.goods) {
        const side = sideOf(t.id, id);
        const average = index.goods[id]!.average;
        if (side === 2) expect(unitPrice(market.line(id), 'sell'), t.name + ' wants ' + id).toBeGreaterThan(average);
        if (side === 0) expect(unitPrice(market.line(id), 'buy'), t.name + ' makes ' + id).toBeLessThan(average);
        checked[side]!++;
      }
    }
    expect(checked[0]).toBeGreaterThan(1200);
    expect(checked[2]).toBeGreaterThan(2500);
    // Chios mastic: made in 2 towns, wanted in 58. Its average sits between the two prices.
    const mastic = index.goods['mastic']!;
    expect(mastic.ports).toBe(60);
    expect(mastic.average).toBeGreaterThan(2200 * 0.95);
    expect(mastic.average).toBeLessThan(2200 * 1.15);
  });

  it('hears the nearest solo shortage and keeps the average price paid through storage', ({ onTestFinished }) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    onTestFinished(() => clock.mockRestore());
    const store = memoryStore(),
      venice = findTowns('Venice')[0]!,
      chioggia = findTowns('Chioggia')[0]!;
    const order = { commodity: 'grain', units: 5, commandId: 'a', epoch: 0, side: 'buy' as const };
    let board = soloMarket(store, venice, { ...order, maxTotal: 930 });
    expect(board.cost!.hold.grain).toBe(930);
    const second = quote(board.lines!.grain!, board.stock.grain!, 'buy', 5)!;
    board = soloMarket(store, venice, { ...order, maxTotal: second });
    expect(board.cost!.hold.grain).toBe(930 + second);
    board = soloMarket(store, venice, {
      ...order,
      side: 'sell',
      units: 4,
      ...limitFields(quote(board.lines!.grain!, board.stock.grain!, 'sell', 4)!, 'sell'),
    });
    const after = costAfter(930 + second, 10, -4)!;
    expect(board.cost!.hold.grain).toBe(after);
    expect(paidEach(board.cost!.hold.grain, board.hold.grain!)).toBe(Math.round(after / 6));
    board = soloMarket(store, venice, { ...order, side: 'store', units: 3 });
    const moved = costShare(after, 6, 3)!;
    expect(board.cost).toEqual({ hold: { grain: after - moved }, entrepot: { grain: moved } });
    // Chioggia's glass at a fifth of its reserve reads as a shortage heard in Venice.
    const saved = JSON.parse(store.getItem('maestrale.solo.trade.v1')!) as { markets: Record<string, unknown> };
    const target = profile(chioggia).line('glass').target;
    saved.markets[chioggia.id + '/glass'] = { units: Math.floor(target / 5), tick: 0 };
    store.setItem('maestrale.solo.trade.v1', JSON.stringify(saved));
    const news = nearbyNews(soloIndex(store), venice);
    expect(news[0]).toMatchObject({ port: chioggia.id, name: 'Chioggia', commodity: 'glass', kind: 'short' });
    expect(news[0]!.km).toBeLessThan(40);
  });

  it('points each export to a buyer and each want to a source', () => {
    const venice = findTowns('Venice')[0]!;
    const clues = tradeClues(venice);
    const glass = clues.find((c) => c.kind === 'sell' && c.commodity === 'glass')!;
    expect(trade(glass.port).wants).toContain('glass');
    for (const c of clues.filter((c) => c.kind === 'source'))
      expect([trade(c.port).export, ...trade(c.port).makes]).toContain(c.commodity);
    expect(clues.filter((c) => c.kind === 'source').length).toBe(1 + trade(venice.id).wants.length);
  });
});
