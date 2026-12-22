import { describe, expect, it } from 'vitest';
import fixture from '@shared/data/economy/lab-settlement-control.json';
import { LabTradeAuthority } from './authority';
import { freshSave } from './rules';
import { SAVE_KEY } from './save';
import { loadLabSettlementControl, readSettlementControl } from './settlementControl';
import { data, FakeShip, MemoryStorage, moored, torre, velastra } from './testSupport';

describe('regional settlement control', () => {
  const initial = loadLabSettlementControl(data);
  const transfer = {
    ...fixture,
    revision: fixture.revision + 2,
    owners: [
      { settlementId: torre.id, factionId: 'pirates' },
      { settlementId: velastra.id, factionId: 'pirates' },
    ],
  };

  it('looks up settlement IDs independently of list order, names and island IDs', () => {
    const reordered = readSettlementControl(data, { ...fixture, owners: [...fixture.owners].reverse() });
    expect(reordered.owner(velastra.id)).toBe('Merchants');
    expect(reordered.owner(torre.id)).toBe('Pirates');
    expect(reordered.owner(torre.name)).toBeUndefined();
    expect(reordered.owner(torre.placeId)).toBeUndefined();
  });

  it('accepts a newer complete assignment, preserving the previous snapshot and port identities', () => {
    const update = structuredClone(transfer);
    const next = readSettlementControl(data, update, initial);
    update.owners[1]!.factionId = 'merchants';
    expect(next.revision).toBe(transfer.revision);
    expect(next.owner(velastra.id)).toBe('Pirates');
    expect(next.owner(torre.id)).toBe('Pirates');
    expect(initial.owner(velastra.id)).toBe('Merchants');
    expect(data.settlement(velastra.id)).toBe(velastra);
  });

  it('ignores late replies and conflicting assignments at the same revision', () => {
    const next = readSettlementControl(data, transfer, initial);
    expect(readSettlementControl(data, fixture, next)).toBe(next);
    expect(readSettlementControl(data, { ...fixture, revision: next.revision }, next)).toBe(next);
  });

  it('restores a docked captain under the latest owner without changing their save', () => {
    const storage = new MemoryStorage();
    const ship = new FakeShip();
    const before = new LabTradeAuthority(data, ship, storage);
    expect(before.dock(velastra.id).ok).toBe(true);
    expect(before.snapshot().docked?.owner).toBe('Merchants');
    const next = readSettlementControl(data, transfer, before.control);
    const after = new LabTradeAuthority(data, ship, storage, next);
    expect(after.snapshot().docked).toEqual({ settlementId: velastra.id, name: velastra.name, owner: 'Pirates' });
    expect(after.state()).toEqual(before.state());
  });

  it('rejects malformed, incomplete or foreign assignments as a whole', () => {
    const [first, second] = transfer.owners;
    for (const patch of [
      { version: 2 },
      { regionId: 'other-region' },
      { revision: 0 },
      { revision: 1.5 },
      { revision: Number.MAX_SAFE_INTEGER + 1 },
      { owners: [first] },
      { owners: [first, first] },
      { owners: [first, null] },
      { owners: [first, { ...second, settlementId: velastra.placeId }] },
      { owners: [first, { ...second, factionId: 'privateers' }] },
      { owners: [first, { ...second, factionId: 'Pirates' }] },
    ]) {
      expect(() => readSettlementControl(data, { ...transfer, ...patch }, initial)).toThrow(RangeError);
    }
    expect(initial.owner(velastra.id)).toBe('Merchants');
  });

  it.each([
    { reputation: 0, faction: 'Neutral' },
    { reputation: 15, faction: 'Merchants' },
    { reputation: -25, faction: 'Pirates' },
  ])('allows $faction to dock and trade at both ports regardless of control', ({ reputation, faction }) => {
    const storage = new MemoryStorage();
    const save = freshSave(data);
    storage.setItem(
      SAVE_KEY,
      JSON.stringify({ ...save, captain: { ...save.captain, reputation }, settlementControl: transfer }),
    );
    const ship = new FakeShip();
    const authority = new LabTradeAuthority(data, ship, storage);
    expect(authority.snapshot().piracy.faction).toBe(faction);
    expect(authority.state()).not.toHaveProperty('settlementControl');
    for (const port of data.settlements) {
      ship.ship = moored(port.harbour);
      expect(authority.snapshot().dock?.owner).toBe(initial.owner(port.id));
      expect(authority.dock(port.id).ok).toBe(true);
      expect(authority.snapshot().docked?.owner).toBe(initial.owner(port.id));
      expect(authority.trade({ side: 'buy', commodityId: 'grain', quantity: 1 }).ok).toBe(true);
      expect(authority.undock().ok).toBe(true);
    }
  });
});
