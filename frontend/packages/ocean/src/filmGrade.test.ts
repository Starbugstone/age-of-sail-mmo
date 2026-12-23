import { expect, it } from 'vitest';
import { filmGrade, filmGradeGLSL } from './filmGrade';
import { waterFragment } from './waterShader';

it('keeps black, rolls bright light off below white and never turns back', () => {
  expect(filmGrade([0, 0, 0])).toEqual([0, 0, 0]);
  let last = -1;
  for (let v = 0; v <= 4; v += 0.01) {
    const [r, g, b] = filmGrade([v, v, v]) as [number, number, number];
    expect(g).toBeGreaterThanOrEqual(last);
    expect(Math.max(g, b)).toBeLessThanOrEqual(1.01);
    expect(r).toBeLessThanOrEqual(1.04);
    last = g;
  }
  // The sun and a glint stay brighter than a white sail.
  expect(filmGrade([2, 2, 2])[1]! - filmGrade([0.9, 0.9, 0.9])[1]!).toBeGreaterThan(0.08);
});

it('keeps the middle of the scale, so ships and labels stay readable at night', () => {
  expect(filmGrade([0.5, 0.5, 0.5])[1]!).toBeCloseTo(0.5, 1);
  expect(filmGrade([0.12, 0.12, 0.12])[1]!).toBeGreaterThan(0.08);
});

it('grades every way out of the water shader', () => {
  const outputs = waterFragment.match(/gl_FragColor=vec4\([^;]*/g)!;
  expect(outputs.length).toBeGreaterThan(0);
  for (const output of outputs) expect(output).toContain('filmGrade(');
  expect(waterFragment).toContain(filmGradeGLSL);
});
