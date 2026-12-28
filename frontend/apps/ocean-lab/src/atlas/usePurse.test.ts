import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { read, readAgain, watchReplies } from './marketRequest';
import { soloTradeKey } from './markets';
import { memoryStore } from './soloStore';
import { readNews } from './captainLog/serverLog';
import { fishingOrder } from './harbour';
import { carries, createPurse, purseIn } from './usePurse';

type Purse = ReturnType<typeof createPurse>;
let answers: { path: string; reply: (body: unknown, status?: number) => void }[] = [];
let purse: Purse;
const order = { commandId: 'a', epoch: 1, amountMinor: 100 };
/** The oldest request to `path` still waiting. */
const answer = async (path: string, body: unknown, status?: number) => {
  const at = answers.findIndex((a) => a.path === path);
  expect(at, path + ' was asked for').toBeGreaterThanOrEqual(0);
  answers.splice(at, 1)[0]!.reply(body, status);
  await vi.advanceTimersByTimeAsync(0);
};
const waiting = () => answers.map((a) => a.path);

beforeEach(() => {
  vi.useFakeTimers();
  answers = [];
  vi.stubGlobal('fetch', (url: string) => {
    const path = url.replace('/api/v1/', '');
    return new Promise((resolve) =>
      answers.push({ path, reply: (b, status) => resolve(Response.json(b, { status })) }),
    );
  });
  purse = createPurse(true, memoryStore());
  watchReplies(purse.reply);
});
afterEach(() => {
  watchReplies(undefined);
  purse.stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('is unknown until the server says, and stays unknown when it cannot', async () => {
  expect(purse.minor.value).toBeUndefined();
  void purse.check();
  await answer('captain/inventory', {}, 500);
  expect([purse.minor.value, purse.failed.value]).toEqual([undefined, true]);
  void purse.check();
  await answer('captain/inventory', { purse: 0, hold: {} });
  expect([purse.minor.value, purse.failed.value]).toEqual([0, false]);
});

it('follows the replies the game already gets, without a request of its own', async () => {
  void read('markets/gn-1');
  await answer('markets/gn-1', { board: { purse: 30000 } });
  expect(purse.minor.value).toBe(30000);
  void read('markets/gn-1', order);
  await answer('markets/gn-1', { board: { purse: 24500 } });
  expect(purse.minor.value).toBe(24500);
  void read('bank');
  await answer('bank', { purseMinor: 14500, balanceMinor: 10000 });
  expect([purse.minor.value, purse.bankMinor.value]).toEqual([14500, 10000]);
  void read('movement/factions/toll', order);
  await answer('movement/factions/toll', { purseMinor: 8500 });
  expect(purse.minor.value).toBe(8500);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(waiting()).toEqual([]);
});

it('asks once after orders whose reply has no purse, and not after a shot', async () => {
  void read('movement/factions', order);
  await answer('movement/factions', { standing: {}, receipt: {} });
  void read('market-notes', order).catch(() => undefined);
  await answer('market-notes', {}, 500);
  await vi.advanceTimersByTimeAsync(1000);
  expect(waiting()).toEqual(['captain/inventory']);
  await answer('captain/inventory', { purse: 30300 });
  expect(purse.minor.value).toBe(30300);
  void read('movement/kraken', order);
  await answer('movement/kraken', { battle: {} });
  await vi.advanceTimersByTimeAsync(5000);
  expect(waiting()).toEqual([]);
});

it('knows the hold from the same replies, and asks for it after a story’s goods', async () => {
  void read('captain/inventory');
  await answer('captain/inventory', { purse: 30000, hold: { salt: 4 } });
  expect(purse.hold.value).toEqual({ salt: 4 });
  void read('markets/gn-1', order);
  await answer('markets/gn-1', { board: { purse: 31000, hold: { shot: 2 } } });
  expect(purse.hold.value).toEqual({ shot: 2 });
  void read('bank');
  await answer('bank', { purseMinor: 14500, balanceMinor: 10000 });
  expect(purse.hold.value).toEqual({ shot: 2 });
  void fishingOrder('gn-1', 3, false);
  await answer('markets/gn-1', { receipt: {}, board: { purse: 14500, hold: { 'fresh-fish': 4 } } });
  expect(purse.hold.value).toEqual({ 'fresh-fish': 4 });
  void read('captain/story/choice', order);
  await answer('captain/story/choice', { receipt: { 'good:wine': 2 } });
  await vi.advanceTimersByTimeAsync(1000);
  await answer('captain/inventory', { purse: 14500, hold: { wine: 2 } });
  expect(purse.hold.value).toEqual({ wine: 2 });
});

it('takes an order as carried out though the page fails on its news', async () => {
  const told = vi.spyOn(console, 'error').mockImplementation(() => {});
  const company = vi.fn();
  readNews('log', () => {
    throw Error('full');
  });
  readNews('company', company);
  const orders = [
    () => read('markets/gn-1', order),
    () => fishingOrder('gn-1', 3, false),
    () => read('captain/company', order),
  ];
  for (const [i, give] of orders.entries()) {
    const done = give();
    const path = i < 2 ? 'markets/gn-1' : 'captain/company';
    const news = { log: { version: 2 }, company: { rev: i } };
    await answer(path, { receipt: { purseMinor: 500 + i }, board: { purse: 500 + i, hold: {} }, ...news });
    await expect(done).resolves.toHaveProperty('receipt');
    expect(company).toHaveBeenLastCalledWith({ rev: i });
    expect(purse.minor.value).toBe(500 + i);
  }
  expect(told).toHaveBeenCalledTimes(3);
  // Every order was settled once: a later page is trusted, and nothing asks again and again.
  void read('captain/inventory');
  await answer('captain/inventory', { purse: 900 });
  expect(purse.minor.value).toBe(900);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(waiting()).toEqual([]);
  readNews('log', undefined);
  readNews('company', undefined);
  told.mockRestore();
});

it('counts the smallest cargo, and nothing for an empty hold', () => {
  expect(carries({ shot: 2 })).toBe(true);
  expect(carries({ shot: 0 })).toBe(false);
  expect(carries(undefined)).toBe(false);
  expect(carries({ shot: 2 }, 'salt')).toBe(false);
});

it('never lets a page read before a trade undo it', async () => {
  void read('captain/inventory');
  void read('markets/gn-1', order);
  await answer('markets/gn-1', { board: { purse: 24500 } });
  await answer('captain/inventory', { purse: 30000 });
  expect(purse.minor.value).toBe(24500);
  // It asks again rather than trust the old page.
  await vi.advanceTimersByTimeAsync(1000);
  await answer('captain/inventory', { purse: 24500 });
  expect(waiting()).toEqual([]);
});

it('ignores amounts that are not whole coins and replies about something else', () => {
  expect(purseIn('captain/inventory', { purse: 1.5 })).toBeUndefined();
  expect(purseIn('captain/inventory', { purse: -1 })).toBeUndefined();
  expect(purseIn('outposts/sant-andrea', { board: { purse: 31200 }, receipt: null })).toBe(31200);
  expect(purseIn('outposts', { entries: {} })).toBeUndefined();
  expect(purseIn('markets/gn-1/leads', { goods: [] })).toBeUndefined();
  expect(purseIn('market-book', { purse: 3 })).toBeUndefined();
  expect(purseIn('bank', null)).toBeUndefined();
});

it('reads a solo save after each write that can change it', () => {
  const base = memoryStore();
  const solo = createPurse(false, base);
  void solo.check();
  expect(solo.minor.value).toBe(30000);
  solo.store.setItem(soloTradeKey, JSON.stringify({ purse: 24500, hold: {}, markets: {} }));
  expect([solo.minor.value, base.getItem(soloTradeKey)]).toEqual([24500, solo.store.getItem(soloTradeKey)]);
  // A guest's hold on the shared sea is in the page's own store too.
  solo.store.setItem(soloTradeKey, JSON.stringify({ purse: 24500, hold: { shot: 2 }, markets: {} }));
  expect(solo.hold.value).toEqual({ shot: 2 });
  solo.store.setItem(soloTradeKey, 'broken');
  expect([solo.minor.value, solo.failed.value]).toEqual([undefined, true]);
  expect(waiting()).toEqual([]);
});

it('trusts no receipt of an order from before a reload', async () => {
  void purse.check();
  await answer('captain/inventory', { purse: 28000 });
  void readAgain('captain/calling', order);
  await answer('captain/calling', { receipt: { purseMinor: 30100 } });
  expect(purse.minor.value).toBe(28000);
  await vi.advanceTimersByTimeAsync(1000);
  await answer('captain/inventory', { purse: 28400 });
  expect(purse.minor.value).toBe(28400);
});
it.each(['captain/calling', 'captain/company'])('trusts no old receipt of %s after a lost answer', async (path) => {
  void read(path, order).catch(() => undefined);
  await answer(path, {}, 502);
  void read(path);
  await answer(path, { calling: null });
  void read(path, order);
  await answer(path, { receipt: { purseMinor: 30100 } });
  expect(purse.minor.value).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1000);
  await answer('captain/inventory', { purse: 28000 });
  expect(purse.minor.value).toBe(28000);
  void read(path, order);
  await answer(path, { receipt: { purseMinor: 28500 } });
  expect(purse.minor.value).toBe(28500);
});
