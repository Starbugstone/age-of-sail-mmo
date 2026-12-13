import { describe, expect, it } from 'vitest';
import type { WorldQuery } from '@aos/contracts';
import areas from '@shared/data/economy/fishing-areas.json';
import parity from '@shared/data/economy/fishing-parity.json';
import region from '@shared/data/world/lab-region/manifest.json';
import { dailyFishingGrounds, withFishingGrounds } from './dailyFishing';
import { patrol } from './patrol';
import { castNets, freshSave, groundAt } from './rules';
import { data, moored, summerDay, FakeShip, MemoryStorage } from './testSupport';
import { LabTradeAuthority } from './authority';

// The real tile tests in tools/economy/placement.test.mjs cover every possible offset.
const world: WorldQuery = {
  bounds: region.bounds,
  elevationAt: (x, z) => (x > 500 && x < 2000 && z > -600 ? -30 : -80),
};

describe('daily fishing grounds', () => {
  it('updates both marks while preserving a cast across midnight, reconnect and duplicate haul', () => {
    const ship = new FakeShip();
    const storage = new MemoryStorage();
    const lab = new LabTradeAuthority(data, ship, storage);
    const today = { seed: 0, utcDay: 0 };
    const tomorrow = { seed: 132, utcDay: 1 };
    expect(lab.applyRegionalDay(world, today)).toBe(true);
    const shoal = lab.data.grounds[0]!;
    ship.ship = moored(shoal.centre);
    expect(lab.cast().ok).toBe(true);
    ship.time = 35;
    expect(lab.applyRegionalDay(world, tomorrow)).toBe(true);
    expect(lab.applyRegionalDay(world, tomorrow)).toBe(false);
    expect(lab.applyRegionalDay(world, today)).toBe(false);
    expect(lab.data.ground(shoal.id)?.centre).not.toEqual(shoal.centre);
    expect(lab.snapshot().fishing.ground).toBeNull();
    lab.observe();
    lab.persist();
    const after = new LabTradeAuthority(data, ship, storage);
    after.applyRegionalDay(world, tomorrow);
    expect(after.state().cast?.centre).toEqual(shoal.centre);
    ship.time += 60;
    expect(after.haul().ok).toBe(true);
    expect(after.haul().ok).toBe(false);
    expect(after.cast().ok).toBe(false);
  });
  it.each(parity.vectors)('replays UTC day $utcDay and seed $seed for every captain', (day) => {
    const grounds = dailyFishingGrounds(world, day);
    expect(grounds.map((g) => g.centre)).toEqual(day.centres);
    expect(dailyFishingGrounds(world, day)).toEqual(grounds);
    const today = withFishingGrounds(data, grounds);
    for (const g of grounds) {
      expect(g).toEqual({ ...data.ground(g.id), centre: g.centre });
      expect(data.ground(g.id)?.centre).not.toEqual(g.centre);
      expect(today.ground(g.id)).toBe(g);
      expect(groundAt(today, g.centre)).toBe(g);
      const cast = castNets(today, freshSave(today), {
        ship: moored(g.centre),
        calendar: summerDay,
        bout: false,
        nowSec: 0,
      });
      expect(cast).toMatchObject({ ok: true, cast: { groundId: g.id } });
    }
  });

  it('moves both grounds on successive days, even with independent server draws', () => {
    let previous = dailyFishingGrounds(world, { seed: 1, utcDay: 0 });
    for (let utcDay = 1; utcDay <= 30; utcDay++) {
      const current = dailyFishingGrounds(world, { seed: utcDay, utcDay });
      current.forEach(({ centre, radiusM }, i) => {
        const last = previous[i]!.centre;
        expect(Math.hypot(last.x - centre.x, last.z - centre.z)).toBeGreaterThan(2 * radiusM);
      });
      previous = current;
    }
  });

  it('keeps every possible offset clear of the patrol and all other fishing circles', () => {
    const discs = areas.areas.flatMap(({ groundId, offsetM, banks }) =>
      banks.flat().map((p) => ({ ...p, groundId, reach: data.ground(groundId)!.radiusM + Math.SQRT2 * offsetM })),
    );
    for (const a of discs) {
      expect(Math.hypot(a.x - patrol.centre.x, a.z - patrol.centre.z)).toBeGreaterThan(a.reach + patrol.radiusM);
      for (const b of discs)
        if (a.groundId !== b.groundId) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.reach + b.reach);
    }
  });

  it('rejects invalid draws and incompatible terrain without rerolling', () => {
    const day = { seed: 0, utcDay: 0 };
    for (const n of [-1, 0.1, NaN, Infinity, 2 ** 32]) {
      expect(() => dailyFishingGrounds(world, { ...day, seed: n })).toThrow(RangeError);
      expect(() => dailyFishingGrounds(world, { ...day, utcDay: n })).toThrow(RangeError);
    }
    const blocked = (override: Partial<WorldQuery>) => () => dailyFishingGrounds({ ...world, ...override }, day);
    expect(blocked({ elevationAt: () => -80 })).toThrow('secca-dei-franti');
    expect(blocked({ bounds: { ...world.bounds, minX: -2500 } })).toThrow('banco-dei-tonni');
    expect(blocked({ distanceToLanding: () => 100 })).toThrow('banco-dei-tonni');
    expect(blocked({ obstructionAt: (x, z) => (x === -2500 && z === -2500 ? 1 : -Infinity) })).toThrow(
      'banco-dei-tonni',
    );
  });
});
