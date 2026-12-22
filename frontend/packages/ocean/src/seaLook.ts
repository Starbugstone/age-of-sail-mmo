import { clamp } from '@aos/contracts';
import look from '@shared/data/ocean/sea-look.json';

function ramp(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

const { bands } = look.veil;

/**
 * Weights of the daytime look in the water shader (`seaLook`), from the blended weather.
 * `breeze` shapes the sea of a sailing breeze: travelling swell facets, patches of calm and
 * riffle, grouped whitecaps and lit shoulders at low sun. It is zero in a calm, from a rough sea
 * upward and at night. `clearAir` is the strength of the aerial veil over the far sea: zero at
 * night and under a closed sky, where the weather's own haze already hides the horizon.
 */
export function seaLook(day: number, overcast: number, breaking: number): { breeze: number; clearAir: number } {
  const light = clamp(day, 0, 1);
  const { riseFrom, riseTo, fallFrom, fallTo } = look.breeze;
  return {
    breeze: light * ramp(riseFrom, riseTo, breaking) * (1 - ramp(fallFrom, fallTo, breaking)),
    clearAir: light * (1 - ramp(look.clearAir.overcastFrom, look.clearAir.overcastTo, overcast)),
  };
}

/** Fraction of the far sea replaced by the horizon's air at `distanceM` in full clear daylight. */
export function seaVeil(distanceM: number): number {
  let veil = 0;
  for (const band of bands) veil += band.weight * ramp(band.fromM, band.toM, distanceM);
  return look.veil.scale * veil;
}

/**
 * Room the wind has to raise grouped whitecaps, from zero to one. `exposure` is the open-water
 * fraction the swell already reads from the coast (dispersion.ts, coastalShelter: one in the open,
 * 0.3 in a cove) and `depthM` the charted depth. Sheltered or shoal water keeps its scattered caps
 * and loses the families of a breeze.
 */
export function seaRoom(exposure: number, depthM: number): number {
  const { exposureFrom, exposureTo, depthFromM, depthToM } = look.seaRoom;
  return ramp(exposureFrom, exposureTo, exposure) * ramp(depthFromM, depthToM, depthM);
}

const glsl = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

/** The same sea room for the vertex shader. */
export const seaRoomGLSL = `float seaRoomAt(float exposure,float depth){
  return smoothstep(${glsl(look.seaRoom.exposureFrom)},${glsl(look.seaRoom.exposureTo)},exposure)
        *smoothstep(${glsl(look.seaRoom.depthFromM)},${glsl(look.seaRoom.depthToM)},depth);
}`;

/** The same veil for the vertex shader, as an expression of the eye distance `d` in metres. */
export const seaVeilGLSL = `float seaVeil(float d){
  return ${glsl(look.veil.scale)}*(${bands
    .map((band) => `${glsl(band.weight)}*smoothstep(${glsl(band.fromM)},${glsl(band.toM)},d)`)
    .join('+')});
}`;

/**
 * Air over the last degree of sea below the skyline. `grazing` is the eye's height over its distance
 * to the water: the veil above works by distance, which a low camera compresses into a few pixels.
 */
export function skylineVeil(grazing: number): number {
  return look.skyline.strength * (1 - ramp(0, look.skyline.fromSlope, grazing));
}

/** The same skyline for the vertex shader. */
export const skylineVeilGLSL = `float skylineVeil(float grazing){
  return ${glsl(look.skyline.strength)}*(1.-smoothstep(0.,${glsl(look.skyline.fromSlope)},grazing));
}`;
