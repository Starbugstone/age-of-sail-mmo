import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { boardingOdds, crewStrength } from './boarding';
import { hullContact } from './hullContact';
import { advanceBattle, commandBattle, orders, type Order } from './encounter';
import { patrol } from './patrol';
import { MAX_MINOR } from './data';
import { freshSave } from './rules';
import { parseSave, SAVE_KEY, serializeSave } from './save';
import { condition, fittedHull, fleet, repairHull, yardOrder } from './shipyard';
import { data, FakeShip, MemoryStorage, moored, velastra } from './testSupport';

const start = freshSave(data);
function fixture(roll = 1) {
  const ship = Object.assign(new FakeShip(), { boardingRoll: () => roll });
  const storage = new MemoryStorage();
  const load = () => new LabTradeAuthority(data, ship, storage);
  const a = load();
  ship.ship = moored(patrol.centre);
  const advance = (seconds: number, authority = a) => {
    for (let i = 0; i < Math.round(seconds * 20); i++) {
      ship.time += 0.05;
      authority.observe(0.05);
    }
  };
  return { ship, storage, a, load, advance };
}
const order = (a: LabTradeAuthority, action: Order) => {
  const { id, revision } = a.state().encounter!;
  return a.battle({ action, id, revision });
};

describe('real-time pirate patrol', () => {
  it('starts on crossing and pursues a moving ship without orders or per-tick writes', () => {
    const { a, ship, advance, storage } = fixture();
    const edge = { x: patrol.centre.x + patrol.radiusM, z: patrol.centre.z };
    ship.ship = moored({ ...edge, x: edge.x + 0.01 });
    a.observe();
    expect(a.state().encounter).toBeNull();
    ship.ship = moored(edge, 0, true);
    a.observe();
    expect(a.state().encounter).toBeNull();
    ship.ship = moored(edge);
    a.observe();
    const first = a.snapshot().patrol.battle!;
    expect(first.tactic).toBe('pursuit');
    expect(a.cast().ok).toBe(false);
    expect(a.dock().ok).toBe(false);
    expect(order(a, 'fire').ok).toBe(false);
    advance(4);
    expect(storage.writes).toBe(1);
    expect(a.state().encounter!.pos).not.toEqual(first.pos);
    ship.ship = moored({ x: edge.x + 400, z: edge.z });
    advance(0.1);
    expect(a.state().encounter?.outcome).toBe('escaped');
    advance(9);
    expect(a.state().encounter).toBeNull();
    expect(a.snapshot().wallet.minor).toBe(start.purseMinor);
    expect(
      commandBattle(
        { ...start, purseMinor: MAX_MINOR },
        moored(patrol.centre),
        0,
        { action: 'engage', id: 1 },
        data,
        120000,
      ).ok,
    ).toBe(false);
  });

  it('selects only a facing battery and keeps the deck reload separate across a save', () => {
    const { a, ship, load, advance } = fixture();
    a.observe();
    const enemy = a.state().encounter!.pos;
    const point = (headingRad: number) => {
      ship.ship = { ...moored({ x: enemy.x, z: enemy.z - 32 }), headingRad };
      return a.snapshot().patrol.battle!;
    };
    expect(point(0).battery).toBe('Bow');
    expect(point(Math.PI / 2).battery).toBe('Port');
    expect(point(-Math.PI / 2).battery).toBe('Starboard');
    expect(point(Math.PI).battery).toBeNull();
    expect(order(a, 'fire').ok).toBe(false);
    expect(order(a, 'deck').ok).toBe(true);
    expect(order(a, 'deck').ok).toBe(false);
    const reloaded = load();
    expect(order(reloaded, 'deck').ok).toBe(false);
    point(-Math.PI / 2);
    expect(order(reloaded, 'fire').ok).toBe(true);
    expect(reloaded.state().encounter).toMatchObject({
      enemy: patrol.enemyHull - patrol.deckDamage - 32,
      firedFrom: 'Starboard',
    });
    advance(patrol.deckReloadSec + 0.1, reloaded);
    expect(order(reloaded, 'deck').ok).toBe(true);
  });

  it('accepts earlier pursuits but rejects an impossible deck timer or battery', () => {
    const { a } = fixture();
    a.observe();
    const read = (changes: object) =>
      parseSave(data, serializeSave({ ...a.state(), encounter: { ...a.state().encounter!, ...changes } })).save;
    expect(read({ deckAt: undefined })?.encounter?.enemy).toBe(patrol.enemyHull);
    expect(read({ deckAt: patrol.deckReloadSec + 1 })).toBeNull();
    expect(read({ firedFrom: 'invalid' })).toBeNull();
  });

  it('chooses a tactic from the actual relative course, pace and damage', () => {
    const { a, ship, advance } = fixture();
    a.observe();
    const enemy = a.state().encounter!.pos;
    ship.ship = moored({ x: enemy.x, z: enemy.z - 32 });
    expect(a.snapshot().patrol.battle).toMatchObject({ tactic: 'press', fireDamage: 26 });
    ship.ship = { ...moored({ x: enemy.x, z: enemy.z - 32 }, 5), headingRad: Math.PI / 2 };
    expect(a.snapshot().patrol.battle).toMatchObject({ tactic: 'circle', fireDamage: 32 });
    expect(order(a, 'fire').ok).toBe(true);
    const moving = a.state().encounter!;
    const flee = advanceBattle({ ...a.state(), encounter: { ...moving, enemy: 30 } }, ship.ship, 0, 0.05);
    expect(flee.encounter?.heading).not.toBe(moving.heading);
    const before = a.state().encounter!;
    ship.ship = moored({ x: enemy.x + 110, z: enemy.z });
    advance(6);
    expect(a.state().encounter!.attackAt).toBeGreaterThan(before.attackAt);
    expect(a.snapshot().patrol.hull).toBe(patrol.hull);
  });

  it('resolves timed fire and bracing, carries wear and reload through a restart, and limits patching', () => {
    const { a, advance, load } = fixture();
    a.observe();
    const fire = { id: 1, revision: 0, action: 'fire' } as const;
    expect(a.battle(fire).ok).toBe(true);
    expect(a.battle(fire).ok).toBe(false);
    expect(order(a, 'fire').ok).toBe(false);
    expect(orders).not.toContain('ram');
    expect(order(a, 'board').ok).toBe(false);
    expect(order(a, 'patch').ok).toBe(false);
    advance(4.3);
    expect(order(a, 'brace').ok).toBe(true);
    const b = load();
    expect(b.state().encounter).toEqual(a.state().encounter);
    expect(order(b, 'fire').ok).toBe(false);
    advance(2, b);
    expect(b.state().encounter?.event).toBe('block');
    expect(b.snapshot().patrol.hull).toBeLessThan(80);
    expect(order(b, 'brace').ok).toBe(false);
    const shot = b.state().encounter!;
    expect(order(b, 'patch').ok).toBe(true);
    expect(load().state().encounter?.lastLoss).toEqual({ cause: 'block', amount: shot.amount, at: shot.eventAt });
    expect(order(b, 'patch').ok).toBe(false);
    expect(order(b, 'fire').ok).toBe(true);
    expect(load().snapshot().patrol.hull).toBeLessThan(80);
  });

  it('settles sinking once and resets the patrol only after the cooldown', () => {
    const { a, advance, load, ship } = fixture();
    a.observe();
    for (let i = 0; i < 6 && !a.state().encounter?.outcome; i++) {
      if (i) advance(4.6);
      if (i === 1 || i === 3) order(a, 'brace');
      expect(order(a, 'fire').ok).toBe(true);
    }
    const b = load();
    expect(b.state().encounter?.outcome).toBe('victory');
    expect(order(b, 'fire').ok).toBe(false);
    expect(b.state().purseMinor).toBe(start.purseMinor + patrol.bountyMinor);
    advance(9, b);
    expect(b.state().encounter).toBeNull();
    ship.time = b.state().patrolUntil! - 0.01;
    b.observe();
    expect(b.state().encounter).toBeNull();
    ship.time += 0.01;
    b.observe();
    expect(b.state().encounter?.id).toBe(2);
  });

  it('uses the waterline shapes, angle and closing speed, with one hit until separation', () => {
    const { a, ship } = fixture();
    a.observe();
    const e = a.state().encounter!;
    const p = e.pos;
    const beam = { ...moored({ x: p.x, z: p.z - 18.5 }), speedMs: 3 };
    const touch = (speedMs: number) => hullContact('hero-merchant', { ...beam, speedMs }, p, Math.PI / 2, 0);
    expect(touch(0.6).power).toBe(0);
    expect(touch(3).dealt).toBeGreaterThan(touch(3).taken);
    expect(touch(3).dealt).toBeGreaterThan(touch(2).dealt);
    expect(touch(10).dealt).toBe(patrol.impact.cap);
    expect(hullContact('hero-merchant', beam, p, 0, 0).gap).toBeLessThan(0);
    expect(hullContact('hero-merchant', { ...beam, headingRad: Math.PI / 2 }, p, Math.PI / 2, 0).gap).toBeGreaterThan(
      0,
    );
    ship.ship = { ...beam, pos: { x: p.x, z: p.z - 23 } };
    ship.capacity = 0;
    expect(a.snapshot().patrol.battle).toMatchObject({ collisionRisk: true, reason: { board: 'Hold too full' } });
    ship.ship = { ...ship.ship, headingRad: Math.PI };
    expect(a.snapshot().patrol.battle?.collisionRisk).toBe(false);
    ship.ship = beam;
    expect(a.battle({ action: 'ram' as Order, revision: e.revision, id: e.id }).ok).toBe(false);
    const first = advanceBattle(a.state(), ship.ship, 0, 0.05);
    expect(first.encounter?.event).toBe('ram');
    expect(first.encounter?.enemy).toBeLessThan(100);
    expect(condition(first.captain).hull).toBeLessThan(80);
    const held = advanceBattle(
      { ...first, encounter: { ...first.encounter!, pos: p, elapsed: 2.5 } },
      ship.ship,
      0,
      0.05,
    );
    expect(held.encounter?.revision).toBe(first.encounter?.revision);
    const clear = advanceBattle(held, moored({ x: p.x, z: p.z - 34 }), 0, 0.05);
    expect(clear.encounter?.touching).toBe(false);
    expect(
      advanceBattle({ ...clear, encounter: { ...clear.encounter!, pos: p } }, beam, 0, 0.05).encounter?.revision,
    ).toBe(2);
    const scrape = advanceBattle(a.state(), { ...beam, speedMs: 0 }, 0, 0.05);
    expect(scrape.encounter?.event).toBe('scrape');
    expect(scrape.encounter?.enemy).toBe(100);
  });

  it('uses both watches, their training, arms and hull condition for the displayed percentage', () => {
    const { a } = fixture();
    a.observe();
    const s = a.state(),
      c = s.captain;
    const chance = boardingOdds(s).chance;
    expect(boardingOdds({ ...s, patrolPlan: 1 }).chance).toBeLessThan(chance);
    expect(boardingOdds({ ...s, captain: { ...c, hull: 'lateen-coaster' } }).chance).toBeLessThan(chance);
    expect(boardingOdds({ ...s, captain: { ...c, victories: 1 } }).chance).toBeGreaterThan(chance);
    expect(boardingOdds({ ...s, captain: { ...c, owned: [...c.owned, 'arms'] } }).chance).toBeGreaterThan(chance);
    expect(boardingOdds({ ...s, encounter: { ...s.encounter!, enemy: 20 } }).chance).toBeGreaterThan(chance);
    expect(boardingOdds({ ...s, captain: { ...c, damage: { 'hero-merchant': 40 } } }).chance).toBeLessThan(chance);
    const { theirs } = boardingOdds(s);
    expect(crewStrength(theirs, 1)).toBeGreaterThan(crewStrength({ ...theirs, level: 1 }, 1));
  });

  it('commits one roll at the odds boundary, survives reload and repels without a prize', () => {
    const threshold = boardingOdds(start).chance;
    for (const roll of [threshold, threshold + 1]) {
      const { ship, a, load, advance } = fixture(roll);
      a.observe();
      const p = a.state().encounter!.pos;
      ship.ship = moored({ x: p.x, z: p.z - 20 });
      expect(order(a, 'board').ok).toBe(true);
      expect(order(a, 'board').ok).toBe(false);
      expect(a.state().encounter?.grapple).toMatchObject({ chance: threshold, roll });
      const snapshot = a.state();
      for (const field of [{ chance: 100 }, { roll: 0 }, { roll: 101 }, { direction: 2 }, { side: -2 }]) {
        const forged = {
          ...snapshot,
          encounter: { ...snapshot.encounter, grapple: { ...snapshot.encounter!.grapple, ...field } },
        };
        expect(parseSave(data, JSON.stringify(forged)).save).toBeNull();
      }
      advance(4);
      a.persist();
      const b = load();
      expect(b.state().encounter?.grapple).toEqual(a.state().encounter?.grapple);
      advance(4.1, b);
      const saved = load().state();
      if (roll === threshold) {
        expect(saved.captain.victories).toBe(1);
        expect(saved.encounter?.event).toBe('captured');
      } else {
        expect(saved.encounter).toMatchObject({ event: 'repelled', wounded: 2, outcome: null });
        expect(saved.hold).toEqual({});
        expect(saved.purseMinor).toBe(start.purseMinor);
        expect(condition(saved.captain).hull).toBe(68);
        expect(order(b, 'board').ok).toBe(false);
      }
    }
  });

  it('requires room, contact and sustained proximity to take the prize and pays it once', () => {
    const { a, ship, load, advance } = fixture();
    a.observe();
    order(a, 'fire');
    const foe = a.state().encounter!.pos;
    ship.ship = moored({ x: foe.x, z: foe.z - 20 });
    ship.capacity = 1279;
    expect(order(a, 'board').ok).toBe(false);
    ship.capacity = 1280;
    expect(order(a, 'board').ok).toBe(true);
    const before = a.state();
    const lost = advanceBattle(before, moored(patrol.centre), 1, 0.05);
    expect(lost.encounter?.event).toBe('lost');
    advance(7.8);
    expect(a.state().hold).toEqual({});
    advance(0.3);
    const b = load();
    expect(b.state()).toMatchObject({
      hold: { wine: 16 },
      purseMinor: 32250,
      encounter: { event: 'captured', outcome: 'victory' },
    });
    expect(order(b, 'board').ok).toBe(false);
    advance(9, b);
    expect(b.state().hold).toEqual({ wine: 16 });
  });

  it('plunders once on defeat, allows sailing home, then patches at the dock and charges once for repairs', () => {
    const { a, ship, load, advance } = fixture();
    ship.ship = moored(velastra.harbour);
    a.dock();
    a.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 11 });
    a.undock();
    ship.ship = moored(patrol.centre);
    a.observe();
    for (let i = 0; i < 68 && !a.state().encounter?.outcome; i++) advance(1);
    const b = load();
    expect(b.state()).toMatchObject({
      hold: { 'olive-oil': 8 },
      captain: { oilUnits: 8 },
      encounter: { outcome: 'defeat', plunder: { 'olive-oil': 3 } },
    });
    const read = (plunder: unknown) =>
      parseSave(data, JSON.stringify({ ...b.state(), encounter: { ...b.state().encounter, plunder } })).save;
    expect(read(undefined)).not.toBeNull();
    for (const invalid of [null, [], {}, { water: 1 }, { 'olive-oil': 4 }, { 'olive-oil': 2.5 }]) {
      expect(read(invalid)).toBeNull();
    }
    expect(b.snapshot().patrol).toMatchObject({ hull: 10, speedPercent: 75 });
    expect(fittedHull(fleet['hero-merchant'], b.state().captain).maxSpeedMs).toBeCloseTo(4.8);
    advance(9, b);
    expect(b.repair('hero-merchant').ok).toBe(false);
    ship.ship = moored(velastra.harbour);
    b.dock();
    const purse = b.state().purseMinor;
    expect(b.snapshot().patrol).toMatchObject({ hull: 32, costMinor: 2400 });
    expect(b.repair('hero-merchant').ok).toBe(true);
    expect(b.repair('hero-merchant').ok).toBe(false);
    expect(load().state().purseMinor).toBe(purse - 2400);
    expect(load().snapshot().patrol.hull).toBe(80);
  });

  it('keeps ship damage separate and rejects malformed saves and repairs without funds', () => {
    const damaged = {
      ...start,
      dockedAt: 'velastra',
      purseMinor: 50000,
      captain: { ...start.captain, damage: { 'hero-merchant': 40 } },
    };
    const change = yardOrder(damaged, 'lateen-coaster', 0);
    if (!change.ok) throw Error(change.reason);
    expect(condition(change.save.captain).hull).toBe(80);
    const back = yardOrder(change.save, 'hero-merchant', 0);
    expect(back.ok && condition(back.save.captain).hull).toBe(40);
    expect(repairHull({ ...damaged, purseMinor: 0 }, 'hero-merchant').ok).toBe(false);
    const { a } = fixture();
    a.observe();
    for (const patch of [
      { plunder: {} },
      { lastLoss: { cause: 'deck', amount: 20, at: 0 } },
      { lastLoss: { cause: 'hit', amount: 1, at: 20 } },
      { enemy: -1 },
      { pos: { x: 1e9, z: 0 } },
      { id: 7 },
      { attackAt: 99 },
      { outcome: 'victory' },
      { event: 'forged' },
    ]) {
      expect(
        parseSave(
          data,
          serializeSave({
            ...a.state(),
            encounter: { ...a.state().encounter!, ...patch } as NonNullable<typeof start.encounter>,
          }),
        ).save,
      ).toBeNull();
    }
    for (const damage of [{ 'hero-merchant': 80 }, { 'lateen-coaster': 5 }]) {
      expect(parseSave(data, JSON.stringify({ ...start, captain: { ...start.captain, damage } })).save).toBeNull();
    }
    expect(
      parseSave(
        data,
        JSON.stringify({
          ...start,
          captain: { ...start.captain, damage: undefined },
          encounter: undefined,
          patrolPlan: undefined,
        }),
      ).save,
    ).toEqual(start);
  });
});

