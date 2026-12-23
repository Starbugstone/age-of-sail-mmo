import type { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  type FrameContext,
  type QualityPreset,
  type ShipMotionState,
  type ShipPose,
  type ShipVisual,
  type Vec2,
  type WaveSampler,
} from '@aos/contracts';
import type { SeaAudio } from '@aos/audio';
import type { CameraRig } from '../../cameraRig';
import { recoil } from '../../battleStaging';
import { createShot } from '../gunnery/broadside';
import { battery } from '../gunnery/drill';
import { Battle, type Order } from './battle';
import { createCue } from './cue';
import { hullPull, type HullPull } from './grip';
import type { Deck } from './reach';

/** Track the fight in a moving shot. The heading of the camera never affects aim.
 * Ease the focus onto a new bearing during the Kraken's underwater turn. */
export function createFight(
  scene: Scene,
  ship: ShipVisual,
  sampler: WaveSampler,
  audio: SeaAudio,
  rig: CameraRig,
  origin: Vec2,
  initial: ShipMotionState,
) {
  const battle = new Battle(initial);
  const view = createFightView(scene, ship, sampler, audio, rig, origin, battle, battery.length);
  return {
    ...view,
    battle,
    read: () => battle.read(),
    order(action: Order) {
      if (battle.order(action) && action === 'fire') view.fire();
    },
  };
}

type FightStage = Pick<
  Battle,
  'anchor' | 'staging' | 'time' | 'salvo' | 'hold' | 'wear' | 'lastHit' | 'lastBlow' | 'blow' | 'outcome' | 'aftermath'
>;

/** Practice and the shared sea stage the same shots, rig and ship response. */
export function createFightView(
  scene: Scene,
  ship: ShipVisual,
  sampler: WaveSampler,
  audio: SeaAudio,
  rig: CameraRig,
  origin: Vec2,
  battle: FightStage,
  stations: number,
) {
  const shots = Array.from({ length: stations }, () => createShot(scene, ship, sampler));
  let low = false,
    heard = -Infinity;
  // Keep the focus in world space so an origin shift cannot turn the camera.
  let fx = battle.anchor.x,
    fz = battle.anchor.z;
  let deck: Deck | undefined;
  const cue = createCue(scene);
  return {
    /** The hull as last drawn. The arm lies over this rail, wherever it rides. */
    deck: () => deck,
    pull(): HullPull {
      if (!battle.hold || rig.reducedMotion) return;
      return hullPull(battle.hold, battle.time, battle.anchor, ship.spec, origin);
    },
    setQuality(q: QualityPreset) {
      low = q === 'low';
    },
    fire() {
      for (const [i, s] of shots.entries()) {
        const round = battle.salvo[i];
        if (!round) {
          s.setRound();
          continue;
        }
        const dx = Math.sin(round.course),
          dz = Math.cos(round.course);
        s.setRound({
          ...round,
          point: {
            x: battle.anchor.x - origin.x - 4.5 * dx + round.offset * dz,
            y: 5.1 + (round.station === 2 ? 1.15 : 0),
            z: battle.anchor.z - origin.z - 4.5 * dz - round.offset * dx,
          },
        });
      }
      audio.impact('fire');
    },
    frame(dt: number, pos: Vec2, heading: number, heave: number) {
      const blend = 1 - Math.exp(-dt / (rig.reducedMotion ? 1.8 : 0.72));
      fx += (battle.anchor.x - fx) * blend;
      fz += (battle.anchor.z - fz) * blend;
      const x = fx - origin.x - pos.x,
        z = fz - origin.z - pos.z;
      const range = Math.hypot(x, z);
      const aspect = innerWidth / innerHeight;
      const portrait = clamp((1.42 - aspect) / 0.82, 0, 1);
      const away = clamp((range - 80) / 135, 0, 1);
      // The arms spread wide at the breach and again before contact. Move
      // closer only while they gather, keeping the whole return arc in shot.
      let room = portrait * (1 - away);
      if (room && !rig.reducedMotion) {
        const stage = battle.staging();
        // On escape the animation cuts to the dive. Ease out from the last
        // view instead of jumping to the wide shot on the deciding tick.
        const t = stage.exitFrom ?? stage.second;
        const u = clamp(Math.min(1 - Math.abs(t - 9.6) / 4.5, 1 - stage.exitAge / 1.5), 0, 1);
        room *= 1 - 0.58 * u * u * (3 - 2 * u);
      }
      const short = innerHeight <= 520;
      const gap = (0.98 - 0.47 * portrait) * (1 - away * 0.68);
      rig.update(dt, pos.x, pos.z, heading, heave, Math.atan2(x, z) - gap - rig.orbitOffset);
      const camera = rig.camera;
      const radius =
        Math.max(short ? 88 : 67, portrait * 116, 60 / Math.max(0.39, aspect)) +
        Math.min(43, Math.max(0, range - 45) * 0.68);
      camera.radius = radius * (1 + 0.36 * room) * Math.exp((rig.zoom - 0.11) * 2.65);
      // In portrait, put the horizon below both the status and the warning.
      camera.beta = 1.235 + 0.09 * portrait + 0.07 * away * (1 - 0.78 * portrait);
      camera.fov = 0.86;
      // The near ship must stay above the two rows of helm orders.
      const offset = clamp((33 - portrait * 11) / Math.max(1, range), 0, 0.44) + 0.17 * room;
      const lift = short ? -6 : 3.1 - portrait * 4.5;
      rig.focus.set(pos.x + x * offset, lift + heave * 0.14, pos.z + z * offset);
      camera.target.copyFrom(rig.focus);
      const { threat, kind } = battle.staging();
      cue?.update(camera, threat, kind, origin);
    },
    pose(pose: ShipPose, pull: HullPull): ShipPose {
      const first = battle.salvo[0];
      const roll = first
        ? recoil(battle.time - first.fired, ((first.side === 'starboard' ? -1 : 1) * battle.salvo.length) / 6)
        : 0;
      // She is thrown over away from the blow, then rolls back through it.
      const { blow } = battle;
      const age = battle.time - battle.lastBlow;
      const kick = rig.reducedMotion || !blow ? 0 : recoil(age, 2.1 * blow.strength * (battle.hold ? 0.5 : 1));
      const heel = rig.reducedMotion ? 0 : roll - kick * (blow?.side ?? 0);
      const toss = 0.45 * kick * (blow?.fore ?? 0);
      const sink = battle.outcome === 'sunk' ? clamp(battle.aftermath / 5, 0, 1) : 0;
      const drawn = {
        ...pose,
        rollRad: pose.rollRad + heel - 0.1 * battle.wear - sink * 0.61 + (pull?.roll ?? 0),
        heaveM: pose.heaveM - 0.54 * battle.wear - 18 * sink * sink + (pull?.heave ?? 0),
        pitchRad: pose.pitchRad + toss + sink * 0.45 + (pull?.pitch ?? 0),
      };
      deck = drawn;
      return drawn;
    },
    update(ctx: FrameContext) {
      if (battle.lastHit > heard) {
        if (battle.lastHit - heard > 0.5) audio.impact('hit');
        heard = battle.lastHit;
      }
      const frame = { ...ctx, timeSec: battle.time };
      for (const shot of shots) shot.update(frame, low);
    },
    dispose() {
      cue?.dispose();
      for (const shot of shots) shot.dispose();
    },
  };
}
