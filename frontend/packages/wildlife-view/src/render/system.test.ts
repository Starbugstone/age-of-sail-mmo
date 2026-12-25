import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, QualityPreset, WaveSampler, WildlifeEvent } from '@aos/contracts';
import {
  GROUND_FISH,
  GROUND_FISH_RANGE_M,
  createWildlife,
  createWildlifeMotion,
  type WildlifeMotion,
  type WildlifeView,
} from '../index';
import { POSE_STATES, POSE_STRIDE, REST_SURFACE, createPoseBatch, type PoseState } from '../pose';
import { POSE_KIND, packGround } from './animation';
import { WILDLIFE_BUDGETS } from '@aos/contracts';
import { createFixtureMotion } from './fixtures';
import { buildCatalogue } from './visuals';

const PRESETS: QualityPreset[] = ['low', 'medium', 'high'];
/** A moving sea with a known answer: 1.2 m swell and a short chop. */
const sea: WaveSampler = {
  heightAt: (x, z, t) => 1.2 * Math.sin(0.05 * x + 0.6 * t) + 0.3 * Math.sin(0.31 * z - 1.7 * t),
  sample(x, z, t) {
    return { height: this.heightAt!(x, z, t), normal: { x: 0, y: 1, z: 0 } };
  },
};
const world = { bounds: { minX: -1e4, minZ: -1e4, maxX: 1e4, maxZ: 1e4 }, elevationAt: () => -60 };
/** The same sea with a hill of an island 420 m east of the ship: shore at 300 m from its top, 75 m high. */
const island = {
  bounds: world.bounds,
  elevationAt: (x: number, z: number) => Math.max(-60, 75 - 0.25 * Math.hypot(x - 1220, z + 200)),
};
const ship = () => ({ pos: { x: 500, z: -200 }, headingRad: 0.7, speedMs: 2.5 });
const environment = () => ({ seaState: 'breeze' as const, wind: { fromRad: 0, speedMs: 6 }, timeOfDayHours: 10 });

let engine: NullEngine | undefined;
afterEach(() => {
  engine?.dispose();
  engine = undefined;
});

function stage(): { scene: Scene; frame(timeSec: number, reducedMotion?: boolean): FrameContext } {
  engine = new NullEngine({
    renderWidth: 1600,
    renderHeight: 900,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 1,
  });
  const scene = new Scene(engine);
  // The lab's close chase view: 38 m behind the ship, a little above the deck.
  const camera = new FreeCamera('camera', new Vector3(500 - 24, 14, -200 - 29), scene);
  camera.setTarget(new Vector3(500, 6, -200));
  camera.computeWorldMatrix();
  return {
    scene,
    frame: (timeSec, reducedMotion = false) => ({
      dtSec: 1 / 60,
      timeSec,
      camera,
      focus: new Vector3(500, 0, -200),
      reducedMotion,
    }),
  };
}

const wildlifeMeshes = (scene: Scene) => scene.meshes.filter((m) => m.name.startsWith('wildlife'));
const drawing = (scene: Scene) => wildlifeMeshes(scene).filter((m) => m.isEnabled()).length;
const resources = (scene: Scene) => [
  scene.meshes.length,
  scene.materials.length,
  scene.textures.length,
  scene.geometries.length,
];

