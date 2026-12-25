import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { FrameContext, ShipVisual } from '@aos/contracts';
import brig from '@shared/data/ships/hero-merchant.json';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadLabShip } from '../modelAssets';
import { RemoteFleet, type RemoteFleetOptions, type RemoteSample } from './remoteFleet';

vi.mock('../modelAssets', () => ({ loadLabShip: vi.fn() }));
vi.mock('@aos/ocean', () => ({ createBuoyancy: () => ({ step: () => ({ heaveM: 0 }) }) }));
const load = vi.mocked(loadLabShip);

let scene: Scene;
let fleet: RemoteFleet;
const wakes = vi.fn(() => () => {});
const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
const element = () => ({
  dataset: {},
  style: {},
  append: () => {},
  setAttribute: () => {},
  toggleAttribute: () => {},
  remove: () => {},
  getBoundingClientRect: () => ({ width: 80, height: 20 }),
});
/** The parts of a loaded ship that the fleet uses. */
function visual() {
  const root = new TransformNode('ship', scene);
  const parts = {
    root,
    spec: { lengthM: 30, beamM: 8, anchors: {} },
    setGunPairs: () => false,
    setDress: () => {},
    applyPose: () => {},
    updateRig: () => {},
    dispose: vi.fn(() => root.dispose()),
  };
  return parts as unknown as ShipVisual;
}
const ship = (actorId: number) => ({ actorId, hullId: brig.id });
const sample = (actorId: number): RemoteSample => ({
  actorId,
  kind: 'captain',
  away: false,
  name: 'Ada',
  hullId: brig.id,
  x: 0,
  z: 50,
  h: 0,
  v: 2,
  moving: true,
  opacity: 1,
});
const drawn = (actorId: number) => {
  const ctx = { dtSec: 0.016, timeSec: 1, focus: { x: 0, z: 0 }, camera: { fov: 0.8 } } as unknown as FrameContext;
  fleet.update(ctx, [sample(actorId)], { fromRad: 0, speedMs: 5 }, false, 'off');
  return fleet.inspect().find((s) => s.actorId === actorId)!.visible;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: element });
  scene = new Scene(new NullEngine());
  scene.activeCamera = new FreeCamera('camera', Vector3.Zero(), scene);
  const canvas = { clientWidth: 800, clientHeight: 600, after: () => {} };
  fleet = new RemoteFleet({
    scene,
    canvas,
    ocean: { addWakeSource: wakes },
    quality: 'low',
    assetBaseUrl: '',
  } as unknown as RemoteFleetOptions);
});
afterEach(() => {
  fleet.dispose();
  vi.unstubAllGlobals();
  scene.getEngine().dispose();
  load.mockReset();
  wakes.mockClear();
  reported.mockClear();
  vi.useRealTimers();
});

it('draws a ship whose model failed to load once, as soon as the next try works', async () => {
  load.mockRejectedValueOnce(new Error('status: 0')).mockImplementation(async () => visual());
  fleet.reconcile([ship(7)]);
  await vi.advanceTimersByTimeAsync(0);
  expect(drawn(7)).toBe(false);
  expect(load).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000);
  expect(load).toHaveBeenCalledTimes(2);
  expect(drawn(7)).toBe(true);
  expect(wakes).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(load, 'she is loaded once').toHaveBeenCalledTimes(2);
});

it('waits longer after each failure, reports the first, and holds nobody up', async () => {
  load.mockImplementation(async (_scene, { instanceId }) => {
    if (instanceId === 'captain-7') throw new Error('status: 0');
    return visual();
  });
  fleet.reconcile([ship(7), ship(8), ship(9), ship(10)]);
  await vi.advanceTimersByTimeAsync(0);
  expect([8, 9, 10].map(drawn)).toEqual([true, true, true]);
  const tries = () => load.mock.calls.filter(([, { instanceId }]) => instanceId === 'captain-7').length;
  const after: number[] = [];
  for (const ms of [2000, 4000, 8000, 16_000, 30_000, 30_000]) {
    await vi.advanceTimersByTimeAsync(ms);
    after.push(tries());
  }
  expect(after).toEqual([2, 3, 4, 5, 6, 7]);
  expect(reported).toHaveBeenCalledOnce();
});

it('does not load a ship that left before the next try', async () => {
  load.mockRejectedValue(new Error('status: 0'));
  fleet.reconcile([ship(7)]);
  await vi.advanceTimersByTimeAsync(0);
  fleet.reconcile([]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(load).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
