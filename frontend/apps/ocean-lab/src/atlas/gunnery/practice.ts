import tuning from '@shared/data/pve/gunnery.json';
import { clamp } from '@aos/contracts';
import type { CameraRig } from '../../cameraRig';
import type { practiceKind } from '../../gameBoot';
import type { CaptureShot } from '../captureShot';
import type { Refit } from '../shipyard';
import { battery, type Mark } from './drill';
import { sightingView } from '../kraken/sighting';

export type PracticeKind = NonNullable<ReturnType<typeof practiceKind>>;
export interface Practice {
  kind: PracticeKind;
  scene: CaptureShot;
  refits: Refit[];
  marker: HTMLElement;
  frame: typeof frame;
  paused: () => boolean;
}

/** Leave the gun deck above the controls, with the selected hulk visible beyond the rigging.
 * The helm rotates the ship independently of this camera. Drag and pinch are still available. */
export function rangeFraming(aspect: number, distance: number, zoom: number, short: boolean) {
  const narrow = clamp((1.32 - aspect) / 0.67, 0, 1);
  const radius = Math.max(short ? 77 : 56, 55 / Math.max(0.39, aspect)) * Math.exp((zoom - 0.16) * 2.65);
  const beta = (short ? 1.09 : 1.03) + (0.29 * distance) / (145 + distance);
  const spread = (0.5 + 0.09 * narrow) * aspect * Math.tan(0.41);
  const gap = Math.min(1.05, Math.atan(spread) + Math.asin(Math.min(0.8, (spread * radius) / distance)));
  const shift = (1 - 0.82 * narrow) * Math.min(0.16 * aspect, 0.22) * radius;
  const lift = (short ? -0.042 : 0.13 - 0.09 * narrow) * radius;
  return { radius, beta, gap, shift, lift };
}

function frame(rig: CameraRig, dt: number, heave: number, timeSec: number, mark?: Mark) {
  const camera = rig.camera;
  // Keep the framing independent of render resolution and the warm-up pass.
  const aspect = innerWidth / innerHeight;
  if (!mark) return sightingView(rig, dt, heave, aspect, timeSec);
  const f = rangeFraming(aspect, mark.distanceM, rig.zoom, innerHeight <= 520);
  rig.update(dt, 0, 0, 0, heave, mark.bearing - f.gap - rig.orbitOffset);
  camera.beta = f.beta;
  camera.radius = f.radius;
  camera.fov = 0.82;
  rig.focus.set(-Math.sin(camera.alpha) * f.shift, f.lift, Math.cos(camera.alpha) * f.shift);
  camera.target.copyFrom(rig.focus);
}

/** Fixed local scenes. No URL can supply cargo, a position, or a shot on a live voyage. */
export function practiceScene(kind: PracticeKind, marker: HTMLElement, paused: () => boolean): Practice {
  return {
    kind,
    marker,
    paused,
    frame,
    refits: battery.map((p) => p.id),
    scene: {
      pos: tuning.position,
      headingRad: (tuning.headingDegrees * Math.PI) / 180,
      utcMs: Date.parse(tuning.utc),
      timeSec: 0,
      sails: 'furled',
      speedMs: 0,
      sea: 'breeze',
      zoom: kind === 'guns' ? 0.16 : 0.11,
      orbitRad: kind === 'guns' ? 0 : (5 * Math.PI) / 180,
      windFromRad: 1.75,
      windSpeedMs: 5.1,
      paused: true,
      hud: true,
      mark: null,
    },
  };
}
