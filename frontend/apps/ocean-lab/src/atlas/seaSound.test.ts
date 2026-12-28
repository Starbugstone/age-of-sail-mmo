import type { SeaAudio } from '@aos/audio';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { createSeaSound } from './seaSound';

it('hears thunder on the side of the head it breaks, whichever way the captain has turned', () => {
  const engine = new NullEngine();
  const camera = new FreeCamera('Helm', Vector3.Zero(), new Scene(engine));
  const thunder = vi.fn();
  const sound = createSeaSound(
    { started: true, thunder } as unknown as SeaAudio,
    {
      boils: [],
      companyGulls: 0,
      breath: { id: 0, kind: 'dolphin', distanceM: Infinity, x: 0, z: 0 },
    } as unknown as Parameters<typeof createSeaSound>[1],
  );
  const heard = (lookRad: number, seed: number) => {
    camera.rotation.y = lookRad;
    camera.getViewMatrix(true);
    // As the game calls them: the flash comes before the rest of the frame's sound.
    sound.lightning({ glow: 1, distanceM: 900, bearing: Math.PI / 2, seed }, camera);
    // The ship lies ahead of the wheel whichever way he looks.
    sound.frame({ camera, focus: new Vector3(0, 0, 9), dtSec: 1 / 60, timeSec: 1 }, { rollRad: 0 });
    return thunder.mock.lastCall![1] as number;
  };
  expect(heard(0, 1)).toBeCloseTo(1);
  expect(heard(Math.PI, 2)).toBeCloseTo(-1);
  expect(heard(Math.PI / 2, 3)).toBeCloseTo(0);
  engine.dispose();
});
