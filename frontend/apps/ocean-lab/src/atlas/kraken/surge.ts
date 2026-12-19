import type { SurfacePulses } from '@aos/ocean';
import type { Vec2 } from '@aos/contracts';
import { clamp } from '@aos/contracts';
import { CYCLE_SEC, IMPACT_SEC, PLUNGE_SEC } from './choreography';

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
  if (delay < 0 || delay >= 10) return;
  const age = delay;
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
  previousDive: Vec2 | null = null,
  slap = true,
) {
  field.clear();
  if (reduced) return;
  wave(field, 0, x + rise.x, z + rise.z, t - 1.87, 4.7, 0.85, 4.5);
  if (slap) wave(field, 1, x + hit.x, z + hit.z, t - IMPACT_SEC + 0.055, 5.25, 1.02, 1.2);
  if (slap) wave(field, 2, x + hit.x, z + hit.z, t - IMPACT_SEC - 1.03, 4.25, -0.37, 2);
  // A new breach must not carry the preceding dive's ring across the sea.
  const dip = PLUNGE_SEC - 0.61;
  const source = t < dip ? previousDive : plunge;
  if (source) wave(field, 3, x + source.x, z + source.z, t - dip + (t < dip ? CYCLE_SEC : 0), 4.15, -0.81, 4.5);
}
