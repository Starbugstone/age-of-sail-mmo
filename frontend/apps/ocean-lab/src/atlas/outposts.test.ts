import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import data from '@shared/data/economy/outposts.json';
import type { Town } from './chart';
import { towns } from './directory';
import { distance } from './geography';
import { goodsById, nthUnit, profile, quote } from './markets';
import {
  eaten,
  leanStock,
  outpostById,
  outpostLines,
  outpostNear,
  outpostRange,
  outposts,
  storeState,
  type Outpost,
} from './outposts';
import { pointsOfInterest } from './pointsOfInterest';

const fort = outpostById('sant-andrea')!;
const capacity = (o: Outpost) => Object.values(outpostLines(o)).reduce((n, l) => n + 2 * l.target, 0);

describe('which places take provisions', () => {
  it('takes every inhabited place outside a town and no temple, ruin or mill', () => {
    for (const place of pointsOfInterest) {
      const inhabited = ['fort', 'watchtower', 'lighthouse', 'monastery', 'tonnara', 'salt-pans'].includes(place.kind);
      expect(!!outpostById(place.id), place.id).toBe(inhabited && !place.town);
    }
    expect(new Set(outposts.map((o) => o.kind)).size).toBe(6);
  });

  it('knows every place named in the rules', () => {
    for (const id of [
      ...Object.keys(data.crewAt),
      ...Object.keys(data.peopleAt),
      ...Object.keys(data.closed),
      ...data.withoutWine.at,
    ])
      expect(outpostById(id), id).toBeDefined();
  });

  it('wants two to four eatable goods, more in a larger place', () => {
    for (const o of outposts) {
      const goods = Object.keys(outpostLines(o));
      expect(goods.length, o.id).toBeGreaterThanOrEqual(2);
      expect(goods.length, o.id).toBeLessThanOrEqual(4);
      for (const good of goods) expect(goodsById.has(good), o.id + ' ' + good).toBe(true);
    }
    expect(capacity(fort)).toBeGreaterThan(capacity(outpostById('planier')!));
    expect(Object.keys(outpostLines(outpostById('penon-algiers')!))).not.toContain('wine');
  });

  it('reaches the ship from the landing water or the place itself', () => {
    expect(outpostNear(fort.approach)?.outpost).toBe(fort);
    expect(outpostNear(fort.pos)?.outpost).toBe(fort);
    const off = { x: fort.approach.x + 474, z: fort.approach.z };
    expect(outpostRange(fort, off)).toBeLessThan(475);
    expect(outpostNear({ x: fort.approach.x + 2000, z: fort.approach.z })).toBeNull();
    // A ruined tower is on the map, but no garrison waits there.
    expect(outpostNear(outpostById('torre-serpe')!.approach)?.outpost.id).not.toBe('torre-serpe');
  });
});

describe('the stores', () => {
  const [good, line] = Object.entries(outpostLines(fort))[0]!;
  const lean = leanStock(fort, good, line);

  it('empty in the stated days and never below what the place keeps by itself', () => {
    const full = 2 * line.target;
    const perDay = 48;
    expect(eaten(line, full, lean, 1000, 1000)).toBe(full);
    expect(eaten(line, full, lean, 1000, 1000 + perDay)).toBeLessThan(full);
    expect(eaten(line, full, lean, 1000, 1000 + data.storeDays * perDay)).toBe(lean);
    expect(eaten(line, lean, lean, 1000, 9999)).toBe(lean);
  });

  it('eat the same however often the captain looks', () => {
    for (let mid = 1000; mid <= 1060; mid += 7)
      expect(eaten(line, eaten(line, 60, lean, 1000, mid), lean, mid, 1060)).toBe(eaten(line, 60, lean, 1000, 1060));
  });

  it('pay less as they fill, and nothing when full', () => {
    const at = (stock: number) => quote(line, stock, 'sell', 1);
    expect(at(lean)!).toBeGreaterThan(at(line.target)!);
    expect(at(line.target)!).toBeGreaterThan(at(2 * line.target - 1)!);
    expect(at(2 * line.target)).toBeNull();
    expect([storeState(0, 10), storeState(5, 10), storeState(9, 10)]).toEqual(['short', 'room', 'stocked']);
  });
});

