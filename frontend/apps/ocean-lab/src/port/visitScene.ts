import type { Engine } from '@babylonjs/core/Engines/engine';
import { GetEnvironmentBRDFTexture } from '@babylonjs/core/Misc/brdfTextureTools';
import { Scene } from '@babylonjs/core/scene';

/**
 * Babylon unpacks a light table for the first model in the background and then draws with it, even
 * when the engine has gone. A captain can board again before that. Asking for the table here gives
 * `closeVisit` one thing to wait for, and a model that arrives late finds it made.
 */
export function openVisit(engine: Engine) {
  const scene = new Scene(engine);
  GetEnvironmentBRDFTexture(scene);
  return scene;
}

/** Disposes of the scene and its engine once the light table is unpacked. */
export function closeVisit(scene: Pick<Scene, 'environmentBRDFTexture' | 'getEngine'>, patienceMs = 5000) {
  if (!scene.environmentBRDFTexture.isReady() && patienceMs > 0)
    setTimeout(() => closeVisit(scene, patienceMs - 50), 50);
  else scene.getEngine().dispose();
}
