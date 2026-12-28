import { starCatalogue } from './starCatalogue';
import { describe, expect, it, vi } from 'vitest';
import horizons from '@shared/data/astronomy/horizons-reference.json';
import { CelestialClock, meteorAt, rotateSky, showerActivity, starDirection } from './celestial';

const observer = { utcMs: Date.UTC(2026, 11, 28, 20), lat: 45.4408, lon: 12.3155, localNorth: 0 };
const angleDelta = (a: number, b: number) => ((a - b + 540) % 360) - 180;

describe('real celestial coordinates', () => {
  it('matches independent JPL Horizons topocentric airless positions in Venice', () => {
    expect(horizons.utcMs).toBe(observer.utcMs);
    const state = new CelestialClock().at(observer);
    for (const [i, body] of [state.moon, ...state.planets].entries()) {
      const reference = horizons.bodies[i]!;
      const azimuth = ((Math.atan2(body.x, body.z) * 180) / Math.PI + 360) % 360;
      const altitude = (Math.asin(body.y) * 180) / Math.PI;
      expect(Math.abs(angleDelta(azimuth, reference.azimuthDeg)), reference.name).toBeLessThan(horizons.toleranceDeg);
      expect(Math.abs(altitude - reference.altitudeDeg), reference.name).toBeLessThan(horizons.toleranceDeg);
      expect(Math.hypot(body.x, body.y, body.z)).toBeCloseTo(1, 10);
      expect(Math.abs(body.magnitude - reference.magnitude), reference.name).toBeLessThan(0.4);
    }
    expect(state.moonFraction * 100).toBeCloseTo(horizons.bodies[0]!.illuminatedPercent!, 0);
    expect(((state.moonRadius * 2 * 180) / Math.PI) * 3600).toBeCloseTo(horizons.bodies[0]!.diameterArcsec!, 0);
  });
  it('uses the supplied UTC, independent of the browser clock, and rotates into harbour axes', () => {
    const clock = new CelestialClock();
    const sea = clock.at(observer);
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      expect(clock.at(observer)).toEqual(sea);
    } finally {
      now.mockRestore();
    }
    const port = clock.at({ ...observer, localNorth: Math.PI / 2 });
    for (const [i, body] of [port.moon, ...port.planets].entries()) {
      const open = [sea.moon, ...sea.planets][i]!;
      expect(body.x).toBeCloseTo(-open.z, 10);
      expect(body.y).toBeCloseTo(open.y, 10);
      expect(body.z).toBeCloseTo(open.x, 10);
    }
  });
  it('keeps orbital interpolation continuous across cache boundaries and handles backward captures', () => {
    const clock = new CelestialClock();
    const before = clock.at({ ...observer, utcMs: observer.utcMs + 59999 });
    const after = clock.at({ ...observer, utcMs: observer.utcMs + 60000 });
    expect(
      Math.hypot(before.moon.x - after.moon.x, before.moon.y - after.moon.y, before.moon.z - after.moon.z),
    ).toBeLessThan(0.000001);
    expect(clock.at(observer)).toEqual(new CelestialClock().at(observer));
  });
  it('shows the known 2024 eclipse new Moon and March full Moon', () => {
    const clock = new CelestialClock();
    expect(clock.at({ ...observer, utcMs: Date.UTC(2024, 3, 8, 18) }).moonFraction).toBeLessThan(0.001);
    expect(clock.at({ ...observer, utcMs: Date.UTC(2024, 2, 25, 7) }).moonFraction).toBeGreaterThan(0.999);
  });
  it('uses a real magnitude-limited catalogue with Polaris and the Orion belt', () => {
    expect(starCatalogue).toHaveLength(5041);
    expect(new Set(starCatalogue.map((star) => star[0])).size).toBe(starCatalogue.length);
    expect(starCatalogue.every((star) => star[3]! <= 6)).toBe(true);
    const polaris = starCatalogue.find((star) => star[0] === 11767)!;
    const state = new CelestialClock().at(observer);
    const north = rotateSky(state.rotation, starDirection(polaris, observer.utcMs));
    expect(Math.abs((Math.atan2(north.x, north.z) * 180) / Math.PI)).toBeLessThan(2);
    expect(Math.abs((Math.asin(north.y) * 180) / Math.PI - observer.lat)).toBeLessThan(0.8);
    for (const hip of [25930, 26311, 26727, 27989, 24436])
      expect(starCatalogue.some((star) => star[0] === hip)).toBe(true);
    const sirius = starCatalogue.find((star) => star[0] === 32349)!;
    expect(sirius[3]).toBeLessThan(-1.4);
  });
  it('turns the sky with date, latitude and longitude rather than the camera', () => {
    const clock = new CelestialClock();
    const a = clock.at(observer);
    const b = clock.at({ ...observer, utcMs: observer.utcMs + 3600000 });
    const c = clock.at({ ...observer, lat: 33.9, lon: 35.5 });
    expect(b.rotation).not.toEqual(a.rotation);
    expect(c.rotation).not.toEqual(a.rotation);
  });
});

