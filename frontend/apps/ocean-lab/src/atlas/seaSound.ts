import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { SeaAudio, SoundConditions } from '@aos/audio';
import { createBoilHeard, createBreathGate, hearBoils } from '@aos/audio';
import type { FrameContext, SeaStateId, ShipPose, Vec2 } from '@aos/contracts';
import type { WildlifeView } from '@aos/wildlife-view';
import { distance } from './geography';

/** A flash as the sky draws it. */
export interface DrawnStrike {
  readonly glow: number;
  readonly distanceM: number;
  readonly bearing: number;
  readonly seed: number;
}

export interface HeardSea {
  readonly town: SoundConditions['town'];
  readonly pos: Vec2;
  readonly local: Vec2;
  readonly apparent: { readonly relRad: number; readonly speedMs: number };
  /** A gust heard before it is felt. */
  readonly windGain: number;
  readonly speedMs: number;
  readonly sailFill: number;
  readonly seaState: SeaStateId;
  readonly signedDistanceM: number;
  readonly zoom: number;
  readonly precipitation: number;
  readonly port: Vec2;
  readonly solarHour: number;
  readonly utcMs: number;
}

/** What the captain hears, from what the view draws and where she sails. */
export function createSeaSound(audio: SeaAudio, wildlife: Pick<WildlifeView, 'boils' | 'companyGulls' | 'breath'>) {
  const boil = createBoilHeard(),
    breathes = createBreathGate();
  let viewRad = 0,
    rollRad = 0,
    rollRate = 0,
    struck: number | undefined;
  const c: { -readonly [K in keyof SoundConditions]: SoundConditions[K] } = {
    apparentWindMs: 0,
    speedMs: 0,
    seaState: 'calm',
    sailFill: 0,
    shoreProximity: 0,
    closeness: 0,
  };
  /** The way the view looks, not the way to the ship: the captain at the wheel turns his head. */
  const face = (camera: Camera) => {
    const { m } = camera.getViewMatrix();
    viewRad = Math.atan2(m[2]!, m[10]!);
  };
  /** -1 hard left of the view to 1 hard right. */
  const across = (dx: number, dz: number) => Math.sin(Math.atan2(dx, dz) - viewRad);
  return {
    /** Every frame: the view, the roll of the hull and the breaths drawn in it. */
    frame(ctx: FrameContext, pose: Pick<ShipPose, 'rollRad'>) {
      const eye = ctx.camera.globalPosition;
      face(ctx.camera);
      if (ctx.dtSec > 0) {
        const rate = Math.abs(pose.rollRad - rollRad) / ctx.dtSec;
        rollRate += (Math.min(1, rate) - rollRate) * Math.min(1, 2 * ctx.dtSec);
      }
      rollRad = pose.rollRad;
      const { breath } = wildlife;
      if (audio.started && breathes.offer(breath.id, breath.distanceM, ctx.timeSec))
        audio.breath(breath.kind, breath.distanceM, across(breath.x - eye.x, breath.z - eye.z));
    },
    /** A flash in the sky: its thunder follows once. Call each frame it shows. */
    lightning(strike: DrawnStrike, camera: Camera) {
      c.drawnLightning = true;
      if (strike.glow <= 0 || strike.seed === struck) return;
      struck = strike.seed;
      face(camera);
      audio.thunder(strike.distanceM, Math.sin(strike.bearing - viewRad));
    },
    /** A few times a second. */
    report(s: HeardSea, reducedMotion: boolean) {
      if (!audio.started) return;
      hearBoils(wildlife.boils, s.local.x, s.local.z, boil);
      const gulls = wildlife.companyGulls;
      c.town = s.town;
      c.apparentWindMs = s.apparent.speedMs * s.windGain;
      c.apparentWindRelRad = s.apparent.relRad;
      c.speedMs = s.speedMs;
      c.sailFill = s.sailFill;
      c.seaState = s.seaState;
      c.shoreProximity = Math.max(0, 1 + s.signedDistanceM / 350);
      c.closeness = 1 - s.zoom;
      c.rollRad = rollRad;
      c.rollRateRadS = rollRate;
      c.rain = s.precipitation;
      c.townDistanceM = distance(s.pos, s.port);
      c.townBearing = across(s.port.x - s.pos.x, s.port.z - s.pos.z);
      c.hour = s.solarHour;
      c.month = new Date(s.utcMs).getUTCMonth();
      c.boilDistanceM = boil.distanceM;
      c.boilStrength = boil.strength;
      c.gullCount = gulls.count;
      c.gullDistanceM = gulls.nearestM;
      c.gullBearing = across(gulls.x - s.local.x, gulls.z - s.local.z);
      c.reducedMotion = reducedMotion;
      audio.update(c);
    },
  };
}
