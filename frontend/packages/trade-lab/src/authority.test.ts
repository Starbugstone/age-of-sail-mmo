import { describe, expect, it } from 'vitest';
import { LabTradeAuthority, type KeyValueStorage } from './authority';
import { freshSave, type TradeLabSave } from './rules';
import { parseSave, SAVE_KEY, serializeSave } from './save';
import { data, FakeShip, MemoryStorage, moored, shoal, torre } from './testSupport';

function lab(storage: KeyValueStorage | null = new MemoryStorage(), ship = new FakeShip()) {
  return { ship, storage, authority: new LabTradeAuthority(data, ship, storage) };
}

describe('lab save', () => {
  const valid: TradeLabSave = {
    ...freshSave(data, 500),
    purseMinor: 12345,
    hold: { wine: 3, 'fresh-fish': 12 },
    dockedAt: 'velastra',
    nextActionId: 4,
    cast: {
      id: 3,
      groundId: shoal.id,
      centre: shoal.centre,
      commodityId: 'fresh-fish',
      unitsPerHour: 600,
      startSec: 480,
      bout: true,
    },
    cooldowns: { [shoal.id]: 700 },
  };

  it('round-trips through JSON', () => {
    expect(parseSave(data, serializeSave(valid))).toEqual({ save: valid, problem: null });
    const legacy = JSON.stringify({ ...valid, cast: { ...valid.cast, centre: undefined } });
    expect(parseSave(data, legacy).save?.cast).toEqual(valid.cast);
    expect(parseSave(data, null)).toEqual({ save: null, problem: null });
  });

  it('rejects tampered or malformed saves instead of repairing them', () => {
    const tamper = (patch: Record<string, unknown>) => parseSave(data, JSON.stringify({ ...valid, ...patch })).problem;
    expect(parseSave(data, '{oops').problem).toBe('Lab save is not JSON');
    expect(tamper({ version: 2 })).toMatch(/version/);
    expect(tamper({ purseMinor: -1 })).toMatch(/purse/);
    expect(tamper({ purseMinor: 10.5 })).toMatch(/purse/);
    expect(tamper({ purseMinor: 1e13 })).toMatch(/purse/);
    expect(tamper({ hold: { gold: 1 } })).toMatch(/hold entry gold/);
    expect(tamper({ hold: { wine: 0.5 } })).toMatch(/hold entry wine/);
    expect(tamper({ hold: { wine: 0 } })).toMatch(/hold entry wine/);
    expect(tamper({ dockedAt: 'atlantis' })).toMatch(/dock/);
    expect(tamper({ clockSec: Number.POSITIVE_INFINITY })).toMatch(/clock/);
    expect(tamper({ cast: { ...valid.cast, startSec: 501 } })).toMatch(/future/);
    expect(tamper({ cast: { ...valid.cast, id: 4 } })).toMatch(/cast/);
    expect(tamper({ cast: { ...valid.cast, unitsPerHour: 6000 } })).toMatch(/cast/);
    expect(tamper({ cast: { ...valid.cast, groundId: 'atlantis' } })).toMatch(/cast/);
    expect(tamper({ cast: { ...valid.cast, centre: { x: 0, z: 0 } } })).toMatch(/cast/);
    expect(tamper({ cooldowns: { [shoal.id]: 5000 } })).toMatch(/cooldown/);
  });
});

