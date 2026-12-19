import { expect, it } from 'vitest';
import { mobileWaypoints } from './mobileWaypoints';

it('keeps the active and final course badges clear of a ship and a crowded harbour', () => {
  const points = [
    { x: 60, y: 120 },
    { x: 61, y: 119 },
    { x: 105, y: 170 },
    { x: 114, y: 170 },
    { x: 231, y: 299 },
    { x: 230, y: 300 },
  ];
  const frame = mobileWaypoints(points, points[0]!, [{ l: 224, r: 302, t: 290, b: 310 }], 360, 610);
  expect([...frame.keys()]).toEqual([0, 5, 2]);
  expect(frame.get(0)).toEqual({ x: 60, y: 95 });
  expect(frame.get(5)).toEqual({ x: 230, y: 275 });
  expect(points[0]).toEqual({ x: 60, y: 120 });
});

it('restores all numbers on zoom and leaves off-chart stops out of view', () => {
  const points = [
    { x: -90, y: 15 },
    { x: 52, y: 20 },
    { x: 79, y: 54 },
    { x: 140, y: 128 },
  ];
  const frame = mobileWaypoints(points, { x: -100, y: 0 }, [], 310, 290);
  expect([...frame.keys()].sort()).toEqual([1, 2, 3]);
  expect(frame.get(2)).toEqual(points[2]);
});
