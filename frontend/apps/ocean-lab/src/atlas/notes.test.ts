import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCrisisNews, createRibbons } from './announcements';
import { nextStep } from './captainLog/logGuide';
import { emptyLog, goals } from './captainLog/logRules';
import { useCargoPlan } from './cargoPlan';
import { towns } from './directory';
import { read, watchReplies } from './marketRequest';
import { reading } from './readingFixture';
import { notesStore, type SoloStore } from './soloStore';
import { carries, createPurse } from './usePurse';

const chioggia = towns.find((t) => t.name === 'Chioggia')!;
const profit = goals.find((g) => g.id === 'first-profit')!;
const crisis = { id: 4, stage: 'warning', untilMs: 1 } as const;
const crisisNews = (notes: SoloStore) => createCrisisNews(notes, () => ({ page: crisis, nowMs: 0 }));

/** A page of the game, over the storage of its browser. */
function page(signedIn: boolean, browser: SoloStore) {
  const purse = createPurse(signedIn, browser);
  watchReplies(signedIn ? purse.reply : undefined);
  const notes = notesStore(signedIn, purse.store);
  const { plan, load } = useCargoPlan(notes, purse.hold);
  const isNews = crisisNews(notes);
  return {
    load,
    isNews,
    says: () => nextStep(profit, emptyLog(), reading({ laden: carries(purse.hold.value) }), plan.value).text,
  };
}
function browserWithNothing() {
  const kept = new Map<string, string>();
  const store: SoloStore = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
  return { kept, store };
}
const hold = { purse: 29000, hold: { salt: 15 } };
const answer = (body: unknown) => vi.stubGlobal('fetch', () => Promise.resolve(Response.json(body)));

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', { hidden: false });
});
afterEach(() => {
  watchReplies(undefined);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps nothing of a signed-in captain in the browser, and still names the buyer while the page lasts', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { kept, store } = browserWithNothing();
  const now = page(true, store);
  answer({ board: hold });
  await read('markets/gn-1', { commandId: 'a', epoch: 1, amountMinor: 100 });
  now.load('salt', chioggia.id);
  expect(now.says()).toBe('Sell the salt at Chioggia.');

  const shown = vi.fn();
  createRibbons(shown, () => false).announce({ kind: 'crisis', title: 'Toulon', detail: '', ...now.isNews(crisis)! });
  expect(shown).toHaveBeenCalledOnce();
  expect(now.isNews(crisis)).toBeUndefined();
  expect([...kept.keys()]).toEqual([]);

  // After a reload the hold is known again, the buyer is not, and the news may be told once more.
  const next = page(true, store);
  answer(hold);
  await read('captain/inventory');
  expect(next.says()).toBe('Cargo aboard. The market book shows who pays best for it.');
  expect(next.isNews(crisis)).toBeDefined();
});

it('keeps both notes of a solo voyage over a reload', () => {
  const { store } = browserWithNothing();
  store.setItem('maestrale.solo.trade.v1', JSON.stringify({ ...hold, markets: {} }));
  const now = page(false, store);
  now.load('salt', chioggia.id);
  now.isNews(crisis)!.seen();
  const notes = notesStore(false, store);
  const purse = createPurse(false, store);
  void purse.check();
  expect(useCargoPlan(notes, purse.hold).plan.value).toEqual({ good: 'salt', port: chioggia.id });
  expect(crisisNews(notes)(crisis)).toBeUndefined();
});

it('follows the buyer that another tab of the same solo voyage loaded for', () => {
  const { store } = browserWithNothing();
  store.setItem('maestrale.solo.trade.v1', JSON.stringify({ ...hold, markets: {} }));
  const purse = createPurse(false, store);
  void purse.check();
  const [mine, theirs] = [useCargoPlan(store, purse.hold), useCargoPlan(store, purse.hold)];
  const venice = towns.find((t) => t.name === 'Venice')!;
  mine.load('salt', chioggia.id);
  const saved = (key: string) => window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: 'x' }));
  for (const [key, port] of [
    ['maestrale.solo.cargo-plan.v1', venice.id],
    ['maestrale.solo.trade.v1', chioggia.id],
  ] as const) {
    theirs.load('salt', port);
    saved('something.else');
    expect(mine.plan.value?.port).not.toBe(port);
    saved(key);
    expect(mine.plan.value?.port).toBe(port);
  }
});
