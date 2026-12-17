import { describe, expect, it } from 'vitest';
import { knotsToMs, type ShipMotionState, type WorldQuery } from '@aos/contracts';
import {
  apparentWind,
  windHeel,
  FIXED_STEP_SEC,
  HULLS,
  LocalShipSimulator,
  passageTarget,
  polarFactor,
  sailingWind,
  sailingWindMs,
  stepShip,
  shallowest,
  resolvePair,
} from './index';
import voyage from '@shared/data/sailing/voyage.json';

const hull = HULLS['hero-merchant']!;
const start: ShipMotionState = {
  pos: { x: 0, z: 0 },
  headingRad: 0,
  speedMs: 0,
  yawRateRadS: 0,
  sails: 'full',
  sailFill: 0,
  grounded: false,
};
const sea: WorldQuery = { bounds: { minX: -1e5, minZ: -1e5, maxX: 1e5, maxZ: 1e5 }, elevationAt: () => -50 };

function run(heading: number, windFrom: number, seconds: number): ShipMotionState {
  let s = { ...start, headingRad: heading };
  for (let i = 0; i < seconds * 30; i++) {
    s = stepShip(
      s,
      { rudder: 0, sails: 'full' },
      { hull, wind: { fromRad: windFrom, speedMs: 8 }, loadFraction: 0.5, world: sea },
      1 / 30,
    );
  }
  return s;
}

describe('sailing model baseline', () => {
  it('makes no way head to wind (no-go zone)', () => {
    expect(run(0, 0, 60).speedMs).toBeLessThan(0.05);
  });

  it('gathers way gradually on a beam reach without exceeding hull speed', () => {
    const early = run(Math.PI / 2, 0, 3).speedMs;
    const later = run(Math.PI / 2, 0, 120).speedMs;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(later);
    expect(later).toBeLessThanOrEqual(hull.maxSpeedMs);
  });

  it('stops at the shore instead of sailing onto land', () => {
    const coast: WorldQuery = { ...sea, elevationAt: (_x, z) => (z > 100 ? 5 : -50) };
    let s: ShipMotionState = { ...start, speedMs: 4 };
    for (let i = 0; i < 30 * 60; i++) {
      s = stepShip(
        s,
        { rudder: 0, sails: 'full' },
        { hull, wind: { fromRad: Math.PI, speedMs: 8 }, loadFraction: 0, world: coast },
        1 / 30,
      );
    }
    expect(s.pos.z).toBeLessThanOrEqual(100);
    expect(s.grounded).toBe(true);
  });

  it('is independent of render frame rate', () => {
    const cond = { hull, wind: { fromRad: 0, speedMs: 8 }, loadFraction: 0.3, world: sea };
    const input = { rudder: 0.4, sails: 'full' as const };
    const a = new LocalShipSimulator({ ...start, headingRad: 1.5 });
    const b = new LocalShipSimulator({ ...start, headingRad: 1.5 });
    for (let i = 0; i < 600; i++) a.advance(1 / 60, input, cond); // 10 s at 60 fps
    for (let i = 0; i < 144; i++) b.advance(1 / 14.4, input, cond); // 10 s at 14.4 fps
    expect(b.authoritative().pos.x).toBeCloseTo(a.authoritative().pos.x, 6);
    expect(b.authoritative().headingRad).toBeCloseTo(a.authoritative().headingRad, 9);
  });
});

