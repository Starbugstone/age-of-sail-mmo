import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { MAX_MINOR } from './data';
import { patrol } from './patrol';
import { merchantFleet, piracy, type MerchantAction, type MerchantReading } from './piracy';
import { freshSave } from './rules';
import { SAVE_KEY, parseSave } from './save';
import { data, FakeShip, MemoryStorage, moored, shoal, velastra } from './testSupport';

const first = merchantFleet[0].id;
const second = merchantFleet[1].id;
const start = freshSave(data);

function fixture() {
  const pos = { x: 0, z: 0 };
  const merchants: MerchantReading[] = merchantFleet.map(({ id }) => ({ id, pos }));
  const ship = Object.assign(new FakeShip(), { merchants: () => merchants });
  ship.ship = moored({ x: piracy.rangeM, z: 0 });
  const storage = new MemoryStorage();
  const load = () => new LabTradeAuthority(data, ship, storage);
  return { a: load(), ship, pos, storage, load };
}

describe('merchant raids and captain reputation', () => {
  it('resolves one explicit order in a single save, with per-merchant cooldowns surviving reload', () => {
    const { a, ship, storage, load } = fixture();
    const before = a.snapshot();
    expect(before.piracy).toMatchObject({ faction: 'Neutral', standing: 'Neutral', reputation: 0 });
    expect(before.piracy.targets[0]).toMatchObject({ id: first, rangeM: piracy.rangeM, reason: '' });
    expect(a.raid(first, before.patrol.nextId).ok).toBe(true);
    expect(storage.writes).toBe(1);
    const b = load();
    expect(b.loadProblem).toBeNull();
    expect(b.snapshot()).toMatchObject({
      piracy: { faction: 'Pirates', standing: 'Pirate', reputation: -25 },
      patrol: { hull: 72 },
      hold: { usedKg: 320, items: [{ commodityId: 'wine', units: 4 }] },
      wallet: before.wallet,
    });
    expect(b.raid(second, before.patrol.nextId).ok).toBe(false);
    expect(b.raid(first, b.state().nextActionId).ok).toBe(false);
    expect(storage.writes).toBe(1);
    expect(b.raid(second, b.state().nextActionId).ok).toBe(true);
    ship.time += piracy.cooldownSec - 0.1;
    expect(b.raid(first, b.state().nextActionId).ok).toBe(false);
    ship.time += 0.1;
    expect(b.raid(first, b.state().nextActionId).ok).toBe(true);
    expect(b.state().hold.wine).toBe(12);
    expect(b.state().captain.reputation).toBe(-75);
  });

  it('checks the live simulated ship and merchant again, never the displayed coordinates', () => {
    const { a, pos, ship, storage } = fixture();
    const shown = a.snapshot().piracy.targets[0]!;
    expect(shown.reason).toBe('');
    pos.x -= 0.01;
    expect(a.raid(shown.id, 1).ok).toBe(false);
    pos.x = 0;
    for (const id of ['player', 'red-kestrel', 'constructor', '']) expect(a.raid(id, 1).ok).toBe(false);
    ship.ship = moored(pos, 0, true);
    expect(a.raid(first, 1).ok).toBe(false);
    ship.ship = moored(pos);
    ship.capacity = 319;
    expect(a.raid(first, 1).ok).toBe(false);
    expect(a.state()).toEqual(start);
    expect(storage.writes).toBe(0);
    ship.ship = moored(patrol.centre);
    a.observe();
    ship.ship = moored(pos);
    ship.capacity = 320;
    expect(a.raid(first, a.state().nextActionId)).toMatchObject({ ok: false, reason: 'Finish the pursuit first.' });
  });

  it('leaves other hulls alone, bounds the loss and refuses lethal raids', () => {
    const { storage, load } = fixture();
    const hull = 'lateen-coaster';
    const captain = {
      ...start.captain,
      owned: [start.captain.hull, hull],
      hull,
      damage: { 'hero-merchant': 7, [hull]: 64 },
      reputation: -95,
    };
    storage.setItem(SAVE_KEY, JSON.stringify({ ...start, captain }));
    const a = load();
    expect(a.raid(first, 1).ok).toBe(true);
    expect(a.state().captain).toMatchObject({ reputation: -100, damage: { 'hero-merchant': 7, [hull]: 72 } });
    expect(a.raid(second, 2)).toMatchObject({ ok: false, reason: 'Repair your hull first.' });
  });

  it('restores reputation through a patrol victory exactly once across reload and settlement', () => {
    const { ship, storage, load } = fixture();
    ship.ship = moored(patrol.centre);
    for (const reputation of [-25, 95]) {
      storage.setItem(SAVE_KEY, JSON.stringify({ ...start, captain: { ...start.captain, reputation } }));
      const a = load();
      a.observe();
      const battle = a.state().encounter!;
      storage.setItem(SAVE_KEY, JSON.stringify({ ...a.state(), encounter: { ...battle, enemy: 1 } }));
      const b = load();
      const order = { action: 'deck', id: battle.id, revision: battle.revision } as const;
      expect(b.battle(order).ok).toBe(true);
      const c = load();
      expect(c.battle(order).ok).toBe(false);
      for (let i = 0; i < 180; i++) c.observe(0.05);
      expect(c.state().encounter).toBeNull();
      expect(load().snapshot().piracy).toMatchObject(
        reputation < 0
          ? { reputation: -10, faction: 'Neutral', standing: 'Neutral' }
          : { reputation: 100, standing: 'Trusted' },
      );
    }
  });

  it('defaults legacy saves to neutral and rejects invalid reputation and raid timers', () => {
    const parse = (patch: object) => parseSave(data, JSON.stringify({ ...start, ...patch }));
    const legacy = { menacedUntil: undefined, bribedUntil: undefined };
    expect(
      parse({ ...legacy, captain: { ...start.captain, reputation: undefined }, raidedUntil: undefined }).save,
    ).toEqual(start);
    expect(parse({ ...legacy, raidedUntil: { [first]: 90 } }).save).toEqual({ ...start, raidedUntil: { [first]: 90 } });
    for (const reputation of [-101, 101, 0.5, '25', null])
      expect(parse({ captain: { ...start.captain, reputation } }).save).toBeNull();
    for (const key of ['raidedUntil', 'menacedUntil', 'bribedUntil']) {
      for (const timers of [{ unknown: 1 }, { [first]: 181 }, { [first]: '60' }, null, []])
        expect(parse({ [key]: timers }).save).toBeNull();
    }
  });
});

