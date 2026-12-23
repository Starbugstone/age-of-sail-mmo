import { describe, expect, it } from 'vitest';
import type { EnvironmentState } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import defaults from '@shared/data/ocean/weather.json';
import { MarineClimate, observedSky } from './weather';

const sea: EnvironmentState = { seaState: 'breeze', wind: { fromRad: 1, speedMs: 7 }, timeOfDayHours: 12 };
const tau = sky.observed.approachSec;

describe('observedSky', () => {
  it('opens a clear sky and closes a full one', () => {
    const clear = observedSky({ cloud: 0, rainMm: 0 });
    const full = observedSky({ cloud: 1, rainMm: 0 });
    expect(clear.cloudCover).toBe(0);
    expect(full.cloudCover).toBe(1);
    expect(clear.overcast).toBe(0);
    expect(full.overcast).toBeCloseTo(sky.observed.overcast.max, 9);
    expect(full.precipitation).toBe(0);
  });

  it('rises steadily with the observed fraction', () => {
    let last = observedSky({ cloud: 0, rainMm: 0 });
    for (let cloud = 0.02; cloud <= 1; cloud += 0.02) {
      const next = observedSky({ cloud, rainMm: 0 });
      expect(next.cloudCover).toBeGreaterThan(last.cloudCover);
      expect(next.overcast).toBeGreaterThanOrEqual(last.overcast);
      last = next;
    }
  });

  it('keeps scattered cloud bright and lets rain darken a full sky toward the storm deck', () => {
    expect(observedSky({ cloud: 0.4, rainMm: 0 }).overcast).toBe(0);
    const pouring = observedSky({ cloud: 1, rainMm: 6 });
    expect(pouring.overcast).toBeGreaterThan(observedSky({ cloud: 1, rainMm: 0 }).overcast);
    expect(pouring.overcast).toBeLessThanOrEqual(defaults.presets.storm.overcast);
    expect(pouring.precipitation).toBeCloseTo(sky.observed.rain.precipitation, 9);
    expect(observedSky({ cloud: 0.9, rainMm: 0.05 }).precipitation).toBe(0);
  });

  it('honours a clear sky in a strong wind (a mistral) instead of the storm preset', () => {
    const climate = new MarineClimate({ ...sea, seaState: 'storm', sky: { cloud: 0.05, rainMm: 0 } });
    expect(climate.weather.overcast).toBe(0);
    expect(climate.weather.precipitation).toBe(0);
    // The sea is the one this wind raises without a reading.
    expect(climate.weather.significantHeightM).toBe(
      new MarineClimate({ ...sea, seaState: 'storm' }).weather.significantHeightM,
    );
  });
});

describe('MarineClimate sky', () => {
  it('opens a harbour under the observed sky and follows later readings without resetting the sea', () => {
    const sky = { cloud: 1, rainMm: 2 };
    const harbour = new MarineClimate({ ...sea, sky });
    expect(harbour.weather).toMatchObject(observedSky(sky));
    const height = harbour.weather.significantHeightM;
    harbour.set({ ...sea, sky: { cloud: 0, rainMm: 0 } });
    harbour.advance(tau);
    expect(harbour.weather.overcast).toBeCloseTo(observedSky(sky).overcast / Math.E, 9);
    expect(harbour.weather.significantHeightM).toBe(height);
  });

  it('follows the sea-state preset until the first reading', () => {
    const climate = new MarineClimate(sea);
    climate.set({ ...sea, seaState: 'rough' }, true);
    expect(climate.weather.cloudCover).toBe(defaults.presets.rough.cloudCover);
  });

  it('applies the first reading at once when asked, as on joining', () => {
    const climate = new MarineClimate(sea);
    climate.set({ ...sea, sky: { cloud: 0.8, rainMm: 0 } }, true);
    expect(climate.weather.cloudCover).toBeCloseTo(observedSky({ cloud: 0.8, rainMm: 0 }).cloudCover, 9);
  });

  it('moves smoothly from one reading to the next, however often they come', () => {
    const climate = new MarineClimate(sea);
    climate.set({ ...sea, sky: { cloud: 0.2, rainMm: 0 } }, true);
    const from = climate.weather.cloudCover;
    const to = observedSky({ cloud: 0.9, rainMm: 0 }).cloudCover;
    let last = from;
    let biggest = 0;
    for (let frame = 1; frame <= 60 * 120; frame++) {
      const t = frame / 60;
      // Readings arrive every few seconds and drift toward the new value, as the server eases.
      if (frame % 300 === 0) climate.set({ ...sea, sky: { cloud: Math.min(0.9, 0.2 + t * 0.05), rainMm: 0 } });
      climate.advance(t);
      biggest = Math.max(biggest, Math.abs(climate.weather.cloudCover - last));
      last = climate.weather.cloudCover;
    }
    expect(biggest).toBeLessThan((to - from) / 200);
    expect(Math.abs(last - to)).toBeLessThan(0.02 * (to - from));
  });

  it('closes most of a jump within a few time constants', () => {
    const climate = new MarineClimate(sea);
    climate.set({ ...sea, sky: { cloud: 0.1, rainMm: 0 } }, true);
    climate.set({ ...sea, sky: { cloud: 1, rainMm: 0 } });
    const from = climate.weather.overcast;
    for (let t = 0; t <= tau; t += 1 / 30) climate.advance(t);
    const target = observedSky({ cloud: 1, rainMm: 0 }).overcast;
    expect((climate.weather.overcast - from) / (target - from)).toBeCloseTo(1 - Math.exp(-1), 2);
  });

  it('keeps the observed sky through a sea-state change and eases back to the preset if readings stop', () => {
    const climate = new MarineClimate(sea);
    climate.set({ ...sea, sky: { cloud: 0.1, rainMm: 0 } }, true);
    climate.set({ ...sea, seaState: 'storm', sky: { cloud: 0.1, rainMm: 0 } });
    for (let t = 0; t <= 30; t += 1 / 30) climate.advance(t);
    expect(climate.weather.overcast).toBe(0);
    expect(climate.weather.significantHeightM).toBeCloseTo(
      new MarineClimate({ ...sea, seaState: 'storm' }).weather.significantHeightM,
      6,
    );
    climate.set({ ...sea, seaState: 'storm' });
    climate.advance(30 + 1 / 30);
    expect(climate.weather.overcast).toBeLessThan(0.01);
    for (let t = 30; t <= 30 + 10 * tau; t += 1 / 30) climate.advance(t);
    expect(climate.weather.overcast).toBeCloseTo(defaults.presets.storm.overcast, 3);
  });
});
