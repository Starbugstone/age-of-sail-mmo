import { describe, expect, it } from 'vitest';
import { angleDelta, beaufort, compassPoint, headingToVector, vectorToHeading, wrapAngle } from './math';

describe('angle conventions', () => {
  it('measures headings clockwise from north', () => {
    const east = headingToVector(Math.PI / 2);
    expect(east.x).toBeCloseTo(1);
    expect(east.z).toBeCloseTo(0);
    expect(vectorToHeading(0, 1)).toBeCloseTo(0);
    expect(vectorToHeading(1, 0)).toBeCloseTo(Math.PI / 2);
    expect(vectorToHeading(-1, 0)).toBeCloseTo((3 * Math.PI) / 2);
  });

  it('wraps and takes the short way round', () => {
    expect(wrapAngle(-Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2);
    expect(angleDelta(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2);
  });

  it('labels compass points and Beaufort force', () => {
    expect(compassPoint((315 * Math.PI) / 180)).toBe('NW');
    expect(beaufort(0.2)).toBe(0);
    expect(beaufort(6.5)).toBe(4);
    expect(beaufort(40)).toBe(12);
  });
});
