/** The lamps along the water, laid on it as the broken paths of light a mirror would show.
 * Medium and Low draw these in place of the mirror of High.
 * Nothing here loads Babylon: the terrain worker gathers them. */

/** Four corners per path. Offsets are from the middle of the tile. */
export interface WaterImages {
  /** x, sea level, z. */
  feet: Float32Array;
  /** Height of the lamp, then strength. */
  shapes: Float32Array;
  /** Across from -1 to 1, then 0 at the foot and 1 at the tip. */
  corners: Int8Array;
}

type DepthAt = (x: number, z: number) => number;

/** Where the sea is, twice over: close to the middle of the tile, then coarser and out to every port whose lamps show. */
export interface Bed {
  /** Two bytes a post, `near` then `far`. 128 is the waterline and each metre of depth counts 32. */
  posts: Uint8Array;
}
/** Posts along one side, and half the width of each square in metres. */
export const bed = { side: 257, nearM: 1024, farM: 3072, perM: 32 };

export function soundBed(depthAt: DepthAt): Bed {
  const { side, nearM, farM, perM } = bed;
  const posts = new Uint8Array(side * side * 2);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++)
      for (const [k, half] of [nearM, farM].entries()) {
        const at = (n: number) => ((2 * n) / (side - 1) - 1) * half;
        const depth = 128 + perM * depthAt(at(i), at(j));
        posts[2 * (j * side + i) + k] = Math.min(255, Math.max(0, Math.round(depth)));
      }
  return { posts };
}

/** Metres from the eye at which a light has faded from the water. */
export const seenM = 2600;

/** Metres from the water at which a lamp still shows on it, and the strongest lamps drawn. */
const inland = 170,
  most = 160;

/** Whether there is water within reach, looking eight ways. */
function byWater(x: number, z: number, depthAt: DepthAt) {
  for (let far = 12; far <= inland; far *= 1.55)
    for (let k = 0; k < 8; k++)
      if (depthAt(x + far * Math.sin((k * Math.PI) / 4), z + far * Math.cos((k * Math.PI) / 4)) > 0.4) return true;
  return false;
}

/**
 * @param lamps x, height, z and power of each, one after the other
 * @param depthAt metres of water, negative on land
 * @param calmAt 1 in a sheltered harbour, 0 on an open coast
 */
export function waterImages(
  lamps: Float32Array,
  depthAt: DepthAt,
  calmAt: (x: number, z: number) => number,
): WaterImages {
  const paths: { x: number; z: number; top: number; strength: number }[] = [];
  for (let i = 0; i < lamps.length; i += 4) {
    const [x, top, z, power] = lamps.slice(i, i + 4) as unknown as [number, number, number, number];
    if (byWater(x, z, depthAt)) paths.push({ x, z, top, strength: power * (0.45 + 0.55 * calmAt(x, z)) });
  }
  paths.sort((a, b) => b.strength - a.strength).splice(most);
  return {
    feet: new Float32Array(paths.flatMap(({ x, z }) => [x, 0, z, x, 0, z, x, 0, z, x, 0, z])),
    shapes: new Float32Array(paths.flatMap(({ top, strength: s }) => [top, s, top, s, top, s, top, s])),
    corners: new Int8Array(paths.flatMap(() => [-1, 0, 1, 0, 1, 1, -1, 1])),
  };
}
