import { describe, expect, it } from 'vitest';
import { ports } from './geography';
import { memoryStore } from './soloStore';
import { commodities, posted, profile, stockBand, soloMarket, soloOffers, soloTradeKey, unitPrice } from './markets';
import { matchingPorts, matchingProducts, offersPerPage, orderByPrice, portRange, portsByDistance } from './portSearch';

const venice = ports.find((port) => port.town.name === 'Venice')!;
const ordered = portsByDistance(venice, venice.town.id);

describe('nearest markets', () => {
  it('orders every other quay before paging, with consistent distances everywhere', () => {
    expect(portsByDistance(venice)[0]).toMatchObject({ town: venice.town, metres: 0 });
    expect(ordered).toHaveLength(ports.length - 1);
    expect(ordered.slice(0, 3).map((p) => p.town.name)).toEqual(['Campalto', 'Burano', 'Marghera']);
    expect(ordered.every((p, i) => i === 0 || p.metres >= ordered[i - 1]!.metres)).toBe(true);
    expect(portRange(ordered[0]!.metres)).toBe('6.7 km');
    expect(portRange(407)).toBe('407 m');
    expect(ordered[offersPerPage - 1]!.metres).toBeLessThan(ordered[offersPerPage]!.metres);
  });

  it('matches every listing across the catalogue, including goods not traded here', () => {
    const markets = ordered.map(({ town }) => profile(town).goods);
    for (const c of commodities) {
      expect(matchingPorts(ordered, '', c.id).map((p) => p.town.id)).toEqual(
        ordered.filter((_, i) => markets[i]!.includes(c.id)).map((p) => p.town.id),
      );
    }
    expect(profile(venice.town).goods).not.toContain('spices');
    expect(matchingPorts(ordered, '', 'spices')[0]?.town.name).toBe('Poreč');
    expect(matchingPorts(ordered, '', 'not-in-catalogue')).toEqual([]);
  });

  it('combines product, role, country, accent and alias filtering without reranking', () => {
    expect(matchingProducts('glass VEN')[0]?.id).toBe('glass');
    expect(matchingProducts('pepper')[0]?.id).toBe('spices');
    expect(matchingProducts('no-such-product')).toEqual([]);
    expect(matchingPorts(ordered, ' sEtE ')[0]!.town.name).toBe('Sète');
    expect(matchingPorts(ordered, 'byzantium')[0]!.town.id).toBe('gn-745044');
    const filtered = matchingPorts(ordered, 'it', 'glass', 'Exporter');
    expect(filtered.length).toBeGreaterThan(1);
    expect(filtered.every((p, i) => p.kind === 'Exporter' && (!i || filtered[i - 1]!.metres <= p.metres))).toBe(true);
    expect(matchingPorts(ordered, 'marghera', 'glass', 'Importer')).toEqual([]);
  });

  it('ranks across pages, keeps nearer ties first and puts missing quotes last', () => {
    const matches = matchingPorts(ordered, '', 'grain').slice(0, offersPerPage + 2);
    const offers = matches.map(({ town }, i) => ({
      port: town.id,
      buy: i === 8 ? 100 : 200,
      sell: i === 9 ? 210 : 90,
      stockBand: 'low' as const,
      roomBand: 'plenty' as const,
    }));
    const prices = new Map(offers.slice(1).map((offer) => [offer.port, offer]));
    const ids = matches.map(({ town }) => town.id);
    const buy = orderByPrice(matches, prices, 'buy');
    expect(buy.map(({ town }) => town.id)).toEqual([ids[8], ...ids.slice(1, 8), ids[9], ids[0]]);
    const sell = orderByPrice(matches, prices, 'sell');
    expect(sell.map(({ town }) => town.id)).toEqual([ids[9], ...ids.slice(1, 9), ids[0]]);
    expect(orderByPrice(matches, prices, 'difference')).toEqual(sell);
    expect(matches.map(({ town }) => town.id)).toEqual(ids);
  });

  it('keeps exact units private and uses the same bands on both sides of the market', () => {
    expect([0, 24, 25, 74, 75, 200].map((n) => stockBand(n, 100))).toEqual([
      'scarce',
      'scarce',
      'low',
      'low',
      'plenty',
      'plenty',
    ]);
    const quote = { buy: 186, sell: 168, stockBand: 'low', roomBand: 'plenty' } as const;
    expect(posted({ purse: 0, stock: {}, hold: {}, quotes: { grain: quote } }, 'grain')).toEqual(quote);
  });
  it('quotes the next unit on the live curve with bands and keeps sold-out and full markets visible', () => {
    const store = memoryStore();
    const [a, b] = ordered.slice(0, 2).map((p) => p.town);
    const now = Date.now();
    const tick = Math.floor(now / 1800000);
    const target = profile(b!).line('grain').target;
    const save = JSON.stringify({
      hold: {},
      purse: 500,
      markets: {
        [a!.id + '/grain']: { units: 0, tick },
        [b!.id + '/grain']: { units: target * 2, tick },
      },
    });
    store.setItem(soloTradeKey, save);
    const page = [a!, b!];
    const offers = soloOffers(store, page, 'grain', now);
    expect(offers[0]?.stockBand).toBe('scarce');
    expect(offers[1]?.roomBand).toBe('scarce');
    for (const [i, town] of page.entries()) {
      const posted = soloMarket(store, town);
      const line = posted.lines!.grain!;
      expect(offers[i]).toEqual({
        port: town.id,
        ...(town.rank === 4 && posted.stock.grain! <= Math.ceil(0.4 * line.target) ? { residentsOnly: true } : {}),
        buy: unitPrice(line, 'buy', posted.stock.grain),
        sell: unitPrice(line, 'sell', posted.stock.grain),
        stockBand: stockBand(Math.max(0, posted.stock.grain! - (line.residentReserve ?? 0)), line.target),
        roomBand: stockBand(line.target * 2 - posted.stock.grain!, line.target),
      });
    }
    expect(soloOffers(store, [venice.town], 'spices')).toEqual([]);
    expect(store.getItem(soloTradeKey)).toBe(save);
  });
});