describe('wildlife system', () => {
  for (const quality of PRESETS) {
    it(`holds the ${quality} caps with more fixture animals than any preset draws`, () => {
      const { scene, frame } = stage();
      const view = createWildlife(scene, { world, sampler: sea, quality, ship, environment, fixture: true });
      const budget = WILDLIFE_BUDGETS[quality];
      for (let t = 0; t < 40; t += 0.37) {
        view.update(frame(t));
        const seen = view.inspect();
        expect(seen.posed).toBeGreaterThan(240);
        expect(seen.animals).toBeLessThanOrEqual(budget.animals);
        expect(seen.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
        expect(seen.samplesUsed).toBeLessThanOrEqual(budget.waveSamples);
        expect(seen.sampleBudget).toBe(budget.waveSamples);
        // What the planner reports is what Babylon will draw: one call per enabled wildlife mesh.
        expect(drawing(scene)).toBe(seen.drawCalls);
        expect(seen.unknown).toBe(0);
      }
      expect(view.inspect().animals).toBe(Math.min(budget.animals, view.inspect().animals));
      expect(view.inspect().animals).toBeGreaterThan(0.9 * Math.min(budget.animals, 240));
      view.dispose();
    });
  }

  it('draws nothing, and still runs, with no motion to compose', () => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      motion: () => emptyMotion(),
    });
    view.update(frame(3));
    expect(view.inspect()).toMatchObject({ animals: 0, drawCalls: 0, posed: 0 });
    expect(drawing(scene)).toBe(0);
    view.dispose();
  });

  it('uses the resting contact height directly for full, simple and impostor draws', () => {
    const { scene, frame } = stage();
    const gulls = createPoseBatch('yellow-legged-gull', 3);
    const names = ['wildlife yellow-legged-gull 0', 'wildlife yellow-legged-gull 1', 'wildlife impostors'];
    for (const [i, x] of [480, 640, 980].entries()) {
      gulls.data.set([x, i + 0.25, -220, 0, 0, 0, 0, POSE_STATES.indexOf('rest')], i * POSE_STRIDE);
    }
    gulls.count = 3;
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'medium',
      ship,
      environment,
      fixture: false,
      motion: () => ({ ...emptyMotion(), batches: [gulls], animals: 3 }),
    });
    view.update(frame(0));
    for (const [i, name] of names.entries()) {
      const mesh = scene.getMeshByName(name) as Mesh;
      expect(mesh.thinInstanceCount).toBe(1);
      expect(mesh.thinInstanceGetWorldMatrices()[0]!.m[13]).toBe(i + 0.25);
    }
    view.dispose();
  });

  it('reserves the renderer’s 3/8/16 samples under scheduled pod saturation and quality changes', () => {
    const { scene, frame } = stage();
    let motion!: WildlifeMotion;
    let calls = 0;
    const sampler = {
      ...sea,
      heightAt(x: number, z: number, t: number) {
        calls++;
        return sea.heightAt!(x, z, t);
      },
    };
    const view = createWildlife(scene, {
      world,
      sampler,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      motion: (options) => (motion = createWildlifeMotion(options)),
    });
    view.setEvents(
      [
        {
          key: 'pod',
          speciesId: 'bottlenose-dolphin',
          layer: 'cell',
          startUtcSec: 0,
          endUtcSec: 600,
          count: 100,
          track: { kind: 'loiter', centre: { x: 520, z: -180 }, radiusM: 0, periodSec: 0 },
        },
      ],
      { seaState: 'breeze', visibilityM: 12000, dayPhase: 'day', season: 'summer' },
      0,
    );
    for (const [q, total, reserved] of [
      ['low', 16, 3],
      ['medium', 48, 8],
      ['high', 96, 16],
      ['low', 16, 3],
    ] as const) {
      view.setQuality(q);
      let maxRendered = 0;
      for (let n = 0; n < 20; n++) {
        calls = 0;
        view.update(frame(n / 4));
        expect(motion.samplesUsed).toBe(total - reserved);
        expect(view.inspect().samplesUsed).toBe(calls);
        expect(calls).toBeLessThanOrEqual(total);
        maxRendered = Math.max(maxRendered, calls - motion.samplesUsed);
      }
      expect(maxRendered).toBe(reserved);
    }
    view.dispose();
  });

  it('holds the caps with shore life on an island as well', () => {
    for (const quality of PRESETS) {
      const { scene, frame } = stage();
      const view = createWildlife(scene, { world: island, sampler: sea, quality, ship, environment, fixture: true });
      const budget = WILDLIFE_BUDGETS[quality];
      for (let t = 0; t < 60; t += 0.61) {
        view.update(frame(t));
        const seen = view.inspect();
        expect(seen.posed).toBeGreaterThan(265);
        expect(seen.animals).toBeLessThanOrEqual(budget.animals);
        expect(seen.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
        expect(seen.samplesUsed).toBeLessThanOrEqual(budget.waveSamples);
        expect(drawing(scene)).toBe(seen.drawCalls);
        expect(seen.unknown).toBe(0);
      }
      view.dispose();
      engine?.dispose();
    }
  });

  /** One animal of one species, drawn from a camera `back` metres south of it and a little above. */
  function single(
    speciesId: string,
    pose: readonly number[],
    options: { quality?: QualityPreset; support?: number; back?: number; world?: typeof island } = {},
  ) {
    const { scene, frame } = stage();
    const batch = createPoseBatch(speciesId, 1);
    batch.data.set(pose);
    batch.restSurface[0] = options.support ?? REST_SURFACE.none;
    batch.count = 1;
    const camera = scene.activeCamera as FreeCamera;
    camera.position.set(pose[0]!, pose[1]! + 4, pose[2]! - (options.back ?? 12));
    camera.setTarget(new Vector3(pose[0], pose[1], pose[2]));
    camera.computeWorldMatrix();
    const view = createWildlife(scene, {
      world: options.world ?? island,
      sampler: sea,
      quality: options.quality ?? 'high',
      ship,
      environment,
      fixture: false,
      motion: () => ({ ...emptyMotion(), batches: [batch], animals: 1 }),
    });
    /** The instance matrix of the level-0 mesh: height, uniform scale and head-up pitch. */
    const instance = () => {
      const mesh = scene.getMeshByName(`wildlife ${speciesId} 0`) as Mesh;
      // The buffer itself: Babylon's matrix objects are built once and not refreshed.
      const m = mesh._thinInstanceDataStorage.matrixData!;
      const scale = Math.hypot(m[8]!, m[9]!, m[10]!);
      const fourth = mesh._userThinInstanceBuffersStorage.data[POSE_KIND]![3]!;
      return { count: mesh.thinInstanceCount, y: m[13]!, scale, pitch: Math.asin(m[9]! / scale), fourth };
    };
    return { view, frame, instance };
  }
  const visualOf = (id: string) => buildCatalogue().species.find((s) => s.id === id)!;

  it('stands a goat on the ground under its own feet and leans it with the slope', () => {
    // 220 m from the top of the island the ground is 20 m up and rises a quarter of a metre a metre.
    const rest = POSE_STATES.indexOf('rest');
    const footing = visualOf('goat').footing!;
    // Facing up the hill, down it, and along it with the hill rising on the right.
    for (const [heading, slope, right] of [
      [Math.PI / 2, 0.25, 0],
      [-Math.PI / 2, -0.25, 0],
      [0, 0, 0.25],
    ] as const) {
      // Motion's height is deliberately wrong here: the renderer asks the terrain.
      const { view, frame, instance } = single('goat', [1000, 20.5, -200, heading, 0, 0, 0, rest]);
      view.update(frame(2));
      const goat = instance();
      expect(goat.count).toBe(1);
      // The back takes half the slope; the legs take the rest, each hoof set down by the shader
      // from the ground's rise ahead, which the instance carries.
      expect(goat.pitch).toBeCloseTo(footing.lean * Math.atan(slope), 2);
      expect(Math.abs(goat.pitch)).toBeLessThanOrEqual(footing.maxLeanRad);
      expect(goat.y).toBeCloseTo(20 + footing.liftM * goat.scale, 2);
      expect(goat.fourth).toBeCloseTo(packGround(slope, right), 2);
      view.dispose();
      engine?.dispose();
    }
    // A slope steeper than a goat leans: the back stops at its limit.
    const steep = { bounds: island.bounds, elevationAt: (x: number) => 20 + 1.2 * (x - 1000) };
    const climbing = single('goat', [1000, 20, -200, Math.PI / 2, 0, 0, 0, rest], { world: steep });
    climbing.view.update(climbing.frame(2));
    expect(climbing.instance().pitch).toBeCloseTo(footing.maxLeanRad, 3);
    climbing.view.dispose();
  });

  it('walks and grazes: a stride only at a walk, the head down only to graze', () => {
    const posesOf = (state: PoseState, times: readonly number[]) => {
      const { view, frame } = single('goat', [1000, 20, -200, 0, 0, 0, 0, POSE_STATES.indexOf(state)]);
      const mesh = engine!.scenes[0]!.getMeshByName('wildlife goat 0') as Mesh;
      const poses = times.map((timeSec) => {
        view.update(frame(timeSec));
        const p = mesh._userThinInstanceBuffersStorage.data[POSE_KIND]!;
        return { cycle: p[0]!, stride: p[1]!, graze: p[2]! };
      });
      view.dispose();
      engine?.dispose();
      return poses;
    };
    // A scene each, so the legs must follow the clock and not count frames.
    const [walking] = posesOf('walk', [3]);
    const [later] = posesOf('walk', [3.2]);
    expect(walking).toMatchObject({ stride: 1, graze: 0 });
    expect(posesOf('rest', [3])[0]).toMatchObject({ stride: 0, graze: 0 });
    // The legs keep time with the clock at a walk.
    expect(walking!.cycle).not.toBeCloseTo(later!.cycle, 2);
    // Grazing, the muzzle is down most of the time and comes right up now and then.
    const grazing = posesOf(
      'graze',
      Array.from({ length: 80 }, (_, i) => i * 0.5),
    );
    expect(grazing.every((g) => g.stride === 0)).toBe(true);
    expect(grazing.filter((g) => g.graze === 1).length).toBeGreaterThan(50);
    expect(Math.min(...grazing.map((g) => g.graze))).toBe(0);
    // It follows the clock, not the time since the animal came into view.
    expect(posesOf('graze', [10])[0]!.graze).toBe(0);
  });

  it('sets a shag upright on a rock with its wings out, and level on the water with them folded', () => {
    const rest = POSE_STATES.indexOf('rest');
    const perch = visualOf('mediterranean-shag').perch!;
    const on = (support: number) => {
      const { view, frame, instance } = single('mediterranean-shag', [915, 1.5, -200, 0, 0, 0, 0, rest], { support });
      view.update(frame(1));
      const mesh = engine!.scenes[0]!.getMeshByName('wildlife mediterranean-shag 0') as Mesh;
      const fold = mesh._userThinInstanceBuffersStorage.data[POSE_KIND]![2]!;
      const seen = { ...instance(), fold };
      view.dispose();
      engine?.dispose();
      return seen;
    };
    const perched = on(REST_SURFACE.perched),
      floating = on(REST_SURFACE.floating);
    // The third pose stands the bird up, so the instance stays level, raised until the tail touches.
    expect(perched.pitch).toBeCloseTo(0, 5);
    expect(perched.y).toBeCloseTo(1.5 + perch.liftM * perched.scale, 3);
    expect(perched.fold).toBeGreaterThan(1.85);
    expect(perched.fold).toBeLessThanOrEqual(2);
    // On the water the pose's height is used as it is: motion already gives the contact height.
    expect(floating).toMatchObject({ y: 1.5, pitch: 0, fold: 1 });
  });

  it('lays a soft shadow under an animal on the ground, in the spray draw, and none under one in the water', () => {
    const rest = POSE_STATES.indexOf('rest');
    const stats = (speciesId: string, pose: readonly number[], options = {}) => {
      const { view, frame } = single(speciesId, pose, options);
      view.update(frame(1));
      const seen = view.inspect();
      view.dispose();
      engine?.dispose();
      return { bursts: seen.bursts, drawCalls: seen.drawCalls };
    };
    // One mesh and the spray draw that carries its shadow.
    expect(stats('goat', [1000, 20, -200, 0, 0, 0, 0, rest])).toEqual({ bursts: 1, drawCalls: 2 });
    expect(stats('monk-seal', [922.8, 0.7, -200, 0, 0, 0, 0, rest])).toEqual({ bursts: 1, drawCalls: 2 });
    expect(stats('mediterranean-shag', [915, 1.5, -200, 0, 0, 0, 0, rest], { support: REST_SURFACE.perched })).toEqual({
      bursts: 1,
      drawCalls: 2,
    });
    // A heron standing in the wash, a shag afloat and a seal swimming cast none.
    expect(stats('grey-heron', [919.9, -0.03, -200, 0, 0, 0, 0, rest]).bursts).toBe(0);
    expect(stats('mediterranean-shag', [800, 0, -200, 0, 0, 0, 0, rest], { support: REST_SURFACE.floating })).toEqual({
      bursts: 0,
      drawCalls: 1,
    });
    expect(stats('monk-seal', [800, -0.3, -200, 0, 0, 0, 0, POSE_STATES.indexOf('swim')]).bursts).toBe(0);
    // Low draws land animals as cards only, and a card has no shadow.
    expect(stats('goat', [1000, 20, -200, 0, 0, 0, 0, rest], { quality: 'low' })).toEqual({ bursts: 0, drawCalls: 1 });
  });

  it('hauls a seal out on its belly along the rock, and leaves a swimming seal where motion put it', () => {
    const footing = visualOf('monk-seal').footing!;
    // 2.8 m inside the shore the ledge is 0.7 m up; the seal lies facing inland, up the slope.
    const lying = single('monk-seal', [922.8, 0.9, -200, Math.PI / 2, 0, 0, 0, POSE_STATES.indexOf('rest')]);
    lying.view.update(lying.frame(1));
    const hauled = lying.instance();
    expect(hauled.pitch).toBeCloseTo(Math.atan(0.25), 2);
    expect(hauled.y).toBeCloseTo(0.7 + (footing.liftM * hauled.scale) / Math.cos(hauled.pitch), 2);
    // The fourth pose value lays it out in its second pose.
    expect(hauled.fourth).toBe(1);
    lying.view.dispose();
    engine?.dispose();
    const swimming = single('monk-seal', [800, -0.3, -200, 0, 0.1, 0, 0, POSE_STATES.indexOf('swim')]);
    swimming.view.update(swimming.frame(1));
    expect(swimming.instance().y).toBeCloseTo(-0.3, 5);
    expect(swimming.instance().pitch).toBeCloseTo(0.1, 5);
    expect(swimming.instance().fourth).toBe(0);
    swimming.view.dispose();
  });

  it('brings a fin whale up to blow on its own clock, and shows the blow of one too far to draw', () => {
    const swim = POSE_STATES.indexOf('swim');
    const blow = visualOf('fin-whale').blow!;
    for (const [quality, back, drawn] of [
      ['high', 60, 1],
      // Low draws nothing past 800 m; the blow still stands out to the sighting radius.
      ['low', 2000, 0],
      ['low', 3200, 0],
    ] as const) {
      const { view, frame, instance } = single('fin-whale', [500, -0.12, 400, 0, 0, 0, 0, swim], { quality, back });
      let blowing = 0,
        highest = -Infinity,
        lowest = Infinity;
      for (let t = 0; t < blow.periodSec; t += 0.25) {
        view.update(frame(t));
        const seen = view.inspect();
        expect(seen.animals).toBe(drawn);
        expect(seen.drawCalls).toBeLessThanOrEqual(drawn + 1);
        if (seen.spouts > 0) blowing++;
        if (drawn) {
          highest = Math.max(highest, instance().y);
          lowest = Math.min(lowest, instance().y);
        }
      }
      if (back > blow.rangeM) expect(blowing).toBe(0);
      else {
        // The spout stands for about a third of a seven-second surfacing, once a period.
        expect(blowing * 0.25).toBeGreaterThan(1.5);
        expect(blowing * 0.25).toBeLessThan(0.5 * blow.surfaceSec);
      }
      if (drawn) {
        expect(highest - lowest).toBeCloseTo(blow.riseM * instance().scale, 1);
        expect(lowest).toBeCloseTo(-0.12 - blow.cruiseM * instance().scale, 2);
      }
      view.dispose();
      engine?.dispose();
    }
  });

  it('raises a sperm whale to blow, then lifts the flukes clear and submerges fully', () => {
    const { view, frame, instance } = single('sperm-whale', [500, -0.12, 400, 0, 0, 0, 0, POSE_STATES.indexOf('swim')]);
    let highBack = 0,
      runoff = 0,
      highestTail = -Infinity,
      deepestTail = Infinity,
      blows = 0;
    for (let t = 0; t < 23; t += 0.125) {
      view.update(frame(t));
      const { y, pitch, scale } = instance();
      expect(scale * 15.1).toBeGreaterThan(18);
      if (y + 1.24 * scale > 1.12) highBack++;
      const tail = y - Math.sin(pitch) * scale * 7.3;
      highestTail = Math.max(highestTail, tail);
      deepestTail = Math.min(deepestTail, tail);
      if (tail > 1.7 && view.inspect().bursts > 0) runoff++;
      if (view.inspect().spouts) {
        expect(pitch).toBeGreaterThan(-0.1);
        blows++;
      }
    }
    expect(blows).toBeGreaterThan(15);
    expect(highBack * 0.125).toBeGreaterThan(4);
    expect(runoff).toBeGreaterThan(4);
    expect(highestTail).toBeGreaterThan(1.7);
    expect(deepestTail).toBeLessThan(-1.6);
    view.dispose();
  });

  it('draws a wake only where the dorsal fin crosses the sea', () => {
    const top = sea.heightAt!(500, -200, 1);
    for (const [depth, wake] of [
      [0.24, 1],
      [0.42, 1],
      [0.54, 0],
      [0.7, 0],
    ] as const) {
      const { view, frame } = single('blue-shark', [500, top - depth, -200, 0, 0, 0, 0, POSE_STATES.indexOf('swim')]);
      view.update(frame(1));
      expect(view.inspect().bursts).toBe(wake);
      if (depth === 0.24) expect(view.inspect().finClearanceM).toBeGreaterThan(0.2);
      view.update(frame(1, true));
      expect(view.inspect().bursts).toBe(0);
      view.dispose();
      engine?.dispose();
    }
  });

  it('keeps the shark tail upright under the lateral stroke at both procedural levels', () => {
    const shark = visualOf('blue-shark');
    expect(shark.params.shape[3]).toBe(1);
    expect(shark.params.motion[1]).toBe(0);
    for (const model of shark.lods) {
      for (let i = 1; i < model.anim.length; i += 4) expect(model.anim[i]).toBe(0);
    }
  });

  it.each(PRESETS)('draws all scheduled Mediterranean dolphins, whales and sharks on %s', (quality) => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, { world, sampler: sea, quality, ship, environment, fixture: false });
    for (const id of ['striped-dolphin', 'bottlenose-dolphin', 'sperm-whale', 'fin-whale', 'blue-shark']) {
      const event: WildlifeEvent = {
        key: id,
        speciesId: id,
        layer: id.includes('whale') ? 'zone' : 'cell',
        startUtcSec: 0,
        endUtcSec: 600,
        count: 1,
        track: { kind: 'loiter', centre: { x: 520, z: -175 }, radiusM: 0, periodSec: 0 },
      };
      view.setEvents([event], { seaState: 'breeze', visibilityM: 12500, dayPhase: 'day', season: 'summer' }, 100);
      // Outside the first four seconds of a flying-fish burst, which has its own motion.
      view.update(frame(10));
      expect(view.inspect().unknown, id).toBe(0);
      const mesh = scene.getMeshByName('wildlife ' + id + ' 0') as Mesh;
      expect(mesh.isEnabled(), id).toBe(true);
      expect(mesh.thinInstanceCount, id).toBe(1);
      expect(view.inspect().activeMeshes[id]).toEqual({ total: 1, close: 0 });
      expect(view.inspect().drawCalls).toBeLessThanOrEqual(WILDLIFE_BUDGETS[quality].drawCalls);
    }
    view.dispose();
  });

  it('skips a species it has no model for and says so', () => {
    const { scene, frame } = stage();
    const whales = createPoseBatch('unmodelled-whale', 2);
    whales.count = 2;
    whales.data.set([500, 0, -180, 0, 0, 0, 0, 0], 0);
    whales.data.set([510, 0, -180, 0, 0, 0, 0, 0], POSE_STRIDE);
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      motion: () => ({ ...emptyMotion(), batches: [whales], animals: 2 }),
    });
    view.update(frame(1));
    expect(view.inspect()).toMatchObject({ animals: 0, unknown: 2, drawCalls: 0 });
    view.dispose();
  });

  it('forwards events once and leaves them alone when the quality changes', () => {
    const { scene, frame } = stage();
    const calls: (readonly WildlifeEvent[])[] = [];
    const qualities: QualityPreset[] = [];
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'low',
      ship,
      environment,
      fixture: false,
      motion: () => ({
        ...emptyMotion(),
        setEvents: (events) => calls.push(events),
        setQuality: (q) => qualities.push(q),
      }),
    });
    const events: WildlifeEvent[] = [
      {
        key: 'lab-region/1/52817/cell/3/4/66',
        speciesId: 'bottlenose-dolphin',
        layer: 'cell',
        startUtcSec: 39600,
        endUtcSec: 40200,
        count: 4,
        track: { kind: 'loiter', centre: { x: 780, z: -290 }, radiusM: 60, periodSec: 240 },
      },
    ];
    const frozen = JSON.stringify(events);
    view.setEvents(events, { seaState: 'breeze', visibilityM: 12000, dayPhase: 'day', season: 'summer' }, 39600);
    for (const q of PRESETS) {
      view.setQuality(q);
      view.update(frame(1));
    }
    expect(calls).toEqual([events]);
    expect(calls[0]).toBe(events);
    expect(JSON.stringify(events)).toBe(frozen);
    expect(qualities).toEqual(PRESETS);
    view.dispose();
  });

  it('changes what is drawn with quality, not what is posed', () => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, { world, sampler: sea, quality: 'high', ship, environment, fixture: true });
    const posed: number[] = [],
      drawn: number[] = [];
    for (const q of ['high', 'low', 'medium', 'high'] as const) {
      view.setQuality(q);
      view.update(frame(12));
      posed.push(view.inspect().posed);
      drawn.push(view.inspect().animals);
    }
    expect(new Set(posed).size).toBe(1);
    expect(drawn[1]).toBe(40);
    expect(drawn[2]).toBe(120);
    expect(drawn[3]).toBe(drawn[0]);
    view.dispose();
  });

  it("draws every animal motion poses under reduced motion: thinning a flock is motion's job", () => {
    const { scene, frame } = stage();
    const near = createPoseBatch('yellow-legged-gull', 12);
    const fly = POSE_STATES.indexOf('fly');
    for (let i = 0; i < 12; i++) near.data.set([500 + i, 8, -200, 0, 0, 0, 0, fly], i * POSE_STRIDE);
    near.count = 12;
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      motion: () => ({ ...emptyMotion(), batches: [near], animals: 12 }),
    });
    view.update(frame(1, true));
    expect(view.inspect().animals).toBe(12);
    view.dispose();
  });

  it('composes the scheduled motion: a pod on its track is drawn inside the budgets', () => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, { world, sampler: sea, quality: 'medium', ship, environment, fixture: false });
    view.setEvents(
      [
        {
          key: 'lab-region/3/52817/cell/3/4/66',
          speciesId: 'bottlenose-dolphin',
          layer: 'cell',
          startUtcSec: 0,
          endUtcSec: 600,
          count: 4,
          track: { kind: 'loiter', centre: { x: 520, z: -180 }, radiusM: 0, periodSec: 0 },
        },
      ],
      { seaState: 'breeze', visibilityM: 12000, dayPhase: 'day', season: 'summer' },
      10,
    );
    let bursts = 0;
    for (let t = 10; t < 30; t += 0.1) {
      view.update(frame(t));
      const seen = view.inspect();
      expect(seen.animals).toBeGreaterThanOrEqual(4);
      expect(seen.unknown).toBe(0);
      expect(seen.drawCalls).toBeLessThanOrEqual(WILDLIFE_BUDGETS.medium.drawCalls);
      expect(seen.samplesUsed).toBeLessThanOrEqual(WILDLIFE_BUDGETS.medium.waveSamples);
      bursts += seen.bursts;
    }
    // Porpoising animals throw water as they leave and re-enter it.
    expect(bursts).toBeGreaterThan(0);
    view.dispose();
  });

  it('soaks without growth and disposes everything it made', { timeout: 120_000, tags: 'slow' }, () => {
    const { scene, frame } = stage();
    const before = resources(scene);
    const view = createWildlife(scene, { world, sampler: sea, quality: 'medium', ship, environment, fixture: true });
    view.update(frame(0));
    const steady = resources(scene);
    const buffers = wildlifeMeshes(scene).map((m) => m.getVerticesData('position'));
    // Ten simulated minutes at 15 fps, changing preset and reduced motion on the way.
    for (let i = 1; i <= 9000; i++) {
      if (i % 750 === 0) view.setQuality(PRESETS[(i / 750) % 3]!);
      view.update(frame(i / 15, i % 2000 > 1500));
    }
    expect(resources(scene)).toEqual(steady);
    wildlifeMeshes(scene).forEach((m, i) => expect(m.getVerticesData('position')).toBe(buffers[i]));
    view.dispose();
    expect(resources(scene)).toEqual(before);
    // Repeated create and dispose leaves nothing behind either.
    for (let i = 0; i < 12; i++) {
      const again: WildlifeView = createWildlife(scene, {
        world,
        sampler: sea,
        quality: 'high',
        ship,
        environment,
        fixture: true,
      });
      again.update(frame(i));
      again.dispose();
    }
    expect(resources(scene)).toEqual(before);
  });
});

