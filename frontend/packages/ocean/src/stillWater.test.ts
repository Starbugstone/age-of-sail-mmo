import { describe, expect, it } from 'vitest';
import { PhaseAtlas, shelter } from './dispersion';
import { ledgeVertexGLSL, opticalDepth } from './shoreWater';
import { landRangeGLSL, stillnessGLSL } from './stillWater';
import { waterFragment, waterVertex } from './waterShader';
import { MarineClimate } from './weather';

const bounds = { minX: -1024, minZ: -1024, maxX: 1024, maxZ: 1024 };
const phases = new Float64Array(12);
const reaches = (atlas: PhaseAtlas, x: number, z: number) => atlas.sample(x, z, phases);
/** A round lagoon whose mouth opens to the south. */
const lagoon = (radiusM: number) => (x: number, z: number) => {
  const r = Math.hypot(x, z);
  return r > radiusM && r < radiusM + 180 && !(z < 0 && Math.abs(x) < 70) ? -6 : 30;
};

describe('sheltered water', () => {
  it('lies still in a lagoon far wider than the lee of its shores', () => {
    const atlas = new PhaseAtlas(bounds, lagoon(420), 129);
    expect(reaches(atlas, 0, 0)).toBeLessThan(0.2);
    expect(reaches(atlas, 0, 1000)).toBeGreaterThan(reaches(atlas, 0, 0));
  });

  it('leaves the open sea and a straight coast to the swell', () => {
    const straight = new PhaseAtlas(bounds, (x) => (x > 0 ? x / 4 + 1 : -5), 129);
    expect(reaches(straight, 900, 0)).toBeGreaterThan(0.9);
    // Half of the bearings meet land close in: the lee of the coast alone, never a closed bay.
    expect(reaches(straight, 60, 0)).toBeGreaterThan(0.29);
  });

  it('calms a port behind its moles, and fades back to the sea', () => {
    const calmAt = (x: number) => Math.max(0, 1 - Math.abs(x) / 400);
    const port = new PhaseAtlas(bounds, () => 30, 129, undefined, undefined, calmAt);
    expect(reaches(port, 0, 0)).toBeCloseTo(1 - shelter.stillness, 2);
    let last = 0;
    for (let x = 0; x <= 480; x += 16) {
      const here = reaches(port, x, 0);
      expect(here).toBeGreaterThanOrEqual(last);
      last = here;
    }
    expect(last).toBe(1);
    // The sea must keep reading its shelter where no land dries at all.
    expect(port.coastal).toBe(true);
  });

  it('stills the sampled waves with the drawn ones', () => {
    const { waves } = new MarineClimate({
      seaState: 'rough',
      wind: { fromRad: 1, speedMs: 12 },
      timeOfDayHours: 12,
    });
    const rms = () => {
      let sum = 0;
      for (let i = 0; i < 200; i++) sum += waves.heightAt(0, 0, i / 3) ** 2;
      return Math.sqrt(sum / 200);
    };
    waves.atlas = new PhaseAtlas(bounds, () => 30, 65);
    const open = rms();
    waves.atlas = new PhaseAtlas(
      bounds,
      () => 30,
      65,
      undefined,
      undefined,
      () => 1,
    );
    expect(rms()).toBeLessThan(0.2 * open);
  });

  it('mirrors the shore in the coastal program only', () => {
    expect(waterVertex).toContain(landRangeGLSL);
    for (const stage of [waterVertex, waterFragment]) expect(stage).toContain(stillnessGLSL);
    expect(waterFragment).toContain('uniform sampler2D worldMap;');
  });
});

describe('the bed under clear water', () => {
  it('stays shallow off a beach and drops away under a cliff', () => {
    const [, sand, rock, from, to] = /depth\*\(([\d.]+)\+([\d.]+)\*max\(ledge,smoothstep\(([\d.]+),([\d.]+),depth\)\)\)/
      .exec(opticalDepth)!
      .map(Number);
    const optical = (depth: number, ledge: number) => {
      const t = Math.min(1, Math.max(0, (depth - from!) / (to! - from!)));
      return depth * (sand! + rock! * Math.max(ledge, t * t * (3 - 2 * t)));
    };
    expect(optical(10, 1)).toBeCloseTo(10, 6);
    expect(optical(8, 0)).toBeLessThan(4);
    // The shelf rejoins the charted depth before the shallows end at 28 m, so no line shows there.
    expect(optical(27, 0)).toBeCloseTo(27, 6);
    for (let d = 1; d < 30; d++) expect(optical(d, 0)).toBeGreaterThan(optical(d - 1, 0));
    expect(waterVertex).toContain(ledgeVertexGLSL);
  });
});

describe('the swell beyond the mesh', () => {
  it('carries the components of the waves the hulls ride', () => {
    const { waves } = new MarineClimate({
      seaState: 'breeze',
      wind: { fromRad: 1, speedMs: 9 },
      timeOfDayHours: 12,
    });
    const seconds = waves.shaderTime(1064);
    expect(seconds).toBe(40);
    for (let band = 0; band < 4; band++) {
      const [kx, kz, omega, phase] = Array.from(waves.shaderK.subarray(4 * band, 4 * band + 4));
      const [east, north, length, turns] = [0, 1, 2, 3].map((part) => waves.farSwellK[4 * part + band]!);
      expect([east, north]).toEqual([kx, kz]);
      expect(length).toBeCloseTo(Math.hypot(kx!, kz!), 6);
      expect(Math.sin(2 * Math.PI * turns!)).toBeCloseTo(Math.sin(phase! - omega! * seconds), 4);
      expect(waves.farSwellA[band]).toBe(waves.shaderA[3 * band]);
    }
  });
});
