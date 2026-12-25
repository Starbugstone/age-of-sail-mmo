import { expect, it } from 'vitest';
import {
  reliefPassage,
  currentReports,
  foodJournal,
  foodLabel,
  merchantReport,
  shoreReports,
  type FoodReport,
} from './foodNews';
import { towns } from './directory';
import { createRegionalEvents } from './regionalEvents';
import { memoryStore } from './soloStore';
import { soloTradeKey } from './markets';

const now = Date.parse('2026-12-26T13:00:00Z');
const venice = towns.find((t) => t.id === 'gn-3164603')!;
const port = 'gn-3174742';
const report: FoodReport = { port, observedAt: now, source: 'tavern' };

it('brings genuine village shortages to Venice without revealing quotes', () => {
  const reports = shoreReports(venice, memoryStore(), now, createRegionalEvents());
  expect(reports.map((r) => [towns.find((t) => t.id === r.port)?.name, r.source])).toEqual([
    ['Sućuraj', 'harbour'],
    ['Lido di Jesolo', 'tavern'],
    ['Lido Adriano', 'tavern'],
  ]);
  expect(reports[1]).toEqual(report);
  expect(shoreReports(venice, memoryStore(), now, createRegionalEvents(3101, false))).toEqual([]);
});

it('keeps the newest dated tip across chart openings and drops it on visit or after twelve hours', () => {
  const storage = memoryStore();
  const journal = foodJournal(storage, 'one');
  journal.update([report, { ...report, source: 'hail', observedAt: now - 60000 }], now);
  expect(foodJournal(storage, 'two').read(now).size).toBe(0);
  expect(foodJournal(storage, 'one').read(now).get(port)).toEqual(report);
  expect(foodLabel(report, now + 90 * 60000)).toBe('Famished · Tavern · 1 h ago · Fresh report');
  expect(journal.read(now + 12 * 3600000).size).toBe(0);
  journal.update([], now + 60000, port);
  expect(journal.read(now + 60000).size).toBe(0);
});

it('uses the original observation time and lets newer market knowledge contradict hearsay', () => {
  const entry = {
    observedAt: now + 1,
    source: 'hail',
    goods: {
      grain: { sell: 12, buy: 14, stockBand: 'scarce' as const, roomBand: 'plenty' as const, cause: 'Famished' },
    },
  };
  const book = { serverTimeMs: now + 50, entries: { [port]: entry } };
  expect(currentReports([report], now + 50, book).get(port)).toEqual({ port, source: 'hail', observedAt: now + 1 });
  const late = now + 18 * 3600000;
  expect(currentReports([], late, book).size).toBe(0);
  const severe = { ...book, entries: { [port]: { ...entry, severeFood: true } } };
  expect(currentReports([], late, severe).get(port)?.severity).toBe('severe');
  entry.goods.grain.cause = 'Food carts are late';
  expect(currentReports([report], now + 50, book).size).toBe(0);
  entry.observedAt = now - 1;
  expect(currentReports([report], now + 50, book).get(port)).toEqual(report);
});

it('never gives a merchant knowledge of a later sale or refreshes an old departure', () => {
  const store = memoryStore();
  const markets = Object.fromEntries(
    ['fresh-fish', 'grain', 'salted-fish'].map((g) => [port + '/' + g, { units: 0, tick: 999050 }]),
  );
  store.setItem(soloTradeKey, JSON.stringify({ purse: 0, hold: {}, markets }));
  expect(merchantReport(store, port, now, now + 100)).toEqual({ ...report, source: 'hail', severity: 'severe' });
  expect(merchantReport(store, port, now - 1, now + 100)).toBeUndefined();
  expect(merchantReport(store, port, now, now + 24 * 3600000)).toBeUndefined();
});

it('ages warnings, ordinary reports and severe reports independently', () => {
  const hour = 3600000;
  const warning = { ...report, severity: 'warning' as const };
  const severe = { ...report, severity: 'severe' as const };
  expect(foodLabel(warning, now + 3 * hour)).toContain('Ageing report');
  expect(currentReports([warning], now + 6 * hour).size).toBe(0);
  expect(currentReports([report], now + 6 * hour).size).toBe(1);
  expect(foodLabel(severe, now + 18 * hour)).toContain('Low confidence');
  expect(currentReports([severe], now + 23 * hour).size).toBe(1);
  expect(currentReports([severe], now + 24 * hour).size).toBe(0);
});

it('warns when a headwind puts the same relief run beyond the report lifetime', () => {
  const pos = venice.approach;
  const destination = towns.find((t) => t.name === 'Sućuraj')!;
  const to = destination.approach;
  const headingRad = Math.atan2(to.x - pos.x, to.z - pos.z);
  const passage = { pos, headingRad, speed: 0, windSpeedMs: 6.5, seaState: 'breeze' as const, loadFraction: 0.5 };
  const news = { ...report, port: destination.id };
  expect(
    reliefPassage(
      news,
      now,
      { ...passage, windFromRad: headingRad + Math.PI / 2 },
      [towns.find((t) => t.id === port)!.approach, to],
      13 * 3600,
    ),
  ).toBe(' · Plotted sail 13 h · Report expires en route');
  expect(reliefPassage(news, now, { ...passage, windFromRad: headingRad + Math.PI / 2 })).toBe(
    ' · Direct sail 5 h 36 min',
  );
  expect(reliefPassage(news, now, { ...passage, windFromRad: headingRad })).toContain(
    '21 h 17 min · Report expires en route',
  );
});

it('warns of dwindling stocks before a famished bid appears', () => {
  const events = createRegionalEvents();
  const early = shoreReports(venice, memoryStore(), (998975 + 45) * 1800000, events);
  expect(early.some((r) => r.severity === 'warning')).toBe(true);
});
