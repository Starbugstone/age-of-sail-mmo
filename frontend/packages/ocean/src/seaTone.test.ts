import { describe, expect, it } from 'vitest';
import tones from '@shared/data/ocean/sea-tones.json';
import { createSeaTone, seaTone, seaUnderSky } from './seaTone';
import { waterFragment, waterVertex } from './waterShader';

const channels = ['deep', 'lit', 'glow'] as const;
const luminance = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

describe('sea colour by region', () => {
  it('gives the coasts of the Mediterranean colours a player can tell apart', () => {
    const venice = seaTone(45.2, 12.8).lit,
      aegean = seaTone(37.5, 25.2).lit,
      delta = seaTone(31.7, 31.2).lit;
    // The Aegean is cobalt, the upper Adriatic greener, the Nile outflow greenest.
    const blueOverGreen = (c: readonly number[]) => c[2]! / c[1]!;
    expect(blueOverGreen(aegean)).toBeGreaterThan(blueOverGreen(venice) + 0.15);
    expect(blueOverGreen(venice)).toBeGreaterThan(blueOverGreen(delta) + 0.1);
  });

  it('keeps troughs dark, faces lighter and thin crests lightest everywhere on the map', () => {
    for (let lat = 30; lat <= 46; lat += 0.5)
      for (let lon = -6; lon <= 36; lon += 0.5) {
        const tone = seaTone(lat, lon);
        for (const name of channels)
          for (const v of tone[name]) {
            expect(v).toBeGreaterThan(0);
            expect(v).toBeLessThan(0.7);
          }
        expect(luminance(tone.lit)).toBeGreaterThan(2 * luminance(tone.deep));
        expect(luminance(tone.glow)).toBeGreaterThan(luminance(tone.lit));
      }
  });

  it('changes too slowly to see a line in the water', () => {
    // A kilometre on, no channel may move by one step of an 8-bit display.
    for (const region of tones.regions)
      for (const [north, east] of [
        [0.009, 0],
        [0, 0.012],
      ] as const)
        for (const reach of [0, 0.5, 1, 2]) {
          const lat = region.lat + (reach * region.reachKm) / 111.32;
          const a = seaTone(lat, region.lon),
            b = seaTone(lat + north, region.lon + east);
          for (const name of channels)
            for (let i = 0; i < 3; i++) expect(Math.abs(a[name][i]! - b[name][i]!)).toBeLessThan(1 / 255);
        }
  });

  it('greys under a storm deck and turns green at a low sun, no lighter or darker', () => {
    const own = seaTone(38, 12);
    const clear = seaUnderSky(own, 0, 0.3, createSeaTone()),
      storm = seaUnderSky(own, 0, 1, createSeaTone()),
      dusk = seaUnderSky(own, 1, 0, createSeaTone());
    expect(clear).toEqual(own);
    const spread = (c: readonly number[]) => (Math.max(...c) - Math.min(...c)) / luminance(c);
    for (const name of channels) {
      for (const tone of [storm, dusk]) expect(luminance(tone[name])).toBeCloseTo(luminance(own[name]), 3);
      expect(spread(storm[name])).toBeLessThan(0.75 * spread(own[name]));
      expect(dusk[name][2] / dusk[name][1]).toBeLessThan(own[name][2] / own[name][1]);
    }
  });

  it('colours both the near mesh and the far sea', () => {
    expect(waterVertex).toContain('bodyColor=mix(seaDeep,seaLit,');
    expect(waterFragment).toContain('vec3 sea=mix(seaDeep*1.05,seaLit*1.04,waveLight);');
  });
});
