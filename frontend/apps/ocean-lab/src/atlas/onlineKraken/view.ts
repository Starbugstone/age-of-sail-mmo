import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { KrakenBattle } from '@aos/net-sync';
import { modelUrl } from '../../modelAssets';
import { createKraken } from '../kraken';
import { createFightView } from '../kraken/fight';
import type { SharedSea } from './scene';
import { SharedStage } from './stage';

/** Prefetch into a detached container. Meshes and smoke wait for engagement. */
export async function prepareSea(h: SharedSea) {
  const preloaded = await LoadAssetContainerAsync(modelUrl(h.assetBaseUrl + 'kraken/kraken.glb'), h.scene);
  return {
    dispose: () => preloaded.dispose(),
    async engage(battle: KrakenBattle, now: number) {
      const stage = new SharedStage(battle, now, h.motion(), () => h.motion());
      const view = createFightView(h.scene, h.ship, h.ocean.sampler, h.audio, h.rig, h.origin, stage, 4);
      const kraken = await createKraken(h.scene, {
        preloaded,
        battle: stage,
        deck: () => view.deck(),
        assetBaseUrl: h.assetBaseUrl,
        sampler: h.ocean.sampler,
        sun: () => h.sun(),
        quality: h.quality(),
        pulses: h.pulses,
        origin: h.origin,
        start: h.motion(),
        onImpact: (kind, pace, strength) => h.audio.impact(kind, pace, strength),
      }).catch((cause: unknown) => {
        // The scene has let go of the download, and the view already holds its shots and warning mark.
        view.dispose();
        preloaded.dispose();
        throw cause;
      });
      return {
        stage,
        kraken,
        view,
        dispose() {
          kraken.dispose();
          view.dispose();
        },
      };
    },
  };
}
