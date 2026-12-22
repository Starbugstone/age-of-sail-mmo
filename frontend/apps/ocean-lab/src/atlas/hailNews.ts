import { bookRows, type BookRow } from './bookTable';
import { towns } from './directory';
import type { MarketBook } from './marketBook';
import { distance } from './geography';
import type { Contact } from './traffic';
import type { Vec2 } from '@aos/contracts';

/** What one merchant's hail taught the captain, for the card under the ship's name. */
export type PriceCard = {
  port: string;
  name: string;
  observedAt: number;
  /** `known`: the book already held newer prices for that port. */
  learned: 'new' | 'newer' | 'known';
  goods: BookRow['goods'];
};

/** The prices to show first: what is cheap there, what sells dear, then the rest. */
export function priceCard(
  book: MarketBook,
  port: string,
  observedAt: number,
  learned: PriceCard['learned'],
  most = 4,
): PriceCard | null {
  const row = bookRows(book).find((r) => r.id === port);
  if (!row) return null;
  const first = [row.cheap?.id, row.dear?.id];
  const rank = (id: string) => (first.includes(id) ? first.indexOf(id) : 2);
  return {
    port,
    name: row.name,
    observedAt,
    learned,
    goods: [...row.goods].sort((a, b) => rank(a.id) - rank(b.id)).slice(0, most),
  };
}

/** A merchant's last port, when she carries prices newer than the captain's own. */
export function carriesNews(ship: Contact, book: MarketBook | undefined) {
  const { port, departedAt, faction } = ship.passage ?? {};
  if (!book || !port || departedAt === undefined || faction !== 'Merchants') return false;
  return departedAt > (book.entries[port]?.observedAt ?? -Infinity);
}

/** The port a ship names. Seven names are shared by two ports: the nearer one is meant. */
export function townNamed(name: string, near: Vec2) {
  return towns.filter((t) => t.name === name).sort((a, b) => distance(a.pos, near) - distance(b.pos, near))[0];
}
