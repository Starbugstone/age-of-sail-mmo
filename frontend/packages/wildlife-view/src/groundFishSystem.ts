/**
 * Standalone resident-fish layer for scenes that draw fishing-ground fish without the full
 * wildlife scheduler/renderer (docs/wildlife.md §9.9).
 */
import type { Scene } from '@babylonjs/core/scene';
import {
  WILDLIFE_BUDGETS,
  type EnvironmentState,
  type FrameContext,
  type QualityPreset,
  type Vec2,
  type WaveSampler,
  type WorldQuery,
} from '@aos/contracts';
import type { FishGround } from './groundFish';
import { GroundFishView, type GroundFishState } from './groundFishView';
import { SampleBudget } from './render/budget';

export { GROUND_FISH, GROUND_FISH_RANGE_M, groundPatches, type FishGround, type GroundFishForm } from './groundFish';
export type { GroundFishState } from './groundFishView';

export interface GroundFishOptions {
  readonly sampler: WaveSampler;
  readonly world: WorldQuery;
  readonly quality: QualityPreset;
  readonly ship: () => { readonly pos: Vec2; readonly headingRad: number };
  readonly environment: () => EnvironmentState;
  readonly grounds?: readonly FishGround[];
}

export interface GroundFishSystem {
  update(ctx: FrameContext, utcSec?: number): void;
  setGrounds(grounds: readonly FishGround[]): void;
  setQuality(quality: QualityPreset): void;
  inspect(): readonly Readonly<GroundFishState>[];
  dispose(): void;
}

export function createGroundFish(scene: Scene, options: GroundFishOptions): GroundFishSystem {
  let quality = options.quality;
  const samples = new SampleBudget(WILDLIFE_BUDGETS[quality].waveSamples);
  let timeSec = 0;
  const { sampler, world } = options;
  const surfaceAt = (x: number, z: number): number =>
    sampler.heightAt?.(x, z, timeSec) ?? sampler.sample(x, z, timeSec).height;
  const groundAt = (x: number, z: number): number => world.elevationAt(x, z);
  let view = options.grounds?.length ? new GroundFishView(scene, options.grounds) : undefined;

  const skyLight = (): number => {
    for (const light of scene.lights)
      if (light.getClassName() === 'HemisphericLight') return Math.min(1, Math.max(0.3, 0.2 + light.intensity));
    return 1;
  };

  return {
    update(ctx, utcSec = ctx.timeSec) {
      timeSec = ctx.timeSec;
      if (!view) return;
      samples.begin(WILDLIFE_BUDGETS[quality].waveSamples);
      view.update(
        ctx,
        {
          quality,
          utcSec,
          environment: options.environment(),
          ship: options.ship(),
          ...GroundFishView.room(quality, 0, 0),
          light: skyLight(),
        },
        samples,
        surfaceAt,
        groundAt,
      );
    },
    setGrounds(grounds) {
      view?.dispose();
      view = grounds.length ? new GroundFishView(scene, grounds) : undefined;
    },
    setQuality(next) {
      quality = next;
    },
    inspect() {
      return (view?.states ?? []).filter((ground) => ground.schools > 0).map((ground) => ({ ...ground }));
    },
    dispose() {
      view?.dispose();
      view = undefined;
    },
  };
}
