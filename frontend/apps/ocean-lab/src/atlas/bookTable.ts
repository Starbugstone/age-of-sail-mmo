import type { MarketBook } from './marketBook';
import { goodsById } from './markets';
import { towns } from './directory';

type Tip = { id: string; name: string; price: number };
export type BookRow = {
  id: string;
  name: string;
  country: string;
  observedAt: number;
  source: string;
  sourceRef: string | null;
  /** What stands out against the other ports in the book: cheap to buy here, dear to sell here. */
  cheap: Tip | null;
  dear: Tip | null;
  goods: { id: string; name: string; buy: number | null; sell: number }[];
};

const byId = new Map(towns.map((t) => [t.id, t]));
/** A price is only cheap or dear when enough other ports are known to compare it with. */
const enough = 3,
  noticeable = 0.08;

/** The market book as a table: one row a port, newest first. */
export function bookRows(book: MarketBook): BookRow[] {
  const mids = new Map<string, number[]>();
  const mid = (q: { buy: number; sell: number }) => (q.buy + q.sell) / 2;
  for (const [port, entry] of Object.entries(book.entries))
    for (const [id, quote] of byId.has(port) ? Object.entries(entry.goods) : [])
      mids.set(id, [...(mids.get(id) ?? []), mid(quote)]);
  return Object.entries(book.entries)
    .flatMap(([id, entry]) => {
      const town = byId.get(id);
      if (!town) return [];
      let cheap: Tip | null = null,
        dear: Tip | null = null,
        lowest = -noticeable,
        highest = noticeable;
      const goods = Object.entries(entry.goods).flatMap(([good, quote]) => {
        const name = goodsById.get(good)?.name;
        if (!name) return [];
        const known = mids.get(good)!;
        if (known.length >= enough) {
          const average = known.reduce((a, b) => a + b, 0) / known.length;
          const gap = mid(quote) / average - 1;
          if (gap <= lowest && !quote.residentsOnly) {
            lowest = gap;
            cheap = { id: good, name, price: quote.buy };
          }
          if (gap >= highest) {
            highest = gap;
            dear = { id: good, name, price: quote.sell };
          }
        }
        return [{ id: good, name, buy: quote.residentsOnly ? null : quote.buy, sell: quote.sell }];
      });
      return [
        {
          id,
          name: town.name,
          country: town.country,
          observedAt: entry.observedAt,
          source: entry.source,
          sourceRef: entry.sourceRef ?? null,
          cheap,
          dear,
          goods,
        },
      ];
    })
    .sort((a, b) => b.observedAt - a.observedAt || a.name.localeCompare(b.name));
}