describe('sailing wind', () => {
  const { sailingWindFloorMs: floor, sailingWindFullMs: full } = voyage;

  it('lifts light air to the floor and fades the lift out by the full-wind speed', () => {
    expect(sailingWindMs(0)).toBe(floor);
    expect(sailingWindMs(-3)).toBe(floor);
    expect(sailingWindMs(full)).toBeCloseTo(full, 12);
    expect(sailingWindMs(full + 5)).toBe(full + 5);
    // The screenshot case: 3.7 kn observed drives the sails like about 10.9 kn.
    expect(sailingWindMs(knotsToMs(3.7)) / knotsToMs(1)).toBeCloseTo(10.9, 1);
    let previous = -1;
    for (let ms = 0; ms <= 40; ms += 0.25) {
      const lifted = sailingWindMs(ms);
      expect(lifted).toBeGreaterThan(previous);
      expect(lifted).toBeGreaterThanOrEqual(ms);
      previous = lifted;
    }
  });

  it('keeps direction and gust and only changes speed', () => {
    const wind = { fromRad: 1.2, speedMs: 2, gust: 1.1 };
    expect(sailingWind(wind)).toEqual({ fromRad: 1.2, speedMs: sailingWindMs(2), gust: 1.1 });
  });

  it('gives a brig in a flat calm steerage way on a reach, but nothing in the no-go sector', () => {
    const hull = HULLS['hero-merchant']!;
    const calm = { hull, wind: { fromRad: 0, speedMs: 0 }, loadFraction: 0 };
    expect(passageTarget(calm, 'full', polarFactor(hull, Math.PI / 2))).toBeCloseTo(0.65 * floor, 12);
    expect(passageTarget(calm, 'full', polarFactor(hull, 0.3))).toBe(0);
  });
});

describe('apparent wind', () => {
  it('heels to leeward on a fast reach and rights as sail comes off', () => {
    const reach = (speed: number, side = 1) =>
      apparentWind({ fromRad: (side * Math.PI) / 2, speedMs: knotsToMs(18) }, 0, speed);
    const assisted = sailingWind({ fromRad: 1.5 * Math.PI, speedMs: knotsToMs(18) });
    expect(windHeel(apparentWind(assisted, 0, 6), 1)).toBeCloseTo(0.205, 3);
    const heel = windHeel(reach(6), 1);
    expect(heel).toBeLessThan(-0.15);
    expect(heel).toBeLessThan(windHeel(reach(2), 1));
    expect(windHeel(reach(6, -1), 1)).toBeCloseTo(-heel);
    expect(windHeel(reach(6), 0.5)).toBeCloseTo(heel / 2);
    expect(windHeel(reach(6), 0)).toBeCloseTo(0);
    expect(windHeel({ relRad: Math.PI / 2, speedMs: 30 }, 1)).toBeCloseTo(-0.23);
  });

  it('adds a head wind from boat speed', () => {
    // True wind from due east (beam, starboard) at 5 m/s, sailing north at 5 m/s.
    const a = apparentWind({ fromRad: Math.PI / 2, speedMs: 5 }, 0, 5);
    expect(a.speedMs).toBeCloseTo(Math.SQRT2 * 5);
    expect(a.relRad).toBeCloseTo(Math.PI / 4); // drawn forward to 45° on the starboard bow
  });
});

