import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import type { CanvasMaterial } from './canvasMaterial';
import { loadShip } from './index';

// Load the real GLBs through Babylon, including the normalized vertex colours.
function resolveAssetUrl(url: string) {
  const data = readFileSync('apps/ocean-lab/public/assets/ships/' + basename(url));
  return 'data:' + (url.endsWith('.glb') ? 'model/gltf-binary' : 'image/png') + ';base64,' + data.toString('base64');
}

it('clears full sail and the old waterline when returning to a reefed spawn while paused', async () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const ship = await loadShip(scene, { id: 'hero-merchant', resolveAssetUrl });
    const camera = new FreeCamera('Chase', new Vector3(0, 2, -38), scene);
    const ctx = { camera, focus: Vector3.Zero(), dtSec: 0, timeSec: 20 };
    const pose = { pos: { x: 0, z: 0 }, headingRad: 0, pitchRad: 0, rollRad: 0, heaveM: -1 };
    const full = {
      sails: 'full',
      sailFill: 1,
      speedMs: 4,
      apparentWindRelRad: Math.PI / 2,
      apparentWindSpeedMs: 14,
      lightsOn: false,
    } as const;
    const reef = { ...full, sails: 'reefed', sailFill: 0, speedMs: 0, apparentWindRelRad: 1.5 * Math.PI } as const;
    ship.applyPose(pose);
    ship.updateRig(ctx, full);
    const mesh = ship.root.getChildMeshes().find((part) => part.isEnabled() && part.morphTargetManager)!;
    const gather = mesh.morphTargetManager!.getTargetByName('Gather')!;
    const pressure = mesh.morphTargetManager!.getTargetByName('Pressure')!;
    const fullPressure = pressure.influence;
    expect(fullPressure).toBeGreaterThan(0.9);
    const { timber } = mesh.material!.pluginManager!.getPlugin('Sailcloth') as CanvasMaterial;
    ship.setQuality('high');
    ship.applyPose({ ...pose, heaveM: 0.25 });
    ship.updateRig(ctx, reef);
    expect(gather.influence).toBe(0);
    expect(pressure.influence).toBe(fullPressure);
    expect(timber.marks.every((mark) => mark > 0)).toBe(true);

    ship.resetMotion();
    ship.updateRig(ctx, reef);
    expect(gather.influence).toBe(0.5);
    const targets = mesh.getVerticesData('reefPosition')!;
    const joints = mesh.getVerticesData('matricesIndices')!;
    const stowed = new Set(
      mesh.skeleton!.bones.filter((b) => b.name.endsWith('Topgallant') || b.name === 'Jib1').map((b) => b.getIndex()),
    );
    expect(stowed.size).toBe(3);
    expect(targets.some((v, i) => i % 4 === 3 && v === 1)).toBe(true);
    expect(targets.every((v, i) => i % 4 !== 3 || v === Number(stowed.has(joints[i - 3]!)))).toBe(true);
    expect((mesh.material!.pluginManager!.getPlugin('Sailcloth') as CanvasMaterial).reef).toBe(1);
    expect(pressure.influence).toBe(0);
    expect(timber.marks.every((mark) => mark < 0)).toBe(true);
    ship.updateRig({ ...ctx, dtSec: 0.1, timeSec: 20.1 }, full);
    expect(gather.influence).toBeGreaterThan(0);
    expect(gather.influence).toBeLessThan(0.5);
  } finally {
    engine.dispose();
  }
});

it.each(['hero-merchant', 'lateen-coaster', 'three-mast-trader'])(
  '%s keeps the watch, helm and post when the captain walks ashore',
  async (id) => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const sailing = await loadShip(scene, { id, resolveAssetUrl });
      const moored = await loadShip(scene, { id, resolveAssetUrl, captainAshore: true });
      const camera = new FreeCamera('Quay', new Vector3(0, 2, -12), scene);
      const ctx = { camera, focus: Vector3.Zero(), dtSec: 0, timeSec: 0 };
      const rig = {
        sails: 'furled',
        lightsOn: false,
        apparentWindRelRad: 2.7,
        apparentWindSpeedMs: 4,
        sailFill: 0,
        speedMs: 0,
      } as const;
      for (const [level, distance] of [
        ['Near', 12],
        ['Distant', 90],
      ] as const) {
        camera.position.z = -distance;
        camera.getViewMatrix(true);
        sailing.updateRig(ctx, rig);
        moored.updateRig(ctx, rig);
        const aboard = sailing.inspectCrew().activities;
        expect(aboard).toContain('helm');
        expect(moored.inspectCrew().activities).toEqual(aboard.filter((job) => job !== 'helm'));
        const battered = { ...rig, priorDamageFraction: 0.65 };
        moored.updateRig(ctx, battered);
        const smoke = moored.root.getChildMeshes().find((m) => m.name === 'smouldering quarterdeck');
        expect(smoke?.isEnabled()).toBe(true);
        expect(moored.inspectCrew().activities).toContain('securing');
        expect(moored.damageFraction).toBeCloseTo(0.65);
        moored.updateRig({ ...ctx, reducedMotion: true }, battered);
        expect(moored.inspectCrew().activities).not.toContain('securing');
        expect(smoke?.isEnabled()).toBe(false);
        moored.updateRig(ctx, rig);
        expect(moored.damageFraction).toBe(0);
        expect(moored.inspectCrew().activities).toEqual(aboard.filter((job) => job !== 'helm'));
        expect(smoke?.isEnabled()).toBe(false);
        const watch = [sailing, moored].map((ship) =>
          ship.root.getChildMeshes().find((m) => m.name === 'Crew' + level)!,
        );
        for (const mesh of watch) expect(mesh.isEnabled()).toBe(true);
        // The rows of the pose texture hold the men, then the helm, then a line for each deckhand.
        const rows = watch.map((mesh) => new Set(mesh.getVerticesData('crewDress')!.filter((_, i) => i % 4 === 2)));
        expect(rows[0]!.size).toBe(2 * aboard.length);
        expect(rows[1]!.size).toBe(2 * aboard.length - 1);
        expect(watch[1]!.getTotalIndices()).toBeLessThan(watch[0]!.getTotalIndices());
      }
    } finally {
      engine.dispose();
    }
  },
);
