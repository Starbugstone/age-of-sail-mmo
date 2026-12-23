import { describe, expect, it } from 'vitest';
import { knotsToMs, type FrameContext, type WildlifeConditions } from '@aos/contracts';
import voyage from '@shared/data/sailing/voyage.json';
import { POSE_STATES, POSE_STRIDE } from '../pose';
import { COMPANY, FLYING_FISH_MAX_MS, ShipCompany, createFishGlide, flightSpec, flyingFishGlide } from './company';
import { createWildlifeMotion } from './index';

const TAU = 2 * Math.PI;
const DT = 1 / 30;
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const deg = (rad: number) => (rad * 180) / Math.PI;
/** The fastest the ship goes through the world: 12 kn on the log times the voyage scale. */
const TOP_MS = knotsToMs(12) * voyage.groundScale;
const SPECIES = ['yellow-legged-gull', 'scopolis-shearwater'] as const;

/** A ship on a steady speed and rate of turn: where she is at `t`. */
function course(speedMs: number, turnRadS: number) {
  let x = 0,
    z = 0,
    heading = 0.4;
  return {
    get x() {
      return x;
    },
    get z() {
      return z;
    },
    get heading() {
      return heading;
    },
    advance(dt: number, speed = speedMs) {
      heading += turnRadS * dt;
      x += Math.sin(heading) * speed * dt;
      z += Math.cos(heading) * speed * dt;
    },
  };
}