describe('merchant actions at sea', () => {
  it('quotes each merchant and settles one cask per order, once, at a loss on immediate resale', () => {
    const { a, load, storage, ship } = fixture();
    ship.capacity = 80;
    const { targets } = a.snapshot().piracy;
    expect(targets.map((t) => t.id)).toEqual(merchantFleet.map((m) => m.id));
    for (const { options } of targets) {
      expect(Object.isFrozen(options)).toBe(true);
      expect(options.every(Object.isFrozen)).toBe(true);
      expect(options.map((o) => o.label)).toEqual(['Attack', 'Buy wine', 'Sell wine', 'Menace', 'Bribe']);
      expect(options.find((o) => o.action === 'buy')).toMatchObject({ terms: '1 cask for 2.80 silver', reason: '' });
      expect(options.find((o) => o.action === 'sell')).toMatchObject({
        terms: '1 cask for 2.20 silver',
        reason: 'No wine aboard.',
      });
    }
    expect(a.merchantAction(first, 'sell', 1).ok).toBe(false);
    expect(a.merchantAction(first, 'buy', 1).ok).toBe(true);
    const b = load();
    expect(b.state()).toEqual({ ...start, hold: { wine: 1 }, purseMinor: 29720, nextActionId: 2 });
    expect(b.merchantAction(first, 'buy', 2).ok).toBe(false);
    expect(b.merchantAction(second, 'sell', 1).ok).toBe(false);
    expect(b.merchantAction(second, 'sell', 2).ok).toBe(true);
    expect(load().state()).toEqual({ ...start, purseMinor: 29940, nextActionId: 3 });
    expect(storage.writes).toBe(2);
  });

  it('rejects unaffordable, overflowing and undersized orders atomically', () => {
    const { ship, load, storage } = fixture();
    storage.setItem(SAVE_KEY, JSON.stringify({ ...start, purseMinor: 279 }));
    const a = load();
    expect(a.merchantAction(first, 'buy', 1).ok).toBe(false);
    expect(a.merchantAction(first, 'bribe', 1).ok).toBe(false);
    ship.capacity = 159;
    expect(a.merchantAction(first, 'menace', 1).ok).toBe(false);
    expect(a.state()).toEqual({ ...start, purseMinor: 279 });
    storage.setItem(SAVE_KEY, JSON.stringify({ ...start, hold: { wine: 1 }, purseMinor: MAX_MINOR - 219 }));
    expect(load().merchantAction(first, 'sell', 1).ok).toBe(false);
    expect(storage.writes).toBe(2);
  });

  it('shares each merchant’s tribute and raid window, preserving the difference in damage across reload', () => {
    const { a, load, storage, ship } = fixture();
    expect(a.merchantAction(first, 'menace', 1).ok).toBe(true);
    expect(a.state()).toMatchObject({ hold: { wine: 2 }, captain: { reputation: -10, damage: {} }, raidedUntil: {} });
    expect(a.merchantAction(second, 'attack', 2).ok).toBe(true);
    const b = load();
    const snapshot = b.snapshot();
    expect(snapshot.piracy.targets[0]).toMatchObject({ cooldownSec: 180, damaged: false });
    expect(snapshot.piracy.targets[1]).toMatchObject({ cooldownSec: 180, damaged: true });
    expect(snapshot.patrol.hull).toBe(72);
    expect(snapshot.hold.usedKg).toBe(480);
    expect(snapshot.piracy.reputation).toBe(-35);
    expect(b.merchantAction(second, 'bribe', 3).ok).toBe(true);
    ship.time += 179.99;
    expect(b.raid(first, 4).ok).toBe(false);
    expect(b.merchantAction(first, 'menace', 4).ok).toBe(false);
    expect(b.merchantAction(second, 'menace', 4).ok).toBe(false);
    expect(b.merchantAction(second, 'attack', 4).ok).toBe(false);
    expect(storage.writes).toBe(3);
    ship.time = 180;
    expect(b.raid(first, 4).ok).toBe(true);
    expect(b.merchantAction(second, 'menace', 5).ok).toBe(true);
  });

  it('charges once per bribe, respects per-merchant sailing time and stops at Trusted', () => {
    const { a, load, ship, storage } = fixture();
    expect(a.merchantAction(first, 'bribe', 1).ok).toBe(true);
    const b = load();
    expect(b.merchantAction(second, 'bribe', 1).ok).toBe(false);
    expect(b.merchantAction(first, 'bribe', 2).ok).toBe(false);
    expect(b.merchantAction(second, 'bribe', 2).ok).toBe(true);
    expect(b.state().captain.reputation).toBe(20);
    const quote = b.snapshot().piracy.targets[2]!.options.find((o) => o.action === 'bribe');
    expect(quote).toMatchObject({ terms: '−15.00 silver · +5 reputation', reason: '' });
    for (let i = 0; i < 100; ++i) {
      ship.time += 0.05;
      b.observe(0.05);
    }
    expect(storage.writes).toBe(2);
    ship.time = 180;
    expect(b.merchantAction(first, 'bribe', 3).ok).toBe(true);
    expect(b.merchantAction(second, 'bribe', 4).ok).toBe(false);
    expect(load().snapshot()).toMatchObject({
      piracy: { reputation: 25, standing: 'Trusted' },
      wallet: { minor: 25500 },
    });
    expect(storage.writes).toBe(3);
  });

  it('rechecks every action against live range, roster, anchor, nets, berth and pursuit', () => {
    const { a, pos, ship, storage } = fixture();
    const actions = a.snapshot().piracy.targets[0]!.options.map((o) => o.action);
    const assertBlocked = () => {
      const before = a.state();
      const writes = storage.writes;
      for (const action of actions) expect(a.merchantAction(first, action, before.nextActionId).ok).toBe(false);
      expect(a.state()).toBe(before);
      expect(storage.writes).toBe(writes);
    };
    expect(a.merchantAction(first, 'unknown' as MerchantAction, 1).ok).toBe(false);
    for (const action of actions) expect(a.merchantAction('player', action, 1).ok).toBe(false);
    pos.x -= 0.01;
    assertBlocked();
    ship.ship = moored(pos, 0, true);
    assertBlocked();
    Object.assign(pos, velastra.harbour);
    ship.ship = moored(pos);
    expect(a.dock().ok).toBe(true);
    assertBlocked();
    a.undock();
    Object.assign(pos, shoal.centre);
    ship.ship = moored(pos);
    expect(a.cast().ok).toBe(true);
    assertBlocked();
    Object.assign(pos, patrol.centre);
    ship.ship = moored(pos);
    a.observe();
    a.observe();
    expect(a.state().encounter).not.toBeNull();
    assertBlocked();
  });
});
