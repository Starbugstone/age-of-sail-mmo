import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { HULLS } from '@aos/sailing-model';
import type { FrameContext, QualityPreset, ShipVisual, WaveSampler } from '@aos/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Tale } from '../tale';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { rescuePaint } from '../../../distressPassengers';
import { crowdMesh } from './props';
import { stagings } from './stagings';
import { createStoryScene } from './storyScene';

// The hulls have their own tests and need their files. Unless a test sends one they never arrive, and the rest must not wait.
const never = () => new Promise<never>(() => undefined);
const load = vi.hoisted(() => vi.fn());
vi.mock(import('../../../modelAssets'), async (original) => ({ ...(await original()), loadLabShip: load }));
beforeEach(() => void load.mockReset().mockImplementation(never));

const engine = new NullEngine();
let scene: Scene;
afterEach(() => scene.dispose());

function stage() {
  scene = new Scene(engine);
  let quality: QualityPreset = 'low';
  const camera = new FreeCamera('eye', new Vector3(0, 12, 90), scene);
  const churn = vi.fn();
  const flat = { height: 0, normal: { x: 0, y: 1, z: 0 } } as unknown as ReturnType<WaveSampler['sample']>;
  const show = createStoryScene({
    scene,
    ocean: { addWakeSource: () => () => undefined, setChurn: churn },
    sampler: { sample: () => flat },
    assetBaseUrl: '',
    quality: () => quality,
  });
  const play = (tale: Tale | undefined, timeSec: number, origin = { x: 1000, z: 1000 }, reducedMotion = false) =>
    show.update(
      { timeSec, dtSec: 0.1, camera, reducedMotion, lampLevel: 1 } as unknown as FrameContext,
      tale,
      { x: 1000, z: 1090 },
      origin,
    );
  return { show, play, churn, prefer: (q: QualityPreset) => (quality = q) };
}
const tale = (id: string, choice?: string): Tale => ({
  id,
  title: id,
  mark: 'offer',
  at: { x: 1000, z: 1000 },
  ...(choice && { choice }),
});
const shown = () => scene.meshes.filter((m) => m.isEnabled() && m.getTotalVertices() > 0).length;

it.each(Object.keys(stagings))('builds %s, plays each of its choices and leaves nothing behind', (id) => {
  const { show, play, churn } = stage();
  const bare = [scene.meshes.length, scene.materials.length, scene.textures.length];
  const choices = new Set(stagings[id]!.parts.flatMap((p) => [...Object.keys(p.after ?? {}), ...(p.since ?? [])]));
  for (const choice of [undefined, ...choices]) {
    play(tale(id), 1);
    play(tale(id), 5);
    if (stagings[id]!.parts.some((p) => p.kind !== 'ship')) expect(shown(), id).toBeGreaterThan(0);
    if (choice) for (const t of [5.1, 9, 60, 600]) play(tale(id, choice), t);
    play(undefined, 700);
    expect([scene.meshes.length, scene.materials.length, scene.textures.length], id + ' ' + choice).toEqual(bare);
  }
  if (stagings[id]!.surf) expect(churn.mock.lastCall).toEqual([4, 0, 0, 0, 0]);
  show.dispose();
});

it('keeps its place in the world when the origin moves', () => {
  const { play } = stage();
  play(tale('dark-light'), 1, { x: 900, z: 900 });
  play(tale('dark-light'), 5, { x: 900, z: 900 });
  const rock = scene.meshes.find((m) => m.isEnabled() && !m.parent)!;
  expect([rock.position.x, rock.position.z]).toEqual([100, 100]);
  play(tale('dark-light'), 6, { x: 1000, z: 1000 });
  expect(rock.isDisposed()).toBe(false);
  expect([rock.position.x, rock.position.z]).toEqual([0, 0]);
});

it('takes the cask off the water once it is aboard, and does not replay it after a return', () => {
  const { play } = stage();
  play(tale('sealed-cask'), 1);
  play(tale('sealed-cask'), 5);
  const before = shown();
  play(tale('sealed-cask', 'open'), 6);
  play(tale('sealed-cask', 'open'), 12);
  expect(shown()).toBeLessThan(before);
  play(undefined, 13);
  play(tale('sealed-cask', 'open'), 14);
  play(tale('sealed-cask', 'open'), 16);
  expect(shown()).toBeLessThan(before);
});

