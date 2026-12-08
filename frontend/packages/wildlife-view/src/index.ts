/**
 * Wildlife rendering (docs/wildlife.md §9, slices W4–W7). `motion/` turns scheduled events into
 * poses on the shared wave sampler; `render/` draws them. The app composes this package with
 * `@aos/wildlife` through `@aos/contracts`.
 */
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentState, QualityPreset, Vec2, WaveSampler, WildlifeSystem, WorldQuery } from '@aos/contracts';
import { SampleBudget, WILDLIFE_BUDGETS } from './render/budget';
import { createFixtureMotion } from './render/fixtures';
import { WildlifeRenderer } from './render/renderer';
import type { WildlifeMotion } from './render/source';

export { POSE_STATES, POSE_STRIDE, createPoseBatch, type PoseBatch, type PoseState } from './pose';
export { WILDLIFE_BUDGETS, type WildlifeBudget } from './render/budget';
export type { WildlifeMotion } from './render/source';

export interface WildlifeMotionOptions {
  readonly world: WorldQuery;
  readonly sampler: WaveSampler;
  readonly quality: QualityPreset;
  readonly ship: () => { pos: Vec2; headingRad: number; speedMs: number };
}

export type WildlifeMotionFactory = (options: WildlifeMotionOptions) => WildlifeMotion;

/**
 * Schedule-driven motion (`./motion`). Set this to `createWildlifeMotion` when it lands; until then
 * `?wildlife=on` draws nothing and the lab runs as before.
 */
const scheduledMotion: WildlifeMotionFactory | undefined = undefined;

export interface WildlifeOptions extends WildlifeMotionOptions {
  readonly environment: () => EnvironmentState;
  /** Bypass the schedule and draw the hand-placed fixtures (`?wildlife=fixture`). */
  readonly fixture: boolean;
  /** Replaces the default motion: tests drive the renderer with their own poses. */
  readonly motion?: WildlifeMotionFactory;
}

export interface WildlifeInspection {
  /** Animals drawn in the last frame, after the preset's cap. */
  readonly animals: number;
  readonly samplesUsed: number;
  readonly sampleBudget: number;
  /** Wildlife draw calls in the last frame. */
  readonly drawCalls: number;
  /** Animals posed by motion before any cap. */
  readonly posed: number;
  readonly impostors: number;
  readonly bursts: number;
  /** Animals in range that the animal cap left out. */
  readonly culled: number;
  /** Animals posed for a species with no model yet. */
  readonly unknown: number;
}

export type WildlifeView = WildlifeSystem & { inspect(): WildlifeInspection };

export function createWildlife(scene: Scene, options: WildlifeOptions): WildlifeView {
  let quality = options.quality;
  const factory = options.motion ?? (options.fixture ? createFixtureMotion : scheduledMotion);
  const motion = factory?.(options);
  const renderer = new WildlifeRenderer(scene, quality);
  const samples = new SampleBudget(WILDLIFE_BUDGETS[quality].waveSamples);
  let timeSec = 0;
  const { sampler } = options;
  const surfaceAt = (x: number, z: number): number =>
    sampler.heightAt?.(x, z, timeSec) ?? sampler.sample(x, z, timeSec).height;
  const none: WildlifeMotion['batches'] = [];
  return {
    update(ctx) {
      timeSec = ctx.timeSec;
      motion?.update(ctx);
      // One allowance for the frame: the renderer spends only what motion left.
      samples.begin(WILDLIFE_BUDGETS[quality].waveSamples, motion?.samplesUsed ?? 0);
      renderer.draw(ctx, motion?.batches ?? none, samples, surfaceAt);
    },
    setEvents(events, conditions, utcSec) {
      motion?.setEvents(events, conditions, utcSec);
    },
    setQuality(next) {
      quality = next;
      motion?.setQuality(next);
      renderer.setQuality(next);
    },
    inspect() {
      const { stats } = renderer;
      return {
        animals: stats.animals,
        samplesUsed: samples.used,
        sampleBudget: WILDLIFE_BUDGETS[quality].waveSamples,
        drawCalls: stats.drawCalls,
        posed: motion?.animals ?? 0,
        impostors: stats.impostors,
        bursts: stats.bursts,
        culled: stats.culled,
        unknown: stats.unknown,
      };
    },
    dispose() {
      motion?.dispose?.();
      renderer.dispose();
    },
  };
}

/** The name the design uses for the factory. */
export const createWildlifeSystem = createWildlife;
