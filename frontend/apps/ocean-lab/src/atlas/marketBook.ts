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

export function age(row?: Partial<Observation>) {
  if (!row?.source || row.observedAt === undefined || row.serverTimeMs === undefined) return '';
  const hours = Math.max(0, row.serverTimeMs - row.observedAt) / 3600000;
  const text =
    hours < 1 ? Math.floor(hours * 60) + ' min' : hours < 24 ? Math.floor(hours) + ' h' : Math.floor(hours / 24) + ' d';
  const estimate = row.source === 'hail' && hours >= 7 * 24 ? ' · fishing weather uncertain' : '';
  return text + estimate + ' · ' + row.source + (row.sourceRef ? ' · ' + row.sourceRef : '');
}

export function marketMark(book: MarketBook, port: string, good: string) {
  const entry = book.entries[port];
  if (!entry) return { color: '#655f55', label: 'Unknown' };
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
