import './assetLoading';
import type { Scene } from '@babylonjs/core/scene';
import { loadShip, type LoadShipOptions } from '@aos/ships';

declare const __AOS_MODEL_HASHES__: Readonly<Record<string, string>>;

export function modelUrl(url: string): string {
  if (typeof __AOS_MODEL_HASHES__ === 'undefined') return url;
  const digest = __AOS_MODEL_HASHES__[url.slice(url.lastIndexOf('/') + 1)];
  return digest ? `${url}?v=${digest}` : url;
}

export function loadLabShip(scene: Scene, options: LoadShipOptions) {
  return loadShip(scene, { ...options, resolveAssetUrl: modelUrl });
}
