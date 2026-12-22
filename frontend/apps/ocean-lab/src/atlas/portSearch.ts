import type { Vec2 } from '@aos/contracts';
import { distance, ports } from './geography';
import { normal, townMatches } from './directory';
import { commodities, trade, type Offer } from './markets';

export const offersPerPage = 8;
export const products = [...commodities].sort((a, b) => a.name.localeCompare(b.name, 'en'));

export function matchingProducts(query: string) {
  const terms = normal(query.trim()).split(/\s+/);
  return products.filter((p) => {
    const name = normal(p.name + ' ' + p.id);
    return terms.every((term) => name.includes(term));
  });
}

/** Unrounded chart distances to quays. Keep ties stable across pages and browsers. */
export function portsByDistance(origin: Vec2, exclude?: string) {
  return ports
    .filter((p) => p.town.id !== exclude)
    .map((p) => ({ town: p.town, metres: distance(p, origin) }))
    .sort((a, b) => a.metres - b.metres || (a.town.id < b.town.id ? -1 : a.town.id > b.town.id ? 1 : 0));
}

export type PortList = ReturnType<typeof portsByDistance>;
export type TradeRole = 'Exporter' | 'Importer' | 'Market';
function role(port: string, id: string): TradeRole | undefined {
  const t = trade(port);
  if (t.export === id || t.makes.includes(id)) return 'Exporter';
  if (t.import === id || t.wants.includes(id)) return 'Importer';
  return t.staples.includes(id) ? 'Market' : undefined;
}

export function matchingPorts(ordered: PortList, query: string, product = '', filter: TradeRole | '' = '') {
  const key = normal(query.trim());
  return ordered.flatMap((p) => {
    if (key && !townMatches(p.town.id, key)) return [];
    const kind = product ? role(p.town.id, product) : undefined;
    if ((product && !kind) || (filter && kind !== filter)) return [];
    return [{ ...p, kind }];
  });
}

export type PortOrder = 'nearest' | 'buy' | 'sell' | 'difference';

export function orderByPrice(
  nearest: ReturnType<typeof matchingPorts>,
  prices: ReadonlyMap<string, Offer>,
  order: Exclude<PortOrder, 'nearest'>,
) {
  // Every destination subtracts the same local buy price, so the best difference is the highest sell.
  return [...nearest].sort((a, b) => {
    const left = prices.get(a.town.id);
    const right = prices.get(b.town.id);
    if (!left || !right) return Number(!left) - Number(!right);
    return order === 'buy' ? left.buy - right.buy : right.sell - left.sell;
  });
}

/** Distances read in nautical miles everywhere, like the chart's own scale; metres close by. */
export function portRange(metres: number) {
  if (metres < 1000) return Math.round(metres) + ' m';
  const miles = metres / 1852;
  return miles.toLocaleString('en', { maximumFractionDigits: miles < 10 ? 1 : 0 }) + ' nm';
}