describe('fixture poses', () => {
  const states = (m: WildlifeMotion) => {
    const seen = new Map<string, Set<string>>();
    for (const batch of m.batches) {
      const set = seen.get(batch.speciesId) ?? new Set<string>();
      for (let i = 0; i < batch.count; i++) set.add(POSE_STATES[batch.data[i * POSE_STRIDE + 7]!]!);
      seen.set(batch.speciesId, set);
    }
    return seen;
  };

  it('show every state each species has within one loop', () => {
    const { frame } = stage();
    const motion = createFixtureMotion({ sampler: sea, quality: 'high', ship });
    const seen = new Map<string, Set<string>>();
    for (let t = 0; t < 30; t += 0.2) {
      motion.update(frame(t));
      for (const [id, set] of states(motion)) seen.set(id, new Set([...(seen.get(id) ?? []), ...set]));
    }
    expect([...seen.get('bottlenose-dolphin')!].sort()).toEqual(['dive', 'leap', 'rest', 'surface', 'swim']);
    expect([...seen.get('yellow-legged-gull')!].sort()).toEqual(['fly', 'glide', 'plunge', 'rest']);
    expect([...seen.get('scopolis-shearwater')!].sort()).toEqual(['fly', 'glide', 'plunge', 'rest']);
  });

  it('set shore life out where it belongs when there is a shore', () => {
    const { frame } = stage();
    const motion = createFixtureMotion({ sampler: sea, quality: 'high', ship, world: island });
    const seen = new Map<string, Set<string>>();
    const supports = new Set<number>();
    for (let t = 0; t < 80; t += 0.5) {
      motion.update(frame(t));
      for (const [id, set] of states(motion)) seen.set(id, new Set([...(seen.get(id) ?? []), ...set]));
      for (const batch of motion.batches)
        for (let i = 0; i < batch.count; i++) {
          const k = i * POSE_STRIDE;
          const x = batch.data[k]!,
            y = batch.data[k + 1]!,
            z = batch.data[k + 2]!;
          const ground = island.elevationAt(x, z);
          const pose = POSE_STATES[batch.data[k + 7]!]!;
          const where = `${batch.speciesId} ${i} ${pose} at ${t}`;
          if (batch.speciesId === 'goat') {
            // On the slope, on the ground, never in the sea.
            expect(ground, where).toBeGreaterThan(8);
            expect(y, where).toBeCloseTo(ground, 3);
          } else if (batch.speciesId === 'mediterranean-shag' && pose === 'rest') {
            supports.add(batch.restSurface[i]!);
            if (batch.restSurface[i] === REST_SURFACE.perched) {
              expect(ground, where).toBeGreaterThan(0.3);
              expect(ground, where).toBeLessThan(2.5);
              expect(y, where).toBeCloseTo(ground, 3);
            } else {
              expect(ground, where).toBeLessThan(-1);
              expect(Math.abs(y - sea.heightAt!(x, z, t)), where).toBeLessThan(0.01);
            }
          } else if (batch.speciesId === 'grey-heron' && pose !== 'fly') {
            // Wading: within half a metre of the waterline, on the bed.
            expect(Math.abs(ground), where).toBeLessThan(0.5);
            expect(y, where).toBeCloseTo(ground, 3);
          } else if (batch.speciesId === 'monk-seal') {
            if (pose === 'rest') expect(ground, where).toBeGreaterThan(0.5);
            else expect(ground, where).toBeLessThan(-2);
          } else if (batch.speciesId === 'fin-whale') expect(ground, where).toBeLessThan(-8);
        }
    }
    expect([...seen.get('mediterranean-shag')!].sort()).toEqual(['fly', 'rest']);
    expect([...supports].sort()).toEqual([REST_SURFACE.floating, REST_SURFACE.perched]);
    expect([...seen.get('grey-heron')!].sort()).toEqual(['fly', 'rest', 'walk']);
    expect([...seen.get('goat')!].sort()).toEqual(['graze', 'rest', 'walk']);
    expect([...seen.get('monk-seal')!].sort()).toEqual(['rest', 'swim']);
    expect([...seen.get('fin-whale')!].sort()).toEqual(['swim']);
  });

  it('leave shore life out when there is no shore in reach', () => {
    const { frame } = stage();
    for (const land of [undefined, world]) {
      const motion = createFixtureMotion({ sampler: sea, quality: 'high', ship, ...(land ? { world: land } : {}) });
      motion.update(frame(5));
      for (const id of ['mediterranean-shag', 'grey-heron', 'goat', 'monk-seal'])
        expect(motion.batches.find((b) => b.speciesId === id)!.count, id).toBe(0);
      expect(motion.batches.find((b) => b.speciesId === 'fin-whale')!.count).toBe(2);
    }
  });

  it('are a pure function of the clock', () => {
    const { frame } = stage();
    const a = createFixtureMotion({ sampler: sea, quality: 'medium', ship });
    const b = createFixtureMotion({ sampler: sea, quality: 'medium', ship });
    for (const t of [3, 250, 17.5]) a.update(frame(t));
    b.update(frame(17.5));
    a.batches.forEach((batch, i) => {
      expect(batch.count).toBe(b.batches[i]!.count);
      expect(batch.data).toEqual(b.batches[i]!.data);
    });
  });

  it('keep birds on the wing clear of the sea, resting birds on it, and stay inside the sample budget', () => {
    const { frame } = stage();
    for (const quality of PRESETS) {
      const motion = createFixtureMotion({ sampler: sea, quality, ship });
      const allowance = WILDLIFE_BUDGETS[quality].waveSamples - WILDLIFE_BUDGETS[quality].renderSamples;
      for (let t = 0; t < 45; t += 0.25) {
        motion.update(frame(t));
        expect(motion.samplesUsed).toBeLessThanOrEqual(allowance);
        for (const batch of motion.batches) {
          if (batch.speciesId === 'bottlenose-dolphin') continue;
          // The near groups come first in each batch; the far ones are placed without samples.
          const near = batch.speciesId === 'yellow-legged-gull' ? 12 : 12;
          for (let i = 0; i < Math.min(near, batch.count); i++) {
            const k = i * POSE_STRIDE;
            const clearance = batch.data[k + 1]! - sea.heightAt!(batch.data[k]!, batch.data[k + 2]!, t);
            const pose = POSE_STATES[batch.data[k + 7]!]!;
            if (pose === 'fly' || pose === 'glide')
              expect(clearance, `${batch.speciesId} ${i} at ${t}`).toBeGreaterThanOrEqual(0.3);
            if (pose === 'rest' && quality !== 'low') expect(Math.abs(clearance)).toBeLessThanOrEqual(0.25);
          }
        }
      }
    }
  });

  it('lower the leaps and slow the wings under reduced motion', () => {
    const { frame } = stage();
    const leap = POSE_STATES.indexOf('leap');
    const peak = (reduced: boolean): number => {
      const motion = createFixtureMotion({
        sampler: { heightAt: () => 0, sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) },
        quality: 'high',
        ship,
      });
      let top = -Infinity;
      for (let t = 0; t < 16; t += 0.05) {
        motion.update(frame(t, reduced));
        const d = motion.batches[0]!;
        for (let i = 0; i < 6; i++)
          if (d.data[i * POSE_STRIDE + 7] === leap) top = Math.max(top, d.data[i * POSE_STRIDE + 1]!);
      }
      return top;
    };
    expect(peak(true)).toBeLessThan(0.6 * peak(false));
    // Flocks on the wing are halved and kept 15 m from the camera; birds on the water stay.
    const count = (reduced: boolean): { wing: number; water: number; nearest: number } => {
      const motion = createFixtureMotion({ sampler: sea, quality: 'high', ship });
      const ctx = frame(12, reduced);
      motion.update(ctx);
      const eye = ctx.camera.globalPosition;
      let wing = 0,
        water = 0,
        nearest = Infinity;
      for (const batch of motion.batches.filter((b) => /gull|shearwater/.test(b.speciesId)))
        for (let i = 0; i < batch.count; i++) {
          const k = i * POSE_STRIDE;
          const pose = POSE_STATES[batch.data[k + 7]!]!;
          if (pose === 'rest') water++;
          else {
            wing++;
            nearest = Math.min(nearest, Math.hypot(batch.data[k]! - eye.x, batch.data[k + 2]! - eye.z));
          }
        }
      return { wing, water, nearest };
    };
    const all = count(false),
      calm = count(true);
    expect(calm.water).toBe(all.water);
    expect(calm.wing).toBeLessThanOrEqual(Math.ceil(all.wing / 2));
    expect(calm.wing).toBeGreaterThan(all.wing / 3);
    expect(calm.nearest).toBeGreaterThanOrEqual(15);
    expect(peak(false)).toBeLessThan(1.5);
  });
});

