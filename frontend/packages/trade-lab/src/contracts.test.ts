import { describe, expect, it } from 'vitest';
import region from '@shared/data/world/lab-region/manifest.json';
import { LabTradeAuthority } from './authority';
import { contractKinds, contractPay, contracts, type ContractKind } from './contracts';
import { patrol } from './patrol';
import { MAX_MINOR } from './data';
import { parseSave, SAVE_KEY, serializeSave } from './save';
import { freshSave } from './rules';
import { data, FakeShip, MemoryStorage, moored, reef, shoal, torre, velastra } from './testSupport';

const world = { bounds: region.bounds, elevationAt: () => -80 };

function sign(kind: ContractKind, seed?: number) {
  const ship = Object.assign(new FakeShip(), { boardingRoll: () => 1 });
  const storage = new MemoryStorage();
  const reload = () => {
    const authority = new LabTradeAuthority(data, ship, storage);
    expect(authority.loadProblem).toBeNull();
    return authority;
  };
  const lab = reload();
  if (seed !== undefined) lab.applyRegionalDay(world, { utcDay: 0, seed }, false);
  expect(lab.dock().ok).toBe(true);
  ship.atTavern = () => true;
  const order = { action: 'accept', kind, id: 1 } as const;
  expect(lab.contract(order).ok).toBe(true);
  expect(lab.contract(order).ok).toBe(false);
  return { ship, storage, lab, reload };
}

function start(kind: ContractKind) {
  const voyage = sign(kind);
  voyage.ship.atTavern = () => false;
  expect(voyage.lab.undock().ok).toBe(true);
  return voyage;
}

