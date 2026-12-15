import { expect, it } from 'vitest';
import { msToKnots } from '@aos/contracts';
import { HULLS, passageTarget, polarFactor, VOYAGE_SCALE } from '@aos/sailing-model';
import { arrivalTimes, duration, type Passage } from './arrival';
const ship: Passage = {
  pos: { x: 0, z: 0 },
  headingRad: Math.PI / 2,
  speed: 0,
  windSpeedMs: 6.5,
  windFromRad: 0,
  seaState: 'breeze',
  loadFraction: 0,
};
const east = { x: 1000, z: 0 };
it('uses scaled real seconds and adds every earlier leg', () => {
  const hull = HULLS['hero-merchant']!;
  const cruise = passageTarget(
    { hull, wind: { fromRad: 0, speedMs: 6.5 }, loadFraction: 0 },
    'full',
    polarFactor(hull, Math.PI / 2),
  );
  const t = 1000 / (VOYAGE_SCALE * cruise);
  const times = arrivalTimes({ ...ship, speed: msToKnots(cruise) }, [east, { x: 2000, z: 0 }]);
  expect(times[0]).toBeCloseTo(t);
  expect(times[1]).toBeCloseTo(2 * t);
});
it('prices in upwind tacks, cargo, observed progress and rowing from a calm start', () => {
  const estimate = (p: Partial<Passage>) => arrivalTimes({ ...ship, ...p }, [east])[0]!;
  const t = estimate({});
  expect(estimate({ windFromRad: Math.PI / 2 })).toBeGreaterThan(t);
  expect(estimate({ loadFraction: 1 })).toBeGreaterThan(t);
  expect(estimate({ speed: 5 })).toBeLessThan(t);
  expect(estimate({ windSpeedMs: 0 })).toBeGreaterThan(t);
  expect(Number.isFinite(estimate({ windSpeedMs: 0 }))).toBe(true);
  expect(arrivalTimes(ship, [ship.pos])).toEqual([0]);
});
it('allows time for rowing in a narrow approach without pricing the whole crossing at rowing speed', () => {
  const rowing = HULLS['hero-merchant']!.rowingSpeedMs;
  const pulling = { ...ship, speed: msToKnots(rowing) };
  const channel = { signedDistance: () => -50 };
  const short = { x: 180, z: 0 };
  const port = arrivalTimes(pulling, [short], channel)[0]!;
  expect(port).toBeCloseTo(short.x / (VOYAGE_SCALE * rowing));
  const voyage = arrivalTimes(pulling, [east], channel)[0]!;
  expect(voyage).toBeGreaterThan(arrivalTimes(pulling, [east])[0]!);
  expect(voyage).toBeLessThan(east.x / (VOYAGE_SCALE * rowing));
  const upwind = { ...pulling, windFromRad: Math.PI / 2, windSpeedMs: 2 };
  expect(arrivalTimes(upwind, [short])[0]).toBeCloseTo(port);
});
it('keeps short and multi-day voyages legible', () => {
  expect([22, 71, 3600, 7260, 90000, Infinity].map(duration)).toEqual([
    '22 s',
    '2 min',
    '1 h',
    '2 h 1 min',
    '1 d 1 h',
    'unavailable',
  ]);
});
