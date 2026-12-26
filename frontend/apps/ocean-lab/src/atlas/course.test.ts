import { describe, expect, it } from 'vitest';
import { vectorToHeading, type Vec2 } from '@aos/contracts';
import { courseMarks } from '../worldWaypoint';
import { activeLeg, editedPicks, isChosen, nextLeg, picksAhead, plotCourse, remainingStops, sameStops } from './course';

const ship = { x: 1200, z: -800 };

describe('plotted course', () => {
  it('sails a direct course as one final leg to the target', () => {
    const route = plotCourse(ship, [{ x: 2142, z: -1625 }]);
    expect(route.stops).toEqual([{ x: 2142, z: -1625 }]);
    expect(activeLeg(route)).toEqual({ stop: { x: 2142, z: -1625 }, final: true });
    expect(remainingStops(route)).toEqual([{ x: 2142, z: -1625 }]);
    expect(nextLeg(route)).toBeNull();
    expect(remainingStops(null)).toEqual([]);
  });

  it('accepts a planner that returns intermediate stops and advances through them', () => {
    let route = plotCourse(ship, [
      { x: 1500, z: -500 },
      { x: 3000, z: 0 },
    ]);
    expect(activeLeg(route)).toEqual({ stop: { x: 1500, z: -500 }, final: false });
    route = nextLeg(route)!;
    expect(activeLeg(route)).toEqual({ stop: { x: 3000, z: 0 }, final: true });
    expect(remainingStops(route)).toEqual([{ x: 3000, z: 0 }]);
  });

  it('detects progress through repeated stops even when the final waypoint stays the same', () => {
    const a = { x: 100, z: 200 };
    const b = { x: 500, z: 300 };
    const course = [a, b, a, b];
    expect(sameStops(course, course.slice(2))).toBe(false);
    expect(sameStops(course, [b, a, a, b])).toBe(false);
    expect(sameStops(course.slice(2), [a, { ...b, x: 500.0004 }])).toBe(true);
  });

  it('rejects a planner that returns no stops and copies the target', () => {
    expect(() => plotCourse(ship, [])).toThrow(RangeError);
    const target = { x: 1, z: 2 };
    expect(plotCourse(ship, [target]).stops[0]).not.toBe(target);
  });
});

describe('stops the captain chose', () => {
  const legs = [
    { x: 0, z: 0 },
    { x: 500, z: 0 },
    { x: 900, z: 40 },
  ];
  it('counts the end of the course and every pick, not the marks the pilot added', () => {
    expect(legs.map((_, i) => isChosen(legs, i, [{ x: 500.2, z: 0.1 }]))).toEqual([false, true, true]);
  });
  it('knows only the end of a course read back without its picks', () => {
    expect(legs.map((_, i) => isChosen(legs, i))).toEqual([false, false, true]);
  });
});

describe('in-world course arrows', () => {
  const water = () => true;

  it('point from the ship along the bearing to the waypoint', () => {
    const waypoint = { x: 2142, z: -1625 };
    const { marks, forward, distance } = courseMarks(ship, waypoint, 8, water);
    expect(distance).toBeCloseTo(Math.hypot(942, 825));
    expect(vectorToHeading(forward.x, forward.z)).toBeCloseTo(vectorToHeading(942, -825));
    expect(marks.length).toBeGreaterThan(10);
    for (const m of marks) {
      const along = (m.x - ship.x) * forward.x + (m.z - ship.z) * forward.z;
      const across = (m.x - ship.x) * forward.z - (m.z - ship.z) * forward.x;
      expect(Math.abs(across)).toBeLessThan(1e-6);
      expect(along).toBeGreaterThan(0);
      expect(along).toBeLessThan(distance);
    }
  });

  it('stop at the reach for a far waypoint and still name the direction', () => {
    const far = { x: ship.x + 60_000, z: ship.z };
    const { marks, end, distance } = courseMarks(ship, far, 24, water, 1500);
    expect(distance).toBe(60_000);
    expect(marks.length).toBeGreaterThan(10);
    expect(Math.max(...marks.map((m) => m.x - ship.x))).toBeLessThanOrEqual(1500);
    expect(end).toEqual({ x: ship.x + 1500, z: ship.z });
  });

  it('never paint over dry land', () => {
    const { marks } = courseMarks(ship, { x: ship.x, z: ship.z + 1000 }, 8, (_x, z) => z < ship.z + 400);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((m) => m.z < ship.z + 400)).toBe(true);
  });

  it('draw nothing when the ship is already at the mark', () => {
    expect(courseMarks(ship, { x: ship.x + 10, z: ship.z }, 1.8, water).marks).toEqual([]);
  });
});

describe('the marks of an edited course', () => {
  const [a, b, c, bend, moved] = [10, 20, 30, 15, 12].map((x) => ({ x: x * 100, z: 0 })) as [
    Vec2,
    Vec2,
    Vec2,
    Vec2,
    Vec2,
  ];
  it('stay in the order she sails them when one is dragged', () => {
    expect(editedPicks([a, b], [moved, b], 0, true, [a, b])).toEqual([moved, b]);
    expect(editedPicks([a, b, c], [a, moved, c], 1, true, [a, b, c])).toEqual([a, moved, c]);
  });
  it('gain a bend of the pilot’s that the captain moves, and leave the others out', () => {
    expect(editedPicks([a, bend, b], [a, moved, b], 1, true, [a, b])).toEqual([a, moved, b]);
    expect(editedPicks([a, bend, b], [moved, bend, b], 0, true, [a, b])).toEqual([moved, b]);
  });
  it('lose a mark that is taken out, and only that one', () => {
    expect(editedPicks([a, b, a, c], [b, a, c], 0, false, [a, b, a, c])).toEqual([b, a, c]);
  });
  it('keep the end of a course read back from the server', () => {
    expect(editedPicks([a, bend, b], [moved, bend, b], 0, true, [])).toEqual([moved, b]);
  });
});

describe('the marks still ahead', () => {
  const [a, b, c, bend] = [10, 20, 30, 15].map((x) => ({ x: x * 100, z: 0 })) as [Vec2, Vec2, Vec2, Vec2];
  it('leave out a call already made on a route that passes the place twice', () => {
    expect(picksAhead([a, b, a], [a, b, a])).toEqual([a, b, a]);
    expect(picksAhead([a, b, a], [b, a])).toEqual([b, a]);
    expect(picksAhead([a, b, a], [a])).toEqual([a]);
    expect(picksAhead([a, b, a, c], [bend, a, c])).toEqual([a, c]);
  });
  it('leave out the pilot’s own bends', () => {
    expect(picksAhead([a, b], [a, bend, b])).toEqual([a, b]);
    expect(picksAhead([a, b], [bend, b])).toEqual([b]);
  });
});