describe('the ship’s company of birds', () => {
  it('keeps a believable airspeed cap in data', () => {
    for (const id of SPECIES) {
      const spec = flightSpec(id)!;
      expect(spec.maxAirspeedMs).toBeGreaterThanOrEqual(10);
      expect(spec.maxAirspeedMs).toBeLessThanOrEqual(16);
      expect(spec.minAirspeedMs).toBeLessThan(spec.cruiseMs);
      expect(spec.cruiseMs).toBeLessThan(spec.maxAirspeedMs);
    }
  });

  it.each(SPECIES)(
    '%s: every bird flies where it faces, no faster than it can, at any ship speed and turn',
    { timeout: 60_000 },
    (id) => {
      const spec = flightSpec(id)!;
      let worst = 0,
        fastest = 0,
        steepest = 0,
        lowest = Infinity,
        checked = 0;
      for (let step = 0; step <= 6; step++)
        for (const turn of [0, 0.03, -0.08, 0.2]) {
          const shipMs = (TOP_MS * step) / 6;
          const ship = course(shipMs, turn);
          const company = new ShipCompany(6, spec, 1234 + step);
          company.step(0, ship.x, ship.z, ship.heading);
          const was = new Float64Array(12);
          for (let frame = 1; frame <= 40 / DT; frame++) {
            for (let i = 0; i < 6; i++) {
              was[2 * i] = company.x(i);
              was[2 * i + 1] = company.z(i);
            }
            const gone = Array.from({ length: 6 }, (_, i) => company.away(i));
            ship.advance(DT);
            company.step(frame * DT, ship.x, ship.z, ship.heading);
            for (let i = 0; i < 6; i++) {
              // A bird out of sight is not drawn; one that has just come back in started from somewhere new.
              if (gone[i] || company.away(i)) continue;
              const vx = (company.x(i) - was[2 * i]!) / DT,
                vz = (company.z(i) - was[2 * i + 1]!) / DT;
              const speed = Math.hypot(vx, vz);
              fastest = Math.max(fastest, speed);
              if (speed < 1) continue;
              worst = Math.max(worst, Math.abs(deg(wrap(Math.atan2(vx, vz) - company.headingRad(i)))));
              checked++;
              steepest = Math.max(steepest, Math.abs(company.roll(i)));
              lowest = Math.min(lowest, company.heightM(i));
            }
          }
        }
      expect(checked).toBeGreaterThan(30_000);
      expect(steepest).toBeLessThan(1.2);
      expect(lowest).toBeGreaterThan(0.5);
      // The body is within a few degrees of the path (the brief allows 20°).
      expect(worst).toBeLessThan(5);
      // Positions are 32-bit floats: the finite difference is good to a centimetre a second.
      expect(fastest).toBeLessThanOrEqual(spec.maxAirspeedMs + 0.01);
      expect(fastest).toBeGreaterThan(spec.minAirspeedMs);
    },
  );

  it('wheels over a spot fixed in the world while the ship lies stopped or creeps', () => {
    const spec = flightSpec('yellow-legged-gull')!;
    const ship = course(0.8, 0);
    const company = new ShipCompany(6, spec, 7);
    company.step(0, ship.x, ship.z, ship.heading);
    const turned = new Float64Array(6);
    let before = Array.from({ length: 6 }, (_, i) => company.headingRad(i));
    let nearest = Infinity,
      farthest = 0,
      left = 0;
    for (let frame = 1; frame <= 90 / DT; frame++) {
      ship.advance(DT);
      company.step(frame * DT, ship.x, ship.z, ship.heading);
      expect(company.following).toBe(false);
      for (let i = 0; i < 6; i++) {
        // Round the spot she started from (0, 0), not round the ship, who has moved 72 m by the end.
        const fromSpot = Math.hypot(company.x(i), company.z(i));
        nearest = Math.min(nearest, fromSpot);
        farthest = Math.max(farthest, fromSpot);
        if (company.away(i)) left++;
        turned[i] = turned[i]! + wrap(company.headingRad(i) - before[i]!);
      }
      before = Array.from({ length: 6 }, (_, i) => company.headingRad(i));
    }
    expect(nearest).toBeGreaterThan(COMPANY.wheelRadiusM[0]! - 14);
    expect(farthest).toBeLessThan(COMPANY.wheelRadiusM[1]! + 14);
    expect(left).toBe(0);
    // Each has gone right round, more than once.
    for (let i = 0; i < 6; i++) expect(Math.abs(turned[i]!)).toBeGreaterThan(TAU);
  });

  it('works the wake astern of a ship under way, heading broadly with her', () => {
    const spec = flightSpec('yellow-legged-gull')!;
    const shipMs = knotsToMs(5) * voyage.groundScale;
    expect(shipMs).toBeLessThan(spec.maxAirspeedMs);
    const ship = course(shipMs, 0);
    const company = new ShipCompany(6, spec, 7);
    company.step(0, ship.x, ship.z, ship.heading);
    let astern = 0,
      withHer = 0,
      seen = 0,
      left = 0,
      farthest = 0,
      widest = 0;
    for (let frame = 1; frame <= 120 / DT; frame++) {
      ship.advance(DT);
      company.step(frame * DT, ship.x, ship.z, ship.heading);
      if (frame * DT < 20) continue;
      expect(company.following).toBe(true);
      for (let i = 0; i < 6; i++) {
        if (company.away(i)) left++;
        const dx = company.x(i) - ship.x,
          dz = company.z(i) - ship.z;
        const along = dx * Math.sin(ship.heading) + dz * Math.cos(ship.heading);
        const across = dx * Math.cos(ship.heading) - dz * Math.sin(ship.heading);
        farthest = Math.max(farthest, Math.hypot(dx, dz));
        widest = Math.max(widest, Math.abs(across));
        seen++;
        if (along < 0) astern++;
        if (Math.abs(wrap(company.headingRad(i) - ship.heading)) < Math.PI / 3) withHer++;
      }
    }
    expect(left).toBe(0);
    expect(farthest).toBeLessThan(200);
    expect(astern / seen).toBeGreaterThan(0.9);
    expect(withHer / seen).toBeGreaterThan(0.75);
    // They weave across the wake and peel off wide, not hold a line.
    expect(widest).toBeGreaterThan(30);
  });

  it('drops astern of a ship it cannot match, is gone past the leave range, and comes back in when she slows', () => {
    const spec = flightSpec('yellow-legged-gull')!;
    expect(TOP_MS).toBeGreaterThan(spec.maxAirspeedMs);
    const ship = course(TOP_MS, 0);
    const company = new ShipCompany(6, spec, 7);
    company.step(0, ship.x, ship.z, ship.heading);
    let t = 0;
    const run = (seconds: number, speed: number, each?: () => void) => {
      for (let frame = 0; frame < seconds / DT; frame++) {
        t += DT;
        ship.advance(DT, speed);
        company.step(t, ship.x, ship.z, ship.heading);
        each?.();
      }
    };
    // Up to speed from rest: the birds fall back, each still flying after her, until they are out of sight.
    const range = (i: number) => Math.hypot(company.x(i) - ship.x, company.z(i) - ship.z);
    let last = Array.from({ length: 6 }, (_, i) => range(i));
    run(8, TOP_MS);
    run(40, TOP_MS, () => {
      for (let i = 0; i < 6; i++) {
        if (company.away(i)) continue;
        expect(range(i)).toBeLessThanOrEqual(COMPANY.leaveRangeM + 1);
        expect(range(i)).toBeGreaterThan(last[i]! - 0.2);
        last[i] = range(i);
      }
    });
    run(60, TOP_MS);
    for (let i = 0; i < 6; i++) expect(company.away(i)).toBe(true);
    // She slows to 4 kn: they come in from astern at the rejoin range and close.
    run(4, knotsToMs(4) * voyage.groundScale);
    for (let i = 0; i < 6; i++) {
      expect(company.away(i)).toBe(false);
      expect(range(i)).toBeGreaterThan(COMPANY.rejoinRangeM - 80);
    }
    last = Array.from({ length: 6 }, (_, i) => range(i));
    run(60, knotsToMs(4) * voyage.groundScale);
    for (let i = 0; i < 6; i++) expect(range(i)).toBeLessThan(150);
  });

  it('flies off when it is not wanted and comes in from range when it is, never appearing close to', () => {
    const spec = flightSpec('scopolis-shearwater')!;
    const ship = course(knotsToMs(4) * voyage.groundScale, 0);
    const company = new ShipCompany(5, spec, 3);
    // Not wanted at the start: nobody about.
    company.step(0, ship.x, ship.z, ship.heading, false);
    for (let i = 0; i < 5; i++) expect(company.away(i)).toBe(true);
    let t = 0;
    const range = (i: number) => Math.hypot(company.x(i) - ship.x, company.z(i) - ship.z);
    const run = (seconds: number, wanted: boolean, each?: () => void) => {
      for (let frame = 0; frame < seconds / DT; frame++) {
        const gone = Array.from({ length: 5 }, (_, i) => company.away(i));
        t += DT;
        ship.advance(DT);
        company.step(t, ship.x, ship.z, ship.heading, wanted);
        // Whenever one comes into sight or goes out of it, it is a long way off.
        for (let i = 0; i < 5; i++)
          if (gone[i] !== company.away(i)) expect(range(i)).toBeGreaterThan(COMPANY.rejoinRangeM - 30);
        each?.();
      }
    };
    run(1, true);
    for (let i = 0; i < 5; i++) expect(company.away(i)).toBe(false);
    run(90, true);
    for (let i = 0; i < 5; i++) expect(range(i)).toBeLessThan(200);
    run(120, false);
    for (let i = 0; i < 5; i++) expect(company.away(i)).toBe(true);
  });

  it('starts afresh when the ship is put somewhere else, and holds still while the clock does', () => {
    const company = new ShipCompany(6, flightSpec('yellow-legged-gull')!, 7);
    company.step(0, 0, 0, 0);
    company.step(DT, 0, 0, 0);
    const held = company.bird.slice();
    company.step(DT, 0, 0, 0);
    expect(company.bird).toEqual(held);
    company.step(2 * DT, 5000, -3000, 1);
    for (let i = 0; i < 6; i++) expect(Math.hypot(company.x(i) - 5000, company.z(i) + 3000)).toBeLessThan(80);
  });
});