describe('merchant handling', () => {
  const reach = { ...start, headingRad: Math.PI / 2 };
  function sail(
    initial: ShipMotionState,
    seconds: number,
    rudder: number,
    sails: ShipMotionState['sails'],
    loadFraction: number,
    windMs = 8,
  ) {
    let state = initial;
    for (let i = 0; i < seconds * 30; i++)
      state = stepShip(state, { rudder, sails }, { hull, wind: { fromRad: 0, speedMs: windMs }, loadFraction }, 1 / 30);
    return state;
  }
  it.each([13, 18])('gets under way on a broad reach in a %i kn breeze', (knots) => {
    const broad = { ...start, headingRad: (2 * Math.PI) / 3 };
    const wind = knotsToMs(knots);
    const cruise = sail(broad, 90, 0, 'full', 0.5, wind);
    expect(cruise.speedMs).toBeGreaterThanOrEqual(knotsToMs(9));
    expect(cruise.speedMs).toBeLessThanOrEqual(knotsToMs(12));
    expect(sail(broad, 6, 0, 'full', 0.5, wind).speedMs).toBeLessThan(0.8 * cruise.speedMs);
    expect(sail(broad, 10, 0, 'full', 0.5, wind).speedMs).toBeGreaterThan(0.8 * cruise.speedMs);
    const running = sail({ ...start, headingRad: Math.PI }, 90, 0, 'full', 0.5, wind);
    const close = sail({ ...start, headingRad: (50 * Math.PI) / 180 }, 90, 0, 'full', 0.5, wind);
    // From 18 kn the lifted sailing wind (sailingWindMs) holds both reaches at hull speed.
    if (knots < 18) expect(running.speedMs).toBeLessThan(cruise.speedMs);
    else expect(running.speedMs).toBeCloseTo(cruise.speedMs, 6);
    expect(close.speedMs).toBeLessThan(0.7 * running.speedMs);
    const next = sail(cruise, 1, 0, 'full', 0.5, wind);
    const groundSpeed = Math.hypot(next.pos.x - cruise.pos.x, next.pos.z - cruise.pos.z);
    expect(groundSpeed).toBeGreaterThan(19);
    expect(groundSpeed).toBeLessThan(26);
    const quarter = broad.headingRad + Math.PI / 2;
    expect(sail(cruise, 6, 1, 'full', 0.5, wind).headingRad).toBeLessThan(quarter);
    expect(sail(cruise, 8, 1, 'full', 0.5, wind).headingRad).toBeGreaterThan(quarter);
    const slowTurn = sail(broad, 2, 1, 'furled', 0.5, wind);
    expect(slowTurn.headingRad - broad.headingRad).toBeLessThan(
      0.1 * (sail(cruise, 2, 1, 'full', 0.5, wind).headingRad - cruise.headingRad),
    );
  });
  it('gathers steerage on both close-hauled courses used by the lab pilot', () => {
    // The pilot flags destinations inside 42° and steers 44.1° on either tack.
    for (const side of [-1, 1]) {
      expect(run((side * 42.5 * Math.PI) / 180, 0, 90).speedMs).toBeGreaterThan(0.6);
      expect(run((side * 44.1 * Math.PI) / 180, 0, 90).speedMs).toBeGreaterThan(1);
    }
  });
  it('makes a tack on existing way, loses speed in irons, and fills on the opposite tack', () => {
    const close = { ...reach, headingRad: Math.PI / 3, speedMs: 3 };
    const turning = sail(close, 1, -1, 'full', 0.4);
    expect(turning.headingRad).toBeGreaterThan(close.headingRad - hull.maxYawRateRadS);
    let ship = turning;
    let crossed = false;
    for (let tick = 0; tick < 30 * 40; tick++) {
      const previous = ship;
      ship = sail(previous, 1 / 30, -1, 'full', 0.4);
      if (ship.headingRad > previous.headingRad) {
        crossed = true;
        expect(ship.speedMs).toBeGreaterThan(0.5);
        expect(ship.speedMs).toBeLessThan(close.speedMs);
        expect(ship.sailFill).toBeLessThan(0.2);
      }
      if (crossed && ship.headingRad < 2 * Math.PI - Math.PI / 3 && ship.sailFill > 0.9) break;
    }
    expect(crossed).toBe(true);
    expect(Math.sin(ship.headingRad)).toBeLessThan(0);
    expect(ship.sailFill).toBeGreaterThan(0.9);
  });
  it('retains way with bare poles and reduces acceleration and steering response under load', () => {
    const drifting = sail({ ...reach, speedMs: 3 }, 10, 0, 'furled', 1).speedMs;
    expect(drifting).toBeGreaterThan(0.7);
    expect(drifting).toBeLessThan(1);
    expect(sail(reach, 12, 0, 'full', 1).speedMs).toBeLessThan(sail(reach, 12, 0, 'full', 0).speedMs);
    expect(sail({ ...reach, speedMs: 3 }, 2, 1, 'full', 1).yawRateRadS).toBeLessThan(
      sail({ ...reach, speedMs: 3 }, 2, 1, 'full', 0).yawRateRadS,
    );
    expect(sail(reach, 120, 0, 'reefed', 0.5).speedMs).toBeLessThan(sail(reach, 120, 0, 'full', 0.5).speedMs);
    expect(sail(reach, 120, 0, 'reefed', 0.5, 23).speedMs).toBeGreaterThan(
      sail(reach, 120, 0, 'full', 0.5, 23).speedMs,
    );
  });
});

