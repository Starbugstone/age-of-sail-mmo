import { describe, it, expect, vi } from 'vitest';
import { memoryStore } from './soloStore';
import { findTowns, towns } from './directory';
import { profile, quote, recover, commodities, priceStock, lotLimits, soloMarket } from './markets';
describe('coastal trading', () => {
  it('finds a single port from the inland city or the coastal name', () => {
    for (const [city, port, id] of [
      ['Athens', 'Piraeus', 'gn-255274'],
      ['Tunis', 'La Goulette', 'gn-2470656'],
      ['Pisa', 'Marina di Pisa', 'gn-3173927'],
      ['Rome', 'Lido di Ostia', 'gn-3174741'],
    ] as const) {
      const t = findTowns(city)[0]!;
      expect(t.name).toBe(city + ' (' + port + ')');
      expect(t.id).toBe(id);
      expect(findTowns(port)[0]).toBe(t);
    }
  });
  it('holds the unit price across a shipment and matches the server examples', () => {
    const venice = profile(findTowns('Venice')[0]!).line('grain');
    const burano = profile(findTowns('Burano')[0]!).line('grain');
    expect([venice.target, burano.target]).toEqual([624, 25]);
    expect([quote(venice, 624, 'buy', 5), quote(venice, 619, 'sell', 5)]).toEqual([930, 840]);
    expect([quote(burano, 25, 'buy', 5), quote(burano, 20, 'sell', 5)]).toEqual([770, 690]);
    expect([quote(venice, 624, 'buy', 1), quote(venice, 619, 'buy', 1)]).toEqual([186, 186]);
    expect([quote(burano, 25, 'buy', 1), quote(burano, 20, 'buy', 1)]).toEqual([154, 154]);
    expect(recover(burano, 20, 1)).toBe(21);
    expect(recover(burano, 30, 1)).toBe(29);
    expect(recover(burano, 20, 1000)).toBe(25);
  });
  it('lets a guest buy and store a bulk lot at the posted price', ({ onTestFinished }) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    onTestFinished(() => clock.mockRestore());
    const store = memoryStore(),
      town = findTowns('Venice')[0]!;
    const board = soloMarket(store, town);
    const line = board.lines!.grain!;
    expect(lotLimits(board, line, commodities[0]!).buy).toBe(161);
    const order = { commodity: 'grain', units: 100, commandId: 'bulk', epoch: 0 };
    const bought = soloMarket(store, town, { ...order, side: 'buy', total: 18600 });
    expect(quote(bought.lines!.grain!, bought.stock.grain!, 'buy', 20)).toBe(3720);
    expect(lotLimits(bought, line, commodities[0]!).store).toBe(100);
    const stored = soloMarket(store, town, { ...order, side: 'store', total: 0 });
    expect(stored.entrepot!.grain).toBe(100);
    clock.mockReturnValue(1799999);
    expect(soloMarket(store, town).lines!.grain!.priceStock).toBe(624);
    clock.mockReturnValue(1800000);
    const next = soloMarket(store, town);
    expect(next.lines!.grain!.priceStock).toBe(592);
    expect(next.stock.grain).toBe(554);
    expect(quote(next.lines!.grain!, next.stock.grain!, 'buy', 1)).toBeGreaterThan(186);
    expect(priceStock(line, 484, 624, 500)).toBe(624);
  });
  it('bounds local stock, rewards shortages and prevents same-port reversals for every commodity', () => {
    for (const t of towns) {
      const market = profile(t);
      expect(market.supply).not.toBe(market.demand);
      expect(market.goods).toEqual(expect.arrayContaining([market.supply, market.demand, 'grain', 'fresh-fish']));
      for (const id of market.goods) {
        const l = market.line(id);
        const n = l.target,
          k = Math.min(5, n);
        expect(n).toBeGreaterThanOrEqual(2);
        expect(quote(l, n, 'buy', k)!).toBeGreaterThan(quote(l, n - k, 'sell', k)!);
        expect(quote({ ...l, priceStock: 1 }, 1, 'sell', 1)!).toBeGreaterThan(quote(l, n, 'sell', 1)!);
        expect(quote(l, n, 'buy', 1)!).toBeGreaterThan(quote({ ...l, priceStock: 2 * n }, 2 * n, 'buy', 1)!);
        expect(quote(l, 0, 'buy', 1)).toBeNull();
        expect(quote(l, 2 * n, 'sell', 1)).toBeNull();
      }
    }
  });
});
