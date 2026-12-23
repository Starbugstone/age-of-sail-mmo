import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { loadShip } from './index';
import brig from './specs/hero-merchant.json';
import { FLAME, MAST_LAMP, ShipLamps, STERN_LAMP } from './shipLamps';

function resolveAssetUrl(url: string) {
  const data = readFileSync('apps/ocean-lab/public/assets/ships/' + basename(url));
  return 'data:' + (url.endsWith('.glb') ? 'model/gltf-binary' : 'image/png') + ';base64,' + data.toString('base64');
}

it('adds no scene lights and avoids recompiling or blanking existing meshes when traffic ships load', async () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    new FreeCamera('Chase', new Vector3(0, 8, -42), scene);
    new HemisphericLight('skylight', Vector3.Up(), scene);
    new DirectionalLight('sun or moon', new Vector3(0, -1, 0), scene);

    const land = MeshBuilder.CreateBox('Mediterranean coast', {}, scene);
    const landMat = new StandardMaterial('Coastal limestone', scene);
    land.material = landMat;

    const player = await loadShip(scene, { id: 'hero-merchant', resolveAssetUrl });
    const playerHull = player.root.getChildMeshes(false, (m) => m.name === 'LOD0_Hull')[0]!;
    const playerMat = playerHull.material as PBRMaterial;

    expect(scene.lights).toHaveLength(2);

    // Warm up initial shaders for land and player hull.
    scene.render();
    await new Promise((r) => setTimeout(r, 20));
    scene.render();
    expect(landMat.maxSimultaneousLights).toBe(4);
    expect(playerMat.maxSimultaneousLights).toBe(4);
    expect(landMat.isReadyForSubMesh(land, land.subMeshes[0]!)).toBe(true);
    expect(playerMat.isReadyForSubMesh(playerHull, playerHull.subMeshes[0]!)).toBe(true);

    const landEffectBefore = land.subMeshes[0]!.effect;
    const playerEffectBefore = playerHull.subMeshes[0]!.effect;
    expect(landEffectBefore).toBeTruthy();
    expect(playerEffectBefore).toBeTruthy();

    // Simulate KHR_parallel_shader_compile: any newly compiled effect is not ready on frame 0.
    const origCreateEffect = engine.createEffect.bind(engine);
    engine.createEffect = ((...args: Parameters<typeof engine.createEffect>) => {
      const before = Object.keys(
        (engine as unknown as { _compiledEffects: Record<string, unknown> })._compiledEffects,
      ).length;
      const fx = origCreateEffect(...args);
      const after = Object.keys(
        (engine as unknown as { _compiledEffects: Record<string, unknown> })._compiledEffects,
      ).length;
      if (after > before) fx.isReady = () => false;
      return fx;
    }) as typeof engine.createEffect;

    // Load traffic ships, a moored ship and an encounter ship with another rig.
    const remotes = await Promise.all([
      loadShip(scene, { id: 'lateen-coaster', instanceId: 'npc-1', traffic: true, resolveAssetUrl }),
      loadShip(scene, { id: 'three-mast-trader', instanceId: 'npc-2', traffic: true, resolveAssetUrl }),
      loadShip(scene, { id: 'hero-merchant', instanceId: 'npc-3', traffic: true, resolveAssetUrl }),
      loadShip(scene, { id: 'lateen-coaster', instanceId: 'moored', captainAshore: true, resolveAssetUrl }),
      loadShip(scene, { id: 'three-mast-trader', instanceId: 'pirate', rig: 'xebec', resolveAssetUrl }),
    ]);

    expect(scene.lights).toHaveLength(2);
    expect(landMat.maxSimultaneousLights).toBe(4);
    expect(playerMat.maxSimultaneousLights).toBe(4);

    // Neither land nor player hull was marked light-disposed, recompiled, or blanked.
    scene.incrementRenderId();
    expect(landMat.isReadyForSubMesh(land, land.subMeshes[0]!)).toBe(true);
    expect(playerMat.isReadyForSubMesh(playerHull, playerHull.subMeshes[0]!)).toBe(true);
    expect(land.subMeshes[0]!.effect).toBe(landEffectBefore);
    expect(playerHull.subMeshes[0]!.effect).toBe(playerEffectBefore);

    for (const remote of remotes) remote.dispose();
    player.dispose();
  } finally {
    engine.dispose();
  }
});

it('carries every lamp with the hull and puts them out in daylight', async () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const camera = new FreeCamera('Chase', new Vector3(0, 8, -42), scene);
    const ship = await loadShip(scene, {
      id: 'lateen-coaster',
      instanceId: 'npc-night',
      traffic: true,
      resolveAssetUrl,
    });
    expect(scene.lights).toHaveLength(0);

    const glass = scene.materials.find((m) => m.name === 'LanternGlass') as PBRMaterial;
    const ctx = { camera, focus: Vector3.Zero(), dtSec: 0, timeSec: 10, lampLevel: 0 };
    const rig = {
      sails: 'full' as const,
      sailFill: 1,
      speedMs: 3,
      apparentWindRelRad: 1,
      apparentWindSpeedMs: 5,
      lightsOn: false,
    };

    ship.applyPose({ pos: { x: 120, z: -45 }, headingRad: Math.PI / 2, pitchRad: 0, rollRad: 0, heaveM: 0.2 });
    ship.updateRig(ctx, rig);
    expect(glass.emissiveColor.r).toBe(0);

    ship.updateRig({ ...ctx, lampLevel: 0.75 }, { ...rig, lightsOn: true });
    expect(glass.emissiveColor.r).toBeCloseTo(0.75, 5);

    // The brig hangs a lamp on each mast besides the pair at her stern.
    const root = new TransformNode('test-hull', scene);
    const { anchors } = brig;
    const lamps = new ShipLamps(root, anchors);
    const upload = vi.fn<(name: string, data: Float32Array) => void>();
    const ubo = { updateFloatArray: upload } as unknown as UniformBuffer;
    lamps.bind(ubo);
    expect(upload).toHaveBeenLastCalledWith('shipLamps', new Float32Array(20));

    const places = [anchors.lanternPort, anchors.lanternStarboard, anchors.lampMain, anchors.lampFore];
    lamps.glow = 0.75;
    for (const x of [120, 140]) {
      root.position.set(x, 0.2, -45);
      root.rotation.y = Math.PI / 2;
      root.computeWorldMatrix(true);
      scene.incrementRenderId();
      scene.render();
      lamps.bind(ubo);
      const world = root.computeWorldMatrix(true);
      places.forEach((at, i) => {
        const expected = Vector3.TransformCoordinates(new Vector3(at.x, at.y, at.z), world);
        const [lx, ly, lz, strength] = [0, 4, 8, 12].map((row) => lamps.data[row + i]);
        expect(lx).toBeCloseTo(expected.x, 3);
        expect(ly).toBeCloseTo(expected.y, 3);
        expect(lz).toBeCloseTo(expected.z, 3);
        expect(strength).toBeCloseTo(0.75 * (i < 2 ? STERN_LAMP : MAST_LAMP), 4);
      });
      expect([...lamps.data.slice(16)]).toEqual([...new Float32Array([...FLAME, 0])]);
    }

    ship.dispose();
  } finally {
    engine.dispose();
  }
});
