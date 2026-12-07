import { isInNoGoSector } from '@aos/contracts';
import { describe, expect, it } from 'vitest';
import {
  bearingLabel,
  canvasBearingRotation,
  dialPoint,
  noGoSectorPath,
  pointOfSail,
  relativeBearing,
  svgBearingRotation,
  windToBearing,
} from './navigation';

const rad = (deg: number): number => (deg * Math.PI) / 180;

describe('north-up compass', () => {
  it.each([
    [0, 0, '000° N'],
    [90, 90, '090° E'],
    [180, 180, '180° S'],
    [270, -90, '270° W'],
    [359.8, -0.2, '000° N'],
    [360, 0, '000° N'],
    [-45, -45, '315° NW'],
  ])('draws the heading %s° without rotating the rose', (heading, rotation, label) => {
    expect(svgBearingRotation(rad(heading))).toBeCloseTo(rotation);
    expect(bearingLabel(rad(heading))).toBe(label);
  });

  it('uses clockwise SVG degrees and Canvas radians in the right/down screen plane', () => {
    expect(canvasBearingRotation(rad(90))).toBeCloseTo(Math.PI / 2);
    expect(svgBearingRotation(rad(90))).toBe(90);
    expect(dialPoint(0, 10)).toEqual({ x: 0, y: -10 });
    expect(dialPoint(rad(90), 10).x).toBeCloseTo(10);
    expect(dialPoint(rad(270), 10).x).toBeCloseTo(-10);
  });

  it('converts northwesterly wind into a southeast flow arrow; its tail stays northwest', () => {
    const from = rad(315);
    const to = windToBearing(from);
    expect(to).toBeCloseTo(rad(135));
    expect(dialPoint(from, 10).x).toBeLessThan(0);
    expect(dialPoint(from, 10).y).toBeLessThan(0);
    expect(dialPoint(to, 10).x).toBeGreaterThan(0);
    expect(dialPoint(to, 10).y).toBeGreaterThan(0);
    expect(windToBearing(rad(180))).toBe(0);
  });

  it('keeps relative bearings signed across north', () => {
    expect(relativeBearing(rad(359), rad(1))).toBeCloseTo(rad(2));
    expect(relativeBearing(rad(1), rad(359))).toBeCloseTo(rad(-2));
    expect(relativeBearing(rad(90), rad(90))).toBe(0);
  });

  it('draws the no-go sector around wind FROM across north', () => {
    expect(noGoSectorPath(0, 0, 10)).toBe('');
    const path = noGoSectorPath(0, rad(35), 10);
    expect(path).toContain('A 10 10 0 0 1 0 -10');
    expect(path).toMatch(/^M 0 0 L -.+ -.+ Z$/);
    expect(isInNoGoSector(rad(0), rad(325), rad(35))).toBe(true);
    expect(isInNoGoSector(rad(0.01), rad(325), rad(35))).toBe(false);
  });

  it.each([
    [0, 'In irons'],
    [35, 'In irons'],
    [35.001, 'Close-hauled'],
    [74.999, 'Close-hauled'],
    [75, 'Beam reach'],
    [90, 'Beam reach'],
    [104.999, 'Beam reach'],
    [105, 'Broad reach'],
    [149.999, 'Broad reach'],
    [150, 'Running'],
    [180, 'Running'],
  ])('classifies %s° off the wind on both tacks', (offset, point) => {
    expect(pointOfSail(rad(350 + offset), rad(350), rad(35))).toBe(point);
    expect(pointOfSail(rad(350 - offset), rad(350), rad(35))).toBe(point);
  });
});
