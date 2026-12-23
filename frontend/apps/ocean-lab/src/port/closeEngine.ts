import type { Scene } from '@babylonjs/core/scene';

/**
 * Babylon unpacks the light table of the first model in the background and then draws with it, even
 * when the engine has gone. A captain who boards at once would hit that, so let it finish first.
 */
export function closeEngine(scene: Pick<Scene, 'environmentBRDFTexture' | 'getEngine'>, patienceMs = 5000) {
  const table = scene.environmentBRDFTexture as Scene['environmentBRDFTexture'] | undefined;
  if (table && !table.isReady() && patienceMs > 0) setTimeout(() => closeEngine(scene, patienceMs - 50), 50);
  else scene.getEngine().dispose();
}
