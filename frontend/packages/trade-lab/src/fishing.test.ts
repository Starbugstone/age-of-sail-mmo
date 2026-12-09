import { describe, expect, it } from 'vitest';
import {
  castNets,
  castProgress,
  catchVariationBp,
  freshSave,
  groundAt,
  haulNets,
  nettedUnits,
  watchCast,
  type FishingCast,
  type TradeLabSave,
} from './rules';
import { BRIG_KG, data, moored, reef, shoal, summerDay, velastra } from './testSupport';

const onShoal = (speedKn = 0, anchored = false) => moored(shoal.centre, speedKn, anchored);
const cast = (save: TradeLabSave, nowSec: number, bout = false, ship = onShoal()) =>
  castNets(data, save, { ship, calendar: summerDay, bout, nowSec });

function castOk(save = freshSave(data), nowSec = 0, bout = false) {
  const r = cast(save, nowSec, bout);
  if (!r.ok) throw new Error(r.reason);
  return r;
}

describe('casting nets', () => {
  it('needs a charted ground, under 1 kn or anchored, undocked and no nets out', () => {
    const save = freshSave(data);
    expect(cast(save, 0, false, moored({ x: 0, z: -1470 }))).toEqual({
      ok: false,
      reason: 'Sail onto a charted fishing ground to cast nets.',
    });
    expect(cast(save, 0, false, onShoal(1))).toEqual({
      ok: false,
      reason: 'Heave to below 1 kn or anchor to cast nets.',
    });
    expect(cast(save, 0, false, onShoal(3, true)).ok).toBe(true);
    expect(cast({ ...save, dockedAt: 'velastra' }, 0).ok).toBe(false);
    const first = castOk(save);
    expect(cast(first.save, 1)).toEqual({ ok: false, reason: 'The nets are already out.' });
  });

  it('follows the ground’s season and day-phase rules', () => {
    const night = castNets(data, freshSave(data), {
      ship: onShoal(),
      calendar: { season: 'summer', dayPhase: 'night' },
      bout: false,
      nowSec: 0,
    });
    expect(night).toEqual({ ok: false, reason: 'Nothing is running at Banco dei Tonni at this hour.' });
    const reefNight = castNets(data, freshSave(data), {
      ship: moored(reef.centre),
      calendar: { season: 'winter', dayPhase: 'night' },
      bout: false,
      nowSec: 0,
    });
    expect(reefNight.ok).toBe(true);
  });

  it('finds the ground under the ship and nothing at a harbour', () => {
    expect(groundAt(data, shoal.centre)?.id).toBe('banco-dei-tonni');
    expect(groundAt(data, { x: shoal.centre.x + shoal.radiusM, z: shoal.centre.z })?.id).toBe('banco-dei-tonni');
    expect(groundAt(data, { x: shoal.centre.x + shoal.radiusM + 0.01, z: shoal.centre.z })).toBeUndefined();
    expect(groundAt(data, velastra.harbour)).toBeUndefined();
  });
});

