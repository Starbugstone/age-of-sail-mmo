import { describe, expect, it } from 'vitest';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import sky from '@shared/data/ocean/sky.json';
import { strikeAt } from './lightning';
import { createEnvironment } from './sky';

const from = Date.UTC(2026, 10, 3) / 1000;

describe('lightning', () => {
  it('needs heavy rain', () => {
    for (let t = 0; t < 600; t++) expect(strikeAt(from + t, sky.lightning.fromPrecipitation).glow).toBe(0);
  });

  it('is one soft swell of light at a time, never a flicker', () => {
    const dt = 1 / 60;
    let peaks = 0,
      lastPeak = -Infinity,
      shortest = Infinity,
      rising = false,
      last = 0,
      least = 0,
      most = 0;
    for (let t = 0; t < 1800; t += dt) {
      const { glow } = strikeAt(from + t, 0.91);
      least = Math.min(least, glow);
      most = Math.max(most, glow);
      if (glow < last && rising) {
        peaks++;
        shortest = Math.min(shortest, t - lastPeak);
        lastPeak = t;
      }
      rising = glow > last;
      last = glow;
    }
    expect(least).toBe(0);
    expect(most).toBeLessThanOrEqual(1);
    expect(peaks).toBeGreaterThan(40);
    // Guidance for photosensitive viewers allows three flashes a second. This is one in several.
    expect(shortest).toBeGreaterThan(4);
  });

  it('is the same strike for every captain', () => {
    expect(strikeAt(from + 321.5, 0.9)).toEqual(strikeAt(from + 321.5, 0.9));
  });

  it('gives the ear the bolt the eye sees, and the ear alone under reduced motion', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const environment = createEnvironment(scene, {
      initial: { seaState: 'storm', timeOfDayHours: 15, wind: { fromRad: 1, speedMs: 20 } },
    });
    const focus = Vector3.Zero();
    const camera = new ArcRotateCamera('orbit', 0, 1.3, 38, focus, scene);
    const { precipitation } = environment.optics.climate.weather;
    const flashes = (reducedMotion: boolean) => {
      const heard = new Set<number>();
      let seen = 0;
      for (let t = 0; t < 120; t += 0.25) {
        environment.setPlace({ eastM: 0, northM: 0, utcMs: (from + t) * 1000, lat: 41, lon: 12 });
        environment.update({ camera, focus, dtSec: 0.25, timeSec: t, reducedMotion });
        const { strike, thunderbolt } = environment.optics;
        expect(strike).toEqual(reducedMotion ? strikeAt(0, 0) : thunderbolt);
        if (thunderbolt.glow > 0) heard.add(thunderbolt.seed);
        seen += strike.glow;
      }
      return { heard: [...heard], seen };
    };
    const still = flashes(true);
    const expected = new Set<number>();
    for (let t = 0; t < 120; t += 0.25) {
      const strike = strikeAt(from + t, precipitation);
      if (strike.glow > 0) expected.add(strike.seed);
    }
    expect(expected.size).toBeGreaterThan(2);
    expect(still).toEqual({ heard: [...expected], seen: 0 });
    expect(flashes(false).seen).toBeGreaterThan(0);
    engine.dispose();
  });
});
