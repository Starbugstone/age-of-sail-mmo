import { describe, it, expect } from 'vitest';
import { findTowns, towns } from './directory';
import { profile, quote, recover, commodities } from './markets';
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
  it('prices a shipment by marginal unit and matches the server examples', () => {
    const venice = profile(findTowns('Venice')[0]!).line('grain');
    const burano = profile(findTowns('Burano')[0]!).line('grain');
    expect([venice.target, burano.target]).toEqual([624, 25]);
    expect([quote(venice, 624, 'buy', 5), quote(venice, 619, 'sell', 5)]).toEqual([932, 840]);
    expect([quote(burano, 25, 'buy', 5), quote(burano, 20, 'sell', 5)]).toEqual([810, 727]);
    expect([quote(venice, 624, 'buy', 1), quote(venice, 619, 'buy', 1)]).toEqual([186, 187]);
    expect([quote(burano, 25, 'buy', 1), quote(burano, 20, 'buy', 1)]).toEqual([154, 174]);
    expect(recover(burano, 20, 1)).toBe(21);
    expect(recover(burano, 30, 1)).toBe(29);
    expect(recover(burano, 20, 1000)).toBe(25);
  });
  it('bounds local stock, rewards shortages and prevents same-port reversals for every commodity', () => {
    for (const t of towns) {
      const market = profile(t);
      expect(market.supply).not.toBe(market.demand);
      for (const c of commodities) {
        const l = market.line(c.id);
        const n = l.target;
        expect(quote(l, n, 'buy', 5)!).toBeGreaterThan(quote(l, n - 5, 'sell', 5)!);
        expect(quote(l, 1, 'sell', 1)!).toBeGreaterThan(quote(l, n, 'sell', 1)!);
        expect(quote(l, n, 'buy', 1)!).toBeGreaterThan(quote(l, 2 * n, 'buy', 1)!);
        expect(quote(l, 0, 'buy', 1)).toBeNull();
        expect(quote(l, 2 * n, 'sell', 1)).toBeNull();
      }
    }
  });
});
