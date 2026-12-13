import type { WildlifeWeather } from '@aos/wildlife';
import weatherDefaults from '@shared/data/ocean/weather.json';
import type { Scene } from '@babylonjs/core/scene';
import type { CompanyGulls, FishGround, WildlifeView } from '@aos/wildlife-view';
import type {
  EnvironmentState,
  FishingGroundKind,
  FrameContext,
  QualityPreset,
  Vec2,
  WaveSampler,
  WildlifeEvent,
  WorldQuery,
} from '@aos/contracts';
import { createBoilHeard, hearBoils, type BoilHeard } from '@aos/audio';
import { cueGroundAt, honestCues, type CueGround } from './fishingCues';
import type { LabInspection } from './inspect';
import type { LabStartParams } from './testParams';

interface Options {
  sampler: WaveSampler;
  world: WorldQuery;
  quality: QualityPreset;
  ship: () => { pos: Vec2; headingRad: number; speedMs: number };
  environment: () => EnvironmentState;
  /** Where a boil's churned water goes: the ocean's foam. */
  churn?: (slot: number, x: number, z: number, radiusM: number, strength: number) => void;
  /** The current chart is also the authority for displaying feeding bouts. */
  grounds: readonly LabGround[];
}

/** A fishing ground as the wildlife needs it: the cue's circle, and the kind that says which fish live there. */
export type LabGround = CueGround & { readonly kind: FishingGroundKind };

/**
 * The fish seen in the water on a ground at all times (docs/wildlife.md §9.9): tuna on a shoal
 * ground, the catalogue's reef fish on a reef. Independent of the catch and of anyone's nets. The
 * other kinds of ground (lamp, trolling lane) have no standing fish to show.
 */
export function groundFishFor(grounds: readonly LabGround[]): FishGround[] {
  const fish: FishGround[] = [];
  for (const { id, centre, radiusM, kind, cueSpeciesIds } of grounds) {
    if (kind === 'shoal')
      fish.push({ id, centre, radiusM, form: 'pelagic', speciesId: cueSpeciesIds[0] ?? 'bluefin-tuna' });
    else if (kind === 'reef') fish.push({ id, centre, radiusM, form: 'school', speciesId: 'reef-fish' });
  }
  return fish;
}

