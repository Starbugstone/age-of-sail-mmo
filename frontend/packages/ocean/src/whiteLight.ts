import { clamp } from '@aos/contracts';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

type Rgb = { readonly x: number; readonly y: number; readonly z: number };

/** Height of the moon, zero when it is set and one once it stands clear of the horizon. */
export const moonRisen = (moonY: number) => {
  const t = clamp((moonY + 0.03) / 0.25, 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * The colour of something white in this light: foam, spray, gun smoke, the splash of a dolphin. By day the
 * sun decides it. After sunset it is the glow left in the sky plus what the moon adds, so a wake fades on a
 * dark night but can still be found. `sky` is the sky away from the sun; `moonlight` is the moon's strength through the clouds.
 */
export function whiteLight(day: number, dusk: number, overcast: number, sky: Rgb, moonlight: number, out: Vector3) {
  const veil = 1 - 0.24 * overcast;
  // A low sun shares its work with the coloured sky around it.
  const night = 1.5 * (1 - day) + 0.28 * day * dusk,
    sun = day * (1 - 0.28 * dusk) * veil,
    moon = 0.8 * (1 - day) * moonlight;
  return out.set(
    night * sky.x + moon * 0.19 + sun * (0.9 + 0.06 * dusk),
    night * sky.y + moon * 0.29 + sun * (0.94 - 0.12 * dusk),
    night * sky.z + moon * 0.36 + sun * (0.93 - 0.27 * dusk),
  );
}