function emptyMotion(): WildlifeMotion {
  return { batches: [], update() {}, setEvents() {}, setQuality() {}, samplesUsed: 0, sampleBudget: 0, animals: 0 };
}

describe('wildlife models and presets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for no file until the preset has a near band, and then once', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve({ ok: false, status: 404 });
    });
    const { scene, frame } = stage();
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'low',
      ship,
      environment,
      fixture: true,
      assets: { baseUrl: '/w/' },
    });
    view.update(frame(0));
    // Low draws no close model: the 1.6 MB of models is not fetched for it.
    expect(asked).toEqual([]);
    expect(view.inspect().assetState).toBe('none');
    view.setQuality('medium');
    expect(asked).toEqual(['/w/wildlife.png']);
    expect(view.inspect().assetState).toBe('loading');
    await new Promise((done) => setTimeout(done, 0));
    view.update(frame(0.1));
    // Without its atlas no model can be painted: every species stays procedural, and loading is over.
    expect(view.inspect().assetState).toBe('ready');
    expect(view.inspect().assetErrors).toEqual(['wildlife.png: HTTP 404']);
    expect(view.inspect().close).toBe(0);
    view.setQuality('low');
    view.setQuality('high');
    expect(asked).toHaveLength(1);
    view.dispose();
  });

  it('asks for nothing when it is given no source', () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve({ ok: false, status: 404 });
    });
    const { scene, frame } = stage();
    const view = createWildlife(scene, { world, sampler: sea, quality: 'high', ship, environment, fixture: true });
    view.update(frame(0));
    expect(asked).toEqual([]);
    expect(view.inspect().assetState).toBe('none');
    view.dispose();
  });
});

