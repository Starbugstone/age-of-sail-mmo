import { expect, it } from 'vitest';
import { carriesNews, priceCard, townNamed } from './hailNews';
import { towns } from './directory';
import { soloBook, learnPrices } from './soloBook';
import { memoryStore } from './soloStore';
import type { Contact } from './traffic';

const now = Date.UTC(2026, 11, 22, 9);
const split = towns.find((t) => t.name === 'Split')!;
const merchant = (departedAt: number, faction: 'Merchants' | 'Pirates' = 'Merchants') =>
  ({ passage: { port: split.id, departedAt, faction } }) as Contact;

it('flags a merchant only while her news beats the book', () => {
  const store = memoryStore();
  const book = () => soloBook(store, now).book;
  expect(carriesNews(merchant(now - 60_000), book())).toBe(true);
  expect(carriesNews(merchant(now - 60_000, 'Pirates'), book())).toBe(false);
  expect(learnPrices(store, split.id, 'hail', now - 60_000, now, 'Red Egret')).toBe('new');
  expect(carriesNews(merchant(now - 60_000), book())).toBe(false);
  expect(carriesNews(merchant(now - 1000), book())).toBe(true);
});

it('puts a few of the port’s prices on the card', () => {
  const store = memoryStore();
  learnPrices(store, split.id, 'hail', now - 60_000, now, 'Red Egret');
  const card = priceCard(soloBook(store, now).book, split.id, now - 60_000, 'new')!;
  expect(card).toMatchObject({ name: 'Split', learned: 'new', observedAt: now - 60_000 });
  expect(card.goods).toHaveLength(4);
  expect(priceCard(soloBook(store, now).book, 'nowhere', now, 'new')).toBeNull();
});

it('takes the nearer of two ports that share a name', () => {
  const seen = new Map<string, (typeof towns)[number]>();
  const pair = towns.flatMap((t) => {
    const twin = seen.get(t.name);
    seen.set(t.name, t);
    return twin ? [[twin, t] as const] : [];
  })[0]!;
  for (const t of pair) expect(townNamed(t.name, t.pos)!.id).toBe(t.id);
});