describe('hull contact', () => {
  const dt = 1 / 30;
  const coast = { ...sea, elevationAt: (_x: number, z: number) => z - 100 };
  const cond = { hull, wind: { fromRad: 4, speedMs: 10 }, loadFraction: 0, world: coast };
  const helm = { rudder: 0, sails: 'full' } as const;
  it('stops bow-first, scrapes, then refloats while turning', () => {
    let s = { ...start, pos: { x: 0, z: 78 }, speedMs: 5 };
    let scraped = false;
    for (let i = 0; i < 5000 && !s.grounded; i++) {
      s = stepShip(s, helm, cond, dt);
      expect(s.pos.z + 15).toBeLessThanOrEqual(100 - hull.draftEmptyM);
      scraped ||= !!s.scraping;
    }
    expect(scraped).toBe(true);
    expect(s.grounded).toBe(true);
    expect(s.speedMs).toBe(0);
    for (let i = 0; i < 7000 && Math.sin(s.headingRad) >= 0 && s.headingRad < 2.8; i++)
      s = stepShip(s, { ...helm, rudder: 1 }, cond, dt);
    for (let i = 0; i < 900; i++) s = stepShip(s, helm, cond, dt);
    expect(s.grounded).toBe(false);
    expect(s.pos.z).toBeLessThan(77);
  });
  const beach = { ...sea, elevationAt: (_x: number, z: number) => 0.035 * z - 5 };
  const wall = { ...sea, elevationAt: (_x: number, z: number) => (z >= 100 ? 2 : -40) };
  // Five knots onto a gently shelving beach, followed by the approach-land journey's 160° turn.
  function shoreTrial(world: WorldQuery) {
    const conditions = { ...cond, loadFraction: 0.5, world };
    let ship: ShipMotionState = { ...start, speedMs: knotsToMs(5) };
    let contactTick = -1;
    let groundedTick = -1;
    let centredTick = -1;
    const transitions: number[] = [];
    for (let tick = 1; tick <= 900 / dt; tick++) {
      const wasGrounded = ship.grounded;
      const rudder = groundedTick >= 0 && centredTick < 0 ? 1 : 0;
      ship = stepShip(ship, { ...helm, rudder }, conditions, dt);
      if (contactTick < 0 && ship.scraping) contactTick = tick;
      if (groundedTick < 0 && ship.grounded) groundedTick = tick;
      if (ship.grounded !== wasGrounded) transitions.push(tick * dt);
      if (rudder && ship.headingRad >= (160 * Math.PI) / 180) centredTick = tick;
      if (centredTick >= 0 && (tick - centredTick) * dt >= 60) break;
    }
    return { contactTick, groundedTick, centredTick, transitions, ship };
  }

  it('grounds within ten seconds of the first scrape on a shelving beach', () => {
    const { contactTick, groundedTick } = shoreTrial(beach);
    expect(contactTick).toBeGreaterThan(0);
    expect(groundedTick).toBeGreaterThanOrEqual(contactTick);
    expect((groundedTick - contactTick) * dt).toBeLessThan(10);
  });

  it.each([
    ['shelving beach', beach],
    ['vertical bank', wall],
  ] as const)('refloats once while working free of a %s, with no transition under five seconds', (_name, world) => {
    const { transitions, centredTick, ship } = shoreTrial(world);
    expect(centredTick).toBeGreaterThan(0);
    expect(transitions).toHaveLength(2);
    expect(transitions[1]! - transitions[0]!).toBeGreaterThanOrEqual(5);
    expect(ship.grounded).toBe(false);
    expect(ship.speedMs).toBeGreaterThan(knotsToMs(0.5));
  });

  it.each([
    ['beach', beach],
    ['vertical bank', wall],
  ] as const)('stays stopped against a %s under full sail', (_name, world) => {
    const conditions = { ...cond, loadFraction: 0.5, world };
    let ship: ShipMotionState = { ...start, speedMs: knotsToMs(5) };
    for (let tick = 0; tick < 120 / dt && !ship.grounded; tick++) ship = stepShip(ship, helm, conditions, dt);
    expect(ship.grounded).toBe(true);
    const stoppedAt = ship.pos;
    for (let tick = 0; tick < 10 / dt; tick++) {
      ship = stepShip(ship, helm, conditions, dt);
      expect(ship.grounded).toBe(true);
      expect(ship.speedMs).toBe(0);
      expect(ship.pos).toEqual(stoppedAt);
    }
  });

  it('retains tangential travel at a glancing contact without entering the bank', () => {
    let s = { ...start, pos: { x: 0, z: 91 }, headingRad: 1.2, speedMs: 5 };
    let first = NaN;
    for (let i = 0; i < 200; i++) {
      s = stepShip(s, helm, { ...cond, world: wall }, dt);
      expect(shallowest(wall, hull, s.pos, s.headingRad).depth).toBe(40);
      if (s.scraping && Number.isNaN(first)) first = s.pos.x;
    }
    expect(s.pos.x - first).toBeGreaterThan(0.5);
  });
  it('marks a pier scrape without grounding and clears it when the hull stops pressing forward', () => {
    const pier = { ...sea, obstructionAt: (_x: number, z: number) => (z > 15 ? 0.2 : -Infinity) };
    const hit = stepShip({ ...start, speedMs: 3 }, helm, { ...cond, world: pier }, dt);
    expect(hit).toMatchObject({
      speedMs: 0,
      pos: start.pos,
      scraping: true,
      pierContact: true,
      grounded: false,
      clearanceM: 50 - hull.draftEmptyM,
    });
    const released = stepShip(hit, { rudder: 0, sails: 'furled' }, { ...cond, world: pier }, dt);
    expect(released.scraping).toBe(false);
    expect(released.pierContact).toBeUndefined();
  });
  it('clears a carried pier flag even when the keel still scrapes during anchored drift', () => {
    const anchored: ShipMotionState = {
      ...start,
      scraping: true,
      pierContact: true,
      anchor: { phase: 'holding', point: { x: 0, z: 15 }, weighRemainingSec: 0 },
    };
    const shelf = { ...sea, elevationAt: () => -(hull.draftEmptyM + 0.05) };
    const scrape = stepShip(anchored, helm, { ...cond, world: shelf }, dt);
    expect(scrape.scraping).toBe(true);
    expect(scrape.grounded).toBe(false);
    expect(scrape.pierContact).toBeUndefined();
  });
  it.each(Object.values(HULLS))('separates two $id hulls meeting head-on at maximum speed', (hull) => {
    const conditions = { hull, wind: { fromRad: Math.PI / 2, speedMs: 12 }, loadFraction: 0, world: sea };
    const run = () => {
      let a = { ...start, pos: { x: 0, z: -25 }, speedMs: hull.maxSpeedMs };
      let b = { ...a, pos: { x: 0, z: 25 }, headingRad: Math.PI };
      const body = (id: string, state: ShipMotionState) => ({ id, hull, draft: hull.draftEmptyM, state });
      let hit = false;
      for (let i = 0; i < 180; i++) {
        a = stepShip(a, helm, conditions, dt);
        b = stepShip(b, helm, conditions, dt);
        const pair = resolvePair(body('a', a), body('b', b), sea);
        if (pair) {
          const reverse = resolvePair(body('b', b), body('a', a), sea)!;
          expect(reverse[1].pos.z).toBeCloseTo(pair[0].pos.z, 9);
          expect(pair[0].pos.z - a.pos.z).toBeCloseTo(b.pos.z - pair[1].pos.z, 9);
          [a, b] = pair;
          hit = true;
        }
        expect(b.pos.z - a.pos.z).toBeGreaterThanOrEqual(hull.lengthM - 1e-8);
      }
      expect(hit).toBe(true);
      return [a, b];
    };
    expect(run()).toEqual(run());
  });
});

