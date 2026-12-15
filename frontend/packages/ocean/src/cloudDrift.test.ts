import { describe, expect, it } from 'vitest';
import sky from '@shared/data/ocean/sky.json';
import { CloudDrift, deckAtlasUV, deckPoint } from './cloudDrift';
import { horizonGLSL } from './sky';

const PERIOD = sky.deck.tilePeriod;

/** Babylon's CreateSphere direction and UV for one vertex, with the dome's chartUV (sky.ts). */
function domeVertex(uRaw: number, vRaw: number) {
  const a = vRaw * Math.PI,
    b = uRaw * 2 * Math.PI;
  const d = { x: Math.sin(a) * Math.cos(b), y: Math.cos(a), z: -Math.sin(a) * Math.sin(b) };
  const u = uRaw + 0.25;
  return { d, chart: { u: u - Math.floor(u), v: (Math.asin(Math.min(1, Math.max(0, d.y))) * 2) / Math.PI } };
}

describe('deck projection', () => {
  it('reads the atlas exactly where the dome mesh did before any drift', () => {
    for (const [u, v] of [
      [0.03, 0.1],
      [0.31, 0.25],
      [0.52, 0.4],
      [0.77, 0.47],
      [0.9, 0.02],
    ] as const) {
      const { d, chart } = domeVertex(u, v);
      const uv = deckAtlasUV(deckPoint(d));
      expect(Math.abs(((uv.u - chart.u + 1.5) % 1) - 0.5)).toBeLessThan(1e-9);
      expect(uv.v).toBeCloseTo(chart.v, 9);
    }
  });

  it('keeps the horizon on the horizon and the deck overhead overhead', () => {
    expect(deckAtlasUV({ x: 0, z: 0 }).v).toBeCloseTo(1, 9);
    expect(deckAtlasUV({ x: 40, z: 0 }).v).toBe(0);
  });

  it('uses the measured curvature in the shaders', () => {
    expect(horizonGLSL).toContain(`const float deckCurve=${sky.deck.curve};`);
  });
});

function sail(drift: CloudDrift, seconds: number, fromRad: number, speedMs: number, step = 0.1, t0 = 0) {
  let worst = 0;
  for (let t = t0; t <= t0 + seconds + 1e-9; t += step) {
    drift.advance(t, fromRad, speedMs);
    worst = Math.max(worst, drift.offset);
  }
  return worst;
}

describe('CloudDrift', () => {
  it('moves the clouds downwind, veered with height, at the wind aloft over the deck height', () => {
    const drift = new CloudDrift();
    // A northerly: the clouds go south, veered a little to the west.
    sail(drift, 10, 0, 8);
    const s = drift.shift;
    const moved = Math.hypot(s.x, s.y);
    expect(moved).toBeCloseTo(CloudDrift.speed(8) * 10, 6);
    expect(s.y).toBeLessThan(0);
    expect(s.x).toBeLessThan(0);
    expect(Math.atan2(-s.x, -s.y)).toBeCloseTo((sky.drift.veerDeg * Math.PI) / 180, 6);
    // A cloud 1500 m up in a 13 m/s wind aloft crosses the zenith at about half a degree a second.
    expect((CloudDrift.speed(8) * 180) / Math.PI).toBeGreaterThan(0.4);
    expect((CloudDrift.speed(8) * 180) / Math.PI).toBeLessThan(0.6);
  });

  it('never strays far from a sharp view, whatever the wind does', () => {
    const drift = new CloudDrift();
    let worst = 0;
    let t = 0;
    for (const [fromRad, speedMs, seconds] of [
      [0.3, 25, 900],
      [2.1, 25, 900],
      [0.79, 30, 900],
      [4, 3, 600],
    ] as const) {
      worst = Math.max(worst, sail(drift, seconds, fromRad, speedMs, 0.25, t));
      t += seconds + 0.25;
    }
    // Half a tile plus the hysteresis and one fade's drift at gale force, with room for a corner.
    expect(worst).toBeLessThan(PERIOD * 0.75 + CloudDrift.speed(30) * sky.drift.fadeSec);
  });

  it('fades between two views of the same clouds: the shifts differ by whole tiles', () => {
    const drift = new CloudDrift();
    let fading = 0;
    for (let t = 0; t < 1200; t += 0.25) {
      drift.advance(t, 1, 20);
      if (drift.blend > 0 && drift.blend < 1) fading++;
      const s = drift.shift;
      for (const d of [s.x - s.z, s.y - s.w]) expect(Math.abs(d / PERIOD - Math.round(d / PERIOD))).toBeLessThan(1e-9);
    }
    expect(fading).toBeGreaterThan(0);
  });

  it('blends continuously frame to frame', () => {
    const drift = new CloudDrift();
    let last = drift.blend;
    for (let t = 0; t < 1200; t += 1 / 60) {
      drift.advance(t, 2, 22);
      expect(Math.abs(drift.blend - last)).toBeLessThan(0.01);
      last = drift.blend;
    }
  });

  it('holds still for reduced motion, a paused clock and a second binding in the same frame', () => {
    const drift = new CloudDrift();
    drift.advance(0, 0, 10);
    drift.advance(0.5, 0, 10);
    const moved = { ...drift.shift };
    drift.advance(0.5, 0, 10);
    expect(drift.shift).toEqual(moved);
    drift.advance(9, 0, 10, true);
    expect(drift.shift).toEqual(moved);
    drift.advance(4, 0, 10);
    expect(drift.shift).toEqual(moved);
  });

  it('keeps moving across a long step without frames, and lands on a sharp view', () => {
    const stepped = new CloudDrift();
    stepped.advance(0, 0, 10);
    stepped.advance(600, 0, 10);
    const framed = new CloudDrift();
    sail(framed, 600, 0, 10, 1 / 30);
    const s = stepped.shift,
      f = framed.shift;
    // Both show the same clouds: the shifts differ by whole tiles.
    for (const d of [s.x - f.x, s.y - f.y]) expect(Math.abs(d / PERIOD - Math.round(d / PERIOD))).toBeLessThan(1e-6);
    expect(stepped.blend === 0 || stepped.blend === 1).toBe(true);
    expect(stepped.offset).toBeLessThanOrEqual((PERIOD * Math.SQRT2) / 2 + 1e-9);
  });
});
