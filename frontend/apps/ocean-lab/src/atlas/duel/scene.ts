import type { Scene } from '@babylonjs/core/scene';
import type { SeaAudio } from '@aos/audio';
import { clamp, type FrameContext, type ShipVisual, type Vec2, type WaveSampler } from '@aos/contracts';
import type { Duel } from '@aos/net-sync';
import type { CameraRig } from '../../cameraRig';
import rules from '@shared/data/pve/duel.json';
import type { createBatteries } from './batteries';

export interface DuelStage {
  scene: Scene;
  ship: ShipVisual;
  sampler: WaveSampler;
  audio: SeaAudio;
  origin: Vec2;
  peer(id: number): ShipVisual | undefined;
  impact?(duelId: number, seq: number, dueMs: number): void;
}

/** A longer sightline on phones. Orbit relative to the line of battle and
 * ease back to the helm when a captain switches views or sails clear. */
export function framing(range: number, aspect: number, height: number) {
  const narrow = clamp((1.38 - aspect) / 0.88, 0, 1);
  const short = clamp((595 - height) / 235, 0, 1) * (1 - narrow);
  const smallPhone = clamp((760 - height) / 190, 0, 1) * narrow;
  const recede = clamp((range - 86) / 220, 0, 1);
  const near = Math.max(75 + 54 * short, 75 / Math.max(0.35, aspect));
  // Keep the far bow in frame as the gap opens. The tall portrait helm
  // takes more of the lower third on a short screen.
  const angle = (0.85 - 0.365 * narrow) / (1 + (1.65 * Math.max(0, range - 78)) / (92 + near));
  const look = Math.min(range * 0.37, 29);
  return {
    angle,
    look,
    distance: near + look * Math.cos(angle) + 32 * recede,
    beta: 1.321 - 0.074 * narrow + 0.056 * recede + 0.05 * (short + smallPhone),
    lift: 2.8 - 3.3 * narrow - 1.8 * short - 10 * smallPhone,
  };
}

export function duelScene(h: DuelStage, rig: CameraRig) {
  let current: Duel | undefined;
  let batteries: ReturnType<typeof createBatteries> | undefined;
  let pending = false,
    disposed = false;
  let tracking = !rig.reducedMotion;
  let lastPatrolFrameMs: number | undefined;
  let startOrbit = rig.orbitOffset;
  let blend = 0;
  let dx = 0,
    dz = 0;

  async function prepare() {
    pending = true;
    try {
      const module = await import('./batteries');
      if (!disposed && current && !current.result) batteries = module.createBatteries(h);
    } catch {
      // A missed visual must not block sailing or the next command.
    } finally {
      pending = false;
    }
  }

  function active() {
    return current?.phase === 'countdown' || current?.phase === 'fighting';
  }
  function clear() {
    lastPatrolFrameMs = undefined;
    batteries?.dispose();
    batteries = undefined;
    current = undefined;
  }
  function report(d: Duel | undefined, at: number) {
    if (disposed) return;
    if (!d || d.phase === 'invited' || (d.result && (d.id !== current?.id || at > d.resolvedMs + 5200))) {
      clear();
      return;
    }
    if (d.id !== current?.id) {
      clear();
      startOrbit = rig.orbitOffset;
    }
    current = d;
    if (!batteries && !pending && active()) void prepare();
  }
  function roll(timeSec: number) {
    return !rig.reducedMotion && batteries ? batteries.roll(timeSec) : 0;
  }
  return {
    active,
    report,
    roll,
    track(on: boolean) {
      tracking = on;
      if (on) startOrbit = rig.orbitOffset;
    },
    get opponentId() {
      return active() ? current?.opponentId : undefined;
    },
    get opponent() {
      return active() && current ? { sails: current.opponentSails, rowing: current.opponentRowing } : undefined;
    },
    wear(remote: boolean) {
      if (!current || !active()) return 0;
      return 1 - (remote ? current.opponentHull : current.hull) / rules.hull;
    },
    frame(dt: number, pos: Vec2, heading: number, heave: number, peer: Vec2 | undefined, nowMs: number) {
      const lock = active() && tracking && !!peer;
      // The patrol keeps sailing on server time when a frame takes longer
      // than the local 200 ms simulation cap. Let the camera follow it, with
      // at most one second of easing on the first frame back from a pause.
      const tracked = lock && current?.npc && !rig.reducedMotion ? nowMs : undefined;
      if (tracked !== undefined && lastPatrolFrameMs !== undefined)
        dt = clamp((tracked - lastPatrolFrameMs) / 1000, dt, 1);
      lastPatrolFrameMs = tracked;
      rig.setHelmInset(active() && innerWidth < innerHeight ? 310 / innerHeight : 0);
      if (lock) {
        dx = peer.x - h.origin.x - pos.x;
        dz = peer.z - h.origin.z - pos.z;
      }
      blend += (Number(lock) - blend) * (1 - Math.exp(-dt * (rig.reducedMotion ? 1.3 : 2.8)));
      if (!lock && blend < 0.001) {
        rig.update(dt, pos.x, pos.z, heading, heave);
        return;
      }
      const range = Math.max(1, Math.hypot(dx, dz));
      const view = framing(range, innerWidth / innerHeight, innerHeight);
      const bearing = Math.atan2(dx, dz) - view.angle - rig.orbitOffset + startOrbit;
      rig.update(dt, pos.x, pos.z, heading, heave, lock ? bearing : undefined);
      const camera = rig.camera;
      const zoom = Math.exp((rig.zoom - 0.22) * 2.45);
      camera.radius += (view.distance * zoom - camera.radius) * blend;
      camera.beta += (view.beta - camera.beta) * blend;
      camera.fov += (0.88 - camera.fov) * blend;
      const shift = (view.look * Math.min(1, zoom)) / range;
      rig.focus.x += (pos.x + dx * shift - rig.focus.x) * blend;
      rig.focus.z += (pos.z + dz * shift - rig.focus.z) * blend;
      rig.focus.y += (view.lift + heave * 0.15 - rig.focus.y) * blend;
      camera.target.copyFrom(rig.focus);
    },
    update(ctx: FrameContext, now: number, low: boolean, rebase: boolean) {
      if (!current) return;
      if (current.result && now > current.resolvedMs + 5200) return clear();
      batteries?.update(ctx, current, now, low, rebase);
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}
