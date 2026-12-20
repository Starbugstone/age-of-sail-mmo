import type { Scene } from '@babylonjs/core/scene';
import type { SeaAudio } from '@aos/audio';
import type { Vec2, QualityPreset, ShipMotionState, ShipVisual, WaveSampler } from '@aos/contracts';
import type { KrakenBattle, KrakenReceipt, KrakenReport, MovementPlan } from '@aos/net-sync';
import type { SurfacePulses } from '@aos/ocean';
import type { CameraRig } from '../../cameraRig';
import type { prepareSea } from './view';

export interface SharedSea {
  scene: Scene;
  ship: ShipVisual;
  ocean: { sampler: WaveSampler; setSurge(enabled: boolean): void };
  audio: SeaAudio;
  rig: CameraRig;
  origin: Vec2;
  assetBaseUrl: string;
  pulses: SurfacePulses;
  sun(): { x: number; y: number; z: number };
  quality(): QualityPreset;
  motion(): { pos: Vec2; headingRad: number };
}
type Ready = Awaited<ReturnType<typeof prepareSea>>;
type Live = Awaited<ReturnType<Ready['engage']>>;

/** A server hold supersedes both local position and inertia, even on reconnect. */
export function heldMotion(plan: MovementPlan, state: ShipMotionState): ShipMotionState | undefined {
  if (plan.end !== 'grip') return;
  const { x, z, h } = plan.start;
  return { ...state, pos: { x, z }, headingRad: h, speedMs: 0, yawRateRadS: 0 };
}

export function approachingHunt(report: KrakenReport | undefined, now: number, pos: Vec2, loaded: boolean) {
  if (!report || report.battle?.result || report.battle?.status === 'withdrawn') return false;
  const w = report.window;
  return now >= w.startsMs - 60000 && now < w.endsMs && Math.hypot(w.x - pos.x, w.z - pos.z) < (loaded ? 2200 : 1500);
}

/** Optional sea effects. Control and warnings are independent of asset loading. */
export function sharedSea(h: SharedSea) {
  let ready: Ready | undefined;
  let live: Live | undefined;
  let latest: KrakenBattle | undefined;
  let lastMs = 0,
    windowId = 0,
    departed = 0,
    generation = 0,
    retryAt = 0;
  let pending = false,
    disposed = false;
  function reset() {
    generation++;
    ready?.dispose();
    live?.dispose();
    if (windowId) h.ocean.setSurge(false);
    ready = live = latest = undefined;
    windowId = retryAt = 0;
    pending = false;
  }
  function setQuality(q: QualityPreset) {
    live?.kraken.setQuality(q);
    live?.view.setQuality(q);
  }
  function advance(now: number) {
    live?.stage.advance(now);
    if (live?.stage.outcome && live.stage.aftermath >= 8) reset();
  }
  async function load(ticket: number) {
    pending = true;
    try {
      if (!ready) {
        const module = await import('./view');
        if (ticket !== generation) return;
        const loaded = await module.prepareSea(h);
        if (ticket !== generation) return loaded.dispose();
        ready = loaded;
      }
      if (!latest || latest.result || latest.status !== 'fighting') return;
      const prepared = ready;
      ready = undefined;
      const attached = await prepared.engage(latest, lastMs);
      if (ticket !== generation) return attached.dispose();
      live = attached;
      live.stage.sync(latest, lastMs, h.motion());
      setQuality(h.quality());
    } catch {
      // A late or unavailable mesh must never prevent an order. Back off before retrying.
      if (ticket === generation) retryAt = lastMs + 30000;
    } finally {
      if (ticket === generation) pending = false;
    }
  }
  return {
    get current() {
      return live;
    },
    advance,
    setQuality,
    sync(report: KrakenReport | undefined, now: number) {
      if (disposed) return;
      const battle = report?.battle;
      lastMs = now;
      if (battle) departed = battle.result || battle.status !== 'fighting' ? battle.id : 0;
      // The final receipt can be followed by a window alone, or by no report at
      // all. Finish the dive on the render clock, even if polling stops.
      if (live && (!battle || live.stage.outcome || battle.id === windowId)) {
        if (battle) live.stage.sync(battle, now, h.motion());
        else {
          departed = windowId;
          live.stage.leave(now);
        }
        advance(now);
        return;
      }
      if (windowId && report?.window.startsMs !== windowId) reset();
      if (!report || report.window.startsMs === departed || !approachingHunt(report, now, h.motion().pos, !!windowId)) {
        if (windowId) reset();
        return;
      }
      if (!windowId) {
        h.audio.primeKraken();
        // Warm the water program alongside the model before a breach.
        h.ocean.setSurge(true);
        windowId = report.window.startsMs;
      }
      latest = battle;
      if (!pending && (!ready || !!latest) && now >= retryAt) void load(generation);
    },
    fire(receipt: KrakenReceipt) {
      if (live?.stage.fire(receipt, h.motion())) live.view.fire();
    },
    dispose() {
      disposed = true;
      reset();
    },
  };
}
