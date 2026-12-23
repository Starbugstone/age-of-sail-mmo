import type { SurfacePulses } from '@aos/ocean';
import type { Vec2 } from '@aos/contracts';
import { clamp, smooth } from '@aos/contracts';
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
/** The gathering dive heaves a ring of water out. It leaves early enough for
 * the crest to stand under the ship's near side at the moment of the blow. */
const HEAVE_SEC = PLUNGE_SEC - 3.7;
export function surgeCrest(t: number, shipM: number) {
  const start = 4.5;
  const arrival = Math.max(start + 8, shipM - 2.5);
  const age = t - HEAVE_SEC;
  if (age < 0) return;
  const radius = start + (age * (arrival - start)) / (PLUNGE_SEC - HEAVE_SEC);
  return { radius, amplitude: 1.42 * smooth(age / 1.1) * (1 - smooth((radius - arrival - 4) / 34)) };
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
  shipM?: number,
  topple?: { age: number; slot: number },
) {
  field.clear();
  if (reduced) return;
  wave(field, 0, x + rise.x, z + rise.z, t - 1.87, 4.7, 0.85, 4.5);
  if (slap) wave(field, 1, x + hit.x, z + hit.z, t - IMPACT_SEC + 0.055, 5.25, 1.02, 1.2);
  if (slap) wave(field, 2, x + hit.x, z + hit.z, t - IMPACT_SEC - 1.03, 4.25, -0.37, 2);
  if (shipM !== undefined) {
    // Three shallow rings first, as the mantle pumps itself full.
    const beat = (t - PLUNGE_SEC + 7.6) / 1.3;
    if (beat > 0 && beat < 3) {
      const u = beat % 1;
      field.set(0, x + plunge.x * u * 0.3, z + plunge.z * u * 0.3, 5 + 11 * u, 0.4 * Math.sin(Math.PI * u));
    }
    const crest = surgeCrest(t, shipM);
    if (crest && crest.amplitude > 0.002) {
      field.set(1, x, z, crest.radius, crest.amplitude);
      field.set(2, x, z, Math.max(1, crest.radius - 9), -0.45 * crest.amplitude);
    }
  }
  // A beaten head falls flat on the sea.
  if (topple && topple.age >= 0) wave(field, topple.slot, x, z, topple.age, 5.4, 0.95, 5);
  // A new breach must not carry the preceding dive's ring across the sea.
  const dip = PLUNGE_SEC - 0.61;
  const source = t < dip ? previousDive : plunge;
  if (source) wave(field, 3, x + source.x, z + source.z, t - dip + (t < dip ? CYCLE_SEC : 0), 4.15, -0.81, 4.5);
}
