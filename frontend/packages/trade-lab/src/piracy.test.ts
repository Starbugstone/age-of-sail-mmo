import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { patrol } from './patrol';
import { merchantFleet, piracy, type MerchantReading } from './piracy';
import { freshSave } from './rules';
import { SAVE_KEY, parseSave } from './save';
import { data, FakeShip, MemoryStorage, moored } from './testSupport';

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
    expect(before.piracy).toMatchObject({ faction: 'Merchants', standing: 'Neutral', reputation: 0 });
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
        reputation < 0 ? { reputation: -10, standing: 'Pirate' } : { reputation: 100, standing: 'Trusted' },
      );
    }
  });

  it('defaults legacy saves to neutral and rejects invalid reputation and raid timers', () => {
    const parse = (patch: object) => parseSave(data, JSON.stringify({ ...start, ...patch }));
    expect(parse({ captain: { ...start.captain, reputation: undefined }, raidedUntil: undefined }).save).toEqual(start);
    for (const reputation of [-101, 101, 0.5, '25', null])
      expect(parse({ captain: { ...start.captain, reputation } }).save).toBeNull();
    for (const raidedUntil of [{ unknown: 1 }, { [first]: 181 }, { [first]: '60' }, null, []])
      expect(parse({ raidedUntil }).save).toBeNull();
  });
});