it('keeps the smaller ships quicker on the opening broad reach below their speed caps', () => {
  const wind = { fromRad: (260 * Math.PI) / 180, speedMs: knotsToMs(13) };
  function cruise(id: string) {
    const conditions = { hull: HULLS[id]!, wind, loadFraction: 0.5 };
    let ship = { ...start, headingRad: (20 * Math.PI) / 180 };
    for (let i = 0; i < 90 * 30; i++) ship = stepShip(ship, { rudder: 0, sails: 'full' }, conditions, 1 / 30);
    return ship.speedMs;
  }
  const trader = cruise('three-mast-trader');
  expect(cruise('lateen-coaster')).toBeGreaterThan(trader * 1.05);
  expect(trader).toBeGreaterThan(cruise('hero-merchant') * 1.05);
});

describe('empty and laden handling on a 12 m/s beam reach', () => {
  const wind = { fromRad: 1.5 * Math.PI, speedMs: 12 };
  function trial(vessel: typeof hull, loadFraction: number) {
    const conditions = { hull: vessel, wind, loadFraction, world: sea };
    const helm = { rudder: 0, sails: 'full' } as const;
    let s = start,
      atTen = 0;
    for (let i = 1; i <= 18000; i++) {
      s = stepShip(s, helm, conditions, 1 / 30);
      if (i === 300) atTen = s.speedMs;
    }
    const startX = s.pos.x,
      steady = s.speedMs;
    let quarter = 0,
      retained = 0,
      diameter = 0;
    for (let i = 1; i < 6000; i++) {
      const before = s;
      s = stepShip(s, { ...helm, rudder: 1 }, conditions, 1 / 30);
      // Measure actual chart travel as well as the speed through the water.
      if (s.headingRad <= Math.PI / 2) {
        const travelled = Math.hypot(s.pos.x - before.pos.x, s.pos.z - before.pos.z);
        expect(travelled * 30).toBeGreaterThan(0.95 * steady * voyage.groundScale);
      }
      const timeAt = (angle: number) => (i - 1 + (angle - before.headingRad) / (s.headingRad - before.headingRad)) / 30;
      if (!quarter && s.headingRad >= Math.PI / 2) {
        quarter = timeAt(Math.PI / 2);
        retained = s.speedMs / steady;
      }
      if (s.headingRad >= Math.PI) {
        const f = (Math.PI - before.headingRad) / (s.headingRad - before.headingRad);
        diameter = before.pos.x + f * (s.pos.x - before.pos.x) - startX;
        break;
      }
    }
    return { steady, atTen, quarter, retained, diameter };
  }
  it.each([0, 1])('smaller hulls accelerate faster, turn sooner and need less sea room at load %i', (load) => {
    const coaster = trial(HULLS['lateen-coaster']!, load);
    const trader = trial(HULLS['three-mast-trader']!, load);
    const brig = trial(hull, load);
    for (const [small, large] of [
      [coaster, trader],
      [trader, brig],
    ] as const) {
      expect(small.atTen).toBeGreaterThan(large.atTen * 1.1);
      expect(small.steady).toBeGreaterThan(large.steady * 1.05);
      expect(small.quarter).toBeLessThan(large.quarter * 0.85);
      expect(small.diameter).toBeLessThan(large.diameter * 0.9);
    }
  });

  for (const vessel of Object.values(HULLS)) {
    it(vessel.name + ' has a moderate speed penalty and a wider tactical diameter', () => {
      const empty = trial(vessel, 0),
        full = trial(vessel, 1);
      expect(empty.steady).toBeCloseTo(vessel.maxSpeedMs, 4);
      expect(full.steady / empty.steady).toBeGreaterThan(0.85);
      expect(full.steady / empty.steady).toBeLessThan(0.92);
      expect(full.atTen).toBeLessThan(empty.atTen);
      expect(empty.quarter).toBeGreaterThan(0);
      expect(full.quarter).toBeGreaterThan(empty.quarter);
      expect(full.quarter / empty.quarter).toBeLessThan(1.4);
      // The wind alone would sustain capped speed all the way through this turn.
      expect(empty.retained).toBeGreaterThan(0.95);
      expect(full.retained).toBeLessThan(1);
      expect(full.retained).toBeGreaterThan(empty.retained);
      expect(empty.diameter).toBeGreaterThan(vessel.lengthM);
      expect(full.diameter).toBeGreaterThan(empty.diameter);
      console.info('handling trial', vessel.id, JSON.stringify({ empty, full }));
    });

    it.each([0, 1])(
      vessel.name + ' eases onto the helm, carries swing and recovers speed at load %i',
      (loadFraction) => {
        const conditions = { hull: vessel, wind, loadFraction };
        function steer(ship: ShipMotionState, seconds: number, rudder: number) {
          for (let i = 0; i < seconds / FIXED_STEP_SEC; i++) {
            ship = stepShip(ship, { sails: 'full', rudder }, conditions, FIXED_STEP_SEC);
          }
          return ship;
        }
        const cruise = steer(start, 90, 0);
        const fine = steer(cruise, 0.2, 0.2);
        expect(fine.yawRateRadS).toBeGreaterThan(0);
        expect(fine.yawRateRadS).toBeLessThan(0.75 * steer(cruise, 3, 0.2).yawRateRadS);
        const turning = steer(cruise, 3, 1);
        const released = steer(turning, 1, 0);
        expect(released.yawRateRadS).toBeGreaterThan(0);
        expect(released.yawRateRadS).toBeLessThan(0.25 * turning.yawRateRadS);
        const settled = steer(released, 10, 0);
        expect(settled.headingRad).toBeGreaterThan(released.headingRad);
        expect(settled.yawRateRadS).toBeCloseTo(0, 6);
        expect(settled.speedMs).toBeGreaterThan(turning.speedMs);
        expect(settled.speedMs).toBeLessThanOrEqual(cruise.speedMs);
      },
    );
  }
});

