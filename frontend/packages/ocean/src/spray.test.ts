import { describe, expect, it } from 'vitest';
import { sprayStrength } from './wakeGeometry';
import { SprayHistory, sprayHz, spraySlots } from './spray';
import { crestSpray, SurfaceWind } from './windVisuals';
import weather from '@shared/data/ocean/weather.json';

describe('breaking water and airborne spray', () => {
  it('retains the launch height and impulse across frame rates and paused renders', () => {
    const sample = (hz: number) => {
      const history = new SprayHistory();
      for (let frame = 0; frame <= hz; frame++) {
        const t = frame / hz;
        history.update(t, 12 * t, 0, t * 2, 1 - t, t, 5);
      }
      const held = history.samples.slice();
      history.update(1, 12, 0, 2, 0, 1, 5);
      expect(history.samples).toEqual(held);
      expect(history.phase).toBe(0);
      return held;
    };
    const slow = sample(10);
    const fast = sample(144);
    for (let i = 1; i < spraySlots; i++) {
      const t = 1 - (i - 1) / sprayHz;
      for (const data of [slow, fast]) {
        expect(data[4 * i]).toBeCloseTo(t * 2);
        expect(data[4 * i + 1]).toBeCloseTo(1 - t);
        expect(data[4 * i + 2]).toBeCloseTo(t);
        expect(data[4 * i + 3]).toBe(5);
      }
    }
  });

  it('clears stale launch samples on relocation, a clock jump, rewind or disabling spray', () => {
    const history = new SprayHistory();
    history.update(0, 0, 0, 1, 2, 0.9, 6);
    for (const [t, x, height] of [
      [0.04, 100, -1],
      [4, 100, 2],
      [3, 100, 3],
      [3.01, 100, 0],
    ] as const) {
      if (!height) history.reset();
      history.update(t, x, 0, height, 0, 0.2, 2);
      for (let i = 0; i < spraySlots; i++) expect(history.samples[4 * i]).toBe(height);
    }
  });

  it('spills in a breeze, keeps calm water quiet and caps storm spray', () => {
    const { calm, breeze, rough, storm } = weather.presets;
    expect(crestSpray(calm.breaking, 4)).toBe(0);
    const caps = crestSpray(breeze.breaking, 8);
    expect(caps).toBeGreaterThan(0);
    expect(crestSpray(rough.breaking, 14)).toBeGreaterThan(caps);
    expect(crestSpray(storm.breaking, 23)).toBe(1);
  });

  it('a rising sea can hit a stopped hull and released drops survive the fall', () => {
    const strength = sprayStrength(0, 0.9, 0, 2.4);
    expect(strength).toBeGreaterThan(0.5);
    expect(sprayStrength(0, 0.9, 0, -2.4)).toBe(0);
    const history = new SprayHistory();
    history.update(0, 0, 0, 1, 0, strength, 0);
    for (let i = 1; i <= 20; i++) {
      history.update(i / sprayHz, 0, 0, 0, 0, 0, 0);
      expect(history.airborne).toBe(i <= sprayHz);
    }
  });

  it('wraps on whole tiles at both foam scales', () => {
    const field = new SurfaceWind();
    const wind = { fromRad: 0, speedMs: 10 };
    for (let tick = 1; tick <= 240; tick++) {
      const previous = field.laceUV.x;
      field.update(wind, tick / 12, false, 'off');
      const wrap = field.laceUV.x - previous + (10 * 0.42 * 0.055 * 0.58) / 12;
      expect(wrap / 2).toBeCloseTo(Math.round(wrap / 2), 8);
    }
  });
});
