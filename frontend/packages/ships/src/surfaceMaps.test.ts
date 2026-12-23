import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import { surfaceMaps } from './surfaceMaps';

it('paints one set of maps for all ships in a scene, with plain cloth until it is dry', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  new FreeCamera('eye', Vector3.Zero(), scene);
  const maps = surfaceMaps(scene);
  const plain = [maps.wear, maps.relief, maps.weather];
  expect(plain.map((map) => map.getSize().width)).toEqual([1, 1, 1]);
  for (let i = 0; i < 3; i++) scene.render();
  const painted = [maps.wear, maps.relief, maps.weather];
  expect(painted.map((map) => map.getSize().width)).toEqual([1024, 1024, 1024]);
  expect(scene.meshes).toHaveLength(0);

  scene.render();
  expect([maps.wear, maps.relief, maps.weather]).toEqual(painted);
  expect(surfaceMaps(scene)).toBe(maps);
  expect(surfaceMaps(new Scene(engine))).not.toBe(maps);
  engine.dispose();
});
