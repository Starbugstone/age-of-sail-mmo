import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { courseChevrons, courseLook } from './courseLight';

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

  it('thins out with distance, so a long course stays a few dozen chevrons', () => {
    expect(courseChevrons({ from, mark: { x: from.x + 6000, z: from.z }, reachM: 6000 }).length).toBeLessThan(80);
  });

  it('shows nothing at the mark', () => {
    expect(courseChevrons({ from, mark: { x: from.x + 10, z: from.z }, reachM: 6000 })).toEqual([]);
    expect(courseChevrons({ from, mark: from, reachM: 6000 })).toEqual([]);
  });
});
