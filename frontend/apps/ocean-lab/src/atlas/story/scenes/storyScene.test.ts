import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { FrameContext, WaveSample } from '@aos/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import type { Tale } from '../tale';
import { stagings } from './stagings';
import { createStoryScene } from './storyScene';

// The hulls have their own tests and need their files. Here they never arrive, and the rest must not wait.
vi.mock(import('../../../modelAssets'), async (original) => ({
  ...(await original()),
  loadLabShip: () => new Promise<never>(() => undefined),
}));

const engine = new NullEngine();
let scene: Scene;
afterEach(() => scene.dispose());

function stage() {
  scene = new Scene(engine);
  const camera = new FreeCamera('eye', new Vector3(0, 12, 90), scene);
  const churn = vi.fn();
  const flat = { height: 0, normal: { x: 0, y: 1, z: 0 } } as unknown as WaveSample;
  const show = createStoryScene({
    scene,
    ocean: { addWakeSource: () => () => undefined, setChurn: churn },
    sampler: { sample: () => flat } as never,
    assetBaseUrl: '',
    quality: () => 'low',
  });
  const play = (tale: Tale | undefined, timeSec: number, origin = { x: 1000, z: 1000 }) =>
    show.update(
      { timeSec, dtSec: 0.1, camera, reducedMotion: false, lampLevel: 1 } as unknown as FrameContext,
      tale,
      { x: 1000, z: 1090 },
      origin,
    );
  return { show, play, churn };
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
