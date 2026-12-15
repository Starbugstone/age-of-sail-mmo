import { expect, it } from 'vitest';
import { fishingGrounds, FISHING_RADIUS_M, nearestBank, offshoreGrounds } from './fishing';
import { fishingMarks } from './fishingChart';
import { ports } from './geography';
import type { Vec2 } from '@aos/contracts';

function layout(center: Vec2, span: number, ms: number) {
  const scale = 960 / span;
  return fishingMarks(span, 960, 600, ms, (p) => ({
    x: 480 + (p.x - center.x) * scale,
    y: 300 - (p.z - center.z) * scale,
  }));
}

it('leaves the Sète harbour inset clear and finds the active reef on the chart each day', () => {
  const sete = ports.find((port) => port.town.name === 'Sète')!;
  for (const ms of [0, 86400000, 172800000]) {
    expect(layout(sete.town.approach, 3400, ms)).toEqual([]);
    const reef = nearestBank(sete.town.approach, ms);
    expect(reef).toMatchObject({ port: sete.town.id, kind: 'reef', inside: false });
    const mark = layout(reef, 12000, ms).find((m) => m.bank.id === reef.id);
    expect(mark).toMatchObject({ x: 480, y: 300 });
  }
});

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
  const project = (p: Vec2) => (p === bank ? { x: 480, y: 300 } : { x: -10000, y: -10000 });
  const marks = fishingMarks(12000, 960, 600, 0, project, [{ l: 470, r: 530, t: 315, b: 348 }]);
  expect(marks[0]!.top).toBeLessThan(300);
  const busy = fishingMarks(4000000, 960, 600, 0, project, [{ l: 455, r: 505, t: 200, b: 400 }]);
  expect(busy[0]!.x).toBe(480);
  expect(Math.abs(busy[0]!.left - 480)).toBeGreaterThan(60);
});

it('fits a compact overview count between town names even when the first ground is offshore', () => {
  const marks = fishingMarks(4000000, 960, 600, 0, () => ({ x: 480, y: 300 }), [
    { l: 390, r: 444, t: 310, b: 365 },
    { l: 516, r: 580, t: 310, b: 365 },
  ]);
  expect(marks).toHaveLength(1);
  expect(marks[0]).toMatchObject({ left: 480, top: 334, count: fishingGrounds(0).length });
});
