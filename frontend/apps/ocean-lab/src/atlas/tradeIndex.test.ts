import { describe, it, expect, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import parity from '@shared/data/economy/market-parity.json';
import { memoryStore } from './soloStore';
import { findTowns, towns } from './directory';
import { commodities, costAfter, costShare, paidEach, profile, quote, soloMarket, trade } from './markets';
import { mapIndex, nearbyNews, soloIndex, survey, tradeClues } from './tradeIndex';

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
      averages: mapIndex(survey()).goods,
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
    };
    if (process.env.UPDATE_PARITY) {
      const path = new URL('../../../../../shared/data/economy/market-parity.json', import.meta.url);
      writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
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
    const index = mapIndex(survey());
    for (const c of commodities) expect(index.goods[c.id]?.ports).toBeGreaterThan(1);
    expect(index.notable).toEqual([]);
    const dearest: Record<string, number> = {},
      cheapest: Record<string, number> = {};
    for (const t of towns) {
      const market = profile(t);
      for (const id of market.makes) dearest[id] = Math.max(dearest[id] ?? 0, quote(market.line(id), 1, 'buy', 1)!);
      for (const id of market.wants)
        cheapest[id] = Math.min(cheapest[id] ?? Infinity, quote(market.line(id), 0, 'sell', 1)!);
    }
    for (const c of commodities.filter((c) => c.class !== 'staple')) {
      expect(dearest[c.id]).toBeLessThan(index.goods[c.id]!.average);
      expect(dearest[c.id]! * 1.5).toBeLessThan(cheapest[c.id]!);
    }
  });

  it('hears the nearest solo shortage and keeps the average price paid through storage', ({ onTestFinished }) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    onTestFinished(() => clock.mockRestore());
    const store = memoryStore(),
      venice = findTowns('Venice')[0]!,
      chioggia = findTowns('Chioggia')[0]!;
    const order = { commodity: 'grain', units: 5, commandId: 'a', epoch: 0, side: 'buy' as const };
    let board = soloMarket(store, venice, { ...order, total: 930 });
    expect(board.cost!.hold.grain).toBe(930);
    board = soloMarket(store, venice, { ...order, total: 930 });
    board = soloMarket(store, venice, {
      ...order,
      side: 'sell',
      units: 4,
      total: quote(board.lines!.grain!, board.stock.grain!, 'sell', 4)!,
    });
    expect(board.cost!.hold.grain).toBe(1116);
    expect(paidEach(board.cost!.hold.grain, board.hold.grain!)).toBe(186);
    board = soloMarket(store, venice, { ...order, side: 'store', units: 3, total: 0 });
    expect(board.cost).toEqual({ hold: { grain: 558 }, entrepot: { grain: 558 } });
    // A pricing stock at a fifth of Chioggia's glass reserve reads as a shortage heard in Venice.
    const saved = JSON.parse(store.getItem('maestrale.solo.trade.v1')!) as { markets: Record<string, unknown> };
    const target = profile(chioggia).line('glass').target;
    saved.markets[chioggia.id + '/glass'] = { units: 0, tick: 0, priceStock: Math.floor(target / 5) };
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
