/**
 * Wildlife rendering (docs/wildlife.md §9, slices W4–W7). `motion/` turns scheduled events into
 * poses on the shared wave sampler; `render/` draws them. The app composes this package with
 * `@aos/wildlife` through `@aos/contracts`.
 */
import type { Scene } from '@babylonjs/core/scene';
import { WILDLIFE_BUDGETS, type EnvironmentState, type WildlifeSystem } from '@aos/contracts';
import { createWildlifeMotion } from './motion';
import type { WildlifeMotion, WildlifeMotionOptions } from './pose';
import { loadWildlifeAssets, type AssetLoading, type AssetSource } from './render/assetLoader';
import { SampleBudget, hasNearBand } from './render/budget';
import { createFixtureMotion } from './render/fixtures';
import { WildlifeRenderer } from './render/renderer';

export {
  POSE_STATES,
  POSE_STRIDE,
  REST_SURFACE,
  type RestSurface,
  createPoseBatch,
  type PoseBatch,
  type PoseState,
} from './pose';

export { createWildlifeMotion } from './motion';
export type { WildlifeMotion, WildlifeMotionOptions } from './pose';
export { WILDLIFE_BUDGETS, type WildlifeBudget } from '@aos/contracts';

export type { AssetSource } from './render/assetLoader';
export type WildlifeMotionFactory = (options: WildlifeMotionOptions) => WildlifeMotion;

export interface WildlifeOptions extends WildlifeMotionOptions {
  readonly environment: () => EnvironmentState;
  /** Bypass the schedule and draw the hand-placed fixtures (`?wildlife=fixture`). */
  readonly fixture: boolean;
  /** Replaces the default motion: tests drive the renderer with their own poses. */
  readonly motion?: WildlifeMotionFactory;
  /**
   * Where the Blender-built models are (docs/wildlife.md §9.7). They load in the background and
   * replace the procedural meshes as they arrive. Without it nothing is fetched, and nothing is
   * fetched for a preset that draws no close models until the preset changes to one that does.
   */
  readonly assets?: AssetSource;
}

export interface WildlifeInspection {
  /** Animals drawn in the last frame, after the preset's cap. */
  readonly animals: number;
  /** Wave samples motion and rendering took in the last frame, and the preset's allowance for both. */
  readonly samplesUsed: number;
  readonly sampleBudget: number;
  /** Wildlife draw calls in the last frame. */
  readonly drawCalls: number;
  /** Animals posed by motion before the renderer's cap. */
  readonly posed: number;
  readonly impostors: number;
  readonly bursts: number;
  /** Animals in range that the animal cap left out. */
  readonly culled: number;
  /** Animals posed for a species with no model yet. */
  readonly unknown: number;
  /** Animals drawn with a close, Blender-built model in the last frame. */
  readonly close: number;
  /** Species whose files have loaded, and the reason for each file that was refused. */
  readonly assets: readonly string[];
  readonly assetErrors: readonly string[];
  /**
   * `none`: no files were asked for (no source, or a preset with no near band). `loading`: some are
   * still on their way or waiting for their frame. `ready`: every file is in use or was refused.
   */
  readonly assetState: 'none' | 'loading' | 'ready';
  /**
   * Loading steps taken so far, one a frame, with the longest (and which it was: `atlas`, a species
   * id or `cards`) and the sum in milliseconds; and the longest and the sum of reading the files as
   * they arrived, between frames.
   */
  readonly adoption: {
    readonly steps: number;
    readonly worstMs: number;
    readonly totalMs: number;
    readonly worstStep: string;
    readonly readWorstMs: number;
    readonly readTotalMs: number;
  };
}

export type WildlifeView = WildlifeSystem & { inspect(): WildlifeInspection };

export function createWildlife(scene: Scene, options: WildlifeOptions): WildlifeView {
  let quality = options.quality;
  const motion = (options.motion ?? (options.fixture ? createFixtureMotion : createWildlifeMotion))(options);
  const renderer = new WildlifeRenderer(scene, quality);
  let loading: AssetLoading | undefined;
  let arrived = false;
  /** Asks for the models once, the first time the preset has a use for them. */
  const load = (): void => {
    if (loading || !options.assets || !hasNearBand(quality)) return;
    loading = loadWildlifeAssets(renderer, options.assets);
    void loading.done.then(() => {
      arrived = true;
    });
  };
  load();
  const samples = new SampleBudget(WILDLIFE_BUDGETS[quality].waveSamples);
  let timeSec = 0;
  const { sampler } = options;
  const surfaceAt = (x: number, z: number): number =>
    sampler.heightAt?.(x, z, timeSec) ?? sampler.sample(x, z, timeSec).height;
  const { world } = options;
  const groundAt = (x: number, z: number): number => world.elevationAt(x, z);
  return {
    update(ctx) {
      timeSec = ctx.timeSec;
      motion.update(ctx);
      // One allowance for the frame: the renderer spends only what motion left.
      samples.begin(WILDLIFE_BUDGETS[quality].waveSamples, motion.samplesUsed);
      renderer.draw(ctx, motion.batches, samples, surfaceAt, groundAt);
    },
    setEvents(events, conditions, utcSec) {
      motion.setEvents(events, conditions, utcSec);
    },
    setQuality(next) {
      quality = next;
      motion.setQuality(next);
      renderer.setQuality(next);
      load();
    },
    inspect() {
      const { stats } = renderer;
      return {
        animals: stats.animals,
        samplesUsed: samples.used,
        sampleBudget: WILDLIFE_BUDGETS[quality].waveSamples,
        drawCalls: stats.drawCalls,
        posed: motion.animals,
        impostors: stats.impostors,
        bursts: stats.bursts,
        culled: stats.culled,
        unknown: stats.unknown,
        close: stats.close,
        assets: renderer.assets.loaded,
        assetErrors: renderer.assets.failed,
        assetState: !loading ? 'none' : arrived && renderer.settled ? 'ready' : 'loading',
        adoption: renderer.adoption,
      };
    },
    dispose() {
      loading?.cancel();
      renderer.dispose();
    },
  };
}

/** The name the design uses for the factory. */
export const createWildlifeSystem = createWildlife;
