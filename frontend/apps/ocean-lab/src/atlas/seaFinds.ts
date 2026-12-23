/**
 * Small things to come upon at sea (docs/wildlife.md §9.12): drifting wreckage, mist at first light and
 * the cold glow of a wake on a dark warm night. Scenery only, placed by the clock and the chart, so
 * captains who meet see the same.
 */
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, Vec2, WaveSampler, WeatherState } from '@aos/contracts';
import { createFogBanks, dawnMist } from './fogBanks';
import type { Coast } from './geography';
import { createNightWake, seaSparkle } from './nightWake';
import { createWreckage } from './wreckage';

export interface SeaFindsFrame {
  /** The ship on the chart, and in the scene. */
  readonly pos: Vec2;
  readonly local: Vec2;
  readonly headingRad: number;
  readonly speedMs: number;
  readonly hull: { readonly lengthM: number; readonly beamM: number };
  readonly utcMs: number;
  readonly solarHour: number;
  readonly windMs: number;
  readonly weather: Pick<WeatherState, 'precipitation'>;
}

export function createSeaFinds(scene: Scene, sampler: WaveSampler, world: Coast, origin: Vec2) {
  const mist = createFogBanks(scene),
    wake = createNightWake(scene, sampler),
    wreckage = createWreckage(scene, sampler, (x, z) => world.signedDistance(x, z));
  const ship = { x: 0, z: 0, headingRad: 0, speedMs: 0, lengthM: 0, beamM: 0 };
  let fog = 0,
    sparkle = 0;
  return {
    inspect: () => ({ mist: fog, sparkle, wreckage: wreckage.found }),
    update(ctx: FrameContext, f: SeaFindsFrame) {
      const { precipitation } = f.weather;
      fog = dawnMist(f.solarHour, f.windMs, precipitation);
      mist.update(ctx, f.pos, origin, f.utcMs / 1000, fog);
      sparkle = seaSparkle(f.utcMs, f.solarHour, precipitation);
      ship.x = f.local.x;
      ship.z = f.local.z;
      ship.headingRad = f.headingRad;
      ship.speedMs = f.speedMs;
      ship.lengthM = f.hull.lengthM;
      ship.beamM = f.hull.beamM;
      wake.update(ctx, ship, sparkle);
      wreckage.update(ctx, f.pos, origin, f.utcMs / 1000);
    },
    dispose() {
      mist.dispose();
      wake.dispose();
      wreckage.dispose();
    },
  };
}
