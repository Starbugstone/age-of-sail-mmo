import { describe, expect, it } from 'vitest';
import type { EnvironmentState, SeaStateId } from '@aos/contracts';
import look from '@shared/data/ocean/sea-look.json';
import { preset } from '../tests/preset';
import {
  faceStrength,
  seaLook,
  seaRoom,
  seaRoomGLSL,
  seaVeil,
  seaVeilGLSL,
  rimVeil,
  skylineVeil,
  skylineVeilGLSL,
} from './seaLook';
import { waveGLSL } from './waves';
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
    // A fresh wind can raise a rough sea even under the fair-weather sky.
    const fresh = weather('breeze', 24);
    expect(seaLook(1, fresh.overcast, fresh.breaking).breeze).toBe(0);
    for (const [state, kn] of [
      ['calm', 0],
      ['rough', 24],
      ['storm', 40],
    ] as const) {
      const w = weather(state, kn);
      expect(seaLook(1, w.overcast, w.breaking).breeze, state).toBe(0);
    }
    const storm = weather('storm', 40);
    expect(seaLook(1, storm.overcast, storm.breaking).clearAir).toBeCloseTo(look.clearAir.closed, 12);
    // At night the breeze's own look goes, but the air still stands between the eye and the far sea.
    expect(seaLook(0, breeze.overcast, breeze.breaking)).toEqual({ breeze: 0, clearAir: look.clearAir.night });
  });

  it('softens the long faces only for an eye high above the ship', () => {
    expect(faceStrength(50)).toBe(1);
    expect(faceStrength(200)).toBeLessThan(0.9);
    expect(faceStrength(2000)).toBeCloseTo(0.25, 12);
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
    expect(seaLook(-0.1, 0, 0.22)).toEqual({ breeze: 0, clearAir: look.clearAir.night });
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
    expect(waterVertex).toMatch(/float veil=seaLook\.y\*seaVeil\(eyeRange\);/);
    expect(waterVertex).toContain('veil+=(1.-veil)*seaLook.y*skylineVeil(grazing);');
    // Medium and Low fold the veil into their per-vertex fog. High carries it to its per-pixel fog.
    expect(waterVertex).toMatch(/vertexHaze=1\.-trans\*smoothstep\(\.10,\.30,trans\)\*\(1\.-veil\);/);
    expect(waterFragment).toMatch(/float haze=1\.-trans\*smoothstep\(\.10,\.30,trans\)\*\(1\.-airVeil\);/);
    expect(waterFragment).not.toContain('seaVeil(');
  });
});

describe('air over the skyline', () => {
  it('thickens the last degree of sea only, and matches the shader', () => {
    const { fromSlope, strength } = look.skyline;
    expect(skylineVeil(0)).toBe(strength);
    expect(skylineVeil(fromSlope)).toBe(0);
    expect(skylineVeil(1)).toBe(0);
    // From the chase camera, about 10 m up, the water beside the ship stays clear.
    expect(skylineVeil(10 / 300)).toBe(0);
    expect(strength).toBeLessThan(0.8);
    expect(skylineVeilGLSL).toContain(`return ${strength}*(1.-smoothstep(0.,${fromSlope},grazing));`);
    expect(waterVertex).toContain(skylineVeilGLSL);
  });

  it('melts the line itself in every light and weather, within a few pixels of it', () => {
    const { fromSlope, strength } = look.rim;
    expect(rimVeil(0)).toBe(strength);
    expect(strength).toBeGreaterThan(0.85);
    // About a dozen rows of a 900 pixel view.
    expect(rimVeil(fromSlope)).toBe(0);
    expect(fromSlope).toBeLessThan(0.015);
    expect(skylineVeilGLSL).toContain(`return ${strength}*(1.-smoothstep(0.,${fromSlope},grazing));`);
    // Not scaled by the clear air: a night or a gale ruled the hardest line of all.
    expect(waterVertex).toContain('veil+=(1.-veil)*rimVeil(grazing);');
  });
});

describe('sea room for the whitecap families', () => {
  const { exposureFrom, exposureTo, depthFromM, depthToM } = look.seaRoom;

  it('leaves the open sea alone and calms sheltered and shoal water', () => {
    // Open water off the chart reads 80 m, and the shelter term reads one away from land.
    expect(seaRoom(1, 80)).toBe(1);
    expect(seaRoom(1, depthToM)).toBe(1);
    // The shelter term bottoms out at 0.3 in a cove (dispersion.ts, coastalShelter).
    expect(seaRoom(0.3, 80)).toBe(0);
    expect(seaRoom(exposureFrom, 80)).toBe(0);
    expect(seaRoom(1, depthFromM)).toBe(0);
    expect(seaRoom(1, -2)).toBe(0);
    let last = 0;
    for (let i = 0; i <= 100; i++) {
      const u = i / 100;
      const room = seaRoom(exposureFrom + (exposureTo - exposureFrom) * u, depthFromM + (depthToM - depthFromM) * u);
      expect(room).toBeGreaterThanOrEqual(last);
      expect(room).toBeLessThanOrEqual(1);
      last = room;
    }
    expect(last).toBe(1);
  });

  it('gives the shader the same curve, from the shelter the swell already read', () => {
    const [e0, e1, d0, d1] = [...seaRoomGLSL.matchAll(/smoothstep\(([\d.]+),([\d.]+),/g)].flatMap((m) =>
      m.slice(1, 3).map(Number),
    );
    expect([e0, e1, d0, d1]).toEqual([exposureFrom, exposureTo, depthFromM, depthToM]);
    expect(waterVertex).toContain(seaRoomGLSL);
    expect(waterVertex).toContain('haven=vec2(seaRoomAt(shoreExposure,seabedDepth),shoreExposure);');
    // No lookup of its own: the wave function publishes the exposure it fetched for the swell.
    expect(waveGLSL).toContain('shoreExposure=exposure;');
    expect(waterVertex.split('phaseGroup(').length).toBe(waveGLSL.split('phaseGroup(').length);
  });

  it('thins the families only, and dissolves every foam against the same web', () => {
    expect(waterFragment).toContain('float capGroup=1.+9.*breezeLook*seaRoom*smoothstep(.62,.74,family);');
    const lookups = (defines: string[]) => preset(waterFragment, defines).split('textureGrad(foamMap,').length - 1;
    expect(['WATER_HIGH', 'WATER_MEDIUM', 'WATER_LOW'].map((quality) => lookups([quality]))).toEqual([2, 1, 0]);
    // The breakers bring the second web to Medium and the first to Low.
    expect(['WATER_HIGH', 'WATER_MEDIUM', 'WATER_LOW'].map((quality) => lookups([quality, 'SURF']))).toEqual([2, 2, 1]);
  });
});
