import { expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';
import { towns } from './directory';
import { foodJournal } from './foodNews';
import { soloMarket, soloTradeKey } from './markets';
import { portStreams } from './merchantSupply';
import { localBulletin } from './portNews';
import { expectedIn, useReportTime } from './reportTime';
import { memoryStore } from './soloStore';

const now = Date.parse('2026-12-26T13:00:00Z');
const venice = towns.find((t) => t.id === 'gn-3164603')!;
const jesolo = towns.find((t) => t.id === 'gn-3174742')!;

it('names only inbound cargo due on actual trading calls and handles an unserved port', () => {
  const ordinary = localBulletin(venice, memoryStore(), now);
  expect(ordinary.overdue).toBeNull();
  expect(ordinary.arrivals).toHaveLength(2);
  expect(expectedIn(ordinary.arrivals[0]!.dueAt, ordinary.issuedAt)).toBe('Expected in 3 min');
  expect(expectedIn(now + 7260000, now)).toBe('Expected in 2 h 1 min');
  expect(expectedIn(now, now)).toContain('Due by now');
  const streams = portStreams(venice.id);
  for (const cargo of ordinary.arrivals) {
    expect(cargo.dueAt).toBeGreaterThan(now);
    expect(cargo.dueAt).toBeLessThanOrEqual(now + 6 * 3600000);
    expect(
      streams[cargo.good]?.some(([, , offset, cycle, sign]) => sign > 0 && (cargo.dueAt + offset) % cycle === 0),
    ).toBe(true);
  }
  expect(
    localBulletin(
      towns.find((t) => t.id === 'gn-3183284')!,
      memoryStore(),
      now,
    ).arrivals,
  ).toEqual([]);
});

it('records only the sale that ends the famine in this private economy', () => {
  const store = memoryStore();
  const markets = Object.fromEntries(
    ['fresh-fish', 'grain', 'salted-fish'].map((g) => [jesolo.id + '/' + g, { units: 0, tick: 999050 }]),
  );
  store.setItem(soloTradeKey, JSON.stringify({ markets, hold: { 'fresh-fish': 50 }, purse: 0 }));
  const sell = { epoch: 1, commandId: 'private-sale', commodity: 'fresh-fish', side: 'sell' as const, minTotal: 1 };
  const first = soloMarket(store, jesolo, { ...sell, units: 1 }, now);
  expect(first.lines?.['fresh-fish']?.cause).toBe('Famished');
  expect(localBulletin(venice, store, now).relief).toEqual([]);
  const after = soloMarket(store, jesolo, { ...sell, units: 40 }, now + 1000);
  expect(after.lines?.['fresh-fish']?.cause).not.toBe('Famished');
  soloMarket(store, jesolo, { ...sell, units: 1 }, now + 2000);
  expect(localBulletin(venice, store, now + 3000).relief).toEqual([
    { good: 'fresh-fish', observedAt: now + 1000, port: jesolo.id },
  ]);
  expect(localBulletin(venice, memoryStore(), now + 3000).relief).toEqual([]);
  expect(localBulletin(venice, store, now + 86401000).relief).toEqual([]);
});

it('retires old chart markers across reload without changing a dated quote or hiding a relapse', () => {
  const store = memoryStore();
  const report = { port: jesolo.id, observedAt: now, source: 'tavern' as const };
  const journal = foodJournal(store, 'one');
  journal.update([report], now);
  const own = {
    serverTimeMs: now,
    entries: {
      [jesolo.id]: {
        source: 'hail',
        observedAt: now,
        goods: {
          grain: { sell: 12, buy: 14, stockBand: 'scarce' as const, roomBand: 'plenty' as const, cause: 'Famished' },
        },
      },
    },
  };
  journal.recover([{ port: jesolo.id, observedAt: now + 1 }], now + 2);
  const restored = foodJournal(store, 'one');
  expect(restored.read(now + 2, own).size).toBe(0);
  expect(own.entries[jesolo.id]?.goods.grain.cause).toBe('Famished');
  expect(foodJournal(store, 'other').read(now + 2, own).size).toBe(1);
  restored.update([{ ...report, observedAt: now + 3 }], now + 3);
  expect(restored.read(now + 3, own).size).toBe(1);
});

it('ages the edition from its server time and stops the timer after leaving', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
  const scope = effectScope();
  try {
    const issued = ref(now);
    const clock = scope.run(() => useReportTime(() => issued.value))!;
    expect(clock.age(now - 120000)).toBe('2 min ago');
    vi.advanceTimersByTime(60000);
    expect(clock.expected(now + 60000)).toContain('Due by now');
    expect(clock.age(now)).toBe('1 min ago');
    issued.value += 600000;
    await nextTick();
    expect(clock.age(now)).toBe('10 min ago');
    expect(vi.getTimerCount()).toBe(1);
    scope.stop();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    scope.stop();
    vi.useRealTimers();
  }
});
