import { afterEach, describe, expect, it } from 'vitest';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { EnvironmentState, FrameContext, QualityPreset, WaveSampler, WorldQuery } from '@aos/contracts';
import { createGroundFish, GROUND_FISH, type FishGround } from './groundFishSystem';

const engines: NullEngine[] = [];
afterEach(() => {
  while (engines.length) engines.pop()!.dispose();
});

function createStage() {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  const camera = new FreeCamera('cam', new Vector3(0, 14, -40), scene);
  camera.setTarget(new Vector3(0, 0, 0));
  camera.computeWorldMatrix();
  const world: WorldQuery = {
    bounds: { minX: -10000, maxX: 10000, minZ: -10000, maxZ: 10000 },
    elevationAt: () => -26,
  };
  const sampler: WaveSampler = {
    sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 }, foam: 0 }),
    heightAt: () => 0,
  };
  const environment = (): EnvironmentState => ({
    seaState: 'breeze',
    timeOfDayHours: 12,
    wind: { fromRad: 0, speedMs: 6 },
  });
  const frame = (timeSec: number): FrameContext => ({
    dtSec: 1 / 60,
    timeSec,
    camera,
    lampLevel: 0,
    wind: { fromRad: 0, speedMs: 6 },
    focus: Vector3.Zero(),
    reducedMotion: false,
  });
  return { scene, world, sampler, environment, frame };
}

describe('createGroundFish', () => {
  it('draws pelagic tuna schools on a 100 m ground, scales with quality, and cleans up on rebase/dispose', () => {
    const { scene, world, sampler, environment, frame } = createStage();
    const ground: FishGround = {
      id: 'gn-3164603:20800',
      speciesId: 'bluefin-tuna',
      form: 'pelagic',
      centre: { x: 0, z: 0 },
      radiusM: 100,
    };
    const system = createGroundFish(scene, {
      sampler,
      world,
      quality: 'low',
      ship: () => ({ pos: { x: 0, z: 0 }, headingRad: 0 }),
      environment,
    });
    system.update(frame(1), 43200);
    expect(system.inspect()).toEqual([]);

    system.setGrounds([ground]);
    const counts: Record<QualityPreset, number> = { low: 0, medium: 0, high: 0 };
    for (const quality of ['low', 'medium', 'high'] as const) {
      system.setQuality(quality);
      system.update(frame(2), 43200);
      const seen = system.inspect();
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({
        groundId: ground.id,
        speciesId: 'bluefin-tuna',
        form: 'pelagic',
        schools: GROUND_FISH[quality].schools,
      });
      counts[quality] = seen[0]!.fish;
      expect(counts[quality]).toBeGreaterThan(GROUND_FISH[quality].perSchool * 2);
      expect(counts[quality]).toBeLessThanOrEqual(GROUND_FISH[quality].schools * GROUND_FISH[quality].perSchool);
    }
    expect(counts.medium).toBeGreaterThan(counts.low);
    expect(counts.high).toBeGreaterThan(counts.medium);

    // Heading written into the float32 vertex buffer stays wrapped to (-2pi, 2pi) even at large timestamps.
    system.update(frame(3), 1_800_000_000);
    const mesh = scene.meshes.find((m) => m.name === 'wildlife ground fish')!;
    const place = mesh.getVerticesData('place')!;
    const quads = mesh.subMeshes[0]!.indexCount / 6;
    expect(quads).toBeGreaterThan(0);
    for (let i = 0; i < quads; i++) {
      expect(Math.abs(place[16 * i + 3]!)).toBeLessThan(2 * Math.PI);
    }

    // Rebase out of sight clears drawn grounds; setting empty grounds disposes the mesh.
    system.setGrounds([{ ...ground, centre: { x: 5000, z: 5000 } }]);
    system.update(frame(4), 43201);
    expect(system.inspect()).toEqual([]);

    system.setGrounds([]);
    expect(scene.meshes.filter((m) => m.name === 'wildlife ground fish')).toHaveLength(0);
    system.dispose();
  });
});
