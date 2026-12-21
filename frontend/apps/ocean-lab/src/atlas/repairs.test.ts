import { describe, expect, it } from 'vitest';
import { afterAction, observeHull, repairLimit, repairOrder, verifyRepair } from './repairs';

const port = 'gn-3164603';
const condition = { hullId: 'hero-merchant', hull: 56, revision: 3, pricePerPointMinor: 125 };
const command = 'venice-shipyard-0001';

describe('shipwright', () => {
  it('quotes whole points using the price the captain saw, capped by both purse and damage', () => {
    expect(repairLimit(condition, 124)).toBe(0);
    expect(repairLimit(condition, 1249)).toBe(9);
    expect(repairLimit(condition, 5500)).toBe(44);
    expect(repairLimit({ ...condition, hull: 100 }, 100000)).toBe(0);
    expect(repairOrder(command, 8, condition, 9)).toEqual({
      commandId: command,
      epoch: 8,
      side: 'repair',
      commodity: 'hero-merchant',
      units: 9,
      hullBefore: 56,
      conditionRevision: 3,
      total: 1125,
    });
    for (const units of [0, -1, 0.1, 45, NaN]) expect(() => repairOrder(command, 8, condition, units)).toThrow();
  });

  it('rejects a mismatched receipt or stale board, but accepts a replay followed by a newer board', () => {
    const order = repairOrder(command, 8, condition, 9);
    const receipt = {
      kind: 'repair',
      commandId: command,
      settlementId: port,
      hullId: 'hero-merchant',
      units: 9,
      hullBefore: 56,
      hullAfter: 65,
      total: 1125,
      pricePerPointMinor: 125,
      conditionRevision: 4,
      purseMinor: 124,
    };
    const repaired = { ...condition, hull: 65, revision: 4 };
    expect(() => verifyRepair(port, order, receipt, repaired)).not.toThrow();
    expect(() => verifyRepair(port, order, receipt, { ...repaired, hull: 43, revision: 5 })).not.toThrow();
    for (const mismatch of [
      { settlementId: 'other' },
      { commandId: 'other' },
      { hullId: 'other' },
      { units: 8 },
      { kind: 'refit' },
      { hullBefore: 20 },
      { hullAfter: 66 },
      { total: 0 },
      { pricePerPointMinor: 100 },
      { conditionRevision: 2 },
    ]) {
      expect(() => verifyRepair(port, order, { ...receipt, ...mismatch }, repaired)).toThrow();
    }
    for (const board of [undefined, condition, { ...repaired, hull: 55 }, { ...repaired, hullId: 'other' }])
      expect(() => verifyRepair(port, order, receipt, board)).toThrow();
  });

  it('retains the latest condition through old polls and ignores a different hull', () => {
    const repaired = { ...condition, hull: 100, revision: 4 };
    const update = (incoming = repaired) => observeHull(condition.hullId, repaired, incoming);
    expect(observeHull(condition.hullId, undefined, condition)).toBe(condition);
    expect(observeHull(condition.hullId, condition, repaired)).toBe(repaired);
    expect(update(condition)).toBe(repaired);
    expect(update({ ...condition, revision: 4 })).toBe(repaired);
    expect(update({ ...condition, revision: 5, hullId: 'lateen-coaster' })).toBe(repaired);
    expect(update({ ...condition, revision: 5 })).toEqual({ ...condition, revision: 5 });
    const coaster = { ...condition, hullId: 'lateen-coaster', revision: 0 };
    expect(observeHull(coaster.hullId, repaired, coaster)).toBe(coaster);
    expect(observeHull(coaster.hullId, repaired, condition)).toBeUndefined();
  });

  it('shows the combat result, emergency patch and next starting hull separately from practice', () => {
    expect(afterAction(undefined, 0)).toBeUndefined();
    expect(afterAction(65, 53)).toEqual({ before: 65, after: 53, patched: false });
    expect(afterAction(35, 0)).toEqual({ before: 35, after: 35, patched: true });
    expect(afterAction(100, 34)).toEqual({ before: 100, after: 35, patched: true });
    expect(afterAction(100, 100)).toEqual({ before: 100, after: 100, patched: false });
  });
});