// A measurement, not a check; it prints and asserts nothing about speed. Run it on its own:
//   VITE_WILDLIFE_TIMING=1 npx vitest run packages/wildlife-view -t "CPU cost"
// It times fixture posing, the draw plan and the instance writes under NullEngine with this file's
// two-sine sea, with the procedural meshes and again with the shipped models loaded. It leaves out
// the real wave sampler, buffer upload and everything on the GPU.
describe.runIf(import.meta.env.VITE_WILDLIFE_TIMING)('wildlife CPU cost', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** The lab's asset folder served from disk, and a decoder that returns a grey atlas: paint costs the CPU nothing. */
  function serveShippedFiles(): void {
    const dir = fileURLToPath(new URL('../../../../apps/ocean-lab/public/assets/wildlife/', import.meta.url));
    vi.stubGlobal('fetch', (url: string) => {
      const bytes = readFileSync(dir + url.slice(url.lastIndexOf('/') + 1));
      return Promise.resolve({
        ok: true,
        status: 200,
        blob: () => Promise.resolve(new Blob([])),
        arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
      });
    });
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1024, height: 1024, close: () => undefined }));
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            drawImage: () => undefined,
            getImageData: () => ({ data: new Uint8ClampedArray(1024 * 1024 * 4).fill(128) }),
          };
        }
      },
    );
  }

  it('per update, by preset', { timeout: 600_000 }, async () => {
    // Open sea: dolphins, seabirds and whales. Off the island: shore life as well, 60 m from the
    // ship, where every land animal is a mesh and is set on the terrain under its feet.
    const alongside = {
      bounds: world.bounds,
      elevationAt: (x: number, z: number) => Math.max(-60, 75 - 0.25 * Math.hypot(x - 860, z + 200)),
    };
    serveShippedFiles();
    for (const models of [false, true])
      for (const [where, land] of [
        ['open sea', world],
        ['60 m off an island', alongside],
      ] as const)
        for (const quality of PRESETS) {
          const { scene, frame } = stage();
          const view = createWildlife(scene, {
            world: land,
            sampler: sea,
            quality,
            ship,
            environment,
            fixture: true,
            ...(models ? { assets: { baseUrl: '/assets/wildlife/' } } : {}),
          });
          // The files arrive between frames; the warm-up frames below take them one step a frame.
          if (models) await new Promise((done) => setTimeout(done, 50));
          const ctx = frame(0) as { timeSec: number };
          const times = new Float64Array(4000);
          let close = 0;
          for (let i = -1000; i < times.length; i++) {
            ctx.timeSec = 50 + i / 60;
            const start = performance.now();
            view.update(ctx as FrameContext);
            if (i >= 0) times[i] = performance.now() - start;
            if (i >= 0) close = Math.max(close, view.inspect().close);
          }
          times.sort();
          const at = (p: number) => times[Math.floor(p * times.length)]!.toFixed(3);
          const seen = view.inspect();
          console.log(
            `[wildlife timing] ${models ? 'models' : 'procedural'}, ${where}, ${quality}: ${seen.posed} posed, ` +
              `${seen.animals} drawn (up to ${close} close), ${seen.drawCalls} draw calls, ${seen.samplesUsed} samples; ` +
              `update median ${at(0.5)} ms, p95 ${at(0.95)} ms, p99 ${at(0.99)} ms` +
              (models
                ? `; loading ${seen.assets.length} models took ${seen.adoption.steps} frames, ` +
                  `worst ${seen.adoption.worstMs.toFixed(1)} ms (${seen.adoption.worstStep}), sum ${seen.adoption.totalMs.toFixed(1)} ms; ` +
                  `of that, reading the files took ${seen.adoption.readTotalMs.toFixed(1)} ms, worst ${seen.adoption.readWorstMs.toFixed(1)} ms`
                : ''),
          );
          view.dispose();
          engine?.dispose();
          engine = undefined;
        }
  });
});

