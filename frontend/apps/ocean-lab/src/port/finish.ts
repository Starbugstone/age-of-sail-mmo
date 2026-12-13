import type { FloatArray } from '@babylonjs/core/types';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { portRandom } from './artMesh';

type Finish = 'twill' | 'grain';
const size = 256;

// Periodic washes of pigment. Each octave wraps on the same pair of edges.
function wash(random: () => number, step: number, strength: number, field: Float32Array) {
  const count = size / step;
  const knots = Float32Array.from({ length: count * count }, () => strength * (random() - 0.5));
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / step);
    const a = row * count,
      b = ((row + 1) % count) * count;
    const fy = (y % step) / step;
    for (let x = 0; x < size; x++) {
      const col = Math.floor(x / step),
        next = (col + 1) % count;
      const fx = (x % step) / step;
      const lo = knots[a + col]! * (1 - fx) + knots[a + next]! * fx;
      const hi = knots[b + col]! * (1 - fx) + knots[b + next]! * fx;
      const i = y * size + x;
      field[i] = field[i]! + lo * (1 - fy) + hi * fy;
    }
  }
}

function makePixels(finish: Finish) {
  const random = portRandom();
  const field = new Float32Array(size * size);
  const cloth = finish === 'twill';
  wash(random, 32, cloth ? 21 : 11, field);
  wash(random, 8, cloth ? 16 : 8, field);
  wash(random, 2, cloth ? 20 : 10, field);
  const yarn = Float32Array.from({ length: size * 2 }, () => 11 * (random() - 0.5));
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const twill = ((x + y * 2) & 7) < 4 ? 1 : -1;
      const thread = cloth ? 7 * twill + yarn[x]! + yarn[size + y]! : 0;
      const value = (cloth ? 226 : 237) + field[i]! + thread + (random() - 0.5) * (cloth ? 27 : 17);
      const warmth = cloth ? 0 : field[i]! * 0.29;
      pixels[4 * i] = value - warmth;
      pixels[4 * i + 1] = value;
      pixels[4 * i + 2] = value + warmth;
      pixels[4 * i + 3] = 255;
    }
  }
  return new Uint8Array(pixels.buffer);
}

// Only the pixel bytes survive a visit. Each scene owns its mipmapped textures.
const swatchPixels: Partial<Record<Finish, Uint8Array>> = {};

/** Two small, mipmapped swatches shared by the whole port. The weave belongs to the
 * garments. Skin, hide, hair and felt have a softer stipple with no woven repeat. */
export function swatch(scene: Scene, finish: Finish) {
  const name = 'Quay • ' + finish;
  const cached = scene.getTextureByName(name);
  if (cached) return cached;
  const pixels = (swatchPixels[finish] ??= makePixels(finish));
  const texture = RawTexture.CreateRGBATexture(pixels, size, size, scene, true);
  texture.name = name;
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.level = finish === 'twill' ? 1.1 : 1;
  texture.anisotropicFilteringLevel = 2;
  return texture;
}

// Project once on the bind pose so the weave follows the elbow and coat tails.
// Townsfolk share a single draw. Leave all face vertices on one neutral texel.
export function figureUVs(positions: FloatArray, finish: Finish, end = positions.length) {
  const scale = finish === 'twill' ? 4.65 : 6.1;
  const uv = new Float32Array((positions.length / 3) * 2);
  for (let i = 0, j = 0; i < end; i += 3) {
    const x = positions[i]!,
      y = positions[i + 1]!,
      z = positions[i + 2]!;
    // Turn the stipple around the temples instead of streaking across the cheek.
    if (finish === 'grain' && y > 1.53) {
      uv[j++] = 0.61 * Math.atan2(x, Math.abs(z - 0.01) + 0.009);
      uv[j++] = scale * y;
    } else {
      uv[j++] = scale * (x + 0.61 * z);
      uv[j++] = scale * (y - 0.34 * z);
    }
  }
  return uv;
}
