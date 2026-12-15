import { expect, it } from 'vitest';
import { fishingGrounds, FISHING_RADIUS_M, offshoreGrounds } from './fishing';
import { fishingMarks } from './fishingChart';
import type { Vec2 } from '@aos/contracts';

function layout(center: Vec2, span: number, ms: number) {
  const scale = 960 / span;
  return fishingMarks(span, 960, 600, ms, (p) => ({
    x: 480 + (p.x - center.x) * scale,
    y: 300 - (p.z - center.z) * scale,
  }));
}

it('keeps the coastal circle at the daily ground, with the button clear of a ship on top', () => {
  for (const ms of [0, 86400000, 172800000]) {
    const center = fishingGrounds(ms).find((p) => !p.offshore && p.port === 'gn-3164603')!;
    const marks = layout(center, 12000, ms);
    const venice = marks.find((m) => m.bank.id === center.id)!;
    expect(venice).toMatchObject({
      bank: center,
      x: 480,
      y: 300,
      radius: (FISHING_RADIUS_M * 960) / 12000,
      count: 1,
    });
    expect(Math.abs(venice.top - 300)).toBeGreaterThan(28);
  }
});

it('keeps offshore grounds and trolling lanes unclustered at regional scales and groups dense marks on overview', () => {
  const shoal = offshoreGrounds(0).find((g) => g.kind === 'shoal')!;
  const regional = layout(shoal, 120000, 0);
  const shoalMark = regional.find((m) => m.bank.id === shoal.id);
  expect(shoalMark).toBeDefined();
  expect(shoalMark!.count).toBe(1);
  expect(shoalMark!.radius).toBeCloseTo((shoal.radiusM * 960) / 120000, 5);

  const lane = offshoreGrounds(0).find((g) => g.kind === 'trolling-lane')!;
  const laneMarks = layout(lane, 120000, 0);
  const laneMark = laneMarks.find((m) => m.bank.id === lane.id);
  expect(laneMark?.x1).toBeTypeOf('number');
  expect(laneMark?.x2).toBeTypeOf('number');

  const all = layout({ x: 0, z: 0 }, 6000000, 0);
  expect(all.reduce((sum, m) => sum + m.count, 0)).toBe(fishingGrounds(0).length);
  expect(all.length).toBeLessThan(70);
});

it('keeps fishing badges clear of town names', () => {
  const bank = fishingGrounds(0).find((p) => !p.offshore)!;
  const marks = fishingMarks(12000, 960, 600, 0, (p) => (p === bank ? { x: 480, y: 300 } : { x: -1, y: -1 }), [
    { l: 470, r: 530, t: 315, b: 348 },
  ]);
  expect(marks[0]!.top).toBeLessThan(300);
});