describe('tuna boil, drawn', () => {
  const conditions = { seaState: 'breeze', visibilityM: 12000, dayPhase: 'day', season: 'summer' } as const;
  /** A feeding bout 30 m off the stage's ship, about 70 m from its camera. */
  const bout: WildlifeEvent = {
    key: 'lab-region/3/52817/cell/13/5',
    speciesId: 'bluefin-tuna',
    layer: 'cell',
    startUtcSec: 0,
    endUtcSec: 600,
    count: 60,
    track: { kind: 'loiter', centre: { x: 520, z: -175 }, radiusM: 0, periodSec: 0 },
  };
  const tunaMeshes = (scene: Scene) => scene.meshes.filter((m) => m.name.startsWith('wildlife bluefin-tuna'));

  it('keeps High within budget and obscures resident tuna under the feeding froth', () => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      grounds: [{ id: 'banco', speciesId: 'bluefin-tuna', form: 'pelagic', centre: ship().pos, radiusM: 300 }],
    });
    const mesh = scene.meshes.find((m) => m.name === 'wildlife ground fish')!;
    const budget = WILDLIFE_BUDGETS.high;
    view.setEvents([bout], conditions, 100);
    let underFoam = 0,
      clearWater = 0;
    for (let t = 100; t < 130; t += 1) {
      view.update(frame(t));
      const seen = view.inspect();
      expect(seen.animals).toBeLessThanOrEqual(budget.animals);
      expect(seen.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
      expect(seen.samplesUsed).toBeLessThanOrEqual(budget.waveSamples);
      const boil = seen.boils[0]!;
      const places = mesh.getVerticesData('place')!;
      const vertices = mesh.getVerticesData('position')!;
      const fish = seen.groundFish[0]!.fish;
      expect(mesh.subMeshes[0]!.indexCount).toBe(6 * fish);
      for (let i = 0; i < fish; i++) {
        const distance = Math.hypot(places[16 * i]! - boil.x, places[16 * i + 2]! - boil.z);
        const opacity = vertices[12 * i + 2]!;
        if (distance < 0.45 * boil.radiusM) {
          expect(opacity).toBeLessThan(0.15);
          underFoam++;
        } else if (distance > 1.25 * boil.radiusM && opacity > 0.95) clearWater++;
      }
    }
    expect(underFoam).toBeGreaterThan(0);
    expect(clearWater).toBeGreaterThan(0);
    view.dispose();
  });

  it.each(PRESETS)(
    'draws the %s boil inside the caps, hands its churned water to the ocean, and takes it all away after the bout',
    (quality) => {
      const { scene, frame } = stage();
      const churn = vi.fn<(slot: number, x: number, z: number, radiusM: number, strength: number) => void>();
      const view = createWildlife(scene, { world, sampler: sea, quality, ship, environment, fixture: false, churn });
      const budget = WILDLIFE_BUDGETS[quality];
      view.setEvents([bout], conditions, 100);
      let fish = 0,
        bursts = 0,
        plunging = 0,
        mostDraws = 0,
        meshed = false;
      for (let t = 100; t < 130; t += 0.1) {
        view.update(frame(t));
        const seen = view.inspect();
        expect(seen.unknown).toBe(0);
        expect(seen.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
        expect(seen.samplesUsed).toBeLessThanOrEqual(budget.waveSamples);
        expect(seen.animals).toBeLessThanOrEqual(budget.animals);
        expect(seen.boils).toHaveLength(1);
        expect(seen.boils[0]).toMatchObject({ strength: 1, radiusM: 19 });
        expect(seen.boils[0]!.birds).toBeGreaterThanOrEqual(10);
        fish += seen.boils[0]!.fish;
        plunging += seen.boils[0]!.plunging;
        bursts += seen.bursts;
        mostDraws = Math.max(mostDraws, seen.drawCalls);
        meshed ||= tunaMeshes(scene).some((m) => m.isEnabled());
      }
      expect(fish).toBeGreaterThan(0);
      expect(plunging).toBeGreaterThan(0);
      // Fish breaking and birds going in throw water.
      expect(bursts).toBeGreaterThan(0);
      // The fish, the bird cards and the spray, and at most the ship's own flock and close models besides.
      expect(mostDraws).toBeGreaterThanOrEqual(3);
      expect(mostDraws).toBeLessThanOrEqual(6);
      expect(meshed).toBe(true);
      // The ocean was told where the churned water is: slot 0, and the other slots empty.
      const boil = view.inspect().boils[0]!;
      const last = churn.mock.calls.slice(-4);
      expect(last[0]).toEqual([0, boil.x, boil.z, 19, 1]);
      expect(last.slice(1).map((call) => [call[0], call[4]])).toEqual([
        [1, 0],
        [2, 0],
        [3, 0],
      ]);

      // The bout is over: no fish, no patch, and the ocean is told once.
      churn.mockClear();
      view.setEvents([bout], conditions, 600);
      view.update(frame(600));
      expect(view.inspect().boils).toEqual([]);
      expect(tunaMeshes(scene).some((m) => m.isEnabled())).toBe(false);
      expect(churn.mock.calls.map((call) => [call[0], call[4]])).toEqual([
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]);
      view.update(frame(600.1));
      expect(churn).toHaveBeenCalledTimes(4);
      view.dispose();
    },
  );

  it('throws no water and drops no bird under reduced motion, and still shows the patch and the birds', () => {
    const { scene, frame } = stage();
    const churn = vi.fn();
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      churn,
    });
    view.setEvents([bout], conditions, 100);
    for (let t = 100; t < 125; t += 0.1) {
      view.update(frame(t, true));
      const seen = view.inspect();
      expect(seen.bursts).toBe(0);
      expect(seen.boils[0]).toMatchObject({ strength: 1, plunging: 0 });
      expect(seen.boils[0]!.birds).toBe(9);
    }
    expect(churn).toHaveBeenCalledWith(0, expect.any(Number), expect.any(Number), 19, 1);
    view.dispose();
  });

  it('raises a breaking fish’s and a plunging bird’s splash from the pose alone: no wave sample is spent', () => {
    const { scene, frame } = stage();
    const tuna = createPoseBatch('bluefin-tuna', 4);
    const gulls = createPoseBatch('yellow-legged-gull', 4);
    const LEAP = POSE_STATES.indexOf('leap'),
      SURFACE = POSE_STATES.indexOf('surface'),
      SWIM = POSE_STATES.indexOf('swim'),
      PLUNGE = POSE_STATES.indexOf('plunge');
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      motion: () => ({ ...emptyMotion(), batches: [tuna, gulls] }),
    });
    const show = (batch: typeof tuna, state: number, phase: number): number => {
      tuna.count = gulls.count = 0;
      batch.count = 1;
      batch.data.set([520, 0.4, -170, 0.3, 0.2, 0, phase, state], 0);
      view.update(frame(5));
      expect(view.inspect().samplesUsed).toBe(0);
      expect(view.inspect().unknown).toBe(0);
      return view.inspect().bursts;
    };
    // A leap: out of the water early, back into it late, nothing over the top.
    expect(show(tuna, LEAP, 0.2)).toBe(1);
    expect(show(tuna, LEAP, 0.6)).toBe(0);
    expect(show(tuna, LEAP, 0.9)).toBe(1);
    // A slash tears water all along its run; a slow roll throws none.
    expect(show(tuna, SURFACE, 0.5)).toBe(2);
    expect(show(tuna, SWIM, 0.5)).toBe(0);
    // A bird: nothing while it falls, a splash once it is in.
    expect(show(gulls, PLUNGE, 0.5)).toBe(0);
    expect(show(gulls, PLUNGE, 0.85)).toBe(1);
    view.dispose();
  });
});

