/**
 * Wildlife rendering (docs/wildlife.md §9, slices W4–W7). `motion/` turns scheduled events into
 * poses on the shared wave sampler; `render/` draws them. The app composes this package with
 * `@aos/wildlife` through `@aos/contracts`.
 */
import type { Scene } from '@babylonjs/core/scene';
import { WILDLIFE_BUDGETS, type EnvironmentState, type WildlifeSystem } from '@aos/contracts';
import { BOIL_SLOTS } from './boil';
import type { FishGround } from './groundFish';
import { GroundFishView, type GroundFishState } from './groundFishView';
import { createWildlifeMotion } from './motion';
import type { BoilState, BreathState, CompanyGulls, WildlifeMotion, WildlifeMotionOptions } from './pose';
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
  type BoilState,
  type BreathState,
  COMPANY_GULLS_HEARD_M,
  type CompanyGulls,
} from './pose';
export { BOIL_SLOTS } from './boil';
export { GROUND_FISH, GROUND_FISH_RANGE_M, groundPatches, type FishGround, type GroundFishForm } from './groundFish';
export type { GroundFishState } from './groundFishView';
export { createGroundFish, type GroundFishOptions, type GroundFishSystem } from './groundFishSystem';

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
  /**
   * Where a feeding shoal's churned water goes: the ocean's foam (`OceanSystem.setChurn`). Called
   * for every slot each frame a boil is in sight and once more to clear it; a strength of 0 clears.
   */
  readonly churn?: (slot: number, x: number, z: number, radiusM: number, strength: number) => void;
  /**
   * Fishing grounds whose fish show in the water at all times (docs/wildlife.md §9.9): inside each
   * ground's circle and nowhere else, whatever the schedule or anyone's nets are doing.
   */
  readonly grounds?: readonly FishGround[];
}

