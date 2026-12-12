import { expect, it } from 'vitest';
import { daylight, lampBrightness, sailingHour } from './daylight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { horizonGLSL, skyAir, skyGLSL, solarDirection } from './sky';

it('exports and uses the same base gradient in the dome and reflection shaders', () => {
  expect(horizonGLSL).toMatch(/^#define AOS_SKY_AIR$/m);
  expect(horizonGLSL).toMatch(/vec3 skyAir\(vec3 airHorizon, float elevation\)\s*\{/);
  expect(skyGLSL).toMatch(/vec3 air\s*=\s*skyAir\(airHorizon,\s*elevation\)/);
});

it('preserves the horizon and lifts the dusk zenith on the CPU reflection reference', () => {
  const air = [0.9, 0.7, 0.5];
  expect(skyAir(air, 0, 1, 1)).toEqual(air);
  expect(skyAir(air, -0.5, 1, 0)).toEqual(air);
  // Halfway through golden hour the clear zenith still has the daytime blue.
  const blue = skyAir(air, 1, 1, 0.55);
  expect(blue[2]! - blue[0]!).toBeGreaterThan(0.43);
  const checks = [
    [0.4, 1, 0],
    [0.4, 1, 1],
    [1, 0, 0],
  ];
  const expected = [
    [0.25245, 0.402476, 0.596257],
    [0.577967, 0.487929, 0.531418],
    [0.027838, 0.058558, 0.118118],
  ];
  for (const [i, [height, day, dusk]] of checks.entries()) {
    const rgb = skyAir(air, height!, day!, dusk!);
    for (const [ch, value] of rgb.entries()) expect(value).toBeCloseTo(expected[i]![ch]!, 3);
  }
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