describe('tuna boil, seen from far off', () => {
  const conditions = { seaState: 'breeze', visibilityM: 12000, dayPhase: 'day', season: 'summer' } as const;
  /** 620 m north of the stage's ship: past the range at which fish throw spray. */
  const far: WildlifeEvent = {
    key: 'lab-region/3/52817/cell/13/9',
    speciesId: 'bluefin-tuna',
    layer: 'cell',
    startUtcSec: 0,
    endUtcSec: 600,
    count: 60,
    track: { kind: 'loiter', centre: { x: 500, z: 420 }, radiusM: 0, periodSec: 0 },
  };

  it.each(PRESETS)('shows %s white water over the patch and the birds as cards, inside the caps', (quality) => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, { world, sampler: sea, quality, ship, environment, fixture: false });
    view.setEvents([far], conditions, 100);
    for (let t = 100; t < 110; t += 0.25) {
      view.update(frame(t));
      const seen = view.inspect();
      expect(seen.boils).toHaveLength(1);
      expect(seen.drawCalls).toBeLessThanOrEqual(WILDLIFE_BUDGETS[quality].drawCalls);
      // Three splashes over the patch, in the one spray draw; the fish themselves throw none at this range.
      expect(seen.bursts).toBeGreaterThanOrEqual(2);
      expect(seen.bursts).toBeLessThanOrEqual(3);
      expect(seen.impostors).toBeGreaterThanOrEqual(seen.boils[0]!.birds);
    }
    view.dispose();
  });

  it('shows no white water flicker under reduced motion, and none beyond the preset’s range', () => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, { world, sampler: sea, quality: 'high', ship, environment, fixture: false });
    view.setEvents([far], conditions, 100);
    view.update(frame(100.5, true));
    expect(view.inspect()).toMatchObject({ bursts: 0 });
    expect(view.inspect().boils).toHaveLength(1);
    // Low draws nothing of wildlife past 800 m.
    view.setQuality('low');
    view.setEvents([{ ...far, track: { ...far.track, centre: { x: 500, z: 700 } } } as WildlifeEvent], conditions, 101);
    view.update(frame(101));
    // Only the ship's own handful of shearwaters is drawn: none of the boil's birds, no white water.
    expect(view.inspect().bursts).toBe(0);
    expect(view.inspect().animals).toBeLessThan(view.inspect().boils[0]!.birds);
    view.dispose();
  });
});