const settle = () => new Promise((resolve) => setTimeout(resolve));
function hull() {
  const root = new TransformNode('hull', scene);
  CreateBox('LOD0_Hull', {}, scene).parent = root;
  const spec = { ...HULLS['lateen-coaster'], buoyancyPoints: [] };
  return {
    root,
    spec,
    pose: undefined,
    setQuality: vi.fn(),
    applyPose: vi.fn(),
    updateRig: vi.fn(),
    dispose: vi.fn(() => root.dispose()),
  } as unknown as ShipVisual;
}

it('draws every passenger on deck, fore and aft', () => {
  stage();
  for (const count of [8, 16]) {
    const mesh = crowdMesh(count, HULLS['lateen-coaster']!, rescuePaint(scene));
    for (const kind of ['position', 'normal'])
      expect(mesh.getVerticesData(kind)!.every(Number.isFinite), kind).toBe(true);
    const box = mesh.getBoundingInfo().boundingBox;
    expect(box.minimum.z).toBeLessThan(-1);
    expect(box.maximum.z).toBeGreaterThan(1);
  }
});

it('puts a painted boat where a hull did not arrive, and asks again', async () => {
  const { show, play } = stage();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  load.mockRejectedValue(Error('offline'));
  play(tale('pilgrims'), 1);
  await settle();
  play(tale('pilgrims'), 4);
  expect(shown()).toBe(1);
  expect(show.inspect()!.hulls).toEqual(['stand-in']);
  const calls = load.mock.calls.length;
  load.mockImplementation(async () => hull());
  play(tale('pilgrims'), 9);
  await settle();
  expect(load).toHaveBeenCalledTimes(calls + 1);
  play(tale('pilgrims'), 10);
  play(tale('pilgrims'), 14);
  expect(show.inspect()!.hulls).toEqual(['drawn']);
  expect(scene.getMeshByName('story boat')).toBeNull();
});

it('never leaves the water empty while a hull is slow to come', async () => {
  const { show, play } = stage();
  let send = () => undefined as void;
  load.mockImplementation(() => new Promise((resolve) => (send = () => resolve(hull()))));
  play(tale('pilgrims'), 1);
  play(tale('pilgrims'), 3);
  expect(show.inspect()!.hulls).toEqual(['coming']);
  play(tale('pilgrims'), 4.5);
  expect(show.inspect()!.hulls).toEqual(['stand-in']);
  send();
  await settle();
  // She fades in behind the painted boat, which goes once she can be seen.
  play(tale('pilgrims'), 5);
  expect(show.inspect()!.hulls).toEqual(['stand-in']);
  play(tale('pilgrims'), 8);
  expect(show.inspect()!.hulls).toEqual(['drawn']);
  expect(scene.getMeshByName('story boat')).toBeNull();
  // Her passengers alone are no ship.
  scene.getMeshByName('LOD0_Hull')!.isVisible = false;
  expect(show.inspect()!.hulls).toEqual(['coming']);
});

it('gives a hull that arrives late to nobody, and a new preset to one that is there', async () => {
  const { play, prefer } = stage();
  const ships: ShipVisual[] = [];
  let send = () => undefined as void;
  load.mockImplementation(() => new Promise((resolve) => (send = () => resolve(ships[ships.push(hull()) - 1]))));
  play(tale('pilgrims'), 1);
  play(undefined, 2);
  send();
  await settle();
  expect(ships[0]!.dispose).toHaveBeenCalledOnce();

  play(tale('pilgrims'), 3);
  send();
  await settle();
  play(tale('pilgrims'), 4);
  const few = scene.getMeshByName('story passengers')!.getTotalVertices();
  prefer('high');
  play(tale('pilgrims'), 5);
  expect(ships[1]!.setQuality).toHaveBeenLastCalledWith('high');
  expect(scene.getMeshByName('story passengers')!.getTotalVertices()).toBeGreaterThan(few * 1.5);
});

it('shows only the result to a captain who wants less motion', () => {
  const { play } = stage();
  const calm = (t: number, choice?: string) => play(tale('drifting-boat', choice), t, undefined, true);
  calm(1);
  calm(5);
  const before = shown();
  calm(6, 'supply');
  expect(shown()).toBeLessThan(before);
});
