import { expect, it } from 'vitest';
import { horizonGLSL } from './sky';

it('exports the sky gradient and its feature flag for the sea reflection shader', () => {
  expect(horizonGLSL).toMatch(/^#define AOS_SKY_AIR$/m);
  expect(horizonGLSL).toMatch(/vec3 skyAir\(vec3 airHorizon, float elevation\)\s*\{/);
});
