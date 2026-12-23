import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { createOcean } from './ocean';
import { createParticles } from './particles';
import { createEnvironment } from './sky';
import {
  bowImpact,
  bowRise,
  entrySpray,
  immersedWidth,
  sprayStrength,
  trailStrength,
  wakeStrength,
  waterline,
} from './wakeGeometry';
import { sampleHullWash, sheetRise, SprayHistory, sprayHz, spraySlots, sprayStations } from './spray';
import { crestSpray, SurfaceWind, windBudget } from './windVisuals';
import { wavesAtSailingWind } from './weather';

describe('breaking water and airborne spray', () => {
  it.each([0, Math.PI / 2, 4.7])('keeps low spray on opposite sides of the hull at heading %s', (heading) => {
    const hull = {
      position: () => ({ x: 11, z: -13 }),
      headingRad: () => heading,
      speedMs: () => 4,
      lengthM: 30,
      beamM: 8,
    };
    const dx = Math.sin(heading),
      dz = Math.cos(heading);
    const points = new Float32Array(2 * sprayStations * 4);
    const waves = {
      sample(x: number, z: number, t: number) {
        const slope = (x - 11) * dz - (z + 13) * dx > 0 ? 0.4 : -0.4;
        return { height: t + 0.12 * x - 0.22 * z, normal: { x: slope * dx, y: Math.sqrt(0.84), z: slope * dz } };
      },
    };
    sampleHullWash(points, hull, waves, 4);
    for (let i = 0; i < sprayStations * 2; i++) {
      const x = points[4 * i]!,
        z = points[4 * i + 2]!;
      const side = i < sprayStations ? 1 : -1;
      const offset = ((x - 11) * dz - (z + 13) * dx) * side;
      const along = ((x - 11) * dx + (z + 13) * dz) / hull.lengthM;
      expect(offset).toBeGreaterThan(0);
      expect(offset).toBeLessThan(hull.beamM / 2);
      expect(along).toBeGreaterThan(waterline.stern);
      expect(along).toBeLessThan(waterline.bow);
      if (i % sprayStations > 0) {
        const step = (x - points[4 * i - 4]!) * dx + (z - points[4 * i - 2]!) * dz;
        expect(step).toBeGreaterThan(0);
      }
      expect(points[4 * i + 1]).toBeCloseTo(waves.sample(x, z, 4).height + sheetRise(hull, along * hull.lengthM), 5);
      expect(points[4 * i + 3]).toBe(side > 0 ? 0 : 1);
    }
  });

  it.each([
    [30, 8],
    [27, 7.1],
    [16, 4.7],
  ])('places both fans against the pitched and heeled %s m hull with 14 probes', (lengthM, beamM) => {
    const pos = { x: 11, z: -13 };
    const pose = { pos, headingRad: 1.9, heaveM: -0.2, pitchRad: 0.048, rollRad: 0.19 };
    const hull = { lengthM, beamM, pose, position: () => pos, headingRad: () => pose.headingRad, speedMs: () => 5 };
    const water = (x: number, z: number) => 0.06 * (x - pos.x) - 0.04 * (z - pos.z);
    let queries = 0;
    const points = new Float32Array(2 * sprayStations * 4);
    const waves = {
      sample(x: number, z: number) {
        queries++;
        return { height: water(x, z), normal: { x: -0.06, y: 1, z: 0.04 } };
      },
    };
    sampleHullWash(points, hull, waves, 10);
    expect(queries).toBe(14);
    const inverse = Quaternion.RotationYawPitchRoll(pose.headingRad, -pose.pitchRad, -pose.rollRad).conjugate();
    for (let i = 0; i < points.length; i += 4) {
      const x = points[i]!,
        y = water(points[i]!, points[i + 2]!),
        z = points[i + 2]!;
      // The bow probes stand on top of the bow wave. The hull is fitted to the sea below it.
      const rise = points[i + 1]! - y;
      const station = (i / 4) % sprayStations;
      expect(rise).toBeGreaterThanOrEqual(-1e-6);
      expect(rise).toBeLessThanOrEqual(bowRise(5, beamM));
      if (station < 3) expect(rise).toBeCloseTo(0, 5);
      if (station === sprayStations - 1) expect(rise).toBeCloseTo(0.75 * bowRise(5, beamM), 5);
      const local = new Vector3(x - pos.x, y - pose.heaveM, z - pos.z).rotateByQuaternionToRef(inverse, new Vector3());
      const sign = i < 4 * sprayStations ? 1 : -1;
      const clearance = sign * local.x - immersedWidth(lengthM, beamM, local.z, local.y);
      expect(clearance).toBeGreaterThan(0);
      expect(clearance).toBeLessThan(0.13);
      if (sign > 0) expect(points[i + 3]).toBeGreaterThan(points[i + 4 * sprayStations + 3]!);
    }
    const held = points.slice();
    sampleHullWash(points, hull, waves, 10);
    expect(points).toEqual(held);
  });

  it('restricts hull probes to active close spray and clears the plume on reduced motion', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const focus = Vector3.Zero();
      const camera = new ArcRotateCamera('orbit', 0, 1.3, 38, focus, scene);
      const ctx = { focus, camera, dtSec: 0, timeSec: 12, reducedMotion: false };
      let speed = 5;
      const hull = { lengthM: 30, beamM: 8, position: () => focus, headingRad: () => 0, speedMs: () => speed };
      const drops = createParticles(scene, 'spray', hull);
      const mesh = scene.getMeshByName('spray')!;
      const wind = new SurfaceWind();
      let queries = 0;
      const waves = {
        sample() {
          queries++;
          return { height: 0, normal: { x: 0, y: 1, z: 0 } };
        },
      };
      const draw = (budget: number, strength = 1) => {
        queries = 0;
        drops.update(ctx, budget, strength, wind, 14, 0, Vector3.One(), 0, waves);
        return queries;
      };
      expect(draw(0)).toBe(0);
      expect(mesh.isEnabled()).toBe(false);
      expect(draw(windBudget.medium.bow)).toBe(14);
      expect(mesh.subMeshes[0]!.indexCount).toBe(160 * 6);
      // The wet hull at rest must never wake the fourteen side probes.
      speed = 0;
      expect(draw(windBudget.medium.bow)).toBe(0);
      speed = 5;
      camera.radius = 130;
      camera.getViewMatrix(true);
      expect(draw(windBudget.high.bow)).toBe(0);
      expect(mesh.subMeshes[0]!.indexCount).toBe(640 * 6);
      camera.radius = 38;
      camera.getViewMatrix(true);
      ctx.reducedMotion = true;
      expect(draw(windBudget.high.bow)).toBe(0);
      expect(mesh.isEnabled()).toBe(false);
      ctx.reducedMotion = false;
      expect(draw(windBudget.high.bow, 0)).toBe(0);
      expect(mesh.isEnabled()).toBe(false);
      drops.dispose();
    } finally {
      engine.dispose();
    }
  });

  it('leaves a thin trail under oars and preserves the full-sail wake', () => {
    expect(trailStrength(0)).toBe(0);
    expect(trailStrength(1)).toBeGreaterThan(0.14);
    for (let i = 1; i <= 105; i++) expect(trailStrength(i / 20)).toBeGreaterThanOrEqual(trailStrength((i - 1) / 20));
    expect(trailStrength(4.12)).toBeCloseTo(0.896);
    expect(trailStrength(6)).toBe(1);
  });

  it('reserves tall sheets for a closing bow and falling clearance', () => {
    expect(entrySpray(1, 3, 6, 1)).toBe(0);
    expect(entrySpray(1, 0, -3, 1)).toBeLessThanOrEqual(0.64);
    const strike = entrySpray(0.65, 0, 2, 0.94);
    expect(strike).toBeGreaterThan(0.9);
    expect(entrySpray(0.65, 1.99, 2, 0.94)).toBeCloseTo(strike / 2);
    expect(entrySpray(0, 0, 3, 0.94)).toBeGreaterThan(0.64);
    expect(entrySpray(1, -2, 12, 1)).toBe(1);
  });

  it('sustains sheets along a submerged bow only while the water is climbing', () => {
    const buried = entrySpray(0.7, -1.5, 0.85, 0.94);
    expect(buried).toBeGreaterThan(0.8);
    expect(entrySpray(0.7, 0, 0.85, 0.94)).toBeLessThan(0.64);
    expect(entrySpray(0.7, -1.5, 0.85, 0.03)).toBeLessThan(0.64);
    expect(entrySpray(0, -2, 0, 1)).toBe(0);
    expect(entrySpray(0, -2, -1, 1)).toBe(0);
  });

  it('adds wash for an oncoming or rising face only while the bow is in the water', () => {
    expect(bowImpact(0.9, 0, 0, 0)).toBe(0);
    expect(bowImpact(0.9, -0.5, -2, 0)).toBe(0);
    expect(bowImpact(0.9, 0, 2.4, 0)).toBeCloseTo(0.9);
    expect(bowImpact(0.9, 0.5, 0, 0)).toBe(1);
    expect(bowImpact(0.9, 0.5, 0, 1.99)).toBeCloseTo(0.5);
    expect(bowImpact(0.9, 0.5, 3, 3)).toBe(0);
  });

  it('clears spray immediately when a paused ship resets and turns in place', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const environment = createEnvironment(scene, {
      initial: { seaState: 'calm', timeOfDayHours: 16, wind: { fromRad: 1.9, speedMs: 4 } },
    });
    const ocean = createOcean(scene, { environment });
    try {
      const focus = Vector3.Zero();
      const camera = new ArcRotateCamera('orbit', 0, 1.3, 40, focus, scene);
      const ctx = { focus, camera, dtSec: 0, timeSec: 10 };
      let speed = 5,
        heading = 0;
      const hull = { lengthM: 30, beamM: 8, position: () => focus, headingRad: () => heading, speedMs: () => speed };
      ocean.addWakeSource(hull);
      const mesh = scene.getMeshByName('spray')!;
      ocean.update(ctx, hull);
      expect(mesh.isEnabled()).toBe(true);
      ocean.resetWakes();
      expect(mesh.isEnabled()).toBe(false);
      speed = 0;
      heading = Math.PI;
      for (const t of [10, 10, 10.1]) {
        ctx.timeSec = t;
        camera.alpha += Math.PI / 2;
        ocean.update(ctx, hull);
        expect(ocean.wakeStats(t).samples).toBe(0);
        expect(mesh.isEnabled()).toBe(false);
      }
      speed = 5;
      ctx.timeSec += 0.1;
      ctx.dtSec = 0.1;
      ocean.update(ctx, hull);
      expect(mesh.isEnabled()).toBe(true);
      // Replacing a sea while paused removes airborne spray from the old
      // surface. Stopping alone leaves airborne drops to complete their arc.
      speed = 0;
      ctx.dtSec = 0;
      ocean.update(ctx, hull);
      expect(mesh.isEnabled()).toBe(true);
      environment.setEnvironment({ ...environment.environment, wind: { fromRad: 1, speedMs: 2 } }, true);
      ocean.update(ctx, hull);
      expect(mesh.isEnabled()).toBe(false);
      expect(ocean.bowImpact).toBe(0);
    } finally {
      ocean.dispose();
      environment.dispose();
      engine.dispose();
    }
  });

  it('uses only the active player bow for the wash sound and clears it on a pause or jump', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const environment = createEnvironment(scene, {
      initial: { seaState: 'storm', timeOfDayHours: 16, wind: { fromRad: 1.9, speedMs: 28.5 } },
    });
    const ocean = createOcean(scene, { environment });
    try {
      const focus = new Vector3(-1210, 0, -2760);
      const camera = new ArcRotateCamera('orbit', 0, 1.3, 42, focus, scene);
      const ctx = { focus, camera, dtSec: 1 / 30, timeSec: 72.9, reducedMotion: false };
      const pose = { pos: focus, headingRad: 0, pitchRad: 0, rollRad: 0, heaveM: 0 };
      let speed = 0;
      const hull = { pose, lengthM: 30, beamM: 8, position: () => focus, headingRad: () => 0, speedMs: () => speed };
      ocean.addWakeSource(hull);
      ocean.advance(ctx.timeSec, focus);
      // Seat the stem on a rising storm face, then lift it above the same water.
      const height = ocean.sampler.sample(focus.x, focus.z + hull.lengthM * waterline.bow, ctx.timeSec).height;
      pose.heaveM = height;
      ocean.update(ctx, hull);
      const hit = ocean.bowImpact;
      expect(hit).toBeGreaterThan(0.9);
      expect(hit).toBeLessThanOrEqual(1);
      // A following face closes more slowly once the ship is making way.
      speed = 5;
      ocean.update(ctx, hull);
      expect(ocean.bowImpact).toBeLessThan(hit);
      expect(ocean.bowImpact).toBeGreaterThan(0);
      speed = 0;
      pose.heaveM = height + 3;
      ocean.update(ctx, hull);
      expect(ocean.bowImpact).toBe(0);
      pose.heaveM = height;
      ocean.update(ctx);
      expect(ocean.bowImpact).toBe(0);
      ocean.update({ ...ctx, reducedMotion: true }, hull);
      expect(ocean.bowImpact).toBe(0);
      ocean.update({ ...ctx, dtSec: 0 }, hull);
      expect(ocean.bowImpact).toBe(0);
      ocean.update(ctx, hull);
      expect(ocean.bowImpact).toBe(hit);
      ocean.resetWakes();
      expect(ocean.bowImpact).toBe(0);
    } finally {
      ocean.dispose();
      environment.dispose();
      engine.dispose();
    }
  });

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
      if (!height) {
        history.reset();
        expect(history.airborne).toBe(false);
        expect(history.samples.every((value) => value === 0)).toBe(true);
      }
      history.update(t, x, 0, height, 0, 0.2, 2);
      for (let i = 0; i < spraySlots; i++) expect(history.samples[4 * i]).toBe(height);
    }
  });

  it('spills in a breeze, keeps calm water quiet and caps storm spray', () => {
    const spray = (speed: number) => crestSpray(wavesAtSailingWind(speed).breaking, speed);
    expect(spray(4)).toBe(0);
    let previous = 0;
    for (const speed of [5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7]) {
      expect(spray(speed)).toBeGreaterThan(previous);
      previous = spray(speed);
    }
    expect(spray(40)).toBe(1);
  });

  it('keeps the crest launch inputs fixed through a paused orbit and reuses one pool across presets', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const focus = new Vector3(-1210, 0, -2660);
      const camera = new ArcRotateCamera('orbit', 0, 1.52, 38, focus, scene);
      const ctx = { focus, camera, dtSec: 0, timeSec: 124, reducedMotion: false };
      const wind = new SurfaceWind();
      wind.update({ fromRad: 5, speedMs: 18 }, ctx.timeSec, false, 'off');
      const crests = createParticles(scene, 'crest');
      const mesh = scene.getMeshByName('crest')!;
      const draw = (budget: number) => crests.update(ctx, budget, 1, wind, 18, 0, Vector3.One());
      expect(mesh.getTotalVertices()).toBe(960 * 4);
      expect(mesh.subMeshes).toHaveLength(1);
      for (const budget of [windBudget.medium.crest, windBudget.high.crest]) {
        camera.alpha += Math.PI / 2;
        camera.getViewMatrix(true);
        draw(budget);
        expect(mesh.isEnabled()).toBe(true);
        expect(mesh.subMeshes[0]!.indexCount).toBe(budget * 6);
        expect(crests.mat.serialize()).toMatchObject({
          floats: { seconds: 124, density: budget / 960 },
          vectors3: { eye: camera.position.asArray(), emitter: focus.asArray() },
        });
      }
      draw(windBudget.low.crest);
      expect(mesh.isEnabled()).toBe(false);
      ctx.reducedMotion = true;
      draw(windBudget.high.crest);
      expect(mesh.isEnabled()).toBe(false);
      crests.dispose();
    } finally {
      engine.dispose();
    }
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

  it('limits stern spray to headway at launch even when a wave slaps the stationary bow', () => {
    const engine = new NullEngine();
    try {
      const drops = createParticles(new Scene(engine), 'spray');
      const shader = drops.mat.shaderPath;
      const vertex = typeof shader === 'string' ? '' : (shader.vertexSource ?? '');
      // Check the shader's speed response against the CPU wake curve, including its dead band.
      const gate = /aft\?min\(birth\.z,smoothstep\(([\d.]+),([\d.]+),birth\.w\)\):birth\.z/.exec(vertex);
      expect(gate).not.toBeNull();
      const low = Number(gate![1]),
        high = Number(gate![2]);
      const slap = sprayStrength(0, 0.94, 0, 1.72);
      expect(slap).toBeGreaterThan(0.6);
      const stern = (speed: number) => {
        const u = Math.max(0, Math.min(1, (speed - low) / (high - low)));
        return Math.min(slap, u * u * (3 - 2 * u));
      };
      expect(stern(0)).toBe(0);
      expect(stern(0.12)).toBe(0);
      expect(stern(2)).toBeCloseTo(wakeStrength(2));
      expect(stern(5)).toBe(slap);
      drops.dispose();
    } finally {
      engine.dispose();
    }
  });

  it('wraps on whole tiles at both foam scales', () => {
    const field = new SurfaceWind();
    const wind = { fromRad: 0, speedMs: 10 };
    for (let tick = 1; tick <= 240; tick++) {
      const previous = field.laceUV.x;
      field.update(wind, tick / 12, false, 'off');
      const wrap = field.laceUV.x - previous + (10 * 0.42 * 0.1) / 6.2 / 12;
      expect(wrap / 2).toBeCloseTo(Math.round(wrap / 2), 8);
    }
  });
});