describe('hauling', () => {
  it('opens after 60 s, grows to 120 s, then stops growing', () => {
    const { save, cast: c } = castOk();
    expect(castProgress(data, c, 45)).toEqual({ elapsedSec: 45, readyInSec: 15, fullInSec: 75 });
    expect(haulNets(data, save, { ship: onShoal(), nowSec: 59.5, capacityKg: BRIG_KG })).toEqual({
      ok: false,
      reason: 'The nets need 1 s more before hauling.',
    });
    const v = catchVariationBp(data, shoal.id, c.id);
    // 600 an hour: 10 a minute at ×1.0, so floor(v / 1000) at 60 s and floor(v / 500) at 120 s.
    expect(nettedUnits(data, c, 60)).toBe(Math.floor(v / 1000));
    expect(nettedUnits(data, c, 120)).toBe(Math.floor(v / 500));
    expect(nettedUnits(data, c, 600)).toBe(nettedUnits(data, c, 120));
    expect(nettedUnits(data, c, 90.9)).toBe(nettedUnits(data, c, 90));
    const hauled = haulNets(data, save, { ship: onShoal(), nowSec: 90, capacityKg: BRIG_KG });
    if (!hauled.ok) throw new Error(hauled.reason);
    expect(hauled.save.hold).toEqual({ 'fresh-fish': nettedUnits(data, c, 90) });
    expect(hauled.save.cast).toBeNull();
    expect(hauled.receipt).toMatchObject({
      castId: 1,
      groundId: shoal.id,
      elapsedSec: 90,
      bout: false,
      variationBp: v,
    });
  });

  it('pays ×1.5 when the cast went in during a feeding bout', () => {
    const plain: FishingCast = { ...castOk().cast, id: 5 };
    const bout = { ...plain, bout: true };
    for (const sec of [60, 77, 120]) {
      // Exact integer products below 2^53, divided once.
      const scaled = 600 * sec * catchVariationBp(data, shoal.id, 5);
      expect(nettedUnits(data, plain, sec)).toBe(Math.floor((scaled * 10000) / 360_000_000_000));
      expect(nettedUnits(data, bout, sec)).toBe(Math.floor((scaled * 15000) / 360_000_000_000));
    }
  });

  it('varies deterministically per (ground, character, cast) within ±20 %', () => {
    const seen = new Set<number>();
    for (let id = 1; id <= 200; id++) {
      const v = catchVariationBp(data, shoal.id, id);
      expect(v).toBe(catchVariationBp(data, shoal.id, id));
      expect(v).toBeGreaterThanOrEqual(8000);
      expect(v).toBeLessThanOrEqual(12000);
      seen.add(v);
    }
    expect(seen.size).toBeGreaterThan(150);
    expect(catchVariationBp(data, reef.id, 1)).not.toBe(catchVariationBp(data, shoal.id, 1));
  });

  it('caps the catch by hold space', () => {
    const { save } = castOk({ ...freshSave(data), hold: { grain: 2399 } });
    // 50 kg left: two 25 kg baskets.
    const r = haulNets(data, save, { ship: onShoal(), nowSec: 120, capacityKg: BRIG_KG });
    if (!r.ok) throw new Error(r.reason);
    expect(r.save.hold).toEqual({ grain: 2399, 'fresh-fish': 2 });
    expect(r.receipt.units).toBe(2);
    expect(r.receipt.netted).toBeGreaterThan(2);
    expect(r.receipt.text).toMatch(/more did not fit in the hold\.$/);
  });

  it('settles a cast once: a second haul finds no nets and the hold is unchanged', () => {
    const { save } = castOk();
    const first = haulNets(data, save, { ship: onShoal(), nowSec: 100, capacityKg: BRIG_KG });
    if (!first.ok) throw new Error(first.reason);
    const again = haulNets(data, first.save, { ship: onShoal(), nowSec: 101, capacityKg: BRIG_KG });
    expect(again).toEqual({ ok: false, reason: 'No nets are out.' });
    // The next cast gets a new action id, so its variation is a fresh draw, not a replay.
    const next = castOk({ ...first.save, cooldowns: {} }, 500);
    expect(next.cast.id).toBe(2);
  });

  it('starts a cooldown per ground after a haul', () => {
    const { save } = castOk();
    const hauled = haulNets(data, save, { ship: onShoal(), nowSec: 120, capacityKg: BRIG_KG });
    if (!hauled.ok) throw new Error(hauled.reason);
    expect(hauled.save.cooldowns).toEqual({ [shoal.id]: 420 });
    expect(cast(hauled.save, 419)).toEqual({
      ok: false,
      reason: 'The fish at Banco dei Tonni have scattered. Cast again in 1 s.',
    });
    expect(cast(hauled.save, 420).ok).toBe(true);
    // The reef has its own cooldown.
    const reefCast = castNets(data, hauled.save, {
      ship: moored(reef.centre),
      calendar: summerDay,
      bout: false,
      nowSec: 130,
    });
    expect(reefCast.ok).toBe(true);
  });

  it('fouls the nets with no catch when the ship leaves the ground or makes way', () => {
    const { save } = castOk();
    expect(watchCast(data, save, onShoal(0.9)).fouled).toBeNull();
    expect(watchCast(data, save, onShoal(4, true)).fouled).toBeNull();
    const fast = watchCast(data, save, onShoal(1.2));
    expect(fast.fouled).toBe('Nets fouled and lost their catch: the ship made way above 1 kn.');
    expect(fast.save.cast).toBeNull();
    expect(fast.save.hold).toEqual({});
    const away = watchCast(data, save, moored({ x: shoal.centre.x, z: shoal.centre.z + shoal.radiusM + 1 }));
    expect(away.fouled).toBe('Nets fouled and lost their catch: the ship left Banco dei Tonni.');
    expect(haulNets(data, save, { ship: moored(velastra.harbour), nowSec: 100, capacityKg: BRIG_KG }).ok).toBe(false);
  });
});
