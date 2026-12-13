import { expect, it } from 'vitest';
import parity from '@shared/data/ocean/solar-parity.json';
import { solarPosition } from '../../../../../tools/weather/solar.mjs';
import { spawn } from './geography';
import { skyPhase, sunlight } from './sun';

it('matches the server solar fixtures, including refraction and seasons', () => {
  for (const sample of parity.cases)
    for (const e of sample.elevations) {
      const sun = solarPosition(e.utcMs, sample.lat, sample.lon);
      expect(Math.abs(sun.elevationDeg - e.deg)).toBeLessThan(parity.toleranceDeg);
      expect(Math.hypot(sun.x, sun.y, sun.z)).toBeCloseTo(1, 10);
    }
});
it('changes from daylight to night in Venice and rotates the sun into harbour axes', () => {
  const noon = Date.UTC(2026, 11, 13, 11);
  const day = sunlight(noon, spawn.pos);
  expect(skyPhase(day.elevationDeg)).toBe('Daylight');
  expect(day.z).toBeLessThan(0);
  expect(skyPhase(sunlight(Date.UTC(2026, 11, 13, 20), spawn.pos).elevationDeg)).toBe('Night');
  const shore = sunlight(noon, spawn.pos, Math.PI / 2);
  expect(shore.x).toBeCloseTo(-day.z);
  expect(shore.y).toBe(day.y);
  expect(shore.z).toBeCloseTo(day.x);
});
it('lets the eastern basin see dawn while Gibraltar is still dark', () => {
  const now = Date.UTC(2026, 2, 20, 5);
  expect(skyPhase(solarPosition(now, 36.13, -5.35).elevationDeg)).toBe('Night');
  expect(skyPhase(solarPosition(now, 33.9, 35.5).elevationDeg)).toBe('Daylight');
});
