import { expect, it } from 'vitest';
import parity from '@shared/data/economy/food-parity.json';
import boats from '@shared/data/world/mediterranean/fishing-boats.json';
import { tickSeconds } from '@shared/data/economy/coastal-markets.json';
import { towns } from './directory';
import { foods, consume } from './foodStores';
import { fishingTrip, fishingSample, nearbyFishingTrips } from './fishingBoats';
import { fishingGrounds } from './fishing';
import { guestMarkets, guestOffers } from './guestMarkets';
import { createRegionalEvents } from './regionalEvents';
import { memoryStore } from './soloStore';
import {
  affordable,
  nthUnit,
  posted,
  priceHolds,
  quote,
  soloFood,
  soloMarket,
  soloOffers,
  soloStocks,
  soloTradeKey,
  unitPrice,
} from './markets';

const tickMs = tickSeconds * 1000;
const venice = towns.find((t) => t.id === 'gn-3164603')!;
it('matches fourteen days of server landings including closed lamp trips and feeding bouts', () => {
  const totals = parity.crates.map(() => ({ coastal: 0, bank: 0, lamp: 0, shoal: 0 }));
  let missed = 0;
  for (const [port, boat] of Object.entries(boats)) {
    const kind = boat.ground.split(/[-:]/)[0] as keyof (typeof totals)[number];
    for (let i = 0; i < 48 * parity.days; i++) {
      const tick = parity.first + i;
      const trip = fishingTrip(port, tick);
      if (!trip) {
        if ((tick - boat.phase) % boat.period === 0) {
          expect(kind).toBe('lamp');
          missed++;
        }
        continue;
      }
      totals[Math.floor(i / 48)]![kind] += trip.units;
    }
  }
  expect(totals).toEqual(parity.crates);
  expect(missed).toBeGreaterThan(0);
});

it('keeps the departure mark and returns along the same surveyed path through midnight', () => {
  const tick = parity.first + 5;
  const trip = fishingTrip(venice.id, tick)!;
  const slower = fishingTrip(venice.id, tick, trip.leg + 60000)!;
  expect(slower.departure).toBe(trip.departure);
  expect(slower.landing).toBe(trip.landing + 120000);
  expect(nearbyFishingTrips(trip.mark, trip.cast, [])).toEqual([]);
  expect(nearbyFishingTrips(trip.mark, slower.cast, [{ port: venice.id, tick, legMs: slower.leg }])[0]?.trip).toEqual(
    slower,
  );
  const mark = (time: number) => fishingGrounds(time).find((g) => g.id === trip.mark.id)!;
  // Find a crossing with a different mark on the day of arrival.
  const crossing = Object.keys(boats)
    .flatMap((port) => Array.from({ length: 6 }, (_, i) => fishingTrip(port, parity.first + i)))
    .find((t) => t && t.departure < parity.first * tickMs && t.cast > parity.first * tickMs)!;
  expect(mark(trip.departure)).toEqual(trip.mark);
  const today = fishingGrounds(crossing.cast).find((g) => g.id === crossing.mark.id)!;
  expect(today.x).not.toBe(crossing.mark.x);
  const plan = nearbyFishingTrips(crossing.mark, crossing.cast).find((p) => p.trip.mark.id === crossing.mark.id)!;
  expect(fishingSample(plan, crossing.cast)).toMatchObject({ moving: false });
  expect(fishingSample(plan, crossing.cast).x).toBeCloseTo(crossing.mark.x);
  expect(fishingSample(plan, crossing.landing).z).toBeCloseTo(fishingSample(plan, crossing.departure).z);
  expect(fishingTrip(venice.id, tick - 1)).toBeUndefined();
  expect(trip.units).toBe(4);
});

it('replays missed ticks from empty stores and matches the public-seed server projection', () => {
  const events = createRegionalEvents();
  for (const [id, samples] of Object.entries(parity.stores)) {
    const town = towns.find((t) => t.id === id)!;
    const rows = Object.fromEntries(
      Object.keys(samples[0]).map((k) => [id + '/' + k, { units: 0, tick: parity.first }]),
    );
    for (const [offset, expected] of Object.entries(samples)) {
      const lines = soloFood(town, rows, (parity.first + Number(offset)) * tickMs, events);
      expect(Object.keys(lines)).toEqual(Object.keys(expected));
      for (const [good, units] of Object.entries(expected)) {
        const { line, stock, merchant } = lines[good]!;
        expect(stock).toBe(Math.max(0, Math.min(2 * line.target, units + merchant)));
      }
    }
  }
});

