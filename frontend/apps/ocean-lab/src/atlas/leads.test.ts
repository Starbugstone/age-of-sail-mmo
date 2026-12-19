import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import parity from '@shared/data/economy/leads-parity.json';
import { towns } from './directory';
import { costShare, profile, quote, type Line } from './markets';
import {
  bestBuyers,
  candidatesFor,
  evaluate,
  ladderProceeds,
  ladderUnits,
  leadRules,
  shortlist,
  type Candidate,
  type Ladder,
  type Origin,
} from './leads';

/** Units and profit for the rounding case, shared with MarketLeadsTest.php. */
const HELD_ROUNDING = [21, 24];
const byName = (name: string) => towns.find((t) => t.name === name)!;
const line = (name: string, id: string): Line => profile(byName(name)).line(id);
const at = (name: string, id: string, stock?: number) => {
  const l = line(name, id);
  return { line: l, stock: stock ?? l.target };
};
const candidate = (name: string, id: string, km: number, stock?: number): Candidate => ({
  port: byName(name).id,
  km,
  listing: at(name, id, stock),
});

describe('ladder', () => {
  it('covers 1, 2, 5, 10… up to the cap, with the proposed quantity', () => {
    expect(ladderUnits(44, 37)).toEqual([1, 2, 5, 10, 20, 37, 44]);
    expect(ladderUnits(1, 1)).toEqual([1]);
  });
  it('is exact on a rung, below the curve between rungs and flat past the last', () => {
    const { line: l, stock } = at('Split', 'glass');
    const ladder: Ladder = ladderUnits(44, 44).map((n) => [n, quote(l, stock, 'sell', n)!]);
    expect(ladderProceeds(ladder, 20)).toBe(quote(l, stock, 'sell', 20));
    for (const n of [3, 7, 15, 33]) expect(ladderProceeds(ladder, n)).toBeLessThanOrEqual(quote(l, stock, 'sell', n)!);
    expect(ladderProceeds(ladder, 60)).toBe(quote(l, stock, 'sell', 44));
    expect(ladderProceeds(ladder, 0)).toBe(0);
  });
});

describe('evaluate', () => {
  it('prices the full profitable quantity on similarly sized markets', () => {
    const origin: Origin = { kind: 'buy', listing: at('Venice', 'salt'), cap: 239 };
    const b = evaluate(origin, candidate('Palermo', 'salt', 819))!;
    // Brute force: no other quantity earns more than one silver above the proposal (rounding).
    let best = -Infinity;
    for (let n = 1; n <= b.cap; n++)
      best = Math.max(
        best,
        quote(at('Palermo', 'salt').line, at('Palermo', 'salt').stock, 'sell', n)! -
          quote(origin.listing.line, origin.listing.stock, 'buy', n)!,
      );
    expect(b.profit).toBeGreaterThan(0);
    const n = b.profitableUnits!;
    expect(b.units).toBe(n);
    expect(b.proceeds).toBe(quote(at('Palermo', 'salt').line, at('Palermo', 'salt').stock, 'sell', b.units));
    expect(
      best - (ladderProceeds(b.ladder, n) - quote(origin.listing.line, origin.listing.stock, 'buy', n)!),
    ).toBeLessThanOrEqual(100);
    expect(b.proceeds - b.cost!).toBe(b.profit);
    expect(b.ladder.at(-1)![0]).toBe(b.cap);
  });
  it('leaves room on thin routes in both directions and keeps the full profitable rung', () => {
    for (const [here, there] of [
      [100, 300],
      [300, 100],
      [100, 299],
    ]) {
      const line = { target: here!, value: 100, flow: 1, swing: 15 };
      const buyer = { port: 'gn-1', km: 9, listing: { line: { ...line, target: there!, value: 500 }, stock: there! } };
      const b = evaluate({ kind: 'buy', cap: 33, listing: { line, stock: here! } }, buyer)!;
      expect(b.profitableUnits).toBe(33);
      expect(b.units).toBe(there === 299 ? 33 : 9);
      expect(b.ladder.map(([n]) => n)).toEqual(expect.arrayContaining([b.units, 33]));
      expect(evaluate({ kind: 'held', units: 33, cost: 3300 }, buyer)?.units).toBe(33);
    }
  });
  it('is capped by the buyer’s room and by the stack aboard', () => {
    const full = candidate('Split', 'glass', 419);
    full.listing.stock = 2 * full.listing.line.target - 5;
    const b = evaluate({ kind: 'held', units: 44, cost: 44 * 300 }, full)!;
    expect(b.cap).toBe(5);
    expect(b.units).toBeLessThanOrEqual(5);
  });
  it('sells every unit it can for an unrecorded cost, with no profit figure', () => {
    const b = evaluate({ kind: 'held', units: 12, cost: null }, candidate('Split', 'glass', 419))!;
    expect(b.units).toBe(12);
    expect(b.cost).toBeNull();
    expect(b.profit).toBeNull();
    expect(b.proceeds).toBeGreaterThan(0);
  });
  it('weighs a held stack by its exact average cost, not a rounded share', () => {
    // 3849 soldi for 23: the cent shares step 167, 168, 167… and once stopped the search at 2 units.
    const l = { target: 624, value: 177, flow: 10, swing: 18 };
    const b = evaluate(
      { kind: 'held', units: 23, cost: 3849 },
      { port: 'gn-1', km: 10, listing: { line: l, stock: 606 } },
    )!;
    let best = -Infinity;
    for (let n = 1; n <= 23; n++) best = Math.max(best, quote(l, 606, 'sell', n)! - costShare(3849, 23, n)!);
    expect(best - b.profit!).toBeLessThanOrEqual(1); // a cent share's rounding
    expect([b.units, b.profit]).toEqual(HELD_ROUNDING);
  });
  it('returns null when not one unit pays', () => {
    expect(evaluate({ kind: 'held', units: 10, cost: 10 * 100000 }, candidate('Split', 'glass', 419))).toBeNull();
  });
});

