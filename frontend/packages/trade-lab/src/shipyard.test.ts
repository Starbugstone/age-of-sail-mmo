import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { freshSave } from './rules';
import { fittedHull, fleet, newCaptain, STARTER, yardOrder } from './shipyard';
import { parseSave, SAVE_KEY, serializeSave } from './save';
import { data, FakeShip, MemoryStorage, moored, torre } from './testSupport';

describe('shipyard', () => {
  const rich = { ...freshSave(data, 0), purseMinor: 100000, dockedAt: 'velastra' };
  it('requires a berth, funds, and a hold that fits the cargo', () => {
    expect(yardOrder({ ...rich, dockedAt: null }, 'canvas', 0).ok).toBe(false);
    expect(yardOrder({ ...rich, purseMinor: 0 }, 'sweeps', 0).ok).toBe(false);
    expect(yardOrder(rich, 'lateen-coaster', 17001).ok).toBe(false);
    const order = yardOrder(rich, 'lateen-coaster', 17000);
    if (!order.ok) throw Error(order.reason);
    expect(order.save.purseMinor).toBe(65000);
    expect(yardOrder(order.save, STARTER, 17000)).toMatchObject({ ok: true, save: { purseMinor: 65000 } });
  });
  it('keeps decorative purchases out of sailing performance on every hull', () => {
    for (const hull of Object.values(fleet)) {
      expect(fittedHull(hull, { ...newCaptain(), owned: [STARTER, 'cannons'] })).toEqual(hull);
    }
  });
  it('fits upgrades once and leaves the shared hull unchanged', () => {
    const ship = new FakeShip();
    const storage = new MemoryStorage();
    const a = new LabTradeAuthority(data, ship, storage);
    a.dock();
    expect(a.outfit('sweeps').ok).toBe(true);
    expect(a.outfit('sweeps').ok).toBe(false);
    expect(a.outfit('canvas').ok).toBe(true);
    const save = new LabTradeAuthority(data, ship, storage).state();
    expect(save.purseMinor).toBe(16000);
    const base = fleet[STARTER];
    const fitted = fittedHull(base, save.captain);
    expect(fitted.rowingSpeedMs).toBeCloseTo(base.rowingSpeedMs * 1.2);
    expect(fitted.accelTimeSec).toBeCloseTo(base.accelTimeSec * 0.85);
    expect(fittedHull(base, newCaptain())).toEqual(base);
  });
  it('counts only the first matched sale and never issues a separate reward', () => {
    const ship = new FakeShip();
    const a = new LabTradeAuthority(data, ship, null);
    a.dock();
    a.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 100 });
    a.undock();
    ship.ship = moored(torre.harbour);
    a.dock();
    for (const quantity of [10, 90]) a.trade({ side: 'sell', commodityId: 'olive-oil', quantity });
    expect(a.state().captain).toMatchObject({ oilUnits: 0, profitMinor: 850 });
    expect(a.state().purseMinor).toBe(38500);
    expect(a.outfit('lateen-coaster').ok).toBe(false);
    expect(a.state().purseMinor).toBe(38500);
    expect(parseSave(data, serializeSave(a.state())).problem).toBeNull();
  });
  it('migrates older saves and rejects invalid fleet ownership and overloads', () => {
    const parse = (patch: object) => parseSave(data, JSON.stringify({ ...rich, ...patch }));
    expect(parse({ captain: undefined }).save?.captain).toEqual(newCaptain());
    for (const owned of [[STARTER, STARTER], ['sweeps'], [STARTER, 'constructor']]) {
      expect(parse({ captain: { ...rich.captain, owned } }).save).toBeNull();
    }
    expect(parse({ hold: { grain: 2401 } }).save).toBeNull();
  });
  it('checkpoints on the simulation clock, including when no cast is pending', () => {
    const storage = new MemoryStorage();
    const ship = Object.assign(new FakeShip(), { checkpoint: () => ({ version: 1 }) });
    const a = new LabTradeAuthority(data, ship, storage);
    for (let i = 0; i < 2500; i++) {
      ship.time = i / 100;
      a.observe();
    }
    expect(storage.writes).toBe(2);
    expect(parseSave(data, storage.getItem(SAVE_KEY)).save).toMatchObject({ clockSec: 20, voyage: { version: 1 } });
  });
});
