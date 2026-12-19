import { describe, it, expect, vi } from 'vitest';
import rules from '@shared/data/economy/coastal-markets.json';
import catalogue from '@shared/data/economy/goods.json';
import { memoryStore } from './soloStore';
import { findTowns, towns } from './directory';
import {
  affordable,
  cargoCapacityKg,
  commodities,
  goodsById,
  limitFields,
  lotLimits,
  mass,
  nthUnit,
  priceHolds,
  profile,
  profitableUnits,
  quote,
  recover,
  soloMarket,
  trade,
  unitPrice,
  type Line,
} from './markets';
import { soloMerchant } from './merchantSupply';

/** Every listed line on the map with its tier, for the properties that must hold everywhere. */
const everyLine = towns.flatMap((t) => {
  const market = profile(t);
  return market.goods.map((id) => ({ town: t, id, rank: t.rank, line: market.line(id) }));
});
/** A small deterministic generator, so a failing case can be replayed. */
function rng(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}
/** Unit-by-unit reference: every slot priced at its midpoint in exact rationals, summed, rounded once. */
function naive(line: Line, stock: number, side: 'buy' | 'sell', units: number) {
  let num = 0n;
  for (let i = 0; i < units; i++) {
    const slot = side === 'buy' ? stock - i : stock + 1 + i;
    num += BigInt(200 * line.target + line.swing * (2 * line.target - 2 * slot + 1));
  }
  const scaled = BigInt(line.value) * num * BigInt(100 + (side === 'buy' ? rules.spread : -rules.spread));
  const den = BigInt(20000 * line.target);
  return Number(side === 'buy' ? (scaled + den - 1n) / den : scaled / den);
}

