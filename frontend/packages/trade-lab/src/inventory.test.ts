import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { inventoryStacks, occupiedSlots, storeSpace, transferCargo } from './inventory';
import { freshSave } from './rules';
import { parseSave, SAVE_KEY, serializeSave } from './save';
import { BRIG_KG, data, FakeShip, MemoryStorage, moored, torre, velastra } from './testSupport';

describe('hold and personal entrepôt', () => {
  it('packs homogeneous stacks in catalogue order without dropping overflow', () => {
    const cargo = { wine: 65, grain: 130 };
    expect(inventoryStacks(data, cargo).map((s) => [s.item.id, s.count])).toEqual([
      ['grain', 64],
      ['grain', 64],
      ['grain', 2],
      ['wine', 32],
      ['wine', 32],
      ['wine', 1],
    ]);
    const full = { 'fresh-fish': 4800 };
    expect(inventoryStacks(data, full)).toHaveLength(75);
    expect(occupiedSlots(data, full)).toBe(75);
  });
  it('retains the delivery and exactly one copy across ports, reload and reset', () => {
    const ship = new FakeShip(),
      storage = new MemoryStorage();
    const a = new LabTradeAuthority(data, ship, storage);
    a.dock();
    const commodityId = 'olive-oil';
    a.trade({ side: 'buy', commodityId, quantity: 100 });
    const money = a.snapshot().wallet;
    expect(a.transfer({ direction: 'deposit', commodityId, quantity: 64 }).ok).toBe(true);
    expect(a.snapshot()).toMatchObject({
      hold: { usedKg: 2160 },
      entrepot: { 'olive-oil': 64 },
      storedOilUnits: 64,
      wallet: money,
      captain: { oilUnits: 36 },
    });
    a.undock();
    expect(a.transfer({ direction: 'withdraw', commodityId, quantity: 1 }).ok).toBe(false);
    ship.ship = moored(torre.harbour);
    const b = new LabTradeAuthority(data, ship, storage);
    b.dock();
    const original = b.state();
    ship.capacity = 5999;
    expect(b.transfer({ direction: 'withdraw', commodityId, quantity: 64 }).ok).toBe(false);
    expect(b.state()).toBe(original);
    ship.capacity = 6000;
    expect(b.transfer({ direction: 'withdraw', commodityId, quantity: 64 }).ok).toBe(true);
    expect(b.snapshot()).toMatchObject({ hold: { usedKg: 6000 }, wallet: money, captain: { oilUnits: 100 } });
    expect(b.state().entrepot).toEqual({});
    b.trade({ side: 'sell', commodityId, quantity: 100 });
    expect(b.state().captain.profitMinor).toBe(8500);
    b.resetSave();
    expect(new LabTradeAuthority(data, ship, storage).state().entrepot).toEqual({});
  });
  it('allows a smaller ship after unloading and retains the same store across a hull switch', () => {
    const ship = new FakeShip();
    const storage = new MemoryStorage();
    const save = { ...freshSave(data), purseMinor: 100000, hold: { timber: 150 }, dockedAt: velastra.id };
    storage.setItem(SAVE_KEY, serializeSave(save));
    const a = new LabTradeAuthority(data, ship, storage);
    expect(a.outfit('lateen-coaster').ok).toBe(false);
    expect(a.transfer({ direction: 'deposit', commodityId: 'timber', quantity: 32 }).ok).toBe(true);
    expect(a.outfit('lateen-coaster').ok).toBe(true);
    ship.capacity = 17000;
    const b = new LabTradeAuthority(data, ship, storage);
    expect(b.state()).toMatchObject({
      captain: { hull: 'lateen-coaster' },
      hold: { timber: 118 },
      entrepot: { timber: 32 },
    });
    expect(b.transfer({ direction: 'withdraw', commodityId: 'timber', quantity: 32 }).ok).toBe(false);
    expect(b.outfit('hero-merchant').ok).toBe(true);
    ship.capacity = BRIG_KG;
    expect(b.transfer({ direction: 'withdraw', commodityId: 'timber', quantity: 32 }).ok).toBe(true);
    expect(b.state()).toMatchObject({ hold: save.hold, entrepot: {} });
  });
  it('fills only the partial stack when all slots are occupied and refuses invalid requests atomically', () => {
    const full = {
      ...freshSave(data),
      dockedAt: velastra.id,
      hold: { grain: 5, wine: 5 },
      entrepot: { wine: 32 * data.entrepotSlots - 1 },
    };
    const deposit = (commodityId: string, quantity: number) =>
      transferCargo(data, full, { commodityId, quantity, direction: 'deposit' }, moored(velastra.harbour), BRIG_KG);
    expect(storeSpace(data, full.entrepot, data.commodity('wine')!)).toBe(1);
    expect(deposit('wine', 1)).toMatchObject({ ok: true, save: { hold: { wine: 4 }, entrepot: { wine: 576 } } });
    for (const n of [0, 2, 6, -1, 0.5, Infinity, NaN]) expect(deposit('wine', n).ok).toBe(false);
    expect(deposit('grain', 1).ok).toBe(false);
    expect(deposit('invalid', 1).ok).toBe(false);
    expect(full.hold.wine).toBe(5);
  });
  it('loads older records and bounds stored quantities before drawing stacks', () => {
    const old = { ...freshSave(data), entrepot: undefined, storedOilUnits: undefined };
    expect(parseSave(data, serializeSave(freshSave(data))).save).toEqual(parseSave(data, JSON.stringify(old)).save);
    for (const entrepot of [null, { gold: 1 }, { wine: -3 }, { grain: 0.2 }, { wine: 577 }])
      expect(parseSave(data, JSON.stringify({ ...old, entrepot })).save).toBeNull();
    expect(parseSave(data, JSON.stringify({ ...old, storedOilUnits: 1 })).save).toBeNull();
  });
});
