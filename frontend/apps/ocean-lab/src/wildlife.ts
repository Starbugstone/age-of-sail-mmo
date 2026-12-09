import type { WildlifeWeather } from '@aos/wildlife';
import weatherDefaults from '@shared/data/ocean/weather.json';
import type { Scene } from '@babylonjs/core/scene';
import type { WildlifeView } from '@aos/wildlife-view';
import type {
  EnvironmentState,
  FrameContext,
  QualityPreset,
  Vec2,
  WaveSampler,
  WildlifeEvent,
  WorldQuery,
} from '@aos/contracts';
import type { LabInspection } from './inspect';
import type { LabStartParams } from './testParams';

interface Options {
  sampler: WaveSampler;
  world: WorldQuery;
  quality: QualityPreset;
  ship: () => { pos: Vec2; headingRad: number; speedMs: number };
  environment: () => EnvironmentState;
}

export async function createLabWildlife(scene: Scene, params: LabStartParams, options: Options) {
  // On by default (maintainer, 2026-12-09): the sea is never empty. `?wildlife=off` compares without it.
  const mode = params.wildlife ?? 'on';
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
  let hour = options.environment().timeOfDayHours;
  let lastTick = -Infinity,
    lastX = Infinity,
    lastZ = Infinity;
  const calendar = () => ({ season: params.season ?? ('summer' as const), dayPhase: scheduleModule.dayPhaseAt(hour) });
  return {
    /** Season and day phase now (the lab calendar), in every wildlife mode. */
    calendar,
    /**
     * Whether the shared schedule has one of `speciesIds` inside the circle at `utc`: a fishing
     * ground's feeding bout. Always false with wildlife off or in fixture mode, which bypass the schedule.
     */
    feedingBout(centre: Vec2, radiusM: number, speciesIds: readonly string[], utc: number): boolean {
      if (!schedule || !data || speciesIds.length === 0) return false;
      const found = schedule.wildlifeEvents(data, history, calendar, Math.floor(utc), centre, Math.min(radiusM, 3000));
      return found.some((e) => speciesIds.includes(e.speciesId));
    },
    environmentChanged(env: EnvironmentState, utc: number) {
      hour = env.timeOfDayHours;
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
          events = schedule.wildlifeEvents(data, history, calendar, ctx.timeSec, pos);
          system?.setEvents(events, schedule.conditionsAt(history, calendar, ctx.timeSec), ctx.timeSec);
          lastTick = tick;
          lastX = pos.x;
          lastZ = pos.z;
        }
      }
      system?.update(ctx);
    },
    setQuality(q: QualityPreset) {
      system?.setQuality(q);
    },
    inspect(): LabInspection['wildlife'] {
      return { mode, events, animals: 0, samplesUsed: 0, sampleBudget: 0, drawCalls: 0, ...system?.inspect() };
    },
    dispose() {
      system?.dispose();
    },
  };
}