describe('deterministic simulated meteors', () => {
  it('keeps quiet-season sporadic radiants above the horizon and shares parallax between captains', () => {
    const clock = new CelestialClock();
    const start = Date.UTC(2026, 1, 20, 20);
    const state = clock.at({ ...observer, utcMs: start });
    let visible = 0;
    let shared = 0;
    for (let ms = start; ms < start + 36000000; ms += 500) {
      if (!meteorAt(state, ms)) continue;
      const actual = clock.at({ ...observer, utcMs: ms });
      const meteor = meteorAt(actual, ms);
      if (!meteor) continue;
      expect(meteor.radiant.y).toBeGreaterThan(0);
      visible++;
      const neighbour = meteorAt(clock.at({ ...observer, utcMs: ms, lon: observer.lon + 0.05 }), ms);
      if (!neighbour || neighbour.eventId !== meteor.eventId) continue;
      expect(
        Math.hypot(
          meteor.head.x - neighbour.head.x,
          meteor.head.y - neighbour.head.y,
          meteor.head.z - neighbour.head.z,
        ),
      ).toBeGreaterThan(0.00001);
      shared++;
    }
    expect(visible).toBeGreaterThan(0);
    expect(shared).toBeGreaterThan(0);
  });
  it('follows annual shower activity including a year boundary', () => {
    expect(showerActivity(Date.UTC(2026, 7, 12, 12))?.shower.name).toBe('Perseids');
    expect(showerActivity(Date.UTC(2026, 11, 14, 12))?.shower.name).toBe('Geminids');
    expect(showerActivity(Date.UTC(2026, 11, 31, 12))).not.toBeNull();
    expect(showerActivity(Date.UTC(2026, 1, 20))).toBeNull();
  });
  it('replays shared event geometry and skips below-horizon streaks', () => {
    const clock = new CelestialClock();
    const state = clock.at({ ...observer, utcMs: Date.UTC(2026, 7, 12, 22) });
    let found = 0;
    for (let ms = state.observer.utcMs; ms < state.observer.utcMs + 7200000; ms += 250) {
      const meteor = meteorAt(state, ms);
      if (!meteor) continue;
      expect(meteorAt(state, ms)).toEqual(meteor);
      expect(meteor.head.y).toBeGreaterThan(0);
      expect(meteor.tail.y).toBeGreaterThan(0);
      expect(Math.hypot(meteor.head.x, meteor.head.y, meteor.head.z)).toBeCloseTo(1, 10);
      expect(meteor.brightness).toBeGreaterThan(0);
      expect(meteor.brightness).toBeLessThanOrEqual(1);
      found++;
    }
    expect(found).toBeGreaterThan(0);
  });
});
