/**
 * The horizon, for animals. The scene's one key light stands for the sun by day and the moon by
 * night, and it keeps its strength after either has set: at 19:36 it is a moon 21° below the horizon.
 * Nothing in the scene casts a shadow, so the land and the sea are spared only because they face
 * up. An animal has flanks and a belly, which caught that light in full and stood out pale against
 * dark ground. An animal stands on the surface that hides a set sun, so here the key light fades
 * out as it sets; the sky light is left alone.
 */

/** Height of the unit vector towards the key light at which it has wholly set, and wholly risen. */
export const KEY_SET_Y = -0.08;
export const KEY_RISEN_Y = 0.04;

/** The share of the key light that reaches an animal, from the height of the unit vector towards it. */
export function keyReach(towardsY: number): number {
  const t = Math.min(1, Math.max(0, (towardsY - KEY_SET_Y) / (KEY_RISEN_Y - KEY_SET_Y)));
  return t * t * (3 - 2 * t);
}

/**
 * Writes the shader's `wildKey` from the key light's direction of travel (Babylon's
 * `DirectionalLight.direction`, any length): xyz is the unit vector towards the light, and w is how
 * far to push a lighting normal away from it, level, so that the light's share falls to `keyReach`
 * while the normal's height, which is all the sky light reads, stays as it was. w is 0 for a risen
 * light: the shader then leaves the normal exactly as it found it.
 */
export function keyShade(travelX: number, travelY: number, travelZ: number, out: Float32Array): void {
  const length = Math.hypot(travelX, travelY, travelZ);
  if (!(length > 0)) {
    out[0] = out[2] = out[3] = 0;
    out[1] = 1;
    return;
  }
  const x = -travelX / length,
    y = -travelY / length,
    z = -travelZ / length;
  const level = x * x + z * z;
  const hidden = 1 - keyReach(y);
  out[0] = x;
  out[1] = y;
  out[2] = z;
  out[3] = hidden > 0 && level > 1e-6 ? hidden / level : 0;
}

/** The fragment shader's line, for the lifted normal `normalW` (kept beside the arithmetic it relies on). */
export const KEY_SHADE_GLSL = 'normalW.xz-=wildKey.w*max(dot(normalW,wildKey.xyz),0.)*wildKey.xz;';
