import { ageHours } from '@shared/data/economy/market-book.json';
import type { PublicQuote } from './markets';

export type Observation = { observedAt: number; source: string; sourceRef?: string | null; serverTimeMs: number };
export type MarketBook = {
  serverTimeMs: number;
  entries: Record<
    string,
    Omit<Observation, 'serverTimeMs'> & { goods: Record<string, PublicQuote>; severeFood?: boolean }
  >;
};

export function band(hours: number) {
  if (hours < ageHours.fresh) return 'fresh';
  if (hours < ageHours.recent) return 'recent';
  if (hours < ageHours.old) return 'old';
  return 'stale';
}

/** "just now", "42 min ago", "3 h ago", "12 d ago". */
export function since(observedAt: number, now: number) {
  const hours = Math.max(0, now - observedAt) / 3600000;
  if (hours < 1 / 60) return 'just now';
  if (hours < 1) return Math.floor(hours * 60) + ' min ago';
  return hours < 24 ? Math.floor(hours) + ' h ago' : Math.floor(hours / 24) + ' d ago';
}

/** Where the news came from, in the player's words. */
export function sourceText(source: string, ref?: string | null) {
  if (source === 'docked') return 'seen in port';
  if (source === 'seeded') return 'from your first charts';
  if (source === 'rumour') return 'tavern rumour';
  if (source === 'letter') return 'from your supercargo’s letters';
  return ref ? 'from ' + ref : source === 'hail' ? 'from a passing ship' : 'from an ally';
}

/** How old a price is, for a row that already names the port. */
export function priceAge(row?: Partial<Observation>) {
  if (!row?.source || row.observedAt === undefined || row.serverTimeMs === undefined) return '';
  return 'prices ' + since(row.observedAt, row.serverTimeMs);
}

/** The same, to end a line about another port. */
export const aged = (row?: Partial<Observation>) => {
  const text = priceAge(row);
  return text && ' · ' + text;
};

/** How old a price is and how the captain knows it. */
export function age(row?: Partial<Observation>) {
  if (!row?.source || row.observedAt === undefined || row.serverTimeMs === undefined) return '';
  const old = row.source === 'hail' && row.serverTimeMs - row.observedAt >= 7 * 24 * 3600000;
  return (
    since(row.observedAt, row.serverTimeMs) +
    (old ? ' · fishing weather uncertain' : '') +
    ' · ' +
    sourceText(row.source, row.sourceRef)
  );
}

export function marketMark(book: MarketBook, port: string, good: string) {
  const entry = book.entries[port];
  if (!entry) return { color: '#655f55', label: 'Prices unknown' };
  const level = band((book.serverTimeMs - entry.observedAt) / 3600000);
  const quote = entry.goods[good];
  const price = quote
    ? (quote.residentsOnly ? 'Reserved for residents' : 'Buy ' + (quote.buy / 100).toFixed(2)) +
      ' · Sell ' +
      (quote.sell / 100).toFixed(2) +
      ' · '
    : '';
  return {
    color: { fresh: '#006247', recent: '#155187', old: '#914910', stale: '#792d48' }[level],
    label:
      (quote?.cause ? quote.cause + ' ' : '') +
      price +
      level +
      ' · ' +
      age({ ...entry, serverTimeMs: book.serverTimeMs }),
  };
}