describe('Red Kestrel parley', () => {
  it.each(['trade', 'bribe', 'menace'] as const)('settles %s as escape exactly once across reload', (action) => {
    const { a, load, advance, storage } = fixture();
    expect(a.snapshot().patrol.parley.every((o) => o.reason)).toBe(true);
    a.observe();
    const encounter = { ...a.state().encounter!, enemy: 35 };
    const hold = { grain: 3, wine: 2 };
    const captain = { ...start.captain, reputation: -25, damage: { 'hero-merchant': 44 } };
    storage.setItem(SAVE_KEY, serializeSave({ ...a.state(), hold, encounter, captain, purseMinor: 1000 }));
    const b = load();
    expect(b.snapshot().patrol.parley.every((o) => !o.reason)).toBe(true);
    const command = { action, id: encounter.id, revision: encounter.revision };
    const writes = storage.writes;
    expect(b.battle({ ...command, id: command.id + 1 }).ok).toBe(false);
    expect(b.battle({ ...command, revision: command.revision + 1 }).ok).toBe(false);
    expect(storage.writes).toBe(writes);
    expect(b.battle(command).ok).toBe(true);
    const c = load();
    expect(c.loadProblem).toBeNull();
    const settlement = {
      captain,
      purseMinor: action === 'bribe' ? 0 : 1000,
      hold: action === 'trade' ? { grain: 3 } : hold,
      nextActionId: 2,
      patrolPlan: 0,
    };
    expect(c.state()).toMatchObject({ ...settlement, encounter: { outcome: 'escaped', revision: 1 } });
    expect(c.state().hold).toEqual(settlement.hold);
    expect(c.battle(command).ok).toBe(false);
    expect(c.battle({ ...command, revision: 1 }).ok).toBe(false);
    expect(c.snapshot().patrol.parley.every((o) => o.reason)).toBe(true);
    expect(storage.writes).toBe(writes + 1);
    advance(9, c);
    expect(load().state()).toMatchObject({ ...settlement, encounter: null });
    expect(c.snapshot().patrol.cooldownSec).toBe(45);
  });

  it('refuses short offers, an unweakened or evenly matched raider, and negotiations during boarding', () => {
    const { a, load, storage, ship } = fixture();
    a.observe();
    const battle = a.state().encounter!;
    const refuseAll = (b: LabTradeAuthority) => {
      const before = b.state();
      const writes = storage.writes;
      const { id, revision } = before.encounter!;
      for (const { action, reason } of b.snapshot().patrol.parley) {
        expect(reason).toBeTruthy();
        expect(b.battle({ id, revision, action })).toEqual({ ok: false, reason });
      }
      expect(b.state()).toBe(before);
      expect(storage.writes).toBe(writes);
    };
    for (const enemy of [36, 35]) {
      const damage = { 'hero-merchant': enemy === 36 ? 0 : 45 };
      storage.setItem(
        SAVE_KEY,
        serializeSave({
          ...a.state(),
          captain: { ...start.captain, damage },
          encounter: { ...battle, enemy },
          purseMinor: 999,
          hold: { wine: 1 },
        }),
      );
      refuseAll(load());
    }
    storage.setItem(SAVE_KEY, serializeSave({ ...a.state(), hold: { wine: 2 }, encounter: { ...battle, enemy: 35 } }));
    const b = load();
    ship.ship = moored({ x: battle.pos.x, z: battle.pos.z - 20 });
    expect(order(b, 'board').ok).toBe(true);
    refuseAll(b);
  });
});

