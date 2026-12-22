import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { burstAt, burstSeconds, burstSites, createBowSplash, createShoreBursts, splashBudget } from './splash';
import { surf } from './surf';
import { SurfaceWind } from './windVisuals';

const bounds = { minX: 0, minZ: 0, maxX: 256, maxZ: 256 };
/** A shore along x = 100 with the sea to the east: sheer in the south, a beach in the north. */
const elevationAt = (x: number, z: number) => (100 - x) * (z < 128 ? 0.6 : 0.03);

function stage(run: (scene: Scene, foam: RawTexture) => void) {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    run(scene, RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene));
  } finally {
    engine.dispose();
  }
}

describe('bursts on the rocks', () => {
  const sites = burstSites(bounds, elevationAt, () => 1);

  it('stand on the waterline of sheer shores only and face the sea', () => {
    expect(sites.length).toBeGreaterThan(3);
    for (const site of sites) {
      expect(site.z).toBeLessThan(140);
      expect(Math.abs(site.x - 100)).toBeLessThan(1);
      expect(site.seaX).toBeGreaterThan(0.95);
      expect(site.strength).toBeLessThanOrEqual(1);
    }
    expect(burstSites(bounds, elevationAt, () => 0)).toEqual([]);
  });

  it('go up once for each crest and are over before the next', () => {
    const site = { ...sites[0]!, strength: 1 };
    let bursts = 0,
      drawn = 0,
      last: number | undefined;
    const steps = 2000,
      crests = 20;
    for (let i = 0; i < steps; i++) {
      const burst = burstAt(site, (crests * i) / steps, 1.6, 0.2, 0.4);
      if (burst) {
        drawn++;
        if (last === undefined || burst.ageSec < last) bursts++;
        expect(burst.ageSec).toBeLessThanOrEqual(burstSeconds);
        expect(burst.power).toBeLessThanOrEqual(1.45);
      }
      last = burst?.ageSec;
    }
    expect(bursts).toBeGreaterThan(crests / 3);
    expect(bursts).toBeLessThanOrEqual(crests + 1);
    expect(drawn / steps).toBeLessThanOrEqual(burstSeconds / surf.secondsPerCrest);
    expect(burstAt(site, 3.3, 0, 0.2, 0.4)).toBeNull();
  });

  it('keep to the budget of the preset and stop for reduced motion', () => {
    stage((scene, foam) => {
      const bursts = createShoreBursts(scene, foam);
      const camera = new FreeCamera('eye', new Vector3(160, 10, 60), scene);
      camera.computeWorldMatrix();
      const many = Array.from({ length: 40 }, (_, i) => ({ ...sites[0]!, z: 40 + i, strength: 1 }));
      bursts.setSites(many, 0, 0);
      const draw = (quality: 'low' | 'medium' | 'high', reducedMotion = false) => {
        let most = 0;
        for (let crest = 0; crest < 6; crest += 0.1) {
          const ctx = { focus: Vector3.Zero(), camera, dtSec: 0.1, timeSec: crest, reducedMotion };
          most = Math.max(most, bursts.update(ctx, quality, crest, 2, new SurfaceWind(), 8, { x: 1, y: 1, z: 1 }));
        }
        return most;
      };
      expect(draw('low')).toBe(splashBudget.low.bursts);
      expect(draw('medium')).toBe(splashBudget.medium.bursts);
      expect(draw('high')).toBe(splashBudget.high.bursts);
      expect(draw('high', true)).toBe(0);
      bursts.dispose();
    });
  });
});

describe('bow splash', () => {
  const launches = {
    samples: new Float32Array(256).fill(0.8),
    wash: new Float32Array(256).fill(1),
    washStrength: 1,
    phase: 0,
  };

  it('draws sheets on every preset and nothing with reduced motion', () => {
    stage((scene, foam) => {
      const splash = createBowSplash(scene, foam);
      const camera = new FreeCamera('eye', new Vector3(0, 10, -30), scene);
      const wind = new SurfaceWind(),
        light = { x: 1, y: 1, z: 1 };
      const shown = (quality: 'low' | 'medium' | 'high', reducedMotion: boolean, from: typeof launches | undefined) => {
        const ctx = { focus: Vector3.Zero(), camera, dtSec: 0.1, timeSec: 1, reducedMotion };
        splash.update(ctx, quality, from, 0, wind, 8, 0.6, light);
        return scene.meshes.filter((m) => m.isEnabled()).length;
      };
      expect(shown('high', false, launches)).toBe(1);
      expect(shown('medium', false, launches)).toBe(1);
      expect(shown('low', false, launches)).toBe(1);
      expect(shown('high', true, launches)).toBe(0);
      expect(shown('high', false, undefined)).toBe(0);
      splash.dispose();
      expect(scene.meshes).toHaveLength(0);
    });
  });
});
