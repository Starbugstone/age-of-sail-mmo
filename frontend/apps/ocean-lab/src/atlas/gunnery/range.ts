import type { Scene } from '@babylonjs/core/scene';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import type { FrameContext, QualityPreset, ShipVisual, WaveSampler } from '@aos/contracts';
import type { SeaAudio } from '@aos/audio';
import type { CameraRig } from '../../cameraRig';
import { recoil } from '../../battleStaging';
import { createHulk } from './hulk';
import { createShot } from './broadside';
import {
  advance,
  battery,
  changeTarget,
  fire,
  readDrill,
  result,
  startDrill,
  targets,
  type Aim,
  type Side,
} from './drill';

/** The practice ship pivots under opposed oars at the range origin. All targets are moored. */
export function createRange(
  scene: Scene,
  ship: ShipVisual,
  sampler: WaveSampler,
  audio: SeaAudio,
  rig: CameraRig,
  marker: HTMLElement,
) {
  const targets3d = targets.map((mark) => createHulk(scene, mark, sampler));
  const shots = battery.map(() => createShot(scene, ship, sampler));
  const drill = startDrill();
  let time = 0,
    heading = 0,
    yaw = 0;
  let low = false;
  const mark = () => targets[drill.selected]!;
  const point = Vector3.Zero(),
    screen = Vector3.Zero();
  const viewport = new Viewport(0, 0, 1, 1);
  // Project after the camera matrices have been refreshed. Keep the ship and the powder smoke clear.
  const projected = scene.onAfterRenderObservable.add(() => {
    point.set(mark().x, 14.4, mark().z);
    Vector3.ProjectToRef(point, Matrix.IdentityReadOnly, scene.getTransformMatrix(), viewport, screen);
    marker.hidden =
      screen.z < 0 ||
      screen.z > 1 ||
      screen.x * innerWidth < 68 ||
      (1 - screen.x) * innerWidth < 68 ||
      screen.y * innerHeight < 94 ||
      screen.y > 0.62 ||
      drill.damage[drill.selected]!.brokenAt !== null;
    if (!marker.hidden)
      marker.style.transform = 'translate(-50%, -100%) translate(' + screen.x * 100 + 'vw, ' + screen.y * 100 + 'dvh)';
  });
  return {
    setQuality(q: QualityPreset) {
      low = q === 'low';
    },
    mark,
    read: () => readDrill(drill, time, heading),
    reset(angle: number) {
      heading = angle;
      yaw = 0;
      Object.assign(drill, startDrill());
      for (const s of shots) s.setRound();
      rig.orbitOffset = 0;
      rig.zoom = 0.16;
      rig.snap();
    },
    aim(zone: Aim) {
      if (result(drill) === 'live') drill.aim = zone;
    },
    move(by: -1 | 1) {
      changeTarget(drill, by);
      rig.orbitOffset = 0;
      if (rig.reducedMotion) rig.snap();
    },
    center() {
      rig.orbitOffset = 0;
      rig.zoom = 0.16;
      if (rig.reducedMotion) rig.snap();
    },
    fire(side: Side) {
      if (!fire(drill, side, time, heading, yaw)) return;
      for (const [i, shot] of shots.entries()) shot.setRound(drill.salvo[i]);
      audio.impact('fire');
    },
    roll(t: number) {
      const first = drill.salvo[0];
      return !first || rig.reducedMotion
        ? 0
        : recoil(t - first.fired, ((first.side === 'starboard' ? -1 : 1) * drill.salvo.length) / 6);
    },
    update(ctx: FrameContext, headingRad: number, yawRateRadS: number) {
      time = ctx.timeSec;
      heading = headingRad;
      yaw = yawRateRadS;
      const before = drill.landed;
      advance(drill, time);
      if (!before && drill.landed) audio.impact(drill.salvo.some((r) => r.hit) ? 'hit' : 'splash');
      for (const [i, h] of targets3d.entries()) h.update(time, drill.damage[i]!, !!ctx.reducedMotion);
      for (const shot of shots) shot.update(ctx, low);
    },
    dispose() {
      scene.onAfterRenderObservable.remove(projected);
      for (const h of targets3d) h.dispose();
      for (const s of shots) s.dispose();
    },
  };
}