it('redistributes shortages, eases each sale and protects purchases against draining substitutes', () => {
  const { line } = parity;
  const stores = { 'fresh-fish': 1, grain: 20 };
  consume(stores, { 'fresh-fish': { ...line, target: 1 }, grain: line }, 10);
  expect(stores).toEqual({ 'fresh-fish': 0, grain: 11 });
  for (const row of parity.sales) {
    const [units, total, next] = row as [number, number, number];
    expect(quote(line, 0, 'sell', units)).toBe(total);
    expect(unitPrice(line, 'sell', units)).toBe(next);
    expect(quote({ ...line, substituteBp: 10000 }, units, 'buy', units)).toBeGreaterThan(total);
    for (let i = 1; i < units; i++)
      expect(quote(line, 0, 'sell', i)! + quote(line, i, 'sell', units - i)!).toBeLessThanOrEqual(total);
  }
});

it('protects the last village rations across split orders without inventing supplies', () => {
  const town = towns.find((t) => t.id === 'gn-3181402')!;
  const store = memoryStore();
  const now = parity.first * tickMs;
  const board = soloMarket(store, town, undefined, now);
  const line = board.lines!.grain!;
  const stock = board.stock.grain!;
  const keep = Math.ceil(line.target * 0.4);
  const units = stock - keep;
  expect(units).toBeGreaterThan(0);
  expect(affordable(line, stock, board.purse, stock)).toBe(units);
  expect(priceHolds(line, keep, 'buy', stock)).toBe(0);
  expect(nthUnit(line, stock, 'buy', units + 1)).toBeNull();
  const order = {
    side: 'buy' as const,
    epoch: 1,
    commandId: 'village-buy',
    commodity: 'grain',
    units,
    maxTotal: board.purse,
  };
  const after = soloMarket(store, town, order, now);
  expect(after.stock.grain).toBe(keep);
  expect(posted(after, 'grain')?.residentsOnly).toBe(true);
  expect(() => soloMarket(store, town, { ...order, units: 1 }, now)).toThrow();
  expect(soloMarket(store, town, undefined, now).stock.grain).toBe(keep);
  expect(quote(line, 0, 'sell', 1)).toBeGreaterThan(0);
  expect(soloMarket(store, venice, undefined, now).lines!.grain!.residentReserve).toBeUndefined();
});

it('saves all substitutes together, refuses stale limits and freezes a guest observation', () => {
  const store = memoryStore(),
    id = venice.id,
    now = parity.first * tickMs;
  const markets = Object.fromEntries(foods.map((k) => [id + '/' + k, { units: 0, tick: parity.first }]));
  store.setItem(soloTradeKey, JSON.stringify({ markets, purse: 1, hold: { grain: 160, 'fresh-fish': 5 } }));
  const book = { serverTimeMs: now, entries: { [id]: { observedAt: now, goods: {}, source: 'docked' } } };
  const before = guestMarkets(book, store)[id]!;
  expect(book.entries[id]).toHaveProperty('severeFood', true);
  const fish = 'fresh-fish';
  expect(posted(before, fish)?.cause).toBe('Famished');
  const minTotal = quote(before.lines![fish]!, 0, 'sell', 5)!;
  const order = { side: 'sell' as const, commandId: 'relief', commodity: 'grain', units: 160, epoch: 1, minTotal: 1 };
  const after = soloMarket(store, venice, order, now);
  expect(posted(after, fish)?.cause).toBeUndefined();
  expect(soloOffers(store, [venice], fish, now)[0]!.sell).toBe(posted(after, fish)!.sell);
  expect(() => soloMarket(store, venice, { ...order, commodity: fish, units: 5, minTotal }, now)).toThrow('limit');
  const frozen = guestMarkets(book, store);
  expect(posted(frozen[id]!, fish)).toEqual(posted(before, fish));
  expect(guestOffers(frozen, fish)[0]?.cause).toBe('Famished');
  expect(guestOffers({}, fish)).toEqual([]);
  const fresh = {
    serverTimeMs: now + 1,
    entries: { [id]: { observedAt: now + 1, source: 'docked', goods: {}, severeFood: true } },
  };
  guestMarkets(fresh, store);
  expect(fresh.entries[id]).not.toHaveProperty('severeFood');
  expect(Object.keys(soloStocks(store))).toHaveLength(3);
  expect(soloMarket(store, venice, undefined, now).stock).toEqual(after.stock);
});

