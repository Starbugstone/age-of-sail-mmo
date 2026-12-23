import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import sky from '@shared/data/ocean/sky.json';
import { daylight, lampBrightness, sailingHour } from './daylight';
import { SkyPalette } from './skyPalette';
import { horizonGLSL, skyAir, skyGLSL } from './skyShader';
import { solarDirection } from './sky';
import { waterFragment } from './waterShader';

const colours = (sunY: number, overcast = 0, day = 1, haze = 0.3) => {
  const palette = new SkyPalette();
  palette.update(sunY, day, overcast, haze, 0.5, false, new Vector3(0.21, 0.25, 0.28));
  return palette;
};
const rgb = (v: Vector3) => [v.x, v.y, v.z];
const luma = (c: readonly number[]) => 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!;

it('shares one air gradient between the dome and the water', () => {
  expect(horizonGLSL).toMatch(/^#define AOS_SKY_AIR$/m);
  expect(skyGLSL).toContain(horizonGLSL);
  expect(waterFragment).toContain('vec3 skyAir(vec3 airHorizon, float elevation)');
});

describe('the colours of the air', () => {
  it('starts at the horizon and deepens to the zenith at noon', () => {
    const noon = colours(0.9);
    const low = rgb(noon.low);
    expect(skyAir(low, rgb(noon.mid), rgb(noon.high), 0)).toEqual(low);
    expect(skyAir(low, rgb(noon.mid), rgb(noon.high), -0.5)).toEqual(low);
    let last = luma(low);
    for (let e = 0.02; e <= 1; e += 0.02) {
      const next = luma(skyAir(low, rgb(noon.mid), rgb(noon.high), e));
      expect(next).toBeLessThan(last);
      last = next;
    }
    const top = skyAir(low, rgb(noon.mid), rgb(noon.high), 1);
    expect(top[2]!).toBeGreaterThan(3 * top[0]!);
  });

  it('burns orange under a setting sun, stays cool opposite it, and is dark blue at night', () => {
    const dusk = colours(0.02);
    expect(dusk.sun.x).toBeGreaterThan(2.5 * dusk.sun.z);
    expect(dusk.low.z).toBeGreaterThan(0.8 * dusk.low.x);
    const night = colours(-0.6, 0, 0);
    expect(luma(rgb(night.low))).toBeLessThan(0.12);
    expect(night.high.z).toBeGreaterThan(night.high.x);
  });

  it('changes without a step as the sun crosses the sky and as a front closes in', () => {
    for (const path of [
      (u: number) => colours(-0.5 + 1.5 * u, 0.1),
      (u: number) => colours(0.4, u),
      (u: number) => colours(0.4, 0.1, 1, u),
    ]) {
      let last = path(0),
        least = 1,
        step = 0;
      for (let i = 1; i <= 600; i++) {
        const next = path(i / 600);
        for (const tone of ['low', 'sun', 'mid', 'high', 'lit', 'shade', 'glow'] as const)
          for (const [c, v] of rgb(next[tone]).entries()) {
            least = Math.min(least, v);
            step = Math.max(step, Math.abs(v - rgb(last[tone])[c]!));
          }
        last = next;
      }
      expect(least).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.03);
    }
  });

  it('orders the palette by the height of the sun', () => {
    const heights = sky.palette.map((key) => key.y);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
  });
});

it('wraps the sailing clock continuously and keeps paused or stepped lighting deterministic', () => {
  expect(sailingHour(17.5, 0)).toBe(17.5);
  expect(sailingHour(23.5, 90)).toBe(0.5);
  expect(sailingHour(17.5, 2160)).toBe(17.5);
  const sun = new Vector3();
  let day = 0,
    glow = 1;
  for (let second = 0; second <= 2160; second++) {
    solarDirection(sailingHour(0, second), sun);
    const next = daylight(sun.y),
      lamp = lampBrightness(sun.y, 0.08);
    expect(Math.abs(next - day)).toBeLessThan(0.02);
    expect(Math.abs(lamp - glow)).toBeLessThan(0.03);
    day = next;
    glow = lamp;
  }
  expect(lampBrightness(0.6, 0.95)).toBeGreaterThan(lampBrightness(0.6, 0.08));
});
