import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { courseChevrons, courseLook, courseSkipM } from './courseLight';

const from = { x: 1200, z: -800 };
const place = ({ x, z }: Vec2) => `${x.toFixed(3)},${z.toFixed(3)}`;

describe('the course on the water', () => {
  it('runs straight from the ship to the mark, clear of the bow and of the ring', () => {
    const mark = { x: 2142, z: -1625 };
    const length = Math.hypot(942, 825);
    const chevrons = courseChevrons({ from, mark, reachM: 6000 });
    expect(chevrons.length).toBeGreaterThan(10);
    for (const c of chevrons) {
      const along = ((c.x - from.x) * 942 - (c.z - from.z) * 825) / length;
      expect(Math.hypot(c.x - from.x, c.z - from.z)).toBeCloseTo(along, 6);
      expect(along).toBeGreaterThan(courseLook.startM[0]);
      expect(along).toBeLessThan(length - 8);
    }
  });

  it('stays where it is on the water while the ship sails along it', () => {
    const mark = { x: from.x, z: from.z + 900 };
    const at = (sailed: number) => courseChevrons({ from: { x: from.x, z: from.z + sailed }, mark, reachM: 6000 });
    let before = at(0);
    for (let sailed = 0.25; sailed <= 400; sailed += 0.25) {
      const now = at(sailed);
      const was = new Map(before.map((c) => [place(c), c.strength]));
      const is = new Map(now.map((c) => [place(c), c.strength]));
      // Every chevron keeps its place; one that comes or goes does it by fading.
      for (const [key, strength] of is) expect(Math.abs(strength - (was.get(key) ?? 0))).toBeLessThan(0.06);
      for (const [key, strength] of was) if (!is.has(key)) expect(strength).toBeLessThan(0.06);
      before = now;
    }
  });

  it('ends at the reach for a far mark and still points the way', () => {
    const chevrons = courseChevrons({ from, mark: { x: from.x + 60_000, z: from.z }, reachM: 1500 });
    expect(chevrons.length).toBeGreaterThan(10);
    expect(Math.max(...chevrons.map((c) => c.x - from.x))).toBeLessThanOrEqual(1500);
  });

  it('looks the same when the shader leaves out the far part of a long course', () => {
    const reachM = 6000;
    expect(courseSkipM(9000, reachM)).toBe(0);
    const length = 943_217.3,
      skip = courseSkipM(length, reachM);
    // What is left is short enough for 32-bit numbers, and the mark stays out of sight.
    expect(length - skip).toBeGreaterThanOrEqual(1.5 * reachM);
    expect(length - skip).toBeLessThan(40_000);
    expect(skip % courseLook.pulseM).toBe(0);
    const chevrons = (metres: number) =>
      courseChevrons({ from: { x: 0, z: 0 }, mark: { x: metres, z: 0 }, reachM }).map(
        (c) => `${c.x.toFixed(2)} ${c.strength.toFixed(4)}`,
      );
    expect(chevrons(length).length).toBeGreaterThan(20);
    expect(chevrons(length - skip)).toEqual(chevrons(length));
  });

  it('thins out with distance, so a long course stays a few dozen chevrons', () => {
    expect(courseChevrons({ from, mark: { x: from.x + 6000, z: from.z }, reachM: 6000 }).length).toBeLessThan(80);
  });

  it('shows nothing at the mark', () => {
    expect(courseChevrons({ from, mark: { x: from.x + 10, z: from.z }, reachM: 6000 })).toEqual([]);
    expect(courseChevrons({ from, mark: from, reachM: 6000 })).toEqual([]);
  });
});
