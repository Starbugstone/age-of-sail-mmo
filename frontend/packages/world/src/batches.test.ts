import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { InstanceBatch } from './batches';

it('sends its instances again to a restored graphics context, until it is disposed', () => {
  const engine = new NullEngine();
  const mesh = CreateBox('rock', {}, new Scene(engine));
  const batch = new InstanceBatch(mesh, 4);
  batch.add(1, 2, 3, 0);
  batch.apply();
  const sent = vi.spyOn(mesh, 'thinInstanceBufferUpdated');
  engine.onContextRestoredObservable.notifyObservers(engine);
  expect(sent.mock.calls).toEqual([['matrix'], ['sceneryRange']]);
  mesh.dispose();
  engine.onContextRestoredObservable.notifyObservers(engine);
  expect(sent).toHaveBeenCalledTimes(2);
  engine.dispose();
});
