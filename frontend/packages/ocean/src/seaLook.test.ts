import { describe, expect, it } from 'vitest';
import type { EnvironmentState, SeaStateId } from '@aos/contracts';
import look from '@shared/data/ocean/sea-look.json';
import { seaLook, seaVeil, seaVeilGLSL } from './seaLook';
import { waterFragment, waterVertex } from './waterShader';
import { MarineClimate } from './weather';

const knots = (kn: number) => kn * 0.514444;
function weather(seaState: SeaStateId, windKn: number) {
  const env: EnvironmentState = { seaState, timeOfDayHours: 14, wind: { fromRad: 0, speedMs: knots(windKn) } };
  return new MarineClimate(env).weather;
}

describe('daytime look of the sea', () => {
  it('shapes a sailing breeze by day and leaves calm, rough, storm and night seas alone', () => {
    const breeze = weather('breeze', 13);
    expect(seaLook(1, breeze.overcast, breeze.breaking)).toEqual({ breeze: 1, clearAir: 1 });
    // The fresh end of the preset still counts as a breeze.
    const fresh = weather('breeze', 24);
    expect(seaLook(1, fresh.overcast, fresh.breaking).breeze).toBe(1);
    for (const [state, kn] of [
      ['calm', 9],
      ['rough', 24],
      ['storm', 40],
    ] as const) {
      const w = weather(state, kn);
      expect(seaLook(1, w.overcast, w.breaking).breeze, state).toBe(0);
    }
    const storm = weather('storm', 40);
    expect(seaLook(1, storm.overcast, storm.breaking)).toEqual({ breeze: 0, clearAir: 0 });
    // Night: both weights are exactly zero, so every term they scale drops out of the shader.
    expect(seaLook(0, breeze.overcast, breeze.breaking)).toEqual({ breeze: 0, clearAir: 0 });
  });

  it('stays within 0 to 1 and changes smoothly through weather and twilight', () => {
    let last = seaLook(0, 0, 0);
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      for (const now of [seaLook(u, 0.08, 0.22), seaLook(1, u, 0.22), seaLook(1, 0.08, u)]) {
        expect(now.breeze).toBeGreaterThanOrEqual(0);
        expect(now.breeze).toBeLessThanOrEqual(1);
        expect(now.clearAir).toBeGreaterThanOrEqual(0);
        expect(now.clearAir).toBeLessThanOrEqual(1);
      }
      // No step in the breaking window larger than a smooth ramp of this width allows.
      const next = seaLook(1, 0.08, u);
      if (i > 0) expect(Math.abs(next.breeze - last.breeze)).toBeLessThan(0.1);
      last = next;
    }
    // Daylight out of range (a caller's rounding) cannot push the weights past their limits.
    expect(seaLook(1.2, 0, 0.22)).toEqual({ breeze: 1, clearAir: 1 });
    expect(seaLook(-0.1, 0, 0.22)).toEqual({ breeze: 0, clearAir: 0 });
  });
});

describe('aerial veil over the far sea', () => {
  const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  it('leaves the water near the ship alone, grows with distance and never hides the sea by itself', () => {
    const nearest = Math.min(...look.veil.bands.map((band) => band.fromM));
    expect(seaVeil(0)).toBe(0);
    expect(seaVeil(nearest)).toBe(0);
    let last = 0;
    for (let d = 0; d <= 20_000; d += 50) {
      const veil = seaVeil(d);
      expect(veil).toBeGreaterThanOrEqual(last);
      last = veil;
    }
    const full = look.veil.scale * look.veil.bands.reduce((sum, band) => sum + band.weight, 0);
    expect(last).toBeCloseTo(full, 12);
    expect(full).toBeGreaterThan(0.3);
    expect(full).toBeLessThan(0.7);
  });

  it('gives the shader the same curve as the CPU reference', () => {
    const scale = Number(/return ([\d.]+)\*\(/.exec(seaVeilGLSL)?.[1]);
    const terms = [...seaVeilGLSL.matchAll(/([\d.]+)\*smoothstep\(([\d.]+),([\d.]+),d\)/g)].map((m) =>
      m.slice(1, 4).map(Number),
    );
    expect(terms).toHaveLength(look.veil.bands.length);
    for (const d of [0, 150, 400, 900, 1650, 2400, 3300, 5100, 7000, 9000, 12_500]) {
      const shader = scale * terms.reduce((sum, [w, a, b]) => sum + w! * smoothstep(a!, b!, d), 0);
      expect(shader).toBeCloseTo(seaVeil(d), 12);
    }
  });

  it('is applied once per vertex, and every preset fades to the horizon through it', () => {
    expect(waterVertex).toContain(seaVeilGLSL);
    expect(waterVertex).toMatch(/float veil=seaLook\.y\*seaVeil\(length\(base-cameraPosition\)\);/);
    // Medium folds the veil into its per-vertex fog. The other presets carry it to their per-pixel fog.
    expect(waterVertex).toMatch(/mediumHaze=1\.-trans\*smoothstep\(\.10,\.30,trans\)\*\(1\.-veil\);/);
    expect(waterFragment).toMatch(/float haze=1\.-trans\*smoothstep\(\.10,\.30,trans\)\*\(1\.-airVeil\);/);
    expect(waterFragment).not.toContain('seaVeil(');
  });
});