describe('fish on the fishing grounds', () => {
  /** A shoal ground round the stage's ship and a reef ground 2 km off, like the lab's pair. */
  const shoal = {
    id: 'banco',
    speciesId: 'bluefin-tuna',
    form: 'pelagic',
    centre: { x: 520, z: -180 },
    radiusM: 300,
  } as const;
  const reef = {
    id: 'secca',
    speciesId: 'reef-fish',
    form: 'school',
    centre: { x: 500, z: -2200 },
    radiusM: 130,
  } as const;
  const layerMesh = (scene: Scene) => scene.meshes.find((m) => m.name === 'wildlife ground fish')!;
  const at = (x: number, z: number) => () => ({ pos: { x, z }, headingRad: 0, speedMs: 0 });

  it.each(PRESETS)('draws the %s shoal ground’s fish inside the caps and the reef’s only at the reef', (quality) => {
    const { scene, frame } = stage();
    const options = { world, sampler: sea, quality, environment, fixture: false, grounds: [shoal, reef] };
    const view = createWildlife(scene, { ...options, ship });
    const budget = WILDLIFE_BUDGETS[quality];
    let glints = 0;
    for (let t = 0; t < 120; t += 0.5) {
      view.update(frame(t));
      const seen = view.inspect();
      // The stage's camera is on the shoal ground and 2 km from the reef.
      expect(seen.groundFish.map((g) => g.groundId)).toEqual(['banco']);
      const [ground] = seen.groundFish;
      expect(ground).toMatchObject({ speciesId: 'bluefin-tuna', form: 'pelagic' });
      expect(ground!.fish).toBeGreaterThan(GROUND_FISH[quality].perSchool * 2);
      expect(ground!.fish).toBeLessThanOrEqual(GROUND_FISH[quality].schools * GROUND_FISH[quality].perSchool);
      expect(ground!.visibility).toBeGreaterThan(0);
      expect(ground!.nearestM).toBeLessThanOrEqual(GROUND_FISH_RANGE_M + 30);
      // The fish and their one draw are counted with the rest, inside the caps.
      expect(seen.animals).toBeGreaterThanOrEqual(ground!.fish);
      expect(seen.animals).toBeLessThanOrEqual(budget.animals);
      expect(seen.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
      expect(seen.samplesUsed).toBeLessThanOrEqual(budget.waveSamples);
      expect(drawing(scene)).toBe(seen.drawCalls);
      expect(layerMesh(scene).isEnabled()).toBe(true);
      glints += ground!.glints;
    }
    expect(glints).toBeGreaterThan(0);
    view.dispose();
    expect(wildlifeMeshes(scene)).toHaveLength(0);
  });

  it('draws every quad inside its ground’s circle', () => {
    const { scene, frame } = stage();
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      grounds: [shoal],
    });
    const mesh = layerMesh(scene);
    for (let t = 0; t < 400; t += 3.7) {
      view.update(frame(t));
      const places = mesh.getVerticesData('place')!;
      const quads = mesh.subMeshes[0]!.indexCount / 6;
      expect(quads).toBe(view.inspect().groundFish[0]!.fish);
      for (let i = 0; i < quads; i++) {
        const x = places[16 * i]!,
          z = places[16 * i + 2]!;
        expect(Math.hypot(x - shoal.centre.x, z - shoal.centre.z)).toBeLessThan(shoal.radiusM);
        const dx = x - ship().pos.x,
          dz = z - ship().pos.z;
        const sin = Math.sin(ship().headingRad),
          cos = Math.cos(ship().headingRad);
        expect(Math.hypot((dx * cos - dz * sin) / 7, (dx * sin + dz * cos) / 17)).toBeGreaterThanOrEqual(1);
      }
    }
    view.dispose();
  });

  it('draws nothing away from every ground, and the reef’s schools with their glints and ripples on it', () => {
    const { scene, frame } = stage();
    const options = { world, sampler: sea, quality: 'medium' as const, environment, fixture: false, grounds: [reef] };
    // The stage's camera is 2 km north of the reef: no fish, no draw.
    const away = createWildlife(scene, { ...options, ship });
    for (let t = 0; t < 30; t += 1.3) {
      away.update(frame(t));
      expect(away.inspect().groundFish).toEqual([]);
      expect(layerMesh(scene).isEnabled()).toBe(false);
    }
    const before = away.inspect().drawCalls;
    away.dispose();

    // The same stage with the reef moved under its camera.
    const here = { ...reef, centre: { x: 500, z: -200 } };
    const view = createWildlife(scene, { ...options, grounds: [here], ship: at(500, -200) });
    let glints = 0,
      ripples = 0;
    for (let t = 0; t < 60; t += 0.25) {
      view.update(frame(t));
      const seen = view.inspect();
      expect(seen.groundFish).toHaveLength(1);
      expect(seen.groundFish[0]).toMatchObject({ groundId: 'secca', speciesId: 'reef-fish', form: 'school' });
      expect(seen.groundFish[0]!.schools).toBe(GROUND_FISH.medium.schools);
      expect(seen.groundFish[0]!.fish).toBeGreaterThan(80);
      expect(seen.animals).toBeLessThanOrEqual(WILDLIFE_BUDGETS.medium.animals);
      expect(seen.drawCalls).toBe(before + 1);
      glints += seen.groundFish[0]!.glints;
      ripples += seen.groundFish[0]!.ripples;
    }
    expect(glints).toBeGreaterThan(0);
    expect(ripples).toBeGreaterThan(0);

    // Reduced motion: the schools stay, with no flashes at the surface.
    for (let t = 60; t < 90; t += 0.25) {
      view.update(frame(t, true));
      expect(view.inspect().groundFish[0]).toMatchObject({ schools: GROUND_FISH.medium.schools, ripples: 0 });
      expect(view.inspect().groundFish[0]!.glints).toBe(0);
    }
    view.dispose();
  });

  it('keeps fish out of water too shallow for them and shows them fainter by night', () => {
    const { scene, frame } = stage();
    const shallows = { bounds: world.bounds, elevationAt: () => -1 };
    const dry = createWildlife(scene, {
      world: shallows,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      grounds: [shoal],
    });
    dry.update(frame(5));
    expect(dry.inspect().groundFish).toEqual([]);
    dry.dispose();
    const night = () => ({ ...environment(), timeOfDayHours: 1 });
    const view = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment: night,
      fixture: false,
      grounds: [shoal],
    });
    view.update(frame(5));
    const day = createWildlife(scene, {
      world,
      sampler: sea,
      quality: 'high',
      ship,
      environment,
      fixture: false,
      grounds: [shoal],
    });
    day.update(frame(5));
    expect(view.inspect().groundFish[0]!.fish).toBe(day.inspect().groundFish[0]!.fish);
    expect(view.inspect().groundFish[0]!.visibility).toBeGreaterThan(0);
    expect(view.inspect().groundFish[0]!.visibility).toBeLessThan(0.5 * day.inspect().groundFish[0]!.visibility);
    view.dispose();
    day.dispose();
  });
});
