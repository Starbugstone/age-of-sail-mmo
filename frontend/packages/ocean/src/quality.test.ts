import { expect, it, vi } from 'vitest';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Effect } from '@babylonjs/core/Materials/effect';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { createOcean } from './ocean';
import { createEnvironment } from './sky';
import { SurfacePulses } from './surfacePulses';

it('keeps the active grid until the latest preset compiles and ignores late completions after disposal', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const environment = createEnvironment(scene, {
    initial: { seaState: 'breeze', timeOfDayHours: 15, wind: { fromRad: 1, speedMs: 7 } },
  });
  const ocean = createOcean(scene, { environment });
  ocean.setFocusShip(new TransformNode('ship', scene), environment.key);
  const water = scene.getMeshByName('Gerstner ocean')!;
  expect(ocean.surface).toBe(water);
  expect(environment.dome).toBe(scene.getMeshByName('atmosphere'));
  expect(environment.dome.material?.disableDepthWrite).toBe(true);
  const surface = water.material as ShaderMaterial;
  new ArcRotateCamera('orbit', 0, 1.32, 125, Vector3.Zero(), scene);
  try {
    const bootCount = scene.materials.length;
    ocean.setQuality('low');
    const initial = water.getTotalVertices();
    expect(scene.materials).toHaveLength(bootCount);
    for (const texture of surface.getActiveTextures()) vi.spyOn(texture, 'isReady').mockReturnValue(true);
    scene.render();
    expect(surface.onError).toBeNull();

    // Hold the completion callbacks so the first request can finish last.
    const finish: (() => void)[] = [];
    vi.spyOn(Effect.prototype, 'executeWhenCompiled').mockImplementation(function (this: Effect, callback) {
      finish.push(() => callback(this));
    });
    const check = ShaderMaterial.prototype.isReady;
    vi.spyOn(ShaderMaterial.prototype, 'isReady').mockImplementation(function (this: ShaderMaterial, ...args) {
      check.apply(this, args);
      return false;
    });
    ocean.setQuality('high');
    ocean.setQuality('medium');
    expect(water.getTotalVertices()).toBe(initial);
    expect(scene.customRenderTargets).toHaveLength(0);
    finish[1]!();
    const medium = water.getTotalVertices();
    expect(medium).toBeGreaterThan(initial);
    finish[0]!();
    expect(water.getTotalVertices()).toBe(medium);
    expect(scene.customRenderTargets).toHaveLength(0);
    ocean.setQuality('high');
    finish[2]!();
    expect(water.getTotalVertices()).toBeGreaterThan(medium);
    expect(ocean.surface).toBe(water);
    expect(scene.customRenderTargets).toHaveLength(1);
    ocean.setQuality('low');
    expect(scene.customRenderTargets).toHaveLength(1);
    ocean.dispose();
    finish[3]!();
    expect(scene.customRenderTargets).toHaveLength(0);
    expect(water.isDisposed()).toBe(true);
    expect(scene.materials.some((mat) => mat.name.startsWith('sea program'))).toBe(false);
  } finally {
    vi.restoreAllMocks();
    engine.dispose();
  }
});

it('keeps the sea visible while a hunt loads, even across a preset change or a cancelled approach', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const environment = createEnvironment(scene, {
    initial: { seaState: 'breeze', timeOfDayHours: 15, wind: { fromRad: 1, speedMs: 7 } },
  });
  const pulses = new SurfacePulses();
  const ocean = createOcean(scene, { environment, pulses, deferSurge: true });
  const water = ocean.surface.material as ShaderMaterial;
  const definitions = () => [...water.options.defines];
  new ArcRotateCamera('orbit', 0, 1.32, 125, Vector3.Zero(), scene);
  try {
    ocean.setFocusShip(new TransformNode('ship', scene), environment.key);
    for (const texture of water.getActiveTextures()) vi.spyOn(texture, 'isReady').mockReturnValue(true);
    scene.render();
    const ordinary = definitions();
    const callbacks: (() => void)[] = [];
    vi.spyOn(Effect.prototype, 'executeWhenCompiled').mockImplementation(function (this: Effect, callback) {
      callbacks.push(() => callback(this));
    });
    const ready = ShaderMaterial.prototype.isReady;
    vi.spyOn(ShaderMaterial.prototype, 'isReady').mockImplementation(function (this: ShaderMaterial, ...args) {
      ready.apply(this, args);
      return false;
    });
    ocean.setSurge(true);
    expect(definitions()).toEqual(ordinary);
    ocean.setSurge(false);
    callbacks[0]!();
    expect(definitions()).toEqual(ordinary);
    ocean.setSurge(true);
    ocean.setQuality('high');
    callbacks[1]!();
    expect(definitions()).toEqual(ordinary);
    callbacks[2]!();
    const elevated = definitions();
    expect(elevated).toEqual(['LOCAL_SURGE true', 'SHIP_LIGHT true', 'FAR_SWELL true', 'WATER_HIGH true']);
    pulses.shade(5, 6, 12, 1);
    ocean.setSurge(false);
    expect(pulses.body[3]).toBe(0);
    expect(definitions()).toEqual(elevated);
    callbacks[3]!();
    expect(definitions()).toEqual(['SHIP_LIGHT true', 'FAR_SWELL true', 'WATER_HIGH true']);
  } finally {
    vi.restoreAllMocks();
    ocean.dispose();
    engine.dispose();
  }
});
