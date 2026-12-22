import { expect, it } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { pointsOfInterest } from './pointsOfInterest';
import { boundFor } from './bound';
import { sightMarks, sightSpanM } from './sights';

const light = pointsOfInterest.find((p) => p.id === 'planier')!;
const over =
  (centre: Vec2, spanM: number, w = 900, h = 600) =>
  (p: Vec2) => ({ x: w / 2 + ((p.x - centre.x) * w) / spanM, y: h / 2 - ((p.z - centre.z) * w) / spanM });

it('names a light close in and leaves the whole sea to the ports', () => {
  const near = sightMarks(40000, 900, 600, over(light.pos, 40000));
  expect(near.find((m) => m.place === light)).toMatchObject({ x: 450, y: 300, name: light.name });
  expect(near.find((m) => m.place === light)!.title).toBe(`${light.name} · Lighthouse`);
  const far = sightMarks(400000, 900, 600, over(light.pos, 400000));
  expect(far.some((m) => m.place === light)).toBe(true);
  expect(far.every((m) => !m.name)).toBe(true);
  expect(sightMarks(sightSpanM + 1, 900, 600, over(light.pos, sightSpanM + 1))).toEqual([]);
});

it('stands beside a port name, never on it, and never on another mark', () => {
  const label = { l: 440, r: 520, t: 290, b: 310 };
  const beside = sightMarks(400000, 900, 600, over(light.pos, 400000), [label]).find((m) => m.place === light)!;
  expect([beside.x, beside.y]).toEqual([450, 276]);
  for (const place of pointsOfInterest) {
    const marks = sightMarks(400000, 900, 600, over(place.pos, 400000));
    for (const [i, a] of marks.entries())
      for (const b of marks.slice(i + 1))
        expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(24);
  }
});

it('keeps the chosen place on the chart when there is no room', () => {
  const full = [{ l: 0, r: 900, t: 0, b: 600 }];
  expect(sightMarks(400000, 900, 600, over(light.pos, 400000), full)).toEqual([]);
  expect(sightMarks(400000, 900, 600, over(light.pos, 400000), full, light.id).map((m) => m.place)).toEqual([light]);
});

it('is what the helm says a course set for it is bound for', () => {
  const ship = {
    following: null,
    contacts: [],
    bank: { name: '', x: 0, z: 0 },
    offshoreBank: { name: '', x: 0, z: 0 },
  };
  for (const place of pointsOfInterest) {
    const bound = boundFor({ ...ship, legs: [{ x: 9, z: 9 }, { ...place.approach }] } as never);
    expect(bound).toEqual({ name: place.name, town: null });
  }
});

it('says in the label what the captain knows of the needs of a place', () => {
  const needs = (id: string) =>
    id === light.id ? { state: 'short' as const, short: 'short of grain', text: '' } : undefined;
  const marks = sightMarks(40000, 900, 600, over(light.pos, 40000), [], undefined, needs);
  const mark = marks.find((m) => m.place === light)!;
  expect(mark.title).toBe(`${light.name} · Lighthouse · short of grain`);
  expect(mark.needs?.state).toBe('short');
  expect(marks.filter((m) => m !== mark).every((m) => !m.needs)).toBe(true);
});
