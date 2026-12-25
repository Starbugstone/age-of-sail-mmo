import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { createCoastline } from './coastline';
import { side } from './coastalMesh';
import type { CoastTile, TerrainRequest } from './terrain.worker';
import { soundBed, waterImages } from './waterImages';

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
    images: {
      ...waterImages(
        new Float32Array([0, 4, 6, 1]),
        () => 8,
        () => 1,
      ),
      ...soundBed(() => 8),
    },
  } as unknown as CoastTile;
}

vi.stubGlobal('document', { baseURI: 'http://localhost/' });

// Far from any port, so that only tiles are asked for.
const start = { x: 900_000, z: -350_000 };
function sail() {
  const scene = new Scene(new NullEngine());
  const asked: TerrainRequest[] = [];
  const worker = { postMessage: (r: TerrainRequest) => asked.push(r), terminate: vi.fn() } as unknown as Worker;
  const setShore = vi.fn();
  const ocean = { setShore, activeQuality: 'medium' };
  const lighting = { lampLevel: 0, environment: {}, optics: { day: 1 } } as never;
  const coast = createCoastline(
    scene,
    worker,
    ocean as never,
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
  return { scene, setShore, ocean, coast, answer };
}

it('shows the reflections while the water drawn is not that of High', () => {
  const { scene, ocean, coast, answer } = sail();
  const strips = () => scene.meshes.filter((mesh) => mesh.name === 'Images on the water');
  const frame = () => scene.onBeforeRenderObservable.notifyObservers(scene);
  ocean.activeQuality = 'high';
  coast.setQuality('high');
  coast.update(start);
  answer();
  frame();
  expect(strips()).toHaveLength(0);
  // The preset is asked for first. Its water comes once the program is ready.
  coast.setQuality('medium');
  frame();
  expect(strips().map((mesh) => mesh.isEnabled())).toEqual([false]);
  ocean.activeQuality = 'medium';
  frame();
  expect(strips()).toHaveLength(1);
  expect(strips()[0]!.getTotalVertices()).toBe(4);
  expect(strips()[0]!.isEnabled()).toBe(true);
  ocean.activeQuality = 'high';
  frame();
  expect(strips()[0]!.isEnabled()).toBe(false);
  coast.dispose();
  expect(strips()).toHaveLength(0);
});

it('still draws the lights after the next tile arrives, with the ripples where they were', () => {
  const { scene, coast, answer } = sail();
  scene.activeCamera = new FreeCamera('eye', new Vector3(0, 26, 0), scene);
  const read = { chart: 0, place: 0 };
  vi.spyOn(Effect.prototype, 'setVector2').mockImplementation(function (this: Effect, name, { x }) {
    if (name === 'chart') read.chart = x;
    return this;
  });
  vi.spyOn(Effect.prototype, 'setVector3').mockImplementation(function (this: Effect, name, { x }) {
    if (name === 'place') read.place = x;
    return this;
  });
  /** One frame of the whole scene: how often it drew the lights, and where their ripples begin to count, lap by lap. */
  const frame = () => {
    let drawn = 0;
    const strips = scene.meshes.filter((mesh) => mesh.name === 'Images on the water') as Mesh[];
    const watch = strips.map((mesh) => mesh.onAfterRenderObservable.add(() => void drawn++));
    // The null engine never reports a raw texture as uploaded.
    for (const texture of scene.textures) texture.getInternalTexture()!.isReady = true;
    scene.render();
    for (const w of watch) w?.remove();
    return { drawn, place: read.place, from: (((read.place - read.chart) % 2048) + 2048) % 2048 };
  };
  coast.update(start);
  answer();
  scene.render();
  const first = frame();
  expect(first.drawn).toBe(1);
  const next = { x: start.x + 600, z: start.z };
  coast.update(next);
  answer();
  for (let i = 0; i < 20; i++) coast.update(next);
  scene.render();
  const second = frame();
  expect(second.drawn).toBe(1);
  expect(second.place - first.place).toBe(512);
  expect(second.from).toBeCloseTo(first.from, 6);
  coast.dispose();
  vi.restoreAllMocks();
});

it('builds the next stretch of coast over several frames and shows it whole', () => {
  const { scene, setShore, coast, answer } = sail();
  const shown = () => scene.meshes.filter((mesh) => mesh.name === 'Mediterranean coast' && mesh.isEnabled());

  expect(coast.update(start)).toBe(false);
  answer();
  expect(coast.update(start)).toBe(true);
  const [first] = shown();
  expect(setShore).toHaveBeenCalledTimes(1);
  expect(coast.lamps()!.place).toBe(first!.position);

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
