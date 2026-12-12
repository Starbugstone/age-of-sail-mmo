import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { boardingOdds, crewStrength } from './boarding';
import { hullContact } from './hullContact';
import { advanceBattle, commandBattle, orders, type Order } from './encounter';
import { patrol } from './patrol';
import { MAX_MINOR } from './data';
import { freshSave } from './rules';
import { parseSave, serializeSave } from './save';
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
