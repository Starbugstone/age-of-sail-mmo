import { clamp } from '@aos/contracts';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import sky from '@shared/data/ocean/sky.json';

const tones = ['low', 'sun', 'mid', 'high', 'lit', 'shade', 'glow'] as const;
type Tone = (typeof tones)[number];
type Rgb = readonly [number, number, number];
type Key = { readonly y: number } & Readonly<Record<Tone, Rgb>>;
const keys = sky.palette as unknown as readonly Key[];

const smooth = (from: number, to: number, x: number) => {
  const t = clamp((x - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The colours of the sky for one height of the sun. The shaders read them as uniforms (skyGLSL). */
export class SkyPalette {
  readonly low = new Vector3();
  readonly sun = new Vector3();
  readonly mid = new Vector3();
  readonly high = new Vector3();
  readonly lit = new Vector3();
  readonly shade = new Vector3();
  readonly glow = new Vector3();

  /** `rainHaze` is the colour everything takes at the end of sight in heavy rain. */
  update(
    sunY: number,
    day: number,
    overcast: number,
    haze: number,
    ember: number,
    morning: boolean,
    rainHaze: Vector3,
  ): void {
    let i = 1;
    while (i < keys.length - 1 && sunY > keys[i]!.y) i++;
    const a = keys[i - 1]!,
      b = keys[i]!;
    const t = clamp((sunY - a.y) / (b.y - a.y), 0, 1);
    for (const tone of tones) this[tone].set(...(a[tone].map((v, c) => v + (b[tone][c]! - v) * t) as unknown as Rgb));
    // A low sun burns deeper on some evenings. Dawn is rosier and cooler than dusk.
    const low = smooth(-0.2, -0.03, sunY) * (1 - smooth(0.1, 0.32, sunY));
    const rich = low * (ember - 0.5);
    const rose = low * Number(morning);
    this.sun.x *= 1 + 0.05 * rich;
    this.sun.y *= 1 - 0.16 * rich + 0.03 * rose;
    this.sun.z *= 1 - 0.3 * rich + 0.42 * rose;
    this.mid.x *= 1 + 0.2 * rich;
    this.lit.y *= 1 - 0.14 * rich + 0.03 * rose;
    this.lit.z *= 1 - 0.2 * rich + 0.3 * rose;
    // Summer haze pales the lower sky; rain-washed air is deep blue almost to the horizon.
    const pale = 0.55 * haze * smooth(0.02, 0.3, sunY);
    Vector3.LerpToRef(this.mid, this.low, pale, this.mid);
    this.low.x += 0.1 * pale;
    this.low.y += 0.02 * pale;
    // A closed deck takes the colour out of the air under it.
    const closed = smooth(0.05, 0.6, overcast);
    const light = 0.16 + 0.84 * day;
    const grey = (v: Vector3, r: number, g: number, bl: number, k: number) => {
      v.x += (r * light - v.x) * k;
      v.y += (g * light - v.y) * k;
      v.z += (bl * light - v.z) * k;
    };
    grey(this.low, 0.52, 0.575, 0.61, closed);
    grey(this.sun, 0.62, 0.63, 0.6, 0.85 * closed);
    grey(this.mid, 0.42, 0.48, 0.545, closed);
    grey(this.high, 0.3, 0.36, 0.44, closed);
    grey(this.shade, 0.4, 0.45, 0.5, closed);
    grey(this.lit, 0.82, 0.85, 0.87, 0.8 * closed);
    this.glow.scaleInPlace(1 - 0.85 * closed);
    const rain = smooth(0.55, 0.94, overcast);
    Vector3.LerpToRef(this.low, rainHaze, rain, this.low);
    Vector3.LerpToRef(this.sun, rainHaze, 0.85 * rain, this.sun);
    this.shade.scaleInPlace(1 - 0.12 * rain);
    this.lit.scaleInPlace(1 - 0.16 * rain);
  }
}
