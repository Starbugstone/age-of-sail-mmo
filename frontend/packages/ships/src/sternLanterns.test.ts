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
import { STERN_LANTERN_INTENSITY, SternLanterns } from './sternLanterns';

function resolveAssetUrl(url: string) {
  const data = readFileSync('apps/ocean-lab/public/assets/ships/' + basename(url));
  return 'data:' + (url.endsWith('.glb') ? 'model/gltf-binary' : 'image/png') + ';base64,' + data.toString('base64');
}

it('keeps scene lights at 4 and avoids recompiling or blanking existing meshes when traffic ships load', async () => {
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

    expect(scene.lights).toHaveLength(4);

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

    // Load traffic ships, a moored ship, and a shader-lantern encounter ship.
    const remotes = await Promise.all([
      loadShip(scene, { id: 'lateen-coaster', instanceId: 'npc-1', traffic: true, resolveAssetUrl }),
      loadShip(scene, { id: 'three-mast-trader', instanceId: 'npc-2', traffic: true, resolveAssetUrl }),
      loadShip(scene, { id: 'hero-merchant', instanceId: 'npc-3', traffic: true, resolveAssetUrl }),
      loadShip(scene, { id: 'lateen-coaster', instanceId: 'moored', captainAshore: true, resolveAssetUrl }),
      loadShip(scene, { id: 'three-mast-trader', instanceId: 'pirate', shaderLanterns: true, resolveAssetUrl }),
    ]);

    expect(scene.lights).toHaveLength(4);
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
}, 30_000);

it('tracks world-space stern lantern positions and glow on traffic ships without PointLights', async () => {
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

    // Both hull/sail and crew PBR plugins bind the analytic stern-lantern GLSL.
    const hullMat = ship.root.getChildMeshes(false, (m) => m.name === 'LOD1_Hull')[0]!.material as PBRMaterial;
    const crewMat = ship.root.getChildMeshes(false, (m) => m.name === 'CrewNear')[0]!.material as PBRMaterial;
    expect(
      hullMat.pluginManager!.getPlugin('Sailcloth')!.getCustomCode('fragment')?.CUSTOM_FRAGMENT_DEFINITIONS,
    ).toContain('sternLanternGlow');
    expect(
      crewMat.pluginManager!.getPlugin('Deck figures')!.getCustomCode('fragment')?.CUSTOM_FRAGMENT_DEFINITIONS,
    ).toContain('sternLanternGlow');

    // Verify SternLanterns directly transforms both anchors with the hull world matrix and zeros in daylight.
    const root = new TransformNode('test-hull', scene);
    const port = ship.spec.anchors.lanternPort!;
    const starboard = ship.spec.anchors.lanternStarboard!;
    const stern = new SternLanterns(root, port, starboard);

    const float4 = vi.fn<(name: string, x: number, y: number, z: number, w: number) => void>();
    const ubo = { updateFloat4: float4 } as unknown as UniformBuffer;

    stern.bind(ubo);
    expect(float4).toHaveBeenCalledWith('sternPort', 0, 0, 0, 0);
    expect(float4).toHaveBeenCalledWith('sternStarboard', 0, 0, 0, 0);

    root.position.set(120, 0.2, -45);
    root.rotation.y = Math.PI / 2;
    stern.glow = 0.75;
    scene.incrementRenderId();
    float4.mockClear();
    stern.bind(ubo);

    const world = root.computeWorldMatrix(true);
    const expectedPort = Vector3.TransformCoordinates(new Vector3(port.x, port.y, port.z), world);
    const expectedStarboard = Vector3.TransformCoordinates(new Vector3(starboard.x, starboard.y, starboard.z), world);
    const [, px, py, pz, intensity] = float4.mock.calls.find(([name]) => name === 'sternPort')!;
    const [, sx, sy, sz] = float4.mock.calls.find(([name]) => name === 'sternStarboard')!;
    expect(px).toBeCloseTo(expectedPort.x, 4);
    expect(py).toBeCloseTo(expectedPort.y, 4);
    expect(pz).toBeCloseTo(expectedPort.z, 4);
    expect(intensity).toBeCloseTo(STERN_LANTERN_INTENSITY * 0.75, 5);
    expect(sx).toBeCloseTo(expectedStarboard.x, 4);
    expect(sy).toBeCloseTo(expectedStarboard.y, 4);
    expect(sz).toBeCloseTo(expectedStarboard.z, 4);

    // Moving the hull on the next frame at steady night glow updates world coordinates.
    root.position.set(140, -0.1, -30);
    scene.incrementRenderId();
    float4.mockClear();
    stern.bind(ubo);
    const [, px2] = float4.mock.calls.find(([name]) => name === 'sternPort')!;
    expect(px2).toBeCloseTo(expectedPort.x + 20, 4);

    ship.dispose();
  } finally {
    engine.dispose();
  }
});
