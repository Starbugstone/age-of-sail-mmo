import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import type { OceanSystem } from '@aos/contracts';
import { createCoastline } from './coastline';
import { side } from './coastalMesh';
import type { CoastTile, TerrainRequest } from './terrain.worker';

vi.mock('./coastalMaterial', () => ({
  coastalMaterials: () => ({
    land: null,
    vegetation: null,
    setTile: vi.fn(),
    setTime: vi.fn(),
    setQuality: vi.fn(),
    relieved: () => true,
    dispose: vi.fn(),
  }),
  coastalAir: vi.fn(),
}));
vi.mock('./facadeMaterial', () => ({ paintFacades: vi.fn(), setFacadeQuality: vi.fn() }));
vi.mock('./coastalScatter', () => ({ scatter: () => vi.fn() }));

const quad = () => ({
  positions: new Float32Array(12),
  indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  normals: new Int8Array(16),
  colors: new Uint8Array(16),
  uvs: new Float32Array(8),
  quads: [1, 1, 1],
});

function tile(center: { x: number; z: number }) {
  return {
    center,
    heights: new Float32Array(side * side),
    positions: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
    colors: new Float32Array(12),
    normals: new Float32Array(9),
    sky: new Float32Array(12),
    contact: new Float32Array(4),
    swell: new Float32Array(4),
    town: {
      blocks: [1, 2, 3].map(() => ({ near: true, data: quad() })),
      windows: { ...quad(), positions: new Float32Array(0) },
      life: { ...quad(), positions: new Float32Array(0) },
      glows: { anchors: new Float32Array(0) },
      lamps: new Float32Array(0),
    },
    life: quad(),
    farTowns: [],
  } as unknown as CoastTile;
}

vi.stubGlobal('document', { baseURI: 'http://localhost/' });

it('builds the next stretch of coast over several frames and shows it whole', () => {
  const scene = new Scene(new NullEngine());
  const asked: TerrainRequest[] = [];
  const worker = { postMessage: (r: TerrainRequest) => asked.push(r), terminate: vi.fn() } as unknown as Worker;
  const setShore = vi.fn<OceanSystem['setShore']>();
  const lighting = { lampLevel: 0, environment: {}, optics: { day: 1 } } as never;
  // Far from any port, so that only tiles are asked for.
  const start = { x: 900_000, z: -350_000 };
  const coast = createCoastline(
    scene,
    worker,
    { setShore } as unknown as OceanSystem,
    { ...start },
    (text) => {
      throw new Error(text);
    },
    lighting,
    'medium',
  );
  const answer = () => {
    const request = asked.at(-1)!;
    if (!('center' in request)) throw new Error('Expected a tile request');
    worker.onmessage!({ data: tile(request.center) } as MessageEvent);
  };
  const shown = () => scene.meshes.filter((mesh) => mesh.name === 'Mediterranean coast' && mesh.isEnabled());

  expect(coast.update(start)).toBe(false);
  answer();
  expect(coast.update(start)).toBe(true);
  const [first] = shown();
  expect(setShore).toHaveBeenCalledTimes(1);
  expect(coast.lamps()!.place).toBe(first!.position);
  // The water mirrors a light copy of each quarter that the camera itself never draws.
  const mirrored = setShore.mock.calls[0]![0]!.reflectionMeshes as Mesh[];
  const copies = mirrored.filter((mesh) => mesh !== first);
  expect(copies.map((mesh) => mesh.layerMask)).toEqual([0, 0, 0]);
  expect(copies.map((mesh) => mesh.getTotalIndices())).toEqual([6, 6, 6]);
  for (const copy of copies) expect(copy.subMeshes[0]!.indexCount).toBe(6);

  const next = { x: start.x + 600, z: start.z };
  coast.update(next);
  answer();
  let frames = 0;
  while (setShore.mock.calls.length < 2 && frames < 50) {
    expect(shown()).toEqual([first]);
    expect(coast.lamps()!.place).toBe(first!.position);
    expect(coast.update(next)).toBe(true);
    frames++;
  }
  expect(frames).toBeGreaterThan(4);
  expect(frames).toBeLessThan(12);
  expect(shown()).toHaveLength(1);
  expect(first!.isDisposed()).toBe(true);
  expect(coast.lamps()!.place).toBe(shown()[0]!.position);

  // A tile the ship has already left is dropped half built.
  coast.update({ x: next.x + 600, z: next.z });
  answer();
  coast.update({ x: next.x + 600, z: next.z });
  coast.update({ x: next.x + 1300, z: next.z });
  const raised = () => scene.meshes.filter((mesh) => mesh.name === 'Mediterranean coast');
  expect(raised()).toHaveLength(2);
  answer();
  expect(raised()).toHaveLength(1);
  coast.update({ x: next.x + 1300, z: next.z });
  coast.dispose();
  expect(raised()).toHaveLength(0);
});
