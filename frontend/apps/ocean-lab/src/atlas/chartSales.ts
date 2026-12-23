import type { MarketBook } from './marketBook';
import { commodities } from './markets';

const names = new Map(commodities.map((c) => [c.id, c.name]));

export interface Sales {
  /** The good each port pays most for, and what it pays for one, in hundredths of silver. */
  readonly ports: ReadonlyMap<string, { good: string; sell: number }>;
  readonly best: string | undefined;
}

/**
 * What the ports with known prices pay for the cargo in the hold: in each, the good that brings the
 * most in all. A good the captain is looking for takes the place of the hold.
 */
export function sales(book: MarketBook | undefined, hold: Readonly<Record<string, number>>, wanted: string): Sales {
  const ports = new Map<string, { good: string; sell: number }>();
  const cargo = wanted ? [[wanted, 1] as const] : Object.entries(hold).filter(([, units]) => units > 0);
  let best: string | undefined,
    most = 0;
  for (const [port, { goods }] of Object.entries(book?.entries ?? {})) {
    let total = 0,
      top = 0;
    for (const [good, units] of cargo) {
      const sell = goods[good]?.sell ?? 0;
      total += units * sell;
      if (units * sell <= top) continue;
      top = units * sell;
      ports.set(port, { good, sell });
    }
    if (total > most) {
      most = total;
      best = port;
    }
  }
  return { ports, best };
}

export function saleOf({ ports, best }: Sales, port: string) {
  const sale = ports.get(port);
  if (!sale) return;
  const top = port === best;
  return {
    text: `${top ? 'Best · ' : ''}${names.get(sale.good) ?? sale.good} ${(sale.sell / 100).toFixed(2)}`,
    best: top,
  };
}
