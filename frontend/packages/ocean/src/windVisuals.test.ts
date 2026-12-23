import { beaufort, knotsToMs, type WindState } from '@aos/contracts';
import { describe, expect, it } from 'vitest';
import weather from '@shared/data/ocean/weather.json';
import {
  bowQuads,
  chopTileM,
  HATCH_GRID,
  packetTileM,
  rippleTileM,
  spumeStrength,
  SurfaceWind,
  swellTileM,
  windBudget,
} from './windVisuals';

const chopSpeedMs = Math.sqrt((9.81 * (19.7 / 6.3)) / (2 * Math.PI));

describe('world-space wind visuals', () => {
  it.each([0, 0.1, 45, 90, 180, 270, 359.9, 360])('advects surface and chart ink downwind of %s°', (degrees) => {
    const fromRad = (degrees * Math.PI) / 180;
    const field = new SurfaceWind();
    field.update({ fromRad, speedMs: 10 }, 5, false, 'animated');
    for (const p of [field.patchOffset, field.hatchOffset]) {
      expect(p.x).toBeCloseTo(21 * Math.sin(fromRad + Math.PI));
      expect(p.y).toBeCloseTo(21 * Math.cos(fromRad + Math.PI));
    }
  });
  it('uses the true wind in cross-swell and responds to gusts even while paused', () => {
    const field = new SurfaceWind();
    const fromRad = weather.presets.breeze.swellToRad - Math.PI / 2;
    const wind: WindState = { fromRad, speedMs: 7 };
    field.update(wind, 10, false, 'animated');
    const before = field.contrast;
    const offset = { ...field.patchOffset };
    expect(
      field.down.x * Math.sin(weather.presets.breeze.swellToRad) +
        field.down.y * Math.cos(weather.presets.breeze.swellToRad),
    ).toBeCloseTo(0);
    field.update({ ...wind, gust: 1.2 }, 10, false, 'animated');
    expect(field.patchOffset).toEqual(offset);
    expect(field.contrast).toBeGreaterThan(before);
    field.update({ ...wind, speedMs: 12 }, 11, false, 'animated');
    expect(Math.hypot(field.patchOffset.x - offset.x, field.patchOffset.y - offset.y)).toBeCloseTo(0.42 * 12);
  });
  it('wraps rain metres and texture UVs independently through a long epoch', () => {
    const field = new SurfaceWind();
    field.update({ fromRad: Math.PI, speedMs: 20 }, 1e6, false, 'off');
    expect(Math.abs(field.patchOffset.y)).toBeLessThan(42);
    const previous = { ...field.packetUV };
    field.update({ fromRad: Math.PI, speedMs: 20 }, 1e6 + 1, false, 'off');
    for (const [axis, tile] of [
      ['x', packetTileM],
      ['y', swellTileM],
    ] as const) {
      const wavelength = (37 * tile) / packetTileM;
      const delta = field.packetUV[axis] - previous[axis] + Math.sqrt((9.81 * wavelength) / (2 * Math.PI)) / tile;
      expect(delta - Math.round(delta)).toBeCloseTo(0, 8);
      expect(Math.abs(field.packetUV[axis])).toBeLessThan(1);
    }
  });
  it.each([5, 15, 23, 36])('keeps chop between short ripples and long packets at %s kn', (knots) => {
    const field = new SurfaceWind();
    field.update({ fromRad: 1.3, speedMs: knotsToMs(knots) }, 1, false, 'off');
    const chop = chopTileM * Math.hypot(field.chopUV.x, field.chopUV.y);
    const packet = -field.packetUV.x * packetTileM;
    const swell = -field.packetUV.y * swellTileM;
    expect(chop).toBeCloseTo(chopSpeedMs, 10);
    expect(chop).toBeGreaterThan(-field.rippleDrift * rippleTileM);
    expect(chop).toBeLessThan(packet);
    expect(packet).toBeLessThan(swell);
  });
  it('keeps both crossing chop phases continuous through tile and shader clock wraps', () => {
    const field = new SurfaceWind();
    const start = 1024 * 1000 - 0.5;
    const wind = { fromRad: 6.2, speedMs: 3 };
    field.update(wind, start, false, 'off');
    for (let second = 1; second <= 20; second++) {
      const before = { ...field.chopUV };
      field.update({ fromRad: 0.1, speedMs: 19 }, start + second, false, 'off');
      for (const [axis, component] of [
        ['x', 0.79],
        ['y', 0.49],
      ] as const) {
        const travel = before[axis] - field.chopUV[axis];
        const expected = (chopSpeedMs * component) / Math.hypot(0.79, 0.49);
        expect(Math.abs(field.chopUV[axis])).toBeLessThan(1);
        expect((travel - Math.round(travel)) * chopTileM).toBeCloseTo(expected, 8);
      }
    }
  });
  it('moves short gravity waves by their phase speed through a tile wrap and changing wind', () => {
    const field = new SurfaceWind();
    const speed = Math.sqrt((9.81 * (rippleTileM / 6.3)) / (2 * Math.PI));
    const period = rippleTileM / speed;
    const start = 250000 * period;
    field.update({ fromRad: 0.1, speedMs: 8 }, start - 0.1, false, 'off');
    const before = field.rippleDrift;
    field.update({ fromRad: 0.25, speedMs: 11 }, start + 0.1, false, 'off');
    expect(before).toBeLessThan(-0.9);
    expect(field.rippleDrift).toBeGreaterThan(-0.1);
    expect((1 + before - field.rippleDrift) * rippleTileM).toBeCloseTo(0.2 * speed, 8);
    // Paused weather edits may turn the texture but cannot advance its phase.
    const phase = field.rippleDrift;
    field.update({ fromRad: 1.15, speedMs: 18 }, start + 0.1, false, 'off');
    expect(field.rippleDrift).toBe(phase);
  });
  it('freezes patch and assist translation and fades the surface signal for reduced motion', () => {
    const f = new SurfaceWind(),
      wind = { fromRad: 1, speedMs: 8 };
    f.update(wind, 5, false, 'animated');
    const start = { ...f.patchOffset },
      packets = { ...f.packetUV },
      chop = { ...f.chopUV },
      ripple = f.rippleDrift,
      contrast = f.contrast;
    f.update(wind, 100, true, 'animated');
    expect(f.patchOffset).toEqual(start);
    expect(f.packetUV).toEqual(packets);
    expect(f.chopUV).toEqual(chop);
    expect(f.rippleDrift).toBe(ripple);
    expect(f.hatchOffset).toEqual(start);
    expect(f.contrast).toBeLessThan(contrast);
    f.update(wind, 101, false, 'static');
    const uninterrupted = new SurfaceWind();
    uninterrupted.update(wind, 6, false, 'off');
    expect(f.chopUV.x).toBeCloseTo(uninterrupted.chopUV.x, 10);
    expect(f.chopUV.y).toBeCloseTo(uninterrupted.chopUV.y, 10);
    expect(f.hatchOffset).toEqual(start);
    expect(f.patchOffset).not.toEqual(start);
  });
  it.each([0, 8, 10.79, 10.8, 13.9, 25])('gates spume at Beaufort six (%s m/s)', (speed) => {
    expect(spumeStrength(speed) > 0).toBe(beaufort(speed) >= 6);
  });
  it('caps the actual GPU pools and adds windrows only on High', () => {
    expect(windBudget).toEqual({
      low: { rain: 0, bow: 80, crest: 0, windrows: false },
      medium: { rain: 600, bow: 160, crest: 320, windrows: false },
      high: { rain: 1400, bow: 640, crest: 960, windrows: true },
    });
    for (const q of ['low', 'medium', 'high'] as const) {
      for (const n of [1, 5, 6, 29, 400]) {
        const counts = Array.from({ length: n }, (_, i) => bowQuads(q, n, i));
        expect(Math.max(...counts)).toBeLessThanOrEqual(windBudget[q].bow);
        expect(counts.reduce((sum, v) => sum + v, 0)).toBe(Math.min(5, n) * windBudget[q].bow);
      }
    }
    expect(HATCH_GRID ** 2).toBeLessThanOrEqual(150);
  });
});

it('holds the water pattern under a distant hull when the wind veers', () => {
  const wind = new SurfaceWind();
  const x = 2810,
    z = -3400;
  const atHull = () => [
    wind.pivot.x + x * wind.down.x + z * wind.down.y,
    wind.pivot.y + x * wind.down.y - z * wind.down.x,
  ];
  wind.update({ speedMs: 15, fromRad: 6.25 }, 980000, false, 'off', x, z);
  const start = atHull(),
    drift = { ...wind.chopUV };
  for (const fromRad of [0.06, 0.21, 0.9, 2.1, 4.2, 6.25]) {
    wind.update({ speedMs: 15, fromRad }, 980000, false, 'off', x, z);
    atHull().forEach((value, i) => expect(value).toBeCloseTo(start[i]!, 8));
    expect(wind.chopUV).toEqual(drift);
  }
});
