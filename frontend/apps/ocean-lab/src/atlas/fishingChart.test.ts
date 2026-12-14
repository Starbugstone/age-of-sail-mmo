import { expect, it } from 'vitest';
import { fishingGrounds } from './fishing';
import { fishingMarks } from './fishingChart';
import type { Vec2 } from '@aos/contracts';

function layout(center: Vec2, span: number, ms: number) {
  const scale = 960 / span;
  return fishingMarks(span, 960, 600, ms, (p) => ({
    x: 480 + (p.x - center.x) * scale,
    y: 300 - (p.z - center.z) * scale,
  }));
}

it('keeps the 100 m circle at the daily ground, with the button clear of a ship on top', () => {
  for (const ms of [0, 86400000, 172800000]) {
    const center = fishingGrounds(ms).find((p) => p.port === 'gn-3164603')!;
    const marks = layout(center, 12000, ms);
    const venice = marks.find((m) => m.bank.port === center.port)!;
    expect(venice).toMatchObject({ bank: center, x: 480, y: 300, radius: 8, count: 1 });
    expect(Math.abs(venice.top - 300)).toBeGreaterThan(28);
  }
});
it('keeps the grounds beyond 50 km and groups them on the basin chart', () => {
  const center = fishingGrounds(0)[0]!;
  const regional = layout(center, 100000, 0);
  expect(regional.some((m) => m.bank === center)).toBe(true);
  const all = layout({ x: 0, z: 0 }, 6000000, 0);
  expect(all.reduce((sum, m) => sum + m.count, 0)).toBe(fishingGrounds(0).length);
  expect(all.length).toBeLessThan(60);
});

it('keeps fishing badges clear of town names', () => {
  const bank = fishingGrounds(0)[0]!;
  const marks = fishingMarks(12000, 960, 600, 0, (p) => (p === bank ? { x: 480, y: 300 } : { x: -1, y: -1 }), [
    { l: 470, r: 530, t: 315, b: 348 },
  ]);
  expect(marks[0]!.top).toBeLessThan(300);
});