describe('coastal trading', () => {
  it('finds a single port from the inland city or the coastal name', () => {
    for (const [city, port, id] of [
      ['Athens', 'Piraeus', 'gn-255274'],
      ['Tunis', 'La Goulette', 'gn-2470656'],
      ['Pisa', 'Marina di Pisa', 'gn-3173927'],
      ['Rome', 'Lido di Ostia', 'gn-3174741'],
    ] as const) {
      const t = findTowns(city)[0]!;
      expect(t.name).toBe(city + ' (' + port + ')');
      expect(t.id).toBe(id);
      expect(findTowns(port)[0]).toBe(t);
    }
  });

  it('prices each order along the curve from the live stock and matches the server examples', () => {
    const venice = profile(findTowns('Venice')[0]!).line('grain');
    const burano = profile(findTowns('Burano')[0]!).line('grain');
    expect([venice.target, burano.target]).toEqual([624, 51]);
    expect([quote(venice, 624, 'buy', 5), quote(venice, 619, 'sell', 5)]).toEqual([930, 841]);
    expect([quote(burano, 51, 'buy', 5), quote(burano, 46, 'sell', 5)]).toEqual([784, 708]);
    // The first unit at the balanced stock costs the posted price; each unit taken raises the next.
    expect([quote(venice, 624, 'buy', 1), unitPrice(venice, 'buy', 624)]).toEqual([186, 186]);
    expect(quote(burano, 46, 'buy', 1)).toBeGreaterThan(quote(burano, 51, 'buy', 1)!);
    // Burano's 342 daily grain calls raise recovery to six sacks per half-hour.
    expect(burano.flow).toBe(6);
    expect(recover(burano, 41, 1)).toBe(47);
    expect(recover(burano, 61, 1)).toBe(55);
    expect(recover(burano, 41, 1000)).toBe(51);
  });

  it('sums the curve exactly: the closed form equals pricing every unit on its own', () => {
    const next = rng(7);
    for (let i = 0; i < 400; i++) {
      const { line } = everyLine[Math.floor(next() * everyLine.length)]!;
      const stock = Math.floor(next() * (2 * line.target + 1));
      const side = next() < 0.5 ? 'buy' : 'sell';
      const units = 1 + Math.floor(next() * 2 * line.target);
      const total = quote(line, stock, side, units);
      if (total !== null) expect(total).toBe(naive(line, stock, side, units));
    }
  });

  it('reproduces the bulk premiums in the decision record', () => {
    const venice = profile(findTowns('Venice')[0]!).line('grain');
    const premium = (line: Line, units: number) =>
      (100 * quote(line, line.target, 'buy', units)!) / (units * unitPrice(line, 'buy', line.target)) - 100;
    expect(premium(venice, 100)).toBeCloseTo(0.6, 1);
    expect(premium(venice, 600)).toBeCloseTo(4.2, 1);
    // A whole village line: Burano's grain, 51 sacks at a 45% swing.
    const village = profile(findTowns('Burano')[0]!).line('grain');
    expect(premium(village, village.target)).toBeGreaterThan(20);
    expect(premium(village, village.target)).toBeLessThan(24);
  });

  it('never makes a split order cheaper than one order, rounding included', () => {
    const next = rng(11);
    for (let i = 0; i < 600; i++) {
      const { line } = everyLine[Math.floor(next() * everyLine.length)]!;
      const side = next() < 0.5 ? 'buy' : 'sell';
      const stock = side === 'buy' ? 1 + Math.floor(next() * 2 * line.target) : Math.floor(next() * 2 * line.target);
      const room = side === 'buy' ? stock : 2 * line.target - stock;
      const units = 1 + Math.floor(next() * room);
      const whole = quote(line, stock, side, units)!;
      let left = units,
        at = stock,
        parts = 0;
      while (left > 0) {
        const n = 1 + Math.floor(next() * left);
        parts += quote(line, at, side, n)!;
        at += side === 'buy' ? -n : n;
        left -= n;
      }
      if (side === 'buy') expect(parts).toBeGreaterThanOrEqual(whole);
      else expect(parts).toBeLessThanOrEqual(whole);
    }
  });

  it('loses the spread on a same-port round trip and on drain-wait-resell or dump-wait-buyback at every tier', () => {
    const ranks = new Set<number>(),
      seen = new Set<string>(),
      failures: string[] = [];
    for (const { line, rank } of everyLine) {
      ranks.add(rank);
      const key = JSON.stringify(line);
      if (seen.has(key)) continue;
      seen.add(key);
      const t = line.target;
      for (const units of new Set([1, Math.min(5, t), Math.ceil(t / 3), t])) {
        // Buy from the balanced quay (draining it), wait, sell back the same units.
        const paid = quote(line, t, 'buy', units)!;
        // Sell into the balanced quay (dumping), wait, buy the same units back.
        const sold = quote(line, t, 'sell', units)!;
        for (const ticks of [0, 1, 3, 10, 60]) {
          const earned = quote(line, recover(line, t - units, ticks), 'sell', units)!;
          const cost = quote(line, recover(line, t + units, ticks), 'buy', units)!;
          if (earned >= paid || cost <= sold || (ticks === 0 && (paid - earned) / paid <= 0.09))
            failures.push(`${key} ×${units} after ${ticks}: paid ${paid} earned ${earned}; sold ${sold} cost ${cost}`);
        }
      }
    }
    expect(failures).toEqual([]);
    expect(seen.size).toBeGreaterThan(1000);
    expect([...ranks].sort()).toEqual([1, 2, 3, 4]);
  });

  it('solves Max buy exactly from purse, hold and stock', ({ onTestFinished }) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    onTestFinished(() => clock.mockRestore());
    const store = memoryStore(),
      town = findTowns('Venice')[0]!;
    const board = soloMarket(store, town);
    const line = board.lines!.grain!;
    const grain = commodities[0]!;
    const next = rng(3);
    for (let i = 0; i < 200; i++) {
      const purse = Math.floor(next() * 400000);
      const hold = { grain: Math.floor(next() * 600) };
      const stock = Math.floor(next() * 2 * line.target);
      const b = { ...board, purse, hold, stock: { ...board.stock, grain: stock } };
      const max = lotLimits(b, line, grain).buy;
      const space = Math.floor((cargoCapacityKg - mass(hold)) / grain.unitMassKg);
      if (max > 0) expect(quote(line, stock, 'buy', max)!).toBeLessThanOrEqual(purse);
      expect(max).toBeLessThanOrEqual(Math.min(stock, Math.max(0, space)));
      const capped = max === stock || max === Math.max(0, space);
      if (!capped) expect(quote(line, stock, 'buy', max + 1)!).toBeGreaterThan(purse);
    }
    expect(affordable(line, line.target, 186, 10)).toBe(1);
    expect(affordable(line, line.target, 185, 10)).toBe(0);
  });

  it('says how far the posted price holds and where the last profitable unit is', () => {
    const venice = profile(findTowns('Venice')[0]!).line('grain');
    const t = venice.target;
    const holds = priceHolds(venice, t, 'buy', t);
    const posted = unitPrice(venice, 'buy', t);
    expect(quote(venice, t, 'buy', holds)!).toBeLessThanOrEqual(holds * posted);
    expect(quote(venice, t, 'buy', holds + 1)!).toBeGreaterThan((holds + 1) * posted);
    const sells = priceHolds(venice, t, 'sell', 2 * t);
    expect(quote(venice, t, 'sell', sells + 1)!).toBeLessThan((sells + 1) * unitPrice(venice, 'sell', t));
    // Buy Venice grain while the last sack still resells dearer at a short Burano.
    const burano = profile(findTowns('Burano')[0]!).line('grain');
    const best = profitableUnits(t, (n) => ({
      cost: nthUnit(venice, t, 'buy', n),
      gain: nthUnit(burano, 0, 'sell', n),
    }));
    expect(best).toBeGreaterThan(0);
    expect(nthUnit(burano, 0, 'sell', best)!).toBeGreaterThan(nthUnit(venice, t, 'buy', best)!);
    const after = nthUnit(burano, 0, 'sell', best + 1);
    if (after !== null) expect(after).toBeLessThanOrEqual(nthUnit(venice, t, 'buy', best + 1)!);
    // Sell while the next unit still beats the 1.60 paid on average.
    const sell = profitableUnits(t, (n) => ({ cost: 160, gain: nthUnit(venice, t, 'sell', n) }));
    expect(sell).toBeGreaterThan(0);
    expect(nthUnit(venice, t, 'sell', sell)!).toBeGreaterThan(160);
    expect(nthUnit(venice, t, 'sell', sell + 1)!).toBeLessThanOrEqual(160);
  });

  it('fills a solo order within its limit, refuses beyond it and never trims the quantity', ({ onTestFinished }) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    onTestFinished(() => clock.mockRestore());
    const store = memoryStore(),
      town = findTowns('Venice')[0]!;
    const board = soloMarket(store, town);
    const line = board.lines!.grain!;
    const total = quote(line, line.target, 'buy', 100)!;
    const order = { commodity: 'grain', units: 100, commandId: 'bulk', epoch: 0, side: 'buy' as const };
    expect(() => soloMarket(store, town, { ...order, maxTotal: total - 1 })).toThrow('limit');
    const bought = soloMarket(store, town, { ...order, ...limitFields(total, 'buy') });
    expect(bought.receipt).toEqual({ total });
    expect(bought.hold.grain).toBe(100);
    expect(bought.stock.grain).toBe(line.target - 100);
    expect(() => soloMarket(store, town, { ...order, units: 2000, maxTotal: 10 ** 9 })).toThrow('stock');
    const stored = soloMarket(store, town, { ...order, side: 'store' });
    expect(stored.entrepot!.grain).toBe(100);
    // Stock recovers on the half-hour and the price follows it at once: no lagging basis. No
    // merchant has called at the epoch; by then the calls of the last half-hour are on the stalls.
    clock.mockReturnValue(1800000);
    const next = soloMarket(store, town);
    expect(next.stock.grain).toBe(
      line.target - 100 + line.flow - 5 + soloMerchant(town.id, 'grain', line.target, 1800000),
    );
    expect(quote(next.lines!.grain!, next.stock.grain!, 'buy', 1)).toBe(unitPrice(line, 'buy', next.stock.grain));
  });

  it('bounds local stock and rewards shortages for every commodity', () => {
    for (const t of towns) {
      const market = profile(t);
      expect(market.supply).not.toBe(market.demand);
      expect(market.goods).toEqual(expect.arrayContaining([market.supply, market.demand, 'grain', 'fresh-fish']));
      for (const id of market.goods) {
        const l = market.line(id);
        const n = l.target;
        expect(n).toBeGreaterThanOrEqual(2);
        expect(quote(l, 1, 'sell', 1)!).toBeGreaterThan(quote(l, n, 'sell', 1)!);
        expect(quote(l, n, 'buy', 1)!).toBeGreaterThan(quote(l, 2 * n, 'buy', 1)!);
        expect(quote(l, 0, 'buy', 1)).toBeNull();
        expect(quote(l, 2 * n, 'sell', 1)).toBeNull();
      }
    }
  });

  it('never lets one unit move a price by more than the step cap', () => {
    let capped = 0;
    for (const { town, id, line, rank } of everyLine) {
      const tier = rules.tiers[rank - 1]!;
      const market = profile(town);
      const role = [market.supply, market.demand, ...market.makes, ...market.wants].includes(id);
      const band = rank === 1 ? (role ? 35 : 9) : tier.swing;
      expect(line.swing, town.id + '/' + id).toBe(Math.min(band, rules.stepCapPercent * line.target));
      if (line.swing === band) continue;
      capped++;
      // Only regional goods have lines this small; every staple line keeps its tier's swing.
      expect(goodsById.get(id)!.class).not.toBe('staple');
      // The first unit sold stays within half a step of the line's value, before the spread.
      expect(unitPrice(line, 'sell')).toBeGreaterThanOrEqual(Math.floor(line.value * 0.975 * 0.95) - 1);
    }
    // Village lines of regional goods with a reserve under 9 units (5 to 8 with today's tuning).
    expect(capped).toBeGreaterThan(80);
  });

  it('pays more for a wanted good far from its makers and stocks a scarce good deeper where it is made', () => {
    const room = new Map<string, number>(),
      stock = new Map<string, number>();
    let far = 0;
    for (const { town, id, line, rank } of everyLine) {
      const t = trade(town.id),
        good = catalogue.goods.find((g) => g.id === id);
      if (!good) continue;
      const reserve = Math.max(4, Math.floor((rules.tiers[rank - 1]!.reserve * good.reservePercent) / 100));
      if (t.wants.includes(id)) {
        const premium = t.premium?.[id] ?? 0;
        if (premium > 0) far++;
        expect(premium).toBeLessThanOrEqual(catalogue.wantFarBias - catalogue.wantBias);
        // wantBias plus the baked premium, within the town's own 5% either way, on the price only.
        expect(line.value, town.id + '/' + id).toBeGreaterThanOrEqual(
          Math.floor((good.baseMinor * (140 + premium + (rank === 1 ? 12 : 0))) / 100),
        );
        expect(line.value, town.id + '/' + id).toBeLessThanOrEqual(
          Math.floor((good.baseMinor * (150 + premium + (rank === 1 ? 12 : 0))) / 100),
        );
        expect(line.target, town.id + '/' + id).toBeLessThanOrEqual(Math.max(2, Math.floor((reserve * 62) / 100)));
        room.set(id, (room.get(id) ?? 0) + line.target);
      } else if (t.makes.includes(id)) {
        const times = good.makerReserve ?? 1;
        expect(line.target, town.id + '/' + id).toBeGreaterThanOrEqual(Math.floor((times * reserve * 128) / 100));
        stock.set(id, (stock.get(id) ?? 0) + line.target);
      }
    }
    expect(far).toBeGreaterThan(1500);
    // Map-wide, buyers have room for at most eight times what the makers stock (mastic was 28 times).
    for (const [id, units] of room) expect(units, id).toBeLessThanOrEqual(8 * stock.get(id)!);
  });

  it('scales recovery to each line and its merchant traffic, so luxury and speciality lines saturate at every tier', () => {
    const busy = rules.merchants.recoveryCallsPerDay;
    let faster = 0;
    for (const { town, id, line, rank } of everyLine) {
      const tier = rules.tiers[rank - 1]!;
      const calls = trade(town.id).traffic?.[id] ?? 0;
      const quiet = Math.max(1, Math.ceil((tier.flow * line.target) / tier.reserve));
      expect(line.flow).toBe(
        Math.max(1, Math.ceil((tier.flow * line.target * (busy + calls)) / (tier.reserve * busy))),
      );
      // A line no lane serves keeps the size-scaled recovery; a busy lane refills it faster.
      if (!calls) expect(line.flow).toBe(quiet);
      else if (line.flow > quiet) faster++;
    }
    expect(faster).toBeGreaterThan(500);
    // A captain sells into a wanted line every half-hour for a day, as long as the next unit still
    // fetches the price posted at the balanced stock less half the swing. A line takes half its
    // reserve at once and about a twentieth an hour after: under three reserves a day however
    // small it is, so hold size matters for luxuries too (spices wanted at a major port took
    // over 1,400 units a day when every line recovered the tier's staple flow).
    const ranks = new Set<number>();
    for (const { town, id, rank, line } of everyLine) {
      if (!profile(town).wants.includes(id)) continue;
      ranks.add(rank);
      const floor = Math.floor(unitPrice(line, 'sell', line.target) * (1 - line.swing / 200));
      let stock = line.target,
        sold = 0;
      for (let tick = 0; tick < 48; tick++) {
        while (stock < 2 * line.target && unitPrice(line, 'sell', stock) >= floor) {
          stock++;
          sold++;
        }
        stock = recover(line, stock, 1);
      }
      expect(sold).toBeLessThanOrEqual(3 * line.target + 48);
    }
    expect([...ranks].sort()).toEqual([1, 2, 3, 4]);
    const spices = everyLine.find(
      (l) => l.rank === 1 && l.id === 'spices' && profile(l.town).wants.includes('spices'),
    )!;
    expect(spices.line.flow).toBeLessThan(10);
  });
});
