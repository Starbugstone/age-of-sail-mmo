import { describe, expect, it } from 'vitest';
import { sweepsOrdered, type ShipMotionState } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip } from '@aos/sailing-model';
import tuning from '@shared/data/pve/kraken.json';
import { Battle, type BattleReading } from './battle';
import { IMPACT_SEC } from './choreography';
import { hullPull } from './grip';
import { battery } from '../gunnery/drill';

const atRest: ShipMotionState = {
  pos: { x: -177600, z: 788800 },
  headingRad: 0,
  sails: 'furled',
  sailFill: 0,
  speedMs: 0,
  yawRateRadS: 0,
  grounded: false,
};
const conditions = {
  hull: HULLS['hero-merchant']!,
  wind: { fromRad: 1.75, speedMs: 5.1 },
  loadFraction: battery.reduce((kg, p) => kg + p.gun.massKg * 2, 0) / 120000,
};
function rehearsal(seed?: number) {
  let ship = atRest;
  const battle = new Battle(ship, seed);
  function run(seconds: number, rudder = 0, sails: ShipMotionState['sails'] = 'furled', rowing = false) {
    for (let i = 0; i < Math.round(seconds / FIXED_STEP_SEC); i++) {
      const next = stepShip(
        ship,
        { sails, rudder, rowing },
        { ...conditions, backOars: sails === 'furled' && !rowing && !sweepsOrdered(ship.rowing) },
        FIXED_STEP_SEC,
      );
      ship = battle.step(ship, next);
    }
    return battle.read();
  }
  return { battle, run };
}

