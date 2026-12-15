import { describe, expect, it } from 'vitest';
import { ports } from './geography';
import { memoryStore } from './soloStore';
import { commodities, profile, soloMarket, soloOffers, soloTradeKey, unitPrice } from './markets';
import { matchingPorts, matchingProducts, offersPerPage, portRange, portsByDistance } from './portSearch';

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

  it('quotes the same stock as the other boards and keeps sold-out and full markets visible', () => {
    const store = memoryStore();
    const [a, b] = ordered.slice(0, 2).map((p) => p.town);
    const now = Date.now();
    const tick = Math.floor(now / 1800000);
    const target = profile(b!).line('grain').target;
    const save = JSON.stringify({
      hold: {},
      purse: 500,
      markets: {
        [a!.id + '/grain']: { units: 0, priceStock: 0, tick },
        [b!.id + '/grain']: { units: target * 2, priceStock: target * 2, tick },
      },
    });
    store.setItem(soloTradeKey, save);
    const page = [a!, b!];
    const offers = soloOffers(store, page, 'grain', now);
    expect(offers[0]?.stock).toBe(0);
    expect(offers[1]?.room).toBe(0);
    for (const [i, town] of page.entries()) {
      const posted = soloMarket(store, town);
      const line = posted.lines!.grain!;
      expect(offers[i]).toEqual({
        port: town.id,
        buy: unitPrice(line, 'buy'),
        sell: unitPrice(line, 'sell'),
        stock: posted.stock.grain,
        room: line.target * 2 - posted.stock.grain!,
      });
    }
    expect(soloOffers(store, [venice.town], 'spices')).toEqual([]);
    expect(store.getItem(soloTradeKey)).toBe(save);
  });
});
