import { expect, it, vi } from 'vitest';
import { angleDelta, knotsToMs, msToKnots, type ShipMotionState } from '@aos/contracts';
import { FIXED_STEP_SEC, HULLS, stepShip, VOYAGE_SCALE } from '@aos/sailing-model';
import schedule from '@shared/data/ocean/lab-weather.json';
import region from '@shared/data/world/lab-region/manifest.json';
import { degToRad, parseLabParams, SEA_STATES } from './testParams';
import { createLabState } from './state';
import { weatherAt, weatherLegAt } from './weatherCycle';

const at = (seconds: number) => weatherAt(weatherLegAt(seconds), seconds);

it('keeps URL wind and sea fixtures fixed independently from the day clock', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  try {
    const state = (query: string) =>
      createLabState({ ...parseLabParams(new URLSearchParams(query)).params, reducedMotion: true });
    for (const query of ['sea=breeze', 'windFrom=0', 'windKn=0']) {
      expect(state(query)).toMatchObject({ dayCycle: true, weatherCycle: false });
    }
    expect(state('hour=10&t=165&paused=1')).toMatchObject({ dayCycle: false, weatherCycle: true });
    expect(state('')).toMatchObject({ dayCycle: true, weatherCycle: true });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('restores every forecast leg by sailing time, including the wrap to the opening breeze', () => {
  expect(at(0)).toEqual({ seaState: 'breeze', wind: { fromRad: degToRad(244), speedMs: knotsToMs(13) } });
  for (const point of schedule.forecast) {
    const { atSec, sea, windFromDeg, windKn } = point;
    expect(SEA_STATES).toContain(sea);
    const leg = weatherLegAt(atSec);
    expect(leg.startSec).toBe(atSec);
    expect(leg.endSec).toBeGreaterThan(atSec);
    expect(at(atSec).seaState).toBe(sea);
    expect(at(atSec).wind.fromRad).toBeCloseTo(degToRad(windFromDeg), 10);
    expect(msToKnots(at(atSec).wind.speedMs)).toBeCloseTo(windKn, 10);
    const middle = (atSec + leg.endSec) / 2;
    expect(at(middle + 37 * schedule.periodSec)).toEqual(at(middle));
    expect(at(leg.endSec - 0.001).wind.fromRad).toBeCloseTo(at(leg.endSec).wind.fromRad, 7);
    expect(at(leg.endSec - 0.001).wind.speedMs).toBeCloseTo(at(leg.endSec).wind.speedMs, 7);
  }
});

it('rejoins gently, taking the shorter arc from manual easterlies past north', () => {
  const manual = { wind: { fromRad: degToRad(10), speedMs: 3 }, seaState: 'calm' as const };
  const leg = weatherLegAt(59, manual);
  expect(leg.endSec).toBe(120);
  expect(weatherAt(leg, 59)).toEqual(manual);
  const mid = weatherAt(leg, (leg.endSec + 59) / 2);
  expect(angleDelta(manual.wind.fromRad, mid.wind.fromRad)).toBeCloseTo(degToRad(-70));
  expect(weatherAt(leg, leg.endSec).wind.fromRad).toBeCloseTo(at(leg.endSec).wind.fromRad);
});

it('keeps the initial full-sail passage in reach of Velastra within 90 seconds', () => {
  const hull = HULLS['hero-merchant']!;
  let ship: ShipMotionState = {
    ...region.spawn,
    speedMs: 0,
    yawRateRadS: 0,
    sailFill: 0,
    sails: 'full',
    grounded: false,
  };
  let elapsed = 0;
  let peak = 0;
  while (ship.pos.z < 43 && elapsed < 90) {
    const p = ship.pos;
    ship = stepShip(ship, { sails: 'full', rudder: 0 }, { hull, ...at(elapsed), loadFraction: 0 }, FIXED_STEP_SEC);
    peak = Math.max(peak, Math.hypot(ship.pos.x - p.x, ship.pos.z - p.z) / FIXED_STEP_SEC);
    elapsed += FIXED_STEP_SEC;
  }
  // The opening 13 kn breeze lifts to about 18.7 kn for the sails (sailingWindMs): the brig reaches hull speed.
  expect(elapsed).toBeLessThan(75);
  expect(elapsed).toBeGreaterThan(50);
  expect(peak).toBeLessThanOrEqual(hull.maxSpeedMs * VOYAGE_SCALE + 1e-9);
  expect(peak).toBeGreaterThan(24);
});