describe.each(Object.values(HULLS))('$name under oars', (vessel) => {
  const conditions = { hull: vessel, wind: { fromRad: 0, speedMs: 8 }, loadFraction: 0 };
  const full = { sails: 'full', rudder: 0 } as const;
  it('holds rowing speed through a hard turn under bare poles', () => {
    let ship: ShipMotionState = {
      ...start,
      speedMs: vessel.rowingSpeedMs,
      rowing: { phase: 'rowing', deployment: 1 },
    };
    for (let i = 0; i < 90; i++) {
      ship = stepShip(ship, { sails: 'furled', rudder: 1, rowing: true }, conditions, FIXED_STEP_SEC);
    }
    expect(ship.headingRad).toBeGreaterThan(0);
    expect(ship.speedMs).toBe(vessel.rowingSpeedMs);
  });

  it('gathers way head to wind, holds the hull speed and coasts when the sweeps are shipped', () => {
    let motion = stepShip(start, { ...full, rowing: true }, conditions, 1 / 30);
    expect(motion.speedMs).toBe(0);
    for (let i = 0; i < 3600; i++) motion = stepShip(motion, full, conditions, 1 / 30);
    expect(motion.pos.z).toBeGreaterThan(300);
    expect(motion.speedMs).toBeCloseTo(vessel.rowingSpeedMs, 6);
    expect(motion.speedMs).toBeGreaterThan(knotsToMs(1.5));
    expect(motion.speedMs).toBeLessThan(knotsToMs(3));
    const coasting = stepShip(motion, { ...full, rowing: false }, conditions, 1 / 30);
    expect(coasting.speedMs).toBeGreaterThan(0);
    expect(coasting.speedMs).toBeLessThan(motion.speedMs);
    motion = coasting;
    for (let i = 0; i < 3600; i++) motion = stepShip(motion, full, conditions, 1 / 30);
    expect(motion.rowing?.phase).toBe('stowed');
    expect(motion.speedMs).toBeLessThan(0.01);
  });
  it('answers helm from the first stroke, even in a dead calm with the sails furled', () => {
    const helm = { sails: 'furled', rudder: 1, rowing: true } as const;
    const calm = { ...conditions, wind: { fromRad: 0, speedMs: 0 }, loadFraction: 1 };
    let motion = stepShip(start, helm, calm, 1 / 30);
    expect(motion.headingRad).toBeGreaterThan(0);
    // Allow the five-second run-out before measuring ten seconds on the helm.
    for (let i = 0; i < 450; i++) motion = stepShip(motion, helm, calm, 1 / 30);
    expect(motion.headingRad).toBeGreaterThan(Math.PI / 6);
    expect(motion.speedMs).toBeLessThan(vessel.rowingSpeedMs);
  });
});