describe('ships’ contracts', () => {
  it.each(contractKinds)('requires a real berth and a live tavern visit to sign a %s', (kind) => {
    const ship = new FakeShip();
    const storage = new MemoryStorage();
    const lab = new LabTradeAuthority(data, ship, storage);
    const order = { action: 'accept', kind, id: 1, atTavern: true, dockedAt: velastra.id } as const;
    const denied = () => {
      const before = serializeSave(lab.state());
      const writes = storage.writes;
      expect(lab.snapshot().contracts).toMatchObject({
        canBrowse: false,
        canAccept: false,
        site: null,
        distanceM: null,
        featured: null,
      });
      const result = lab.contract(order);
      if (result.ok) throw Error('Accepted outside the tavern');
      expect(result.reason).toMatch(/tavern/);
      expect(serializeSave(lab.state())).toBe(before);
      expect(storage.writes).toBe(writes);
    };

    ship.ship = moored(shoal.centre);
    denied();
    ship.ship = moored(velastra.harbour);
    ship.atTavern = () => true;
    denied();
    expect(lab.dock().ok).toBe(true);
    ship.atTavern = undefined;
    denied();
    ship.atTavern = () => false;
    denied();
    ship.atTavern = () => true;
    ship.ship = moored(torre.harbour);
    denied();
    ship.ship = moored(velastra.harbour, data.dockMaxSpeedKn);
    denied();
    ship.ship = moored(velastra.harbour);
    expect(lab.contract(order).ok).toBe(true);
  });

  it.each([velastra, torre])('rechecks the tavern at $name after leaving and reloading', (port) => {
    const ship = new FakeShip();
    const storage = new MemoryStorage();
    const lab = new LabTradeAuthority(data, ship, storage);
    ship.ship = moored(port.harbour);
    expect(lab.dock().ok).toBe(true);
    ship.atTavern = () => true;
    expect(lab.snapshot().contracts.canBrowse).toBe(true);
    const order = { action: 'accept', kind: 'catch', id: 1 } as const;
    ship.atTavern = () => false;
    expect(lab.contract(order).ok).toBe(false);
    const resumed = new LabTradeAuthority(data, ship, storage);
    expect(resumed.snapshot().contracts.canBrowse).toBe(false);
    expect(resumed.contract(order).ok).toBe(false);
    ship.atTavern = () => true;
    expect(resumed.contract(order).ok).toBe(true);
    expect(resumed.undock().ok).toBe(true);
    expect(resumed.snapshot().contracts).toMatchObject({ canBrowse: false, site: null, active: { kind: 'catch' } });
    expect(resumed.contract({ action: 'abandon', id: 2 }).ok).toBe(true);
    expect(resumed.contract({ ...order, id: 3 }).ok).toBe(false);
  });

  it.each(contractKinds)('keeps the signed %s until release at the other tavern after a new UTC draw', (kind) => {
    // Each draw features the signed job on day zero and a different job on day one.
    const seed = { rescue: 9, catch: 2, warrant: 6 }[kind];
    const { lab, ship, storage, reload } = sign(kind, seed);
    const signed = lab.snapshot().contracts.active;
    expect(signed).toMatchObject({ kind, premium: true });
    ship.atTavern = () => false;
    expect(lab.undock().ok).toBe(true);
    ship.ship = moored(torre.harbour);
    expect(lab.dock().ok).toBe(true);

    const resumed = reload();
    resumed.applyRegionalDay(world, { utcDay: 1, seed }, false);
    ship.atTavern = () => true;
    const replacement = resumed.schedule!.featured;
    expect(replacement).not.toBe(kind);
    expect(resumed.snapshot().contracts).toMatchObject({ canBrowse: true, canAccept: false, active: signed });
    const before = structuredClone(resumed.state());
    const writes = storage.writes;
    for (const candidate of contractKinds) {
      const id = resumed.snapshot().contracts.nextId;
      const result = resumed.contract({ action: 'accept', kind: candidate, id });
      if (result.ok) throw Error(`Accepted ${candidate} while signed to ${kind}`);
      expect(result.reason).toMatch(/already have a contract/i);
      expect(resumed.state()).toEqual(before);
      expect(storage.writes).toBe(writes);
    }

    expect(resumed.contract({ action: 'abandon', id: 2 }).ok).toBe(true);
    expect(resumed.snapshot().contracts.canAccept).toBe(true);
    expect(resumed.contract({ action: 'accept', kind: replacement, id: 3 }).ok).toBe(true);
    expect(reload().snapshot().contracts.active).toMatchObject({ kind: replacement, premium: true });
  });

  it('rejects stale or unknown orders after release', () => {
    const { lab, reload } = sign('warrant');
    expect(lab.contract({ action: 'abandon', id: 2 }).ok).toBe(true);
    expect(lab.contract({ action: 'accept', kind: 'rescue', id: 2 }).ok).toBe(false);
    expect(lab.contract({ action: 'accept', kind: '__proto__' as ContractKind, id: 3 }).ok).toBe(false);
    expect(reload().snapshot().contracts.active).toBeNull();
    expect(lab.snapshot().wallet.minor).toBe(data.startingPurseMinor);
  });

  it('checks distance, speed and continued proximity, and only writes on transfer changes', () => {
    const { lab, ship, storage, reload } = start('rescue');
    const line = { action: 'line', id: 2 } as const;
    expect(lab.contract(line).ok).toBe(false);
    const { pos } = lab.snapshot().contracts.site!;
    ship.ship = moored(pos, 1.51);
    expect(lab.contract(line).ok).toBe(false);
    ship.ship = moored({ x: pos.x + 35, z: pos.z }, 1.5);
    expect(lab.contract(line).ok).toBe(true);
    expect(lab.cast().ok).toBe(false);
    expect(lab.contract({ action: 'abandon', id: 3 }).ok).toBe(false);
    const writes = storage.writes;
    for (let i = 1; i <= 200; i++) {
      ship.time = i / 30;
      expect(lab.observe(1 / 30)).toBeNull();
    }
    expect(storage.writes).toBe(writes);
    ship.ship = moored({ x: pos.x + 35.01, z: pos.z });
    ship.time = 8;
    expect(lab.observe()).toContain('Line slipped');
    expect(reload().snapshot().contracts.active).toEqual({ kind: 'rescue', lineAt: null, aboardAt: null });
    expect(lab.snapshot().contracts.ready).toBe(false);
    ship.ship = moored(pos);
    expect(lab.contract(line).ok).toBe(false);
    expect(lab.contract({ action: 'line', id: 3 }).ok).toBe(true);
    ship.ship = moored(pos, 2);
    expect(lab.observe()).toContain('Line slipped');
  });

  it.each([
    [180, true],
    [180.1, false],
  ] as const)('resumes mid-line, delivers once after %s seconds and rotates the next site', (elapsed, bonus) => {
    const { lab, ship, reload, storage } = start('rescue');
    const site = lab.snapshot().contracts.site!;
    ship.ship = moored(site.pos);
    lab.contract({ action: 'line', id: 2 });
    ship.time = 3.75;
    lab.persist();
    const aboard = reload();
    expect(aboard.snapshot().contracts.transferSec).toBe(3.75);
    ship.time = 8;
    expect(aboard.observe()).toContain('Survivors aboard');
    expect(aboard.contract({ action: 'abandon', id: 3 }).ok).toBe(false);
    expect(aboard.contract({ action: 'deliver', id: 3 }).ok).toBe(false);
    const resumed = reload();
    ship.time += elapsed;
    ship.ship = moored(torre.harbour);
    const writes = storage.writes;
    expect(resumed.dock().ok).toBe(true);
    expect(storage.writes).toBe(writes + 1);
    const ashore = reload();
    expect(ashore.snapshot().contracts.last).toMatchObject({ kind: 'rescue', port: torre.id, bonus });
    expect(ashore.dock().ok).toBe(true);
    expect(ashore.contract({ action: 'deliver', id: 3 }).ok).toBe(false);
    ship.atTavern = () => true;
    expect(ashore.contract({ action: 'accept', kind: 'rescue', id: 4 }).ok).toBe(true);
    expect(ashore.snapshot().contracts.site!.name).not.toBe(site.name);
    expect(ashore.state().purseMinor).toBe(data.startingPurseMinor + contractPay('rescue', bonus));
    expect(ashore.state().captain.reputation).toBe(contracts.rescue.reputation);
  });

  it.each([
    [reef, 60, false],
    [shoal, 120, true],
  ] as const)('accepts a genuine haul at $0.id and debits exactly five baskets once', (ground, seconds, bonus) => {
    const { lab, ship, reload } = start('catch');
    ship.ship = moored(ground.centre);
    expect(lab.cast().ok).toBe(true);
    expect(lab.contract({ action: 'abandon', id: 3 }).ok).toBe(false);
    ship.time = seconds;
    const receipt = lab.haul();
    if (!receipt.ok) throw Error(receipt.reason);
    const number = receipt.receipt.units;
    expect(lab.snapshot().contracts.bonus).toBe(bonus);
    ship.ship = moored(velastra.harbour);
    lab.dock();
    expect(lab.snapshot().contracts.ready).toBe(true);
    lab.undock();
    ship.ship = moored(torre.harbour);
    const returned = reload();
    returned.dock();
    expect(returned.state().hold['fresh-fish'] ?? 0).toBe(number - 5);
    expect(reload().state().purseMinor).toBe(data.startingPurseMinor + contractPay('catch', bonus));
    expect(reload().snapshot().contracts.completed.catch).toBe(1);
  });

  it('buying the goods never earns a fishing bonus or debits a haul', () => {
    const { lab, ship } = start('catch');
    ship.ship = moored(torre.harbour);
    lab.dock();
    expect(lab.trade({ side: 'buy', commodityId: 'fresh-fish', quantity: 12 }).ok).toBe(true);
    expect(lab.contract({ action: 'deliver', id: 2 }).ok).toBe(false);
    lab.undock();
    lab.dock();
    expect(lab.state().hold['fresh-fish']).toBe(12);
    expect(lab.snapshot().contracts.ready).toBe(false);
  });

  it.each(['bribe', 'menace', 'fire', 'board'] as const)(
    'credits the warrant from the actual %s result, including timed results',
    (order) => {
      const { lab, ship, reload, storage } = start('warrant');
      ship.ship = moored(patrol.centre);
      lab.observe();
      expect(lab.contract({ action: 'abandon', id: 3 }).ok).toBe(false);
      const e = lab.state().encounter!;
      storage.setItem(
        SAVE_KEY,
        serializeSave({
          ...lab.state(),
          encounter: { ...e, pos: { x: patrol.centre.x + 11, z: patrol.centre.z }, heading: 0, enemy: 8 },
        }),
      );
      const game = reload();
      const response = game.battle({ action: order, id: e.id, revision: e.revision });
      if (!response.ok) throw Error(response.reason);
      for (let i = 0; i < 520; i++) {
        ship.time += 1 / 30;
        game.observe(1 / 30);
      }
      const cleared = reload();
      expect(cleared.snapshot().contracts.ready).toBe(order !== 'bribe');
      ship.ship = moored(velastra.harbour);
      const before = cleared.state().purseMinor;
      cleared.dock();
      const saved = reload();
      expect(saved.state().purseMinor - before).toBe(order === 'bribe' ? 0 : contractPay('warrant', order === 'board'));
      expect(saved.snapshot().contracts.completed.warrant).toBe(order === 'bribe' ? 0 : 1);
    },
  );

  it.each([true, false])(
    'resumes the last frame of an overdue line with a fresh proximity check, in range %s',
    (inRange) => {
      const { lab, ship, reload } = start('rescue');
      ship.ship = moored(lab.snapshot().contracts.site!.pos);
      lab.contract({ action: 'line', id: 2 });
      ship.time = contracts.rescue.transferSec + 1 / 60;
      lab.persist();
      if (!inRange) ship.ship = moored(velastra.harbour);
      const game = reload();
      game.observe();
      expect(game.snapshot().contracts.active).toMatchObject({
        kind: 'rescue',
        aboardAt: inRange ? contracts.rescue.transferSec : null,
        lineAt: null,
      });
      expect(reload().snapshot().contracts.ready).toBe(inRange);
    },
  );

  it('upgrades a warrant to a live capture before delivery without paying twice', () => {
    const { lab, ship, reload, storage } = start('warrant');
    ship.ship = moored(patrol.centre);
    let active = lab;
    for (const action of ['menace', 'board'] as const) {
      active.observe();
      const e = active.state().encounter!;
      storage.setItem(
        SAVE_KEY,
        serializeSave({
          ...active.state(),
          encounter: { ...e, pos: { x: patrol.centre.x + 11, z: patrol.centre.z }, heading: 0, enemy: 8 },
        }),
      );
      active = reload();
      expect(active.battle({ action, id: e.id, revision: e.revision }).ok).toBe(true);
      for (let i = 0; i < 520; i++) {
        ship.time += 1 / 30;
        active.observe(1 / 30);
      }
      expect(active.snapshot().contracts.bonus).toBe(action === 'board');
      ship.time += 200;
    }
    ship.ship = moored(velastra.harbour);
    const before = active.state().purseMinor;
    active.dock();
    active.dock();
    expect(reload().state().purseMinor).toBe(before + contractPay('warrant', true));
  });

  it('preserves a completed assignment when the purse is full, even through reload', () => {
    const { lab, ship, reload, storage } = start('rescue');
    ship.ship = moored(lab.snapshot().contracts.site!.pos);
    lab.contract({ action: 'line', id: 2 });
    ship.time = 8;
    lab.observe();
    storage.setItem(SAVE_KEY, serializeSave({ ...lab.state(), purseMinor: MAX_MINOR }));
    let full = reload();
    ship.ship = moored(velastra.harbour);
    ship.time += 179;
    expect(full.dock().ok).toBe(true);
    expect(reload().snapshot().contracts.atDestination).toBe(true);
    ship.time += 2;
    full.persist();
    full = reload();
    expect(full.contract({ action: 'deliver', id: 3 }).ok).toBe(false);
    expect(full.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 50 }).ok).toBe(true);
    expect(full.contract({ action: 'deliver', id: 3 }).ok).toBe(true);
    expect(full.contract({ action: 'deliver', id: 3 }).ok).toBe(false);
    expect(reload().state().contracts?.active).toBeNull();
    expect(reload().snapshot().contracts.last?.bonus).toBe(true);
  });

  it('bounds saved timestamps, receipts and proof while retaining v1 saves', () => {
    const old = freshSave(data);
    expect(parseSave(data, serializeSave(old)).save).toEqual(old);
    const { lab } = start('rescue');
    for (const active of [
      { kind: 'rescue', lineAt: 1, aboardAt: null },
      { kind: 'rescue', lineAt: 0, aboardAt: 0 },
      { kind: 'catch', caught: 5.5, bigHaul: false },
      { kind: 'catch', caught: 0, bigHaul: true },
      { kind: 'warrant', proof: 'paid' },
      { kind: 'bogus' },
    ]) {
      expect(
        parseSave(data, JSON.stringify({ ...lab.state(), contracts: { ...lab.state().contracts, active } })).problem,
      ).toContain('contracts');
    }
    expect(
      parseSave(
        data,
        JSON.stringify({ ...lab.state(), contracts: { ...lab.state().contracts, last: { id: 5, bonus: true } } }),
      ).problem,
    ).toContain('contracts');
    lab.resetSave();
    expect(lab.snapshot().contracts.active).toBeNull();
    expect(lab.snapshot().contracts.last).toBeNull();
  });
});
