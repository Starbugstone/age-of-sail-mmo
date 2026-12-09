import { expect, it } from 'vitest';
import { horizonGLSL, skyAir, skyGLSL } from './sky';

it('exports and uses the same base gradient in the dome and reflection shaders', () => {
  expect(horizonGLSL).toMatch(/^#define AOS_SKY_AIR$/m);
  expect(horizonGLSL).toMatch(/vec3 skyAir\(vec3 airHorizon, float elevation\)\s*\{/);
  expect(skyGLSL).toMatch(/vec3 air\s*=\s*skyAir\(airHorizon,\s*elevation\)/);
});

it('preserves the horizon and lifts the dusk zenith on the CPU reflection reference', () => {
  const air = [0.9, 0.7, 0.5];
  expect(skyAir(air, 0, 1, 1)).toEqual(air);
  expect(skyAir(air, -0.5, 1, 0)).toEqual(air);
  const checks = [
    [0.4, 1, 0],
    [0.4, 1, 1],
    [1, 0, 0],
  ];
  const expected = [
    [0.25245, 0.402476, 0.596257],
    [0.593893, 0.498416, 0.529864],
    [0.027838, 0.058558, 0.118118],
  ];
  for (const [i, [height, day, dusk]] of checks.entries()) {
    const rgb = skyAir(air, height!, day!, dusk!);
    for (const [ch, value] of rgb.entries()) expect(value).toBeCloseTo(expected[i]![ch]!, 3);
  }
});