export async function createLabWildlife(scene: Scene, params: LabStartParams, options: Options) {
  // On by default (maintainer, 2026-12-09): the sea is never empty. `?wildlife=off` compares without it.
  const mode = params.wildlife ?? 'on';
  let grounds = options.grounds;
  let events: readonly WildlifeEvent[] = [];
  let system: WildlifeView | undefined;
  if (mode !== 'off') {
    // Loaded on demand: the lab's first paint does not wait for it.
    const { createWildlife } = await import('@aos/wildlife-view');
    // `?wildlifeModels=off` keeps the procedural meshes, to compare them with the Blender models.
    const query = typeof window === 'undefined' ? '' : window.location.search;
    const models = new URLSearchParams(query).get('wildlifeModels') !== 'off';
    system = createWildlife(scene, {
      ...options,
      grounds: groundFishFor(grounds),
      fixture: mode === 'fixture',
      ...(models ? { assets: { baseUrl: `${import.meta.env.BASE_URL}assets/wildlife/` } } : {}),
    });
  }
  // The schedule module also supplies the calendar, which lab fishing reads in every mode.
  const scheduleModule = await import('@aos/wildlife');
  const schedule = mode === 'on' ? scheduleModule : undefined;
  const data = schedule?.loadLabWildlife();
  const weatherRecord = (env: EnvironmentState, effectiveUtcSec: number): WildlifeWeather => ({
    seaState: env.seaState,
    effectiveUtcSec,
    visibilityM: weatherDefaults.presets[env.seaState].visibilityM,
  });
  let history = [weatherRecord(options.environment(), Number.MIN_SAFE_INTEGER)];

  let lastTick = -Infinity,
    lastX = Infinity,
    lastZ = Infinity;
  const heard = createBoilHeard();
  const noBoils: never[] = [];
  const noGulls: Readonly<CompanyGulls> = { count: 0, nearestM: Infinity, x: 0, y: 0, z: 0 };
  const calendar = () => ({
    season: params.season ?? ('summer' as const),
    dayPhase: scheduleModule.dayPhaseAt(options.environment().timeOfDayHours),
  });
  const feedingBout = (centre: Vec2, radiusM: number, speciesIds: readonly string[], utc: number): boolean => {
    if (!schedule || !data || speciesIds.length === 0) return false;
    const found = schedule.wildlifeEvents(data, history, calendar, Math.floor(utc), centre, Math.min(radiusM, 3000));
    return found.some((e) => speciesIds.includes(e.speciesId));
  };
  return {
    /** Season and day phase now (the lab calendar), in every wildlife mode. */
    calendar,
    /**
     * Whether the shared schedule has one of `speciesIds` inside the circle at `utc`: a fishing
     * ground's feeding bout. Always false with wildlife off or in fixture mode, which bypass the schedule.
     */
    feedingBout,
    setGrounds(next: readonly LabGround[]) {
      grounds = next;
      lastTick = -Infinity;
      system?.setGrounds(groundFishFor(next));
    },
    environmentChanged(env: EnvironmentState, utc: number) {
      if (!schedule) return;
      if (env.seaState !== history.at(-1)!.seaState)
        history = schedule.appendWeather(history, weatherRecord(env, Math.floor(utc)));
      lastTick = -Infinity;
    },
    update(ctx: FrameContext) {
      if (schedule && data) {
        const tick = Math.floor(ctx.timeSec * 2);
        const pos = options.ship().pos;
        if (tick !== lastTick || Math.hypot(pos.x - lastX, pos.z - lastZ) > 25) {
          // A tuna boil is a fishing cue: it is shown only on a ground, while the catch's own question says yes.
          events = honestCues(
            schedule.wildlifeEvents(data, history, calendar, ctx.timeSec, pos),
            grounds,
            ctx.timeSec,
            (ground, speciesId) => feedingBout(ground.centre, ground.radiusM, [speciesId], ctx.timeSec),
          );
          system?.setEvents(events, schedule.conditionsAt(history, calendar, ctx.timeSec), ctx.timeSec);
          lastTick = tick;
          lastX = pos.x;
          lastZ = pos.z;
        }
      }
      system?.update(ctx);
    },
    /**
     * The boil a listener at `pos` hears: the nearest one drawn in the last frame, and nothing when
     * none is drawn (outside a bout, off the grounds, wildlife off). The same object every call.
     */
    hearBoil(pos: Vec2): Readonly<BoilHeard> {
      return hearBoils(system?.boils ?? noBoils, pos.x, pos.z, heard);
    },
    /**
     * The ship's own gulls drawn in the last frame within hearing of the camera, and the nearest of
     * them; a count of 0 when none is drawn (wildlife off, night, a storm, beyond their waters).
     * The same object every call.
     */
    hearGulls(): Readonly<CompanyGulls> {
      return system?.companyGulls ?? noGulls;
    },
    setQuality(q: QualityPreset) {
      system?.setQuality(q);
    },
    inspect(): LabInspection['wildlife'] {
      const drawn = system?.inspect();
      // Each boil with the ground it is the cue of.
      const boils = (drawn?.boils ?? []).map((boil) => ({
        ...boil,
        groundId: cueGroundAt(grounds, 'bluefin-tuna', boil)?.id ?? null,
      }));
      return {
        mode,
        events,
        animals: 0,
        samplesUsed: 0,
        sampleBudget: 0,
        drawCalls: 0,
        groundFish: [],
        ...drawn,
        boils,
      };
    },
    dispose() {
      system?.dispose();
    },
  };
}