it('accepts a legacy single row and saves exactly the food sold at a two-staple port', () => {
  const town = towns.find((t) => t.id === 'gn-3185728')!;
  const store = memoryStore();
  const key = town.id + '/grain';
  store.setItem(
    soloTradeKey,
    JSON.stringify({ markets: { [key]: { units: 5, tick: 0 } }, purse: 10000, hold: { grain: 1 } }),
  );
  const before = soloMarket(store, town, undefined, 0);
  expect(before.stock.grain).toBe(5);
  expect(before.lines!['salted-fish']).toBeUndefined();
  const next = soloMarket(
    store,
    town,
    { commodity: 'grain', units: 1, commandId: 'legacy', epoch: 0, side: 'sell', minTotal: 1 },
    0,
  );
  expect(next.stock.grain).toBe(6);
  expect(Object.keys(soloStocks(store)).sort()).toEqual([town.id + '/fresh-fish', key]);
  expect(soloMarket(store, town, undefined, 0).stock).toEqual(next.stock);
});

it('lets a late cart cause a shortage, a grain delivery relieve it and an untouched town recover', () => {
  const town = towns.find((t) => t.id === 'gn-2504581')!;
  const events = createRegionalEvents();
  const store = memoryStore();
  const at = (tick: number) => soloMarket(store, town, undefined, tick * tickMs, events);
  expect(events.foodDelays(town.id, town.rank, 998557, 998634)).toEqual([[998557, 998634]]);
  expect(posted(at(998557), 'fresh-fish')).toMatchObject({ sell: 135, cause: 'Food carts are late' });
  expect(at(998600).stock).toMatchObject({ 'fresh-fish': 35, grain: 31 });
  const hungry = at(998630);
  expect(hungry.stock).toMatchObject({ 'fresh-fish': 11, grain: 10 });
  expect(posted(hungry, 'fresh-fish')).toMatchObject({ sell: 237, cause: 'Famished' });
  expect(soloOffers(store, [town], 'fresh-fish', 998630 * tickMs, events)[0]).toMatchObject({
    sell: 237,
    cause: 'Famished',
  });
  expect(at(998660).stock).toMatchObject({ 'fresh-fish': 63, grain: 62 });
  expect(at(998666).stock).toMatchObject({ 'fresh-fish': 78, grain: 74 });
  store.setItem(soloTradeKey, JSON.stringify({ markets: {}, purse: 0, hold: { grain: 16 } }));
  const order = { side: 'sell' as const, commandId: 'aid', commodity: 'grain', units: 16, epoch: 1, minTotal: 1 };
  const relief = soloMarket(store, town, order, 998630 * tickMs, events);
  expect(posted(relief, 'fresh-fish')?.cause).toBe('Food carts are late');
  expect(posted(relief, 'fresh-fish')!.sell).toBeLessThan(237);
  expect(at(998634).stock.grain).toBeGreaterThan(18);
  expect(posted(at(998634), 'fresh-fish')?.cause).toBeUndefined();
});

it('keeps producing local exports and exempts major hubs from cart delays', () => {
  const events = createRegionalEvents();
  expect(events.foodDelays(venice.id, 1, parity.first, parity.first + 4800)).toEqual([]);
  const town = towns.find((t) => t.id === 'gn-146214')!;
  const stock = soloFood(town, {}, 998848 * tickMs, events);
  expect(stock['fresh-fish']!.line.cause).toBeUndefined();
  expect(stock.grain!.line.cause).toBe('Food carts are late');
  expect(stock['fresh-fish']!.stock - stock['fresh-fish']!.merchant).toBe(269);
});

it('shows the same regional cause at the quay and in a survey when carts are also delayed', () => {
  const town = towns.find((t) => t.id === 'gn-146617')!;
  const events = createRegionalEvents();
  const store = memoryStore();
  const now = 998753 * tickMs;
  const quay = posted(soloMarket(store, town, undefined, now, events), 'grain')!;
  expect(quay.cause).toContain('harvest');
  expect(soloOffers(store, [town], 'grain', now, events)[0]?.cause).toBe(quay.cause);
});

it('shares a regional interruption across affected towns while leaving the hub open', () => {
  const events = createRegionalEvents();
  for (const id of ['gn-2525792', 'gn-2523187']) {
    expect(events.foodDelays(id, 4, 998852, 999058)).toEqual([[998852, 999058]]);
    expect(events.foodDelays(id, 4, 999045, 999046)).toEqual([[998852, 999058]]);
  }
  expect(events.foodDelays(venice.id, 1, 998852, 999058)).toEqual([]);
});
