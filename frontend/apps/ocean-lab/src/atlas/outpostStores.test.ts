import { describe, expect, it } from 'vitest';
import { mass, quote, soloInventory, soloTradeKey, type Board, type Saved } from './markets';
import { outpostById, outpostLines } from './outposts';
import { createOutpostBook, outpostNews, soloOutpost, soloStores, wants } from './outpostStores';
import { memoryStore } from './soloStore';

const now = Date.parse('2026-12-22T12:10:00Z');
const day = 86_400_000;
const fort = outpostById('sant-andrea')!;

function laden(hold: Record<string, number>, purse = 5000) {
  const store = memoryStore();
  const save: Saved = {
    hold,
    purse,
    entrepot: {},
    markets: {},
    cost: { hold: Object.fromEntries(Object.entries(hold).map(([good, n]) => [good, 100 * n])), entrepot: {} },
  };
  store.setItem(soloTradeKey, JSON.stringify(save));
  return store;
}
const sale = (board: Board, commodity: string, units: number) => ({
  commodity,
  units,
  minTotal: quote(board.lines![commodity]!, board.stock[commodity]!, 'sell', units)!,
});

describe('a solo sale to an outpost', () => {
  it('moves cargo ashore, fills the store and pays the quoted silver in one save', () => {
    const store = laden({ grain: 30 });
    const before = soloOutpost(store, fort, undefined, now);
    const order = sale(before, 'grain', 10);
    const after = soloOutpost(store, fort, order, now);
    expect(after.receipt).toEqual({ total: order.minTotal });
    expect(after.purse).toBe(5000 + order.minTotal);
    expect(after.hold.grain).toBe(20);
    expect(after.stock.grain).toBe(before.stock.grain! + 10);
    expect(after.cost!.hold.grain).toBe(2000);
    expect(mass(after.hold)).toBeLessThan(mass(before.hold));
    expect(soloInventory(store)).toMatchObject({ purse: after.purse, hold: { grain: 20 } });
    // The next unit fetches less, until the people have eaten.
    const price = (b: Board) => quote(b.lines!.grain!, b.stock.grain!, 'sell', 1)!;
    expect(price(after)).toBeLessThan(price(before));
    expect(price(soloOutpost(store, fort, undefined, now + 3 * day))).toBe(price(before));
  });

  it('refuses what the place does not buy, what is not aboard and what does not fit', () => {
    const store = laden({ grain: 500, silk: 2 });
    const { stock, lines } = soloOutpost(store, fort, undefined, now);
    const room = 2 * lines!.grain!.target - stock.grain!;
    const order = (commodity: string, units: number) => () =>
      soloOutpost(store, fort, { commodity, units, minTotal: 0 }, now);
    expect(order('silk', 1)).toThrow('does not buy');
    expect(order('wine', 1)).toThrow('There is no wine aboard.');
    expect(order('grain', 501)).toThrow('Only 500 of grain aboard.');
    expect(order('grain', room + 1)).toThrow('has room for only ' + room);
    expect(() => soloOutpost(store, fort, { commodity: 'grain', units: 1, minTotal: 99_999 }, now)).toThrow(
      'price moved',
    );
    expect(soloInventory(store)).toMatchObject({ purse: 5000, hold: { grain: 500, silk: 2 } });
    order('grain', room)();
    expect(order('grain', 1)).toThrow('has all the grain it can store');
    expect(() =>
      soloOutpost(store, outpostById('torre-serpe')!, { commodity: 'grain', units: 1, minTotal: 0 }, now),
    ).toThrow('ruins');
  });

  it('sells nothing and shows a new captain the starting purse', () => {
    const board = soloOutpost(memoryStore(), fort, undefined, now);
    expect(board.hold).toEqual({});
    expect(board.purse).toBeGreaterThan(0);
    expect(board.quotes).toBeUndefined();
    expect(board.stock).toEqual(soloStores(fort, undefined, now));
  });
});

describe('what the captain knows', () => {
  it('knows nothing of a place before a visit, and only the last look after it', () => {
    const store = laden({ grain: 500 });
    const book = createOutpostBook(false, store);
    expect(outpostNews(fort, book.seen.value[fort.id], now)).toMatchObject({
      state: 'unknown',
      short: 'takes provisions',
    });
    expect(book.caption(fort.id)).toBe('takes provisions');
    expect(book.caption('torre-serpe')).toBe('');
    expect(book.caption('venice')).toBe('');

    book.record(fort.id, soloOutpost(store, fort, undefined, now));
    expect(outpostNews(fort, book.seen.value[fort.id], now + day)).toMatchObject({ state: 'short' });
    expect(book.caption(fort.id)).toMatch(/^short of /);

    const full = Object.fromEntries(Object.entries(outpostLines(fort)).map(([good, l]) => [good, 2 * l.target]));
    book.record(fort.id, { hold: {}, purse: 0, stock: full, lines: outpostLines(fort), observedAt: now + 1000 });
    expect(book.caption(fort.id)).toBe('well stocked');
    // An older answer arriving late changes nothing, and the log survives a reload.
    book.record(fort.id, soloOutpost(store, fort, undefined, now));
    expect(createOutpostBook(false, store).caption(fort.id)).toBe('well stocked');
    expect(createOutpostBook(false, memoryStore()).caption(fort.id)).toBe('takes provisions');
  });

  it('names one missing good, and lists what the place buys', () => {
    const stock = Object.fromEntries(Object.entries(outpostLines(fort)).map(([good, l]) => [good, 2 * l.target]));
    const news = outpostNews(fort, { observedAt: now, stock: { ...stock, grain: 0 } }, now);
    expect(news.short).toBe('short of grain');
    expect(news.text).toMatch(/^Short of grain · seen /);
    expect(wants(fort)).toMatch(/^grain, .* and /);
  });
});