describe('lab authority', () => {
  it('starts a fresh captain with 300 silver and an empty hold', () => {
    const { authority } = lab();
    const snap = authority.snapshot();
    expect(snap).toMatchObject({
      authority: 'lab',
      saveKey: SAVE_KEY,
      wallet: { minor: 30000, text: '300.00 silver', currency: 'silver' },
      hold: { capacityKg: 120000, usedKg: 0, loadFraction: 0, items: [] },
      docked: null,
      dock: { settlementId: 'velastra', name: 'Velastra' },
      dockRefusal: null,
    });
  });

  it('runs the trade loop: dock, buy, sail, sell for the expected integer gain', () => {
    const { authority, ship } = lab();
    expect(authority.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 1 })).toEqual({
      ok: false,
      reason: 'Dock at a settlement to trade.',
    });
    expect(authority.dock()).toMatchObject({ ok: true, message: 'Docked at Velastra.' });
    expect(authority.snapshot().market).toHaveLength(7);
    const bought = authority.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 100 });
    expect(bought).toMatchObject({ ok: true, receipt: { totalMinor: 18000, purseAfterMinor: 12000 } });
    expect(authority.loadFraction()).toBeCloseTo(6000 / 120000, 12);
    ship.ship = moored({ x: 1200, z: -700 }, 9);
    expect(authority.observe()).toBe('Left Velastra.');
    expect(authority.snapshot().docked).toBeNull();
    ship.ship = moored(torre.harbour, 0.5);
    expect(authority.dock('torre-grigia').ok).toBe(true);
    const sold = authority.trade({ side: 'sell', commodityId: 'olive-oil', quantity: 100 });
    expect(sold).toMatchObject({ ok: true, receipt: { totalMinor: 26500, purseAfterMinor: 38500 } });
    expect(authority.snapshot().wallet.minor - 30000).toBe(100 * (265 - 180));
    expect(authority.undock()).toMatchObject({ ok: true, message: 'Left Torre Grigia.' });
    expect(authority.undock()).toEqual({ ok: false, reason: 'Not docked.' });
  });

  it('persists every committed action and restores it after a reload', () => {
    const storage = new MemoryStorage();
    const first = lab(storage);
    first.authority.dock();
    first.authority.trade({ side: 'buy', commodityId: 'wine', quantity: 10 });
    const reloaded = lab(storage, first.ship);
    expect(reloaded.authority.loadProblem).toBeNull();
    expect(reloaded.authority.state()).toEqual(first.authority.state());
    expect(reloaded.authority.snapshot()).toMatchObject({
      wallet: { minor: 30000 - 2200 },
      hold: { items: [{ commodityId: 'wine', units: 10, massKg: 800 }] },
      docked: { settlementId: 'velastra' },
    });
  });

  it('keeps the game clock running across a reload that restarts the lab clock', () => {
    const storage = new MemoryStorage();
    const { authority, ship } = lab(storage);
    ship.ship = moored(shoal.centre);
    ship.time = 1000;
    expect(authority.cast().ok).toBe(true);
    ship.time = 1040;
    authority.observe(); // saves the clock while nets are out
    const after = new FakeShip();
    after.ship = moored(shoal.centre);
    after.time = 0; // a reload restarts the lab simulation clock
    const reloaded = new LabTradeAuthority(data, after, storage);
    expect(reloaded.now()).toBe(1040);
    expect(reloaded.snapshot().fishing.cast).toMatchObject({ elapsedSec: 40, readyInSec: 20 });
    after.time = 20;
    expect(reloaded.haul().ok).toBe(true);
  });

  it('fishes on the shoal: cast, wait, haul, and sell the catch', () => {
    const { authority, ship } = lab();
    ship.ship = moored(shoal.centre, 0, true);
    ship.bout = true;
    const cast = authority.cast();
    expect(cast).toMatchObject({ ok: true, receipt: { bout: true, groundId: shoal.id } });
    expect(authority.snapshot().fishing).toMatchObject({ ground: { id: shoal.id }, bout: true });
    expect(authority.dock().ok).toBe(false);
    ship.time = 30;
    expect(authority.haul()).toEqual({ ok: false, reason: 'The nets need 30 s more before hauling.' });
    ship.time = 120;
    const hauled = authority.haul();
    if (!hauled.ok) throw new Error(hauled.reason);
    expect(hauled.receipt.units).toBeGreaterThanOrEqual(24); // 20 × 1.5 × 0.8
    expect(hauled.receipt.units).toBeLessThanOrEqual(36);
    expect(authority.snapshot().fishing.cooldownSec).toBe(300);
    ship.ship = moored(torre.harbour);
    authority.dock();
    const sold = authority.trade({ side: 'sell', commodityId: 'fresh-fish', quantity: hauled.receipt.units });
    expect(sold).toMatchObject({ ok: true, receipt: { totalMinor: 220 * hauled.receipt.units } });
  });

  it('clears fouled nets so the captain can cast again', () => {
    const { authority, ship } = lab();
    ship.ship = moored(shoal.centre);
    authority.cast();
    ship.ship = moored(shoal.centre, 3);
    expect(authority.observe()).toBe('Nets fouled and lost their catch: the ship made way above 1 kn.');
    expect(authority.snapshot().fishing.cast).toBeNull();
    ship.ship = moored(shoal.centre);
    expect(authority.cast().ok).toBe(true);
  });

  it('resets the save to a fresh purse and keeps working', () => {
    const storage = new MemoryStorage();
    const { authority } = lab(storage);
    authority.dock();
    authority.trade({ side: 'buy', commodityId: 'grain', quantity: 5 });
    authority.resetSave();
    expect(authority.snapshot()).toMatchObject({ wallet: { minor: 30000 }, hold: { items: [] }, docked: null });
    expect(parseSave(data, storage.getItem(SAVE_KEY)).save).toMatchObject({ purseMinor: 30000, hold: {} });
  });

  it('falls back to a fresh save on a corrupted one and to no persistence when storage throws', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_KEY, JSON.stringify({ ...freshSave(data), purseMinor: -5 }));
    const { authority } = lab(storage);
    expect(authority.loadProblem).toBe('Lab save rejected: purse');
    expect(authority.snapshot().wallet.minor).toBe(30000);
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const offline = lab(broken).authority;
    expect(offline.dock().ok).toBe(true);
    expect(offline.snapshot().persisted).toBe(false);
    offline.resetSave();
    expect(offline.snapshot().wallet.minor).toBe(30000);
  });

  it('writes the clock only every few game seconds while a cast or cooldown is pending', () => {
    const storage = new MemoryStorage();
    const { authority, ship } = lab(storage);
    for (let t = 0; t < 100; t++) {
      ship.time = t;
      authority.observe();
    }
    expect(storage.writes).toBe(0);
    ship.ship = moored(shoal.centre);
    authority.cast();
    const afterCast = storage.writes;
    for (let t = 100; t < 160; t += 1 / 30) {
      ship.time = t;
      authority.observe();
    }
    expect(storage.writes - afterCast).toBeLessThanOrEqual(7);
  });
});
