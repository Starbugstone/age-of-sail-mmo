import type { CameraRig } from '../../cameraRig';
import { clamp } from '@aos/contracts';
import { CYCLE_SEC } from './choreography';

const ease = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

/** Float off the starboard quarter to keep the first probing arm clear of the
 * rigging. Follow the dive from above. Every pose is a function of sea time,
 * so frame stepping, pausing and opening on a later pose agree. */
export function sightingView(rig: CameraRig, dt: number, heave: number, aspect: number, clock: number) {
  const t = clock % CYCLE_SEC;
  const still = rig.reducedMotion;
  const near = still ? 0.34 : ease(t / 5.6) - ease((t - 9.3) / 6.7);
  const dive = still ? 0 : ease((t - 18.2) / 5.7) - ease((t - 25.3) / 2.7);
  const threat = still ? 0 : ease((t - 11) / 4.3) - ease((t - 16.5) / 2.4);
  // Give the returning wrist a strip of water between it and the rigging
  // on narrow screens. Ease back in as the last arm goes under.
  const recoil = still ? 0 : ease((t - 14.6) / 4.8) - ease((t - 23.8) / 4.2);
  const orbit = rig.orbitOffset - Math.PI / 36;
  const portrait = ease((1.58 - aspect) / 0.82);
  const wide = 1 - portrait;
  const fromAft =
    wide * (0.13 + 0.14 * near + 0.35 * dive + 0.18 * threat) +
    portrait * (0.025 - 0.044 * near - 0.06 * dive + 0.1 * recoil);
  const elevation =
    wide * (0.23 - 0.075 * near + 0.11 * dive + 0.05 * threat) +
    portrait * (0.292 - 0.04 * near + 0.064 * dive - 0.032 * threat);
  const radius =
    wide * (54 - 19 * near - 8 * dive + 3 * threat) +
    portrait * (Math.max(76, (46 + 16 * recoil) / Math.max(0.39, aspect)) - 9 * near - 4 * threat + 3 * dive);
  const zoom = Math.exp((rig.zoom - 0.11) * 2.65);
  const inspect = ease((0.11 - rig.zoom) / 0.11);
  const camera = rig.camera;
  rig.update(dt, 0, 0, 0, heave, -fromAft - orbit);
  camera.alpha = -Math.PI / 2 + fromAft + orbit;
  camera.beta = Math.PI / 2 - elevation;
  camera.radius = radius * zoom;
  camera.fov = 0.85 + 0.1 * portrait;
  const x =
    12 + wide * (near * 3 + threat + 6.8 * dive) + portrait * (0.6 + near + 2 * dive + 2.4 * recoil + 0.4 * threat);
  const z = 18 - wide * (8 - 5 * near - 6 * dive) + portrait * (2 * near + 4 * dive);
  const y = 4 + wide * (3 - 1.6 * near + 3.1 * threat - 2.2 * dive) + portrait * (1 + 3.4 * threat - 2.6 * dive);
  rig.focus.set(x + (22 - x) * inspect, y + (7.4 - y) * inspect + heave * 0.14, z + (36 - z) * inspect);
  camera.target.copyFrom(rig.focus);
}