/** The best mixed cargo a captain can buy at `from` with `purse` soldi and sell at an unsupplied place. */
function provisionTrip(o: Outpost, from: Town, purse: number) {
  const market = profile(from);
  const steps: { profit: number; cost: number }[] = [];
  for (const [good, line] of Object.entries(outpostLines(o))) {
    if (!market.goods.includes(good)) continue;
    const here = market.line(good);
    for (let n = 1; ; n++) {
      const cost = nthUnit(here, here.target, 'buy', n);
      const pays = nthUnit(line, leanStock(o, good, line), 'sell', n);
      if (cost === null || pays === null || pays <= cost) break;
      steps.push({ profit: pays - cost, cost });
    }
  }
  let left = purse,
    profit = 0;
  for (const step of steps.sort((a, b) => b.profit / b.cost - a.profit / a.cost)) {
    if (step.cost > left) continue;
    left -= step.cost;
    profit += step.profit;
  }
  return { profit, cost: purse - left };
}
/** The best single cargo from `from` to another port within 500 km, for the same purse. */
function bestRoute(from: Town, purse: number) {
  const market = profile(from);
  let best = 0;
  for (const to of towns) {
    if (to === from || distance(from.approach, to.approach) > 500_000) continue;
    const buyer = profile(to);
    for (const good of market.goods) {
      if (!buyer.goods.includes(good)) continue;
      const here = market.line(good),
        there = buyer.line(good),
        room = Math.floor(120_000 / goodsById.get(good)!.unitMassKg);
      let spent = 0,
        profit = 0;
      for (let n = 1; n <= room; n++) {
        const cost = nthUnit(here, here.target, 'buy', n);
        const pays = nthUnit(there, there.target, 'sell', n);
        if (cost === null || pays === null || pays <= cost || spent + cost > purse) break;
        spent += cost;
        profit += pays - cost;
      }
      best = Math.max(best, profit);
    }
  }
  return best;
}

describe('the balance (docs/economy.md#outpost-provisions)', () => {
  const purse = 30_000;
  const trips = outposts
    .filter((o) => !o.closed)
    .map((o) => {
      const near = [...towns]
        .sort((a, b) => distance(a.approach, o.approach) - distance(b.approach, o.approach))
        .slice(0, 5);
      const [best] = near
        .map((town) => ({ town, ...provisionTrip(o, town, purse) }))
        .sort((a, b) => b.profit - a.profit);
      return { o, near, ...best! };
    });

  it('makes every place worth a call for a new captain, and none a fortune', () => {
    for (const { o, profit, cost } of trips) {
      expect(profit, o.id).toBeGreaterThanOrEqual(300);
      expect(profit, o.id).toBeLessThanOrEqual(4000);
      expect(profit / cost, o.id).toBeLessThan(0.5);
    }
    const forts = trips.filter((t) => t.o.kind === 'fort').map((t) => t.profit);
    expect(Math.max(...forts)).toBeGreaterThan(2500);
  });

  it('never beats half the best cargo between ports near by', () => {
    for (const { o, near, profit } of trips) {
      const route = Math.max(...near.map((town) => bestRoute(town, purse)));
      expect(profit / route, o.id).toBeLessThan(0.5);
    }
  });

  it('pays nothing for a second load on the same day', () => {
    // The first load leaves each store where one more unit no longer covers its cost at the port.
    const from = towns.find((t) => t.name === 'Venice')!;
    const market = profile(from);
    for (const [good, line] of Object.entries(outpostLines(fort))) {
      if (!market.goods.includes(good)) continue;
      const here = market.line(good),
        cost = nthUnit(here, here.target, 'buy', 1)!;
      expect(quote(line, 2 * line.target - 1, 'sell', 1)!, good).toBeLessThan(cost);
    }
  });
});

describe('PHP parity', () => {
  const file = resolve(import.meta.dirname, '../../../../../shared/data/economy/outpost-parity.json');
  // UPDATE_PARITY=1 npx vitest run outposts rewrites the fixture that OutpostParityTest.php reads.
  const fixture = {
    note: 'Pinned by frontend/apps/ocean-lab/src/atlas/outposts.test.ts and backend/tests/Unit/Market/OutpostParityTest.php. Regenerate with UPDATE_PARITY=1 npx vitest run outposts after an intended rule or tuning change.',
    outposts: Object.fromEntries(
      outposts.map((o) => [
        o.id,
        {
          crew: o.crew,
          people: o.people,
          closed: o.closed ?? null,
          stores: Object.entries(outpostLines(o)).map(([good, line]) => {
            const lean = leanStock(o, good, line);
            const full = 2 * line.target;
            return {
              good,
              line,
              lean,
              // From full, at 13, 48 and 200 ticks past an arbitrary UTC tick.
              eaten: [13, 48, 200].map((ticks) => eaten(line, full, lean, 988_001, 988_001 + ticks)),
              quotes: [1, Math.ceil((full - lean) / 2), full - lean, full - lean + 1].map((units) =>
                quote(line, lean, 'sell', units),
              ),
            };
          }),
          reach: [0, 400, 474, 476].map(
            (east) => outpostRange(o, { x: o.approach.x + east, z: o.approach.z }) < data.rangeM,
          ),
        },
      ]),
    ),
  };
  it('matches the committed fixture', () => {
    if (process.env.UPDATE_PARITY) writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n');
    expect(fixture).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  });
});