describe('the ship’s company and flying fish as motion poses them', () => {
  const summer: WildlifeConditions = { season: 'summer', seaState: 'breeze', dayPhase: 'day', visibilityM: 12500 };
  const LEAP = POSE_STATES.indexOf('leap');
  function lab(coast: boolean) {
    const ship = { pos: { x: 0, z: 0 }, headingRad: 0.4, speedMs: 0 };
    const motion = createWildlifeMotion({
      quality: 'high',
      ship: () => ship,
      world: {
        bounds: { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 },
        // An islet 500 m north-east of the start makes the company gulls; without it, shearwaters.
        elevationAt: (x, z) => (coast && Math.hypot(x - 354, z - 354) < 40 ? 5 : -200),
      },
      sampler: {
        heightAt: (x, z, t) => 0.8 * Math.sin(x / 12 + t) * Math.cos(z / 17),
        sample: () => {
          throw Error('allocating wave sample');
        },
      },
    });
    return { ship, motion, batch: (id: string) => motion.batches.find((b) => b.speciesId === id)! };
  }
  const frame = (t: number) =>
    ({ timeSec: t, dtSec: DT, reducedMotion: false, camera: { globalPosition: { x: 0, z: 0 } } }) as FrameContext;

  it.each([
    ['yellow-legged-gull', true],
    ['scopolis-shearwater', false],
  ] as const)('%s: the drawn heading follows the drawn path at every ship speed', (id, coast) => {
    const cap = flightSpec(id)!.maxAirspeedMs;
    let checked = 0,
      worst = 0,
      fastest = 0;
    for (const knots of [0, 2, 4, 6, 9, 12])
      for (const turn of [0, 0.06]) {
        const l = lab(coast);
        const speed = knotsToMs(knots) * voyage.groundScale;
        l.ship.speedMs = knotsToMs(knots);
        l.motion.setEvents([], summer, 0);
        const batch = l.batch(id);
        let before = new Float32Array(0);
        for (let n = 0; n <= 25 / DT; n++) {
          l.motion.update(frame(n * DT));
          const now = batch.data.slice(0, batch.count * POSE_STRIDE);
          // The same birds in the same slots as the frame before: none left or came back.
          if (now.length === before.length && now.length === 6 * POSE_STRIDE - (id === 'scopolis-shearwater' ? 8 : 0))
            for (let o = 0; o < now.length; o += POSE_STRIDE) {
              const vx = (now[o]! - before[o]!) / DT,
                vz = (now[o + 2]! - before[o + 2]!) / DT;
              const through = Math.hypot(vx, vz);
              if (through > 40) continue;
              fastest = Math.max(fastest, through);
              if (through < 1) continue;
              worst = Math.max(worst, Math.abs(deg(wrap(Math.atan2(vx, vz) - now[o + 3]!))));
              checked++;
            }
          before = now;
          l.ship.headingRad += turn * DT;
          l.ship.pos = {
            x: l.ship.pos.x + Math.sin(l.ship.headingRad) * speed * DT,
            z: l.ship.pos.z + Math.cos(l.ship.headingRad) * speed * DT,
          };
        }
      }
    expect(checked).toBeGreaterThan(10_000);
    expect(worst).toBeLessThan(20);
    // Float32 poses a few hundred metres from the origin: the finite difference is good to a few cm/s.
    expect(fastest).toBeLessThanOrEqual(cap + 0.1);
  });

  it('flying fish: each glides straight through the world, nose along its path, at a fish’s speed, whatever the ship does', () => {
    const glide = createFishGlide(),
      next = createFishGlide();
    let checked = 0,
      fastest = 0,
      slowest = Infinity,
      askew = 0,
      highest = 0,
      lowest = Infinity,
      wrongNose = 0;
    for (let burst = 0; burst < 40; burst++)
      for (let i = 0; i < 5; i++)
        for (let t = 0; t < 4; t += DT) {
          flyingFishGlide(burst, i, t, 0.4, glide);
          flyingFishGlide(burst, i, t + DT, 0.4, next);
          if (!glide.out || !next.out) continue;
          const vx = (next.dx - glide.dx) / DT,
            vz = (next.dz - glide.dz) / DT;
          fastest = Math.max(fastest, Math.hypot(vx, vz));
          slowest = Math.min(slowest, Math.hypot(vx, vz));
          askew = Math.max(askew, Math.abs(deg(wrap(Math.atan2(vx, vz) - glide.headingRad))));
          lowest = Math.min(lowest, glide.lift);
          highest = Math.max(highest, glide.lift);
          // The nose is up while it climbs and down as it comes back to the water.
          if (next.lift > glide.lift + 0.01 && !(glide.pitch > 0)) wrongNose++;
          if (next.lift < glide.lift - 0.01 && !(glide.pitch < 0)) wrongNose++;
          checked++;
        }
    expect(checked).toBeGreaterThan(10_000);
    expect(fastest).toBeLessThanOrEqual(FLYING_FISH_MAX_MS + 1e-6);
    expect(slowest).toBeGreaterThan(8);
    expect(askew).toBeLessThan(0.01);
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(highest).toBeLessThan(1.5);
    expect(wrongNose).toBe(0);
    // Every fish is back in the water before the 4 s window closes.
    for (let burst = 0; burst < 40; burst++)
      for (let i = 0; i < 5; i++) expect(flyingFishGlide(burst, i, 3.96, 0, glide).out).toBe(false);
  });

  it('flying fish: the drawn fish keep their own course while the ship runs on and turns', () => {
    for (const knots of [3, 8, 12]) {
      const l = lab(false);
      const speed = knotsToMs(knots) * voyage.groundScale;
      l.ship.speedMs = knotsToMs(knots);
      l.motion.setEvents([], summer, 0);
      const batch = l.batch('flying-fish');
      let before = new Float32Array(0),
        leaps = 0,
        checked = 0;
      for (let n = 0; n <= 4 / DT; n++) {
        l.motion.update(frame(n * DT));
        const now = batch.data.slice(0, batch.count * POSE_STRIDE);
        if (now.length === before.length)
          for (let o = 0; o < now.length; o += POSE_STRIDE) {
            const vx = (now[o]! - before[o]!) / DT,
              vz = (now[o + 2]! - before[o + 2]!) / DT;
            // A slot changes fish when one enters or leaves the water: that is not a flight.
            if (Math.hypot(vx, vz) > 2 * FLYING_FISH_MAX_MS) continue;
            expect(Math.hypot(vx, vz)).toBeLessThanOrEqual(FLYING_FISH_MAX_MS + 0.1);
            expect(Math.abs(deg(wrap(Math.atan2(vx, vz) - now[o + 3]!)))).toBeLessThan(20);
            if (now[o + 7] === LEAP) leaps++;
            checked++;
          }
        before = now;
        l.ship.headingRad += 0.1 * DT;
        l.ship.pos = {
          x: l.ship.pos.x + Math.sin(l.ship.headingRad) * speed * DT,
          z: l.ship.pos.z + Math.cos(l.ship.headingRad) * speed * DT,
        };
      }
      expect(checked).toBeGreaterThan(100);
      expect(leaps).toBeGreaterThan(50);
    }
  });
});
