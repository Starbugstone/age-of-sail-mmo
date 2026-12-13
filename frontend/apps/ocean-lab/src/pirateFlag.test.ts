import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { ICanvas } from '@babylonjs/core/Engines/ICanvas';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, expect, it, vi } from 'vitest';
import { createPirateFlag } from './pirateFlag';

const engines: NullEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose();
  vi.unstubAllGlobals();
});

function fixture() {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  // Only stub the paint surface. Exercise the actual Babylon meshes and transforms.
  vi.stubGlobal('Path2D', class {});
  const context = {
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    fill: vi.fn(),
    fillRect: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  };
  vi.spyOn(engine, 'createCanvas').mockReturnValue({ getContext: () => context } as unknown as ICanvas);
  const root = new TransformNode('trader', scene);
  const flagTop = new Vector3(0, 16.965, -8.865);
  const spec = { id: 'three-mast-trader', lengthM: 27, beamM: 7.1, buoyancyPoints: [], anchors: { flagTop } };
  const flag = createPirateFlag({ root, spec });
  const cloth = scene.getMeshByName('black colours')!;
  const staff = scene.getMeshByName('ensign staff')!;
  function vertices() {
    const positions = cloth.getVerticesData(VertexBuffer.PositionKind)!;
    const transform = cloth.computeWorldMatrix(true);
    return Array.from({ length: positions.length / 3 }, (_, i) =>
      Vector3.TransformCoordinates(Vector3.FromArray(positions, i * 3), transform),
    );
  }
  return { scene, flag, cloth, staff, flagTop, vertices };
}

it('keeps the hoist pinned and streams downwind through a full camera orbit', () => {
  const { scene, flag, cloth, staff, flagTop, vertices } = fixture();
  expect(scene.meshes).toHaveLength(2);
  expect(staff.position.asArray()).toEqual(flagTop.asArray());
  expect(staff.getBoundingInfo().boundingBox.minimum.y).toBeLessThan(0);
  const uv = cloth.getVerticesData(VertexBuffer.UVKind)!;
  const hoist = () => vertices().filter((_, i) => uv[2 * i] === 0);
  for (const wind of [0, Math.PI / 2, -2.7]) {
    flag.update(wind, 0, 0, false);
    const pins = hoist();
    expect(pins.length).toBeGreaterThan(2);
    for (const p of pins) {
      expect(Math.hypot(p.x - flagTop.x, p.z - flagTop.z)).toBeCloseTo(0.21);
      expect(p.y).toBeGreaterThan(flagTop.y);
    }
    const downwind = new Vector3(-Math.sin(wind), 0, -Math.cos(wind));
    const spread = vertices();
    expect(Math.max(...spread.map((p) => Vector3.Dot(p.subtract(flagTop), downwind)))).toBeGreaterThan(6);
    for (const view of [-3, -0.01, 0.01, 1.8, 3]) {
      flag.update(wind, view, 0, false);
      expect(vertices()).toEqual(spread);
    }
    flag.update(wind, 1.1, 1.25, false);
    expect(hoist()).toEqual(pins);
    expect(vertices()).not.toEqual(spread);
  }
  flag.dispose();
  expect(scene.meshes).toHaveLength(0);
});

it('lights both faces and holds the folds still in reduced motion', () => {
  const { flag, cloth, vertices } = fixture();
  const material = cloth.material as StandardMaterial;
  expect(material.disableLighting).toBe(false);
  expect(material.twoSidedLighting).toBe(true);
  expect(material.emissiveTexture).toBeNull();
  const normals = () => Array.from(cloth.getVerticesData(VertexBuffer.NormalKind)!);
  const initial = normals();
  flag.update(0.9, 0, 2, false);
  expect(normals()).not.toEqual(initial);
  flag.update(0.9, 0, 4, true);
  expect(normals()).toEqual(initial);
  const still = vertices();
  flag.update(0.9, 0, 7, true);
  expect(vertices()).toEqual(still);
  flag.update(-0.9, 0, 7, true);
  expect(vertices()).not.toEqual(still);
  flag.dispose();
});
