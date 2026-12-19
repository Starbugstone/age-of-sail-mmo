import type { SurfacePulses } from '@aos/ocean';
import type { Vec2 } from '@aos/contracts';
import { clamp } from '@aos/contracts';
import { CYCLE_SEC } from './choreography';
import { IMPACT_SEC } from './wash';

function wave(
  field: SurfacePulses,
  slot: number,
  x: number,
  z: number,
  delay: number,
  speed: number,
  amp: number,
  initial: number,
) {
  // A spreading crest loses energy along its circumference. Let the last dive
  // cross the loop boundary and die away at sea, rather than snapping it off.
  const age = delay < 0 ? delay + CYCLE_SEC : delay;
  if (age >= 10) return;
  const radius = initial + age * speed;
  const fade = clamp(1 - (age - 6) / 4, 0, 1);
  const rise = clamp(age / 0.48, 0, 1);
  const envelope =
    Math.sqrt((initial + 1) / (radius + 1)) * fade * fade * (3 - 2 * fade) * rise * rise * (3 - 2 * rise);
  field.set(slot, x, z, radius, amp * envelope);
}

interface Centres {
  rise: Vec2;
  hit: Vec2;
  plunge: Vec2;
}
export function displace(
  field: SurfacePulses,
  t: number,
  x: number,
  z: number,
  { rise, hit, plunge }: Centres,
  reduced: boolean,
) {
  field.clear();
  if (reduced) return;
  wave(field, 0, x + rise.x, z + rise.z, t - 1.87, 4.7, 1.55, 4.5);
  wave(field, 1, x + hit.x, z + hit.z, t - IMPACT_SEC + 0.055, 5.25, 1.78, 1.2);
  wave(field, 2, x + hit.x, z + hit.z, t - IMPACT_SEC - 1.03, 4.25, 0.78, 2);
  wave(field, 3, x + plunge.x, z + plunge.z, t - 23.61, 4.15, -1.75, 4.5);
}
