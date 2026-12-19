import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, expect, it, vi } from 'vitest';
import { createBattery, createHullOrnaments } from './hullOrnaments';
import { createShipDetail, shipLodCoverage } from './shipDetail';
import brig from './specs/hero-merchant.json';

const engines: NullEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose();
});

function fixture(traffic = false) {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  const root = new TransformNode('ship', scene);
  const detail = createShipDetail(root, traffic);
  const material = new PBRMaterial('Shipwright', scene);
  const hulls = [0, 1, 2].map((index) => {
    const mesh = CreateBox(`LOD${index}_Hull`, {}, scene);
    mesh.material = material;
    detail.add(mesh, index);
    return mesh;
  });
  return { engine, scene, root, material, hulls, detail };
}

it('keeps the default Medium chase view on the full brig throughout small changes in camera distance', () => {
  const { hulls, detail } = fixture();
  detail.update(100, 'medium', true);
  for (const distance of [79, 74.26, 70, 74.26]) {
    detail.update(distance, 'medium', true);
    expect(hulls.map(shipLodCoverage)).toEqual([1, 0, 0]);
    expect(hulls.map((mesh) => mesh.isEnabled())).toEqual([true, false, false]);
  }
});

it.each([
  ['high', 95, 240],
  ['medium', 82, 175],
  ['low', 0, 100],
] as const)('shares pixels monotonically both ways on %s and culls unused levels', (quality, near, far) => {
  const { hulls, detail } = fixture();
  for (const [level, start, end] of [
    [0, near, near * 1.5],
    [1, far, far * 1.75],
  ] as const) {
    if (!start) continue;
    const sample = (step: number) => {
      detail.update(start + ((end - start) * step) / 32, quality, true);
      const weights = hulls.map(shipLodCoverage);
      expect(weights.reduce((a, b) => a + b)).toBeCloseTo(1);
      expect(hulls.map((mesh) => mesh.isEnabled())).toEqual(weights.map((w) => w > 0));
      expect(weights[level]! + weights[level + 1]!).toBeCloseTo(1);
      const { soften } = detail.levels[level];
      expect(detail.levels[level + 1]!.soften).toBe(soften);
      if (level === 0 || step === 0 || step === 32) expect(soften).toBe(0);
      else if (step === 16) expect(soften).toBe(1);
      return weights[level + 1]!;
    };
    const forward = Array.from({ length: 33 }, (_, i) => sample(i));
    expect(forward[0]).toBe(0);
    expect(forward[16]).toBeCloseTo(0.5);
    expect(forward[32]).toBe(1);
    expect(Array.from({ length: 33 }, (_, i) => sample(32 - i))).toEqual([...forward].reverse());
    for (let i = 1; i < forward.length; i++) {
      const delta = forward[i]! - forward[i - 1]!;
      expect(delta).toBeGreaterThan(0);
      expect(delta).toBeLessThan(0.05);
    }
  }
});

it('binds adjacent intervals per draw on a shared opaque material and keeps replacement outfits in step', () => {
  const { engine, scene, root, material, hulls, detail } = fixture();
  detail.update(205, 'medium', true);
  const split = shipLodCoverage(hulls[2]!);
  const plugin = material.pluginManager!.getPlugin('Ship detail')!;
  expect(plugin.registerForExtraEvents).toBe(true);
  expect(material.needAlphaBlending()).toBe(false);
  const buffer = new UniformBuffer(engine);
  const bind = vi.spyOn(buffer, 'updateFloat3').mockImplementation(() => {});
  const soften = 4 * split * (1 - split);
  for (const mesh of [hulls[1]!, hulls[2]!]) plugin.hardBindForSubMesh(buffer, scene, engine, mesh.subMeshes[0]!);
  expect(bind.mock.calls).toEqual([
    ['shipCoverage', split, 1, soften],
    ['shipCoverage', 0, split, soften],
  ]);
  const ship = { root, spec: brig };
  const plain = createHullOrnaments(ship);
  expect(shipLodCoverage(plain.deck)).toBe(1 - split);
  plain.dispose();
  const gilded = createHullOrnaments(ship, true);
  expect(shipLodCoverage(gilded.deck)).toBe(1 - split);
  const fittings = gilded.deck.material!.pluginManager!.getPlugin('Ship detail')!;
  fittings.hardBindForSubMesh(buffer, scene, engine, gilded.deck.subMeshes[0]!);
  expect(bind).toHaveBeenLastCalledWith('shipCoverage', split, 1, split);
  detail.update(400, 'medium', true);
  expect(gilded.deck.isEnabled()).toBe(false);
  detail.update(70, 'medium', true);
  expect(shipLodCoverage(gilded.deck)).toBe(1);
  fittings.hardBindForSubMesh(buffer, scene, engine, gilded.deck.subMeshes[0]!);
  expect(bind).toHaveBeenLastCalledWith('shipCoverage', 0, 1, 0);
  buffer.dispose();
  gilded.dispose();
});

it('skips missing close meshes, honours Low and keeps traffic at one active level', () => {
  const { hulls, detail } = fixture();
  detail.update(48, 'high', false);
  expect(hulls.map(shipLodCoverage)).toEqual([0, 1, 0]);
  detail.update(48, 'low', true);
  expect(hulls.map(shipLodCoverage)).toEqual([0, 1, 0]);
  const traffic = fixture(true);
  for (const distance of [25, 68, 90, 100, 140, 180, 230, 400]) {
    traffic.detail.update(distance, 'high', true);
    expect(traffic.hulls.filter((mesh) => mesh.isEnabled())).toHaveLength(1);
    expect(traffic.hulls.findIndex((mesh) => mesh.isEnabled())).toBe(distance < 68 ? 0 : distance < 175 ? 1 : 2);
  }
  expect(traffic.material.pluginManager?.getPlugin('Ship detail')).toBeFalsy();
});

it('fits matched gun ports on both sides, shares one draw and releases replaced gear', () => {
  const { scene, root, detail } = fixture(true);
  detail.update(40, 'high', true);
  const battery = createBattery({ root, spec: brig });
  const materials = scene.materials.length;
  expect(battery.setGunPairs(0)).toBe(false);
  expect(battery.setGunPairs(1)).toBe(true);
  const first = scene.getMeshByName('Fitted broadside')!;
  const bounds = first.getBoundingInfo().boundingBox;
  expect(bounds.minimum.x).toBeLessThan(-brig.beamM / 2);
  expect(bounds.maximum.x).toBeCloseTo(-bounds.minimum.x);
  const vertices = first.getTotalVertices();
  expect(battery.setGunPairs(1)).toBe(false);
  expect(battery.setGunPairs(3)).toBe(true);
  expect(first.isDisposed()).toBe(true);
  const full = scene.getMeshByName('Fitted broadside')!;
  expect(full.getTotalVertices()).toBe(vertices * 3);
  expect(full.parent).toBe(root);
  expect(full.isEnabled()).toBe(true);
  detail.update(400, 'high', true);
  expect(full.isEnabled()).toBe(false);
  battery.dispose();
  expect(scene.getMeshByName('Fitted broadside')).toBeNull();
  expect(scene.materials).toHaveLength(materials);
});