describe('Kraken hunting grounds', () => {
  it('only threatens after a full warning, and making way clears the committed strike', () => {
    const { battle, run } = rehearsal();
    expect(battle.order('brace')).toBe(false);
    expect(run(9.4).warning).toBeNull();
    const warning = run(0.1);
    expect(warning.warning).toBe('slam');
    expect(warning.impactSec).toBeCloseTo(IMPACT_SEC - 9.5);
    expect(warning.threatened).toBe(true);
    expect(run(7.933).hull).toBe(100);
    expect(run(1 / 30).hull).toBe(75);
    expect(run(3).hull).toBe(75);
    const dodge = rehearsal();
    dodge.run(9.5);
    const point = dodge.battle.anchor;
    const sailed = dodge.run(8.5, 0, 'full');
    expect(dodge.battle.anchor).toBe(point);
    expect(sailed.hull).toBe(100);
    expect(sailed.notice).toMatch(/Clear/);
  });
  it('offers a brace only when it covers the blow and completes repairs under way', () => {
    const { battle, run } = rehearsal();
    // Too early and the crew would let go before the arm comes down.
    expect(run(10)).toMatchObject({ warning: 'slam', canBrace: false, braceIn: 3 });
    expect(battle.order('brace')).toBe(false);
    expect(run(2.4)).toMatchObject({ canBrace: false, braceIn: 1 });
    expect(battle.read().impactSec).toBeGreaterThan(tuning.ship.braceSec);
    expect(run(0.1)).toMatchObject({ canBrace: true, braceIn: 0 });
    const first = rehearsal();
    first.run(12.5);
    expect(first.battle.order('brace')).toBe(true);
    expect(first.battle.order('brace')).toBe(false);
    expect(first.run(5.5).hull).toBe(93);
    expect(run(5.5).hull).toBe(75);
    expect(battle.order('repair')).toBe(true);
    expect(battle.order('repair')).toBe(false);
    expect(run(6).hull).toBe(75);
    expect(run(1, 0, 'reefed')).toMatchObject({ hull: 99, repairs: 2 });
    const late = rehearsal();
    late.run(15);
    late.battle.order('brace');
    expect(late.run(3).hull).toBe(93);
    expect(late.battle.order('repair')).toBe(false);
  });
  it('spends ammunition on firing, then resolves the ripple in flight and reloads the two banks separately', () => {
    const { battle, run } = rehearsal();
    expect(battle.order('fire')).toBe(false);
    run(4);
    expect(battle.order('fire')).toBe(false);
    let s = battle.read();
    for (let i = 0; i < 50 && !s.canFire; i++) s = run(0.1, -1);
    expect(s.side).toBe('starboard');
    expect(battle.order('fire')).toBe(true);
    expect(battle.order('fire')).toBe(false);
    expect(battle.read()).toMatchObject({ shot: tuning.ship.rounds - 3, strength: tuning.strength, hits: 0 });
    expect(run(0.4).hits).toBe(1);
    expect(run(0.5)).toMatchObject({
      hits: 3,
      strength: tuning.strength - 14,
      starboard: { ready: 0 },
      port: { ready: 3 },
    });
    expect(run(22).starboard.ready).toBe(2);
    expect(run(8).starboard.ready).toBe(3);
  });
  it('distinguishes a grip from a diving surge, interrupts repairs, and never tricks an idle ship into retreat', () => {
    const { battle, run } = rehearsal();
    let s = run(40);
    expect(s.warning).toBe('grab');
    expect(battle.order('repair')).toBe(true);
    s = run(s.impactSec + 0.1);
    expect(s).toMatchObject({ hull: 57, repairs: 3, repair: 0, grip: 5 });
    expect(battle.hold!.until - battle.hold!.start).toBeCloseTo(5);
    expect(run(1, 0, 'full').edge).toBe(s.edge);
    expect(run(5).grip).toBe(0);
    s = run(21);
    while (s.wave < 4 && !s.warning) s = run(0.1);
    expect(s.warning).toBe('dive');
    expect(run(s.impactSec + 0.1).hull).toBe(27);
    expect(run(120)).toMatchObject({ outcome: 'sunk', hull: 0, prize: 0 });
    expect(battle.order('repair')).toBe(false);
    expect(run(100).edge).toBeGreaterThan(600);
  });
  it('only catches an unbraced ship and leaves the wash at its last held position', () => {
    const braced = rehearsal();
    braced.run(braced.run(40).impactSec - 1);
    expect(braced.battle.order('brace')).toBe(true);
    expect(braced.run(2).grip).toBe(0);
    expect(braced.battle.hold).toBeUndefined();
    const { battle, run } = rehearsal();
    const warning = run(40);
    run(warning.impactSec + 0.1);
    const heading = battle.hold!.headingRad;
    run(4.95, 1);
    expect(battle.hold!.headingRad).not.toBe(heading);
    const contact = { ...battle.hold! };
    const free = run(0.9, -1, 'full');
    expect(free.grip).toBe(0);
    expect(battle.hold).toEqual(contact);
  });
  it('loads the rail facing the Kraken and rebounds from the actual load on release', () => {
    const position = atRest.pos;
    const wrist = { x: position.x + 10, z: position.z };
    const contact = { position, headingRad: 0, wrist, start: 1, until: 1.75 };
    const pull = (headingRad: number, now: number, origin = position) =>
      hullPull({ ...contact, headingRad }, now, wrist, conditions.hull, origin);
    const caught = pull(0, 1.75)!;
    expect(caught.roll).toBeGreaterThan(0.18);
    expect(caught.heave).toBeLessThan(-0.5);
    expect(caught.x).toBe(conditions.hull.beamM / 2);
    expect(caught.x + caught.dx).toBe(10);
    expect(pull(Math.PI, 1.75)!.roll).toBeCloseTo(-caught.roll);
    expect(pull(Math.PI / 2, 1.75)!.pitch).toBeLessThan(0);
    expect(pull(0, 1.75, { x: position.x - 600, z: position.z })!.x).toBeCloseTo(caught.x + 600);
    expect(pull(0, 1.7501)!.roll).toBeCloseTo(caught.roll, 5);
    expect(pull(0, 2.65)!.roll).toBeLessThan(0);
    expect(pull(0, 3.2)).toBeUndefined();
  });
  it.each(['during the warning', 'while held'])('breaks a grab with a broadside %s', (timing) => {
    const { battle, run } = rehearsal();
    let s = run(29);
    for (let i = 0; i < 100; i++) s = run(0.1, Math.max(-1, Math.min(1, s.error / 10)));
    expect(s).toMatchObject({ wave: 2, warning: 'grab', canFire: true, hull: 75 });
    const caught = timing === 'while held';
    if (caught) {
      s = run(s.impactSec + 1);
      expect(s.grip).toBeGreaterThan(0);
      expect(s.hull).toBe(57);
    }
    expect(battle.order('fire')).toBe(true);
    expect(run(0.2).broken).toBe(false);
    expect(run(0.6)).toMatchObject({ broken: true, grip: 0, hits: 3, canBrace: false });
    if (caught) expect(battle.staging().holdUntil).toBeCloseTo(battle.staging().releasedAt!);
    else expect(battle.hold).toBeUndefined();
    expect(battle.staging().recoil).toBeGreaterThan(0.5);
    expect(run(8)).toMatchObject({ grip: 0, hull: caught ? 57 : 75 });
    expect(battle.staging().recoil).toBe(0);
  });
  it.each(['sailing', 'rowing'])(
    'escapes by %s across the original boundary even as the Kraken changes position',
    (mode) => {
      const { battle, run } = rehearsal();
      const centre = battle.centre;
      const first = battle.anchor;
      let s = run(31, 0, mode === 'sailing' ? 'full' : 'furled', mode === 'rowing');
      expect(battle.anchor).not.toEqual(first);
      expect(battle.centre).toEqual(centre);
      expect(s.outcome).toBeNull();
      while (!s.outcome && s.elapsed < 240) s = run(1, 0, mode === 'sailing' ? 'full' : 'furled', mode === 'rowing');
      expect(s).toMatchObject({ outcome: 'escaped', edge: 0, prize: 0 });
      expect(run(60).hull).toBe(s.hull);
    },
  );
  it('replays a multi-minute fight with the true helm, volleys and repairs and gives a local reward only on victory', () => {
    function duel(seed: number) {
      const { battle, run } = rehearsal(seed);
      let s: BattleReading = battle.read();
      let broken = false;
      let furious = false;
      for (let i = 0; i < 6000 && !s.outcome; i++) {
        if (s.warning === 'grab' && s.canFire) battle.order('fire');
        else if (s.canBrace && s.impactSec <= 2) battle.order('brace');
        else if (s.canFire && (!s.warning || s.impactSec > 3)) battle.order('fire');
        else if (s.canRepair && !s.warning && s.hull < 76) battle.order('repair');
        if (s.broken) broken = true;
        if (s.furious) furious = true;
        const turn = s.error / 10;
        s = run(0.1, Math.max(-1, Math.min(1, turn)));
      }
      return {
        elapsed: s.elapsed,
        prize: s.prize,
        outcome: s.outcome,
        hits: s.hits,
        shot: s.shot,
        hull: s.hull,
        broken,
        furious,
      };
    }
    const finish = duel(tuning.seed);
    expect(finish).toMatchObject({ outcome: 'victory', prize: tuning.practicePrize, furious: true });
    expect(finish.elapsed).toBeGreaterThan(180);
    expect(finish.elapsed).toBeLessThan(540);
    expect(finish.shot + finish.hits).toBeGreaterThanOrEqual(tuning.ship.rounds - 2);
    expect(duel(tuning.seed)).toEqual(finish);
    expect(duel(45)).not.toEqual(finish);
  });
});