export interface WildlifeInspection {
  /** Animals drawn in the last frame, after the preset's cap. */
  readonly animals: number;
  /** Mesh instances by species, without the shared distant silhouettes or fishing grounds. */
  readonly activeMeshes: Readonly<Record<string, { close: number; total: number }>>;
  /** Wave samples motion and rendering took in the last frame, and the preset's allowance for both. */
  readonly samplesUsed: number;
  readonly sampleBudget: number;
  /** Wildlife draw calls in the last frame. */
  readonly drawCalls: number;
  /**
   * Tuna boils in sight now: the centre and radius of the churned water, its strength (0–1), the
   * fish breaking the surface, the birds over it and those of them in or on the water.
   */
  readonly boils: readonly Readonly<BoilState>[];
  /**
   * Fishing grounds whose fish are drawn now: pods or schools, single fish, glints and ripples in
   * the last frame, and how well they show for the light and sea state (0–1). Empty away from every
   * ground. Their fish and their one draw are counted in `animals` and `drawCalls`.
   */
  readonly groundFish: readonly Readonly<GroundFishState>[];
  /** Animals posed by motion before the renderer's cap. */
  readonly posed: number;
  readonly impostors: number;
  readonly bursts: number;
  readonly spouts: number;
  readonly finClearanceM: number;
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

export type WildlifeView = WildlifeSystem & {
  inspect(): WildlifeInspection;
  setGrounds(grounds: readonly FishGround[]): void;
  /**
   * The boil slots as motion posed them in the last frame, unused ones at strength 0: the same
   * objects every frame, for a per-frame reader (the boil's sound) that must not allocate.
   */
  readonly boils: readonly Readonly<BoilState>[];
  /**
   * The ship's own gulls drawn in the last frame within hearing of the camera, and the nearest of
   * them: the same object every frame, for their calls. A count of 0 when none is drawn.
   */
  readonly companyGulls: Readonly<CompanyGulls>;
  /** The nearest whale or dolphin drawing breath in the last frame: the same object every frame. */
  readonly breath: Readonly<BreathState>;
};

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
  let groundFish = options.grounds?.length ? new GroundFishView(scene, options.grounds) : undefined;
  // The schedule's clock, as motion keeps it: UTC is the frame time plus the offset of the last sync.
  let syncUtc: number | undefined,
    utcOffset = 0;
  /** Sky light for the fish, like the spray's day and dark levels. */
  const skyLight = (): number => {
    for (const light of scene.lights)
      if (light.getClassName() === 'HemisphericLight') return Math.min(1, Math.max(0.3, 0.2 + light.intensity));
    return 1;
  };
  let churned = false;
  /** Hands the boils' churned water to the ocean, and clears it once when the last boil has gone. */
  const churn = (): void => {
    const { boils } = motion;
    if (!options.churn || !boils) return;
    let any = false;
    for (let i = 0; i < BOIL_SLOTS; i++) if ((boils[i]?.strength ?? 0) > 0) any = true;
    if (!any && !churned) return;
    for (let i = 0; i < BOIL_SLOTS; i++) {
      const boil = boils[i];
      options.churn(i, boil?.x ?? 0, boil?.z ?? 0, boil?.radiusM ?? 0, boil?.strength ?? 0);
    }
    churned = any;
  };
  const noBoils: readonly Readonly<BoilState>[] = [];
  const noGulls: Readonly<CompanyGulls> = { count: 0, nearestM: Infinity, x: 0, y: 0, z: 0 };
  return {
    get companyGulls() {
      return motion.companyGulls ?? noGulls;
    },
    get boils() {
      return motion.boils ?? noBoils;
    },
    breath: renderer.breath,
    update(ctx) {
      timeSec = ctx.timeSec;
      motion.update(ctx);
      churn();
      // One allowance for the frame: the renderer spends only what motion left.
      samples.begin(WILDLIFE_BUDGETS[quality].waveSamples, motion.samplesUsed);
      renderer.draw(ctx, motion.batches, samples, surfaceAt, groundAt, motion.boils);
      if (syncUtc !== undefined) {
        utcOffset = syncUtc - ctx.timeSec;
        syncUtc = undefined;
      }
      // The fish of the grounds take what the scheduled wildlife left of the caps.
      groundFish?.update(
        ctx,
        {
          quality,
          utcSec: ctx.timeSec + utcOffset,
          environment: options.environment(),
          ship: options.ship(),
          ...GroundFishView.room(quality, renderer.stats.animals, renderer.stats.drawCalls),
          light: skyLight(),
          boils: motion.boils,
        },
        samples,
        surfaceAt,
        groundAt,
      );
    },
    setGrounds(grounds) {
      groundFish?.dispose();
      groundFish = grounds.length ? new GroundFishView(scene, grounds) : undefined;
    },
    setEvents(events, conditions, utcSec) {
      motion.setEvents(events, conditions, utcSec);
      syncUtc = utcSec;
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
        animals: stats.animals + (groundFish?.animals ?? 0),
        activeMeshes: renderer.activeMeshes(),
        samplesUsed: samples.used,
        sampleBudget: WILDLIFE_BUDGETS[quality].waveSamples,
        drawCalls: stats.drawCalls + (groundFish?.drew ? 1 : 0),
        groundFish: (groundFish?.states ?? []).filter((ground) => ground.schools > 0).map((ground) => ({ ...ground })),
        boils: (motion.boils ?? []).filter((boil) => boil.strength > 0).map((boil) => ({ ...boil })),
        posed: motion.animals,
        impostors: stats.impostors,
        bursts: stats.bursts,
        spouts: stats.spouts,
        finClearanceM: stats.finClearanceM,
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
      if (churned && options.churn) for (let i = 0; i < BOIL_SLOTS; i++) options.churn(i, 0, 0, 0, 0);
      groundFish?.dispose();
      loading?.cancel();
      renderer.dispose();
    },
  };
}

/** The name the design uses for the factory. */
export const createWildlifeSystem = createWildlife;