describe('bestBuyers', () => {
  const venice = byName('Venice');
  const all = (id: string, held?: Origin) => {
    const listsGood = (t: (typeof towns)[number]) => profile(t).goods.includes(id);
    const cands = candidatesFor(venice, towns, listsGood, (t) => {
      const l = profile(t).line(id);
      return { line: l, stock: l.target };
    });
    return bestBuyers(held ?? { kind: 'buy', listing: at('Venice', id), cap: 10000 }, cands);
  };
  it('ranks the most profitable buyers, then adds the best short hop', () => {
    const buyers = all('glass');
    expect(buyers.length).toBeGreaterThanOrEqual(leadRules.keep);
    const top = buyers.slice(0, leadRules.keep).map((b) => b.profit!);
    expect(top).toEqual([...top].sort((a, b) => b - a));
    expect(buyers.every((b) => b.km <= leadRules.rangeKm && b.profit! > 0)).toBe(true);
  });
  it('keeps a near buyer on the shortlist even when dearer ports fill it', () => {
    const cands = [
      ...Array.from({ length: 50 }, (_, i) => ({ ...candidate('Split', 'salt', 600 + i), port: 'gn-far' + i })),
      candidate('Chioggia', 'salt', 25),
    ];
    const list = shortlist({ kind: 'buy', listing: at('Venice', 'salt'), cap: 239 }, cands);
    expect(list.some((c) => c.km === 25)).toBe(true);
    expect(list.length).toBeLessThanOrEqual(leadRules.evaluate + leadRules.nearby);
  });
});

/**
 * Pinned with backend/tests/Unit/Market/MarketLeadsTest.php. Regenerate with
 * UPDATE_PARITY=1 npx vitest run leads after an intended rule change.
 */
describe('parity with the server', () => {
  const cases = [
    { name: 'buy salt at Venice', origin: { kind: 'buy', at: ['Venice', 'salt', 712], cap: 239 } },
    { name: 'buy glass at Venice, purse-capped', origin: { kind: 'buy', at: ['Venice', 'glass', 307], cap: 44 } },
    { name: 'buy fish at Lefkáda', origin: { kind: 'buy', at: ['Lefkáda', 'fresh-fish', 270], cap: 182 } },
    { name: 'held olive oil', origin: { kind: 'held', units: 60, cost: 11520 } },
    { name: 'held glass, unrecorded cost', origin: { kind: 'held', units: 44, cost: null } },
  ] as const;
  const goodOf = (c: (typeof cases)[number]) =>
    c.origin.kind === 'buy' ? c.origin.at[1] : c.name.includes('glass') ? 'glass' : 'olive-oil';
  const fromOf = (c: (typeof cases)[number]) => (c.origin.kind === 'buy' ? c.origin.at[0] : 'Venice');
  const fixture = {
    note: 'Pinned by frontend/apps/ocean-lab/src/atlas/leads.test.ts and backend/tests/Unit/Market/MarketLeadsTest.php. Regenerate with UPDATE_PARITY=1 npx vitest run leads after an intended rule change.',
    limits: leadRules,
    cases: cases.map((c) => {
      const id = goodOf(c);
      const here = byName(fromOf(c));
      // Every candidate a few stock levels off its target, so the curves are not all at rest.
      const candidates = candidatesFor(
        here,
        towns,
        (t) => profile(t).goods.includes(id),
        (t) => {
          const l = profile(t).line(id);
          return { line: l, stock: Math.max(0, Math.min(2 * l.target, l.target + ((Number(t.id.slice(3)) % 7) - 3))) };
        },
      ).slice(0, 80);
      const origin: Origin =
        c.origin.kind === 'buy'
          ? { kind: 'buy', listing: at(c.origin.at[0], c.origin.at[1], c.origin.at[2]), cap: c.origin.cap }
          : { kind: 'held', units: c.origin.units, cost: c.origin.cost };
      return { name: c.name, commodity: id, origin, candidates, buyers: bestBuyers(origin, candidates) };
    }),
  };
  it('matches leads-parity.json', () => {
    if (process.env.UPDATE_PARITY) {
      const path = new URL('../../../../../shared/data/economy/leads-parity.json', import.meta.url);
      writeFileSync(path, JSON.stringify(fixture) + '\n');
    }
    expect(JSON.parse(JSON.stringify(fixture))).toEqual(parity);
  });
});