describe('Red Kestrel boarding rush', () => {
  function alongside(roll = 1) {
    const f = fixture(roll);
    const { a, advance } = f;
    a.observe();
    advance(patrol.rush.afterSec - 0.1);
    expect(a.snapshot().patrol.battle?.rush).toBeNull();
    expect(order(a, 'cut').ok).toBe(false);
    advance(0.2);
    const first = a.snapshot().patrol.battle!;
    expect(first).toMatchObject({ tactic: 'rush', rush: { stage: 'approach' } });
    expect(order(a, 'cut').ok).toBe(false);
    for (let i = 0; i <= 20 * patrol.rush.approachSec && a.state().encounter?.rush?.stage === 'approach'; i++)
      advance(0.05);
    const latch = a.snapshot().patrol.battle!;
    expect(latch).toMatchObject({ rush: { stage: 'latched', remaining: 5 }, reason: { cut: '', board: '' } });
    expect(latch.gap).toBeLessThanOrEqual(patrol.boardGapM);
    expect(latch.heading).not.toBe(first.heading);
    expect(latch.elapsed - first.elapsed).toBeGreaterThanOrEqual(patrol.rush.warningSec - 0.1);
    expect(latch.revision).toBe(first.revision + 1);
    return { ...f, first, latch };
  }

  it('leaves a damaged Kestrel, a boarding retry and the final seconds of pursuit alone', () => {
    const { a, ship } = fixture();
    a.observe();
    const e = { ...a.state().encounter!, elapsed: 15, attackAt: 18 };
    for (const patch of [
      { enemy: patrol.withdrawHull },
      { retryAt: e.elapsed + 1 },
      { elapsed: patrol.pursuitSec - 5, attackAt: patrol.pursuitSec - 2 },
    ]) {
      const state = { ...a.state(), encounter: { ...e, ...patch } };
      expect(advanceBattle(state, ship.ship, 0, 0.05).encounter?.rush).toBeUndefined();
    }
    expect(advanceBattle({ ...a.state(), encounter: e }, ship.ship, 0, 0.05).encounter?.rush?.stage).toBe('approach');
  });

  it('preserves ordinary boarding odds during the approach and consumes the rush even if the grapple breaks', () => {
    const { a, ship, advance, load } = fixture();
    a.observe();
    advance(14.1);
    const e = a.state().encounter!;
    expect(e.rush?.stage).toBe('approach');
    const base = boardingOdds({ ...a.state(), encounter: { ...e, rush: undefined } });
    expect(order(a, 'board').ok).toBe(true);
    expect(a.state().encounter?.grapple?.chance).toBe(base.chance);
    ship.ship = moored({ x: patrol.centre.x + 60, z: patrol.centre.z });
    advance(0.05);
    const b = load();
    expect(b.snapshot().patrol.battle).toMatchObject({ event: 'lost', rush: null });
    expect(b.state().encounter?.rushEndedAt).toBe(e.elapsed);
    expect(order(b, 'board').ok).toBe(false);
  });

  it('warns and closes on a fresh brig before the crew can cut', () => {
    const { a, first, latch, advance, load, storage, ship } = alongside();
    const writes = storage.writes;
    const cmd = { id: latch.id, revision: latch.revision, action: 'cut' } as const;
    expect(a.battle({ ...cmd, id: latch.id + 1 }).ok).toBe(false);
    expect(a.battle({ ...cmd, revision: first.revision }).ok).toBe(false);
    ship.capacity = 0;
    expect(order(a, 'board').ok).toBe(false);
    expect(storage.writes).toBe(writes);
    const before = a.snapshot().patrol.hull;
    expect(a.battle(cmd).ok).toBe(true);
    expect(a.battle(cmd).ok).toBe(false);
    const b = load();
    expect(b.snapshot().patrol.battle).toMatchObject({ rush: null, event: 'cut', tactic: 'withdraw' });
    expect(order(b, 'cut').ok).toBe(false);
    expect(order(b, 'board').ok).toBe(false);
    advance(4.9, b);
    expect(b.snapshot().patrol.hull).toBe(before);
    advance(0.2, b);
    expect(b.snapshot().patrol.hull).toBeLessThan(before);
    expect(b.snapshot().patrol.battle?.rush).toBeNull();
  });

  it('turns an old pursuit into a closing run, saves the warning and misses a departing ship', () => {
    const { a, ship, storage, load, advance } = fixture();
    a.observe();
    // A v1 encounter has no rush fields. Kestrel is 42 m north, initially sailing east.
    const legacy = { ...a.state().encounter!, elapsed: 13.95, attackAt: 16 };
    storage.setItem(SAVE_KEY, serializeSave({ ...a.state(), encounter: legacy }));
    const b = load();
    expect(b.state().encounter).toEqual(legacy);
    advance(0.1, b);
    const warning = b.snapshot().patrol.battle!;
    expect(warning.rush?.stage).toBe('approach');
    advance(3, b);
    expect(b.snapshot().patrol.battle?.rush?.stage).toBe('approach');
    expect(b.snapshot().patrol.battle!.range).toBeLessThan(warning.range - 5);
    b.persist();
    const c = load();
    expect(c.snapshot().patrol.battle).toEqual(b.snapshot().patrol.battle);
    const writes = storage.writes;
    ship.ship = moored({ x: patrol.centre.x, z: patrol.centre.z - 50 });
    advance(6.1, c);
    expect(storage.writes).toBe(writes + 1);
    expect(c.snapshot().patrol.battle).toMatchObject({ event: 'evaded', rush: null, tactic: 'withdraw' });
    expect(c.snapshot().patrol.hull).toBe(patrol.hull);
    ship.ship = moored(patrol.centre);
    advance(15, c);
    expect(c.state().encounter?.rushEndedAt).toBeDefined();
    expect(c.snapshot().patrol.battle?.rush).toBeNull();
    expect(c.snapshot().patrol.battle?.outcome).toBeNull();
  });

  it('lets the helm break the lines on the last tick, without losing hull or hands', () => {
    const { a, ship, advance, load, latch } = alongside();
    const before = a.snapshot().patrol.hull;
    advance(4.95);
    expect(a.snapshot().patrol.battle?.rush?.stage).toBe('latched');
    ship.ship = moored({ x: latch.pos.x, z: latch.pos.z + 42 });
    expect(order(a, 'cut').ok).toBe(false);
    advance(0.05);
    const saved = load();
    expect(saved.snapshot().patrol.battle).toMatchObject({
      rush: null,
      event: 'evaded',
      odds: { yours: { hands: 8 } },
    });
    expect(saved.snapshot().patrol.hull).toBe(before);
  });

  it('lets a moving brig outrun the hooks without a command or a change of heading', () => {
    const { a, ship } = fixture();
    a.observe();
    const e = a.state().encounter!;
    // Both ships sail north, the Kestrel 33 m astern. The 4.5 m gap can still be hooked.
    let state: typeof start = {
      ...a.state(),
      encounter: {
        ...e,
        elapsed: 13.95,
        attackAt: 16,
        heading: 0,
        pos: { x: ship.ship.pos.x, z: ship.ship.pos.z - 33 },
      },
    };
    let latched = false;
    for (let tick = 1; tick <= 6 * 60; tick++) {
      const pos = { x: ship.ship.pos.x, z: ship.ship.pos.z + (3 * tick) / 60 };
      state = advanceBattle(state, { pos, headingRad: 0, speedMs: 3, anchored: false }, tick / 60, 1 / 60);
      if (state.encounter?.rush?.stage === 'latched') latched = true;
    }
    expect(latched).toBe(true);
    expect(state.encounter?.event).toBe('evaded');
    expect(condition(state.captain).hull).toBe(patrol.hull);
  });

  it.each([1, 100])('commits counter odds and one draw, including across reload (roll %i)', (roll) => {
    const { a, ship, latch, advance, load } = alongside(roll);
    // Keep the lines taut beyond the normal boarding gap.
    const e = a.state().encounter!;
    const base = boardingOdds({ ...a.state(), encounter: { ...e, rush: undefined } });
    expect(latch.odds.chance).toBe(base.chance + patrol.rush.counterBonus);
    for (let i = 0; i < 50 && a.snapshot().patrol.battle!.gap <= patrol.boardGapM; i++) {
      const dx = ship.ship.pos.x - e.pos.x,
        dz = ship.ship.pos.z - e.pos.z;
      ship.ship = moored({ x: e.pos.x + dx * 1.05, z: e.pos.z + dz * 1.05 }, 8);
    }
    expect(a.snapshot().patrol.battle!.gap).toBeGreaterThan(patrol.boardGapM);
    expect(order(a, 'board').ok).toBe(true);
    expect(a.snapshot().patrol.battle).toMatchObject({ rush: null, grapple: { roll, chance: latch.odds.chance } });
    expect(order(a, 'cut').ok).toBe(false);
    advance(3);
    a.persist();
    const b = load();
    expect(b.state().encounter?.grapple).toEqual(a.state().encounter?.grapple);
    advance(patrol.boardSec - 2.9, b);
    const c = load();
    expect(c.loadProblem).toBeNull();
    expect(order(c, 'board').ok).toBe(false);
    if (roll === 1) {
      expect(c.state()).toMatchObject({
        encounter: { event: 'captured', outcome: 'victory' },
        hold: { wine: 16 },
        purseMinor: start.purseMinor + patrol.captureMinor,
        captain: { victories: 1 },
      });
      advance(9, c);
      expect(load().state().hold).toEqual({ wine: 16 });
    } else {
      expect(c.state().encounter).toMatchObject({ event: 'repelled', outcome: null, wounded: 2 });
      expect(c.state().encounter!.retryAt! - c.state().encounter!.eventAt).toBe(patrol.retrySec);
      expect(c.state().hold).toEqual({});
      expect(c.state().purseMinor).toBe(start.purseMinor);
    }
  });

  it('restores a latch and applies the ignored rush once, with a recorded cause and a boarding delay', () => {
    const { a, advance, load } = alongside();
    const before = a.snapshot().patrol.hull;
    advance(2.5);
    a.persist();
    const b = load();
    expect(b.snapshot().patrol.battle).toEqual(a.snapshot().patrol.battle);
    advance(2.4, b);
    expect(b.snapshot().patrol.hull).toBe(before);
    advance(0.2, b);
    const c = load();
    expect(c.snapshot().patrol).toMatchObject({
      hull: before - patrol.rush.hullCost,
      battle: {
        event: 'overrun',
        rush: null,
        wounded: 1,
        lastLoss: { cause: 'overrun', amount: patrol.rush.hullCost },
      },
    });
    expect(order(c, 'board').ok).toBe(false);
    expect(order(c, 'cut').ok).toBe(false);
    advance(2, c);
    expect(c.snapshot().patrol.hull).toBe(before - patrol.rush.hullCost);
  });

  it('uses the normal defeat settlement exactly once on loss of the last hull point', () => {
    const { a, storage, advance, load } = alongside();
    const captain = { ...a.state().captain, damage: { 'hero-merchant': patrol.hull - 7 } };
    storage.setItem(SAVE_KEY, serializeSave({ ...a.state(), captain, hold: { wine: 6 } }));
    const b = load();
    advance(5.1, b);
    const c = load();
    expect(c.state()).toMatchObject({
      encounter: { event: 'overrun', amount: 7, outcome: 'defeat', plunder: { wine: 2 } },
      hold: { wine: 4 },
    });
    expect(c.snapshot().patrol.hull).toBe(patrol.rescueHull);
    expect(order(c, 'cut').ok).toBe(false);
    advance(9, c);
    expect(load().state()).toMatchObject({ encounter: null, hold: { wine: 4 } });
  });

  it.each(['bribe', 'escape', 'sink'] as const)(
    'clears the rush on %s and keeps the result across reload',
    (choice) => {
      const { a, latch, ship, advance, load, storage } = alongside();
      if (choice === 'bribe') {
        expect(a.battle({ action: 'bribe', id: latch.id, revision: latch.revision }).ok).toBe(true);
      } else if (choice === 'escape') {
        ship.ship = moored({ x: patrol.centre.x + 400, z: patrol.centre.z });
        advance(0.05);
      } else {
        const encounter = { ...a.state().encounter!, enemy: patrol.deckDamage };
        storage.setItem(SAVE_KEY, serializeSave({ ...a.state(), encounter }));
        expect(order(load(), 'deck').ok).toBe(true);
      }
      const b = load();
      expect(b.snapshot().patrol.battle).toMatchObject({
        outcome: choice === 'sink' ? 'victory' : 'escaped',
        rush: null,
      });
      expect(order(b, 'cut').ok).toBe(false);
      advance(9, b);
      expect(b.snapshot().patrol.cooldownSec).toBe(choice === 'sink' ? patrol.respawnSec - 9 : 45);
    },
  );

  it('rejects invalid timers, overlapping stages and contradictory save states', () => {
    const { a } = alongside();
    const e = a.state().encounter!;
    for (const fields of [
      { rush: null },
      { rush: { stage: 'fake', until: e.elapsed + 1 } },
      { rush: { stage: 'latched', until: e.elapsed } },
      { rush: { stage: 'latched', until: e.elapsed + 6 } },
      { rush: { stage: 'approach', until: e.elapsed + 10 } },
      { rush: { stage: 'latched', until: 'soon' } },
      { rushEndedAt: e.elapsed },
      { rush: undefined, rushEndedAt: e.elapsed + 1 },
      { boardAt: e.elapsed + 2 },
      { retryAt: e.elapsed + 2 },
      { outcome: 'escaped' },
      { event: 'cut' },
      { lastLoss: { cause: 'overrun', at: e.elapsed, amount: 1 } },
    ]) {
      const raw = JSON.stringify({ ...a.state(), encounter: { ...e, ...fields } });
      expect(parseSave(data, raw).save).toBeNull();
    }
  });
});