describe('sweep orders on the fixed clock', () => {
  const conditions = { hull, wind: { fromRad: 0, speedMs: 0 }, loadFraction: 0 };
  const bare = { sails: 'furled', rudder: 0 } as const;
  const dt = 1 / 30;
  function ticks(sim: LocalShipSimulator, count: number) {
    for (let i = 0; i < count; i++) sim.advance(dt, bare, conditions);
    return sim.authoritative();
  }
  it('backs the same deployment up on reversal and respects repeated orders', () => {
    const sim = new LocalShipSimulator(start);
    sim.setRowing(true);
    ticks(sim, 90);
    sim.setRowing(true);
    const before = sim.authoritative().rowing!;
    expect(before.deployment).toBeCloseTo(0.6, 9);
    sim.setRowing(false);
    expect(sim.authoritative().rowing).toEqual({ phase: 'shipping', deployment: before.deployment });
    const partial = ticks(sim, 27).rowing!;
    expect(partial.deployment).toBeCloseTo(0.4, 9);
    sim.setRowing(true);
    expect(sim.authoritative().rowing?.deployment).toBe(partial.deployment);
    expect(ticks(sim, 89).rowing?.phase).toBe('running-out');
    expect(ticks(sim, 1).rowing).toEqual({ phase: 'rowing', deployment: 1 });
    sim.setRowing(false);
    expect(ticks(sim, 134).rowing?.phase).toBe('shipping');
    expect(ticks(sim, 1).rowing).toEqual({ phase: 'stowed', deployment: 0 });
  });
  it('ramps the pull on the first and last catches', () => {
    // At rest with bare poles, the one-tick speed gain measures thrust without any residual way.
    const gain = (deployment: number, out: boolean) =>
      stepShip(
        { ...start, rowing: { phase: out ? 'running-out' : 'shipping', deployment } },
        { ...bare, rowing: out },
        conditions,
        dt,
      ).speedMs;
    for (const out of [true, false]) {
      expect(gain(0.6, out)).toBe(0);
      expect(gain(0.8, out)).toBeGreaterThan(0);
      expect(gain(0.93, out)).toBeGreaterThan(gain(0.8, out));
      expect(gain(1, out)).toBeGreaterThan(gain(0.93, out));
    }
  });
  it.each(['anchor', 'berth'])(
    'ships from the current position when taking a %s and stays stowed on release',
    (mode) => {
      const sim = new LocalShipSimulator(start);
      sim.setRowing(true);
      const before = ticks(sim, 123).rowing!;
      if (mode === 'anchor') sim.setAnchor(true, hull, { ...sea, elevationAt: () => -20 });
      else sim.moor('test', { x: 40, z: 50, headingDeg: 90 });
      sim.setRowing(true);
      expect(sim.authoritative().rowing).toEqual({ phase: 'shipping', deployment: before.deployment });
      expect(ticks(sim, 1).rowing!.deployment).toBeLessThan(before.deployment);
      expect(ticks(sim, 120).rowing?.phase).toBe('stowed');
      if (mode === 'anchor') sim.setAnchor(false, hull, sea);
      else sim.castOff();
      expect(ticks(sim, 150).rowing?.phase).toBe('stowed');
    },
  );
});
