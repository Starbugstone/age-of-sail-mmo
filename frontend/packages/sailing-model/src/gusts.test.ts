import { describe, expect, it } from 'vitest';
import type { RegionalWeatherSnapshot, ShipMotionState } from '@aos/contracts';
import {
  FIXED_STEP_SEC,
  HULLS,
  effectiveWind,
  passageTarget,
  polarFactor,
  polarNoGoHalfAngle,
  stepShip,
  trueWindAngle,
} from './index';

const snapshot: RegionalWeatherSnapshot = {
  regionId: 'lab-region',
  revision: 12,
  waveSeed: 17491,
  effectiveAtMs: 0,
  seaState: 'rough',
  wind: { fromRad: 0, speedMs: 12 },
};
const factor = (t: number, s = snapshot) => effectiveWind(s, t).gust!;

describe('UTC gust schedule', () => {
  it('replays a random-access UTC time and distinguishes each key', () => {
    const times = [-50, 25, 115, 184, 337, 1796652025];
    const sample = (s: RegionalWeatherSnapshot) => times.map((t) => factor(t, s));
    expect(sample(snapshot)).toEqual(
      [...times]
        .reverse()
        .map((t) => factor(t))
        .reverse(),
    );
    for (const change of [{ revision: 13 }, { waveSeed: 17492 }, { regionId: 'outer' }])
      expect(sample({ ...snapshot, ...change })).not.toEqual(sample(snapshot));
    expect(effectiveWind(snapshot, 25).fromRad).toBe(snapshot.wind.fromRad);
  });

  it('varies gust order and plateau length independently from one pair to the next', () => {
    const pairs = Array.from({ length: 64 }, (_, p) => {
      const values = Array.from({ length: 150 }, (_, s) => factor(p * 150 + s));
      return {
        gustFirst: values[37]! > 1,
        plateau: values.filter((v, s) => s < 75 && Math.abs(v - values[37]!) < 1e-12).length,
      };
    });
    const repeats = pairs.slice(1).filter((p, i) => p.gustFirst === pairs[i]!.gustFirst).length;
    expect(repeats, 'consecutive pairs sometimes keep the same order').toBeGreaterThan(10);
    expect(repeats, 'and sometimes swap it').toBeLessThan(53);
    const jumps = pairs.slice(1).map((p, i) => Math.abs(p.plateau - pairs[i]!.plateau));
    expect(Math.max(...jumps), 'plateau lengths do not just creep by a second').toBeGreaterThan(10);
    expect(new Set(pairs.map((p) => p.plateau)).size).toBeGreaterThan(15);
  });

  it('has a unit block mean, bounded symmetric smooth ramps and 35–70 second plateaus', () => {
    for (const seed of [0, 5, 111, 17491]) {
      const s = { ...snapshot, waveSeed: seed };
      for (const block of [-600, 0, 600, 1796652000]) {
        let sum = 0;
        for (let t = 0; t < 600; t++) sum += factor(block + t + 0.5, s);
        expect(sum / 600).toBeCloseTo(1, 12);
        for (let t = block; t < block + 600; t += 75) {
          const values = Array.from({ length: 301 }, (_, i) => factor(t + i / 4, s));
          const peak = values[150]!;
          const plateau = (values.filter((v) => v === peak).length - 1) / 4;
          expect(plateau).toBeGreaterThanOrEqual(35);
          expect(plateau).toBeLessThanOrEqual(70);
          expect(peak).toBeGreaterThanOrEqual(0.85);
          expect(peak).toBeLessThanOrEqual(1.15);
          expect(values[0]).toBe(1);
          expect(values.at(-1)).toBe(1);
          expect(effectiveWind(s, t + 37.5).speedMs > 12).toBe(peak > 1);
          for (let i = 1; i <= 150; i++) {
            if ((values[i]! - values[i - 1]!) * (peak - 1) < -1e-12 || Math.abs(values[i]! - values[300 - i]!) > 1e-12)
              throw new Error('asymmetric or non-monotone ramp');
          }
          // Smoothstep starts and ends with zero slope, even for the shortest 2.5 s ramp.
          expect(Math.abs(factor(t + 0.001, s) - 1)).toBeLessThan(1e-7);
        }
      }
    }
  });
});

describe.each(Object.values(HULLS))('$id wind recovery', (hull) => {
  const edge = polarNoGoHalfAngle(hull.polar);
  it('has zero target throughout the no-go sector with every sampled gust', () => {
    for (let i = 85; i <= 120; i++) {
      const cond = { hull, wind: { fromRad: 0, speedMs: (12 * i) / 100 }, loadFraction: 0 };
      for (let j = 0; j <= 32; j++)
        expect(passageTarget(cond, 'full', polarFactor(hull, (edge * j) / 32))).toBeCloseTo(0, 12);
    }
  });
  it.each([0, 1])('bears away from rest on both tacks at load %i', (loadFraction) => {
    const cond = { hull, wind: snapshot.wind, loadFraction };
    for (const rudder of [-1, 1]) {
      let ship: ShipMotionState = {
        pos: { x: 0, z: 0 },
        headingRad: 0,
        speedMs: 0,
        yawRateRadS: 0,
        sails: 'full',
        sailFill: 0,
        grounded: false,
      };
      let ticks = 0;
      while (trueWindAngle(ship.headingRad, cond.wind) <= edge && ticks * FIXED_STEP_SEC <= 50) {
        ship = stepShip(ship, { sails: 'full', rudder }, cond, FIXED_STEP_SEC);
        if (ship.speedMs !== 0 || ship.pos.x !== 0 || ship.pos.z !== 0) throw new Error('drive inside no-go sector');
        ticks++;
      }
      const seconds = ticks * FIXED_STEP_SEC;
      console.info('recovery', hull.id, loadFraction, rudder, seconds.toFixed(3));
      expect(seconds).toBeGreaterThanOrEqual(21);
      expect(seconds).toBeLessThanOrEqual(31);
    }
  });
});
