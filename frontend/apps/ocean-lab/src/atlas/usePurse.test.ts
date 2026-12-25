import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { read, watchReplies } from './marketRequest';
import { soloTradeKey } from './markets';
import { memoryStore } from './soloStore';
import { createPurse, purseIn } from './usePurse';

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
  solo.store.setItem(soloTradeKey, 'broken');
  expect([solo.minor.value, solo.failed.value]).toEqual([undefined, true]);
  expect(waiting()).toEqual([]);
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
