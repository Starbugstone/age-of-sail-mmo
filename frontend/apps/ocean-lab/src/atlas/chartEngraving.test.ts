import { describe, expect, it } from 'vitest';
import { crosses } from './chartLabels';
import { seaNames } from './chartNames';
import { ChartRelief, hachures, type Hachure } from './chartRelief';
import { saleOf, sales } from './chartSales';
import { fieldPx, shoreDistance, shoreline } from './shoreDistance';

describe('the distance to the shore', () => {
  it('stays within 3% of the true distance round an island, on both sides of the shore', () => {
    const n = 121,
      mid = 60,
      r = 12;
    const mask = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        mask[4 * (y * n + x) + 3] = 255 * Math.max(0, Math.min(1, r + 0.5 - Math.hypot(x - mid, y - mid)));
    const sea = new Uint16Array(n * n),
      land = new Uint16Array(n * n);
    shoreDistance(mask, n, n, sea, land, 40);
    const px = (v: number) => (v - shoreline) / fieldPx;
    for (const angle of [0, 0.4, 0.9, 1.3, 2.2, 4]) {
      const x = Math.round(mid + 40 * Math.cos(angle)),
        y = Math.round(mid + 40 * Math.sin(angle));
      const truth = Math.hypot(x - mid, y - mid) - r;
      expect(Math.abs(px(sea[y * n + x]!) - truth)).toBeLessThan(truth * 0.03 + 0.4);
    }
    expect(px(land[mid * n + mid]!)).toBeCloseTo(r, 0);
    expect(px(sea[0]!)).toBe(40);
  });
});

describe('hachures', () => {
  const ridge = { at: (x: number) => Math.max(0, 1500 - Math.abs(x) * 0.12) };
  const engrave = (cornerX: number) => {
    const strokes: Hachure[] = [];
    hachures(ridge, { x: cornerX, z: 0 }, 200, 300, 100, (s) => strokes.push(s));
    return strokes;
  };
  it('hang from the ridge and run downhill, heavier on the side away from the light', () => {
    const strokes = engrave(-30000);
    expect(strokes.length).toBeGreaterThan(50);
    const weight = (s: Hachure) => Math.hypot(s[2] - s[0], s[3] - s[1]);
    const mean = (list: Hachure[]) => list.reduce((sum, s) => sum + weight(s), 0) / list.length;
    const east = strokes.filter((s) => s[0] > 160),
      west = strokes.filter((s) => s[0] < 140);
    expect(east.every((s) => s[4] > s[0])).toBe(true);
    expect(west.every((s) => s[4] < s[0])).toBe(true);
    expect(mean(east)).toBeGreaterThan(1.3 * mean(west));
  });
  it('keep their place on the ground when the sheet moves', () => {
    const shift = 7;
    const near = (list: Hachure[]) => list.map((s) => s[4]).filter((x) => x > 100 && x < 200);
    const moved = near(
      engrave(-30000 + shift * 200).map((s) => s.map((v, i) => (i % 2 ? v : v + shift)) as unknown as Hachure),
    );
    const first = near(engrave(-30000));
    for (const x of first.slice(0, 40)) expect(Math.min(...moved.map((m) => Math.abs(m - x)))).toBeLessThan(0.01);
  });
  it('leave the plains bare', () => {
    const strokes: Hachure[] = [];
    hachures({ at: () => 90 }, { x: 0, z: 0 }, 200, 300, 100, (s) => strokes.push(s));
    expect(strokes).toHaveLength(0);
  });
});

it('reads the survey in metres, land above and water below', () => {
  const grid = new Uint8Array(2641 * 1081).fill(160 + 30);
  const relief = new ChartRelief(grid);
  expect(relief.at(0, 0, 1700)).toBeCloseTo(-900);
  expect(new ChartRelief(grid.fill(40)).at(5000, 5000, 20000)).toBeCloseTo(400);
});

it('names the whole sea from afar and its parts nearer to', () => {
  const project = () => ({ x: 400, y: 300 });
  const count = (degree: number) => seaNames(degree / 87700, project, 800, 600).length;
  expect(count(24)).toBeGreaterThan(0);
  expect(count(50)).toBeGreaterThan(count(24));
  for (const { letters } of seaNames(100 / 87700, project, 800, 600))
    for (const [i, a] of letters.slice(1).entries())
      expect(Math.hypot(a.x - letters[i]!.x, a.y - letters[i]!.y)).toBeGreaterThan(5);
});

describe('what the hold fetches', () => {
  const quote = (sell: number) => ({ buy: sell + 100, sell }) as never;
  const entry = (goods: object) => ({ observedAt: 0, source: 'docked', goods }) as never;
  const book = {
    serverTimeMs: 0,
    entries: { a: entry({ grain: quote(930), salt: quote(400) }), b: entry({ grain: quote(700) }), c: entry({}) },
  };
  it('names each port’s best good for this cargo and marks the port that pays most', () => {
    const found = sales(book, { grain: 2, salt: 10 }, '');
    expect(saleOf(found, 'a')).toEqual({ text: 'Best · ' + 'Salt 4.00', best: true });
    expect(saleOf(found, 'b')).toEqual({ text: 'Grain 7.00', best: false });
    expect(saleOf(found, 'c')).toBeUndefined();
  });
  it('answers for a good being looked for instead of the hold, and says nothing for an empty hold', () => {
    expect(saleOf(sales(book, { salt: 1 }, 'grain'), 'a')!.text).toBe('Best · Grain 9.30');
    expect(sales(book, {}, '').ports.size).toBe(0);
    expect(sales(undefined, { grain: 1 }, '').best).toBeUndefined();
  });
});

it('knows a course that runs through a name from one that passes beside it', () => {
  const name = { l: 10, r: 60, t: 10, b: 25 };
  expect(crosses({ x: 0, y: 0 }, { x: 80, y: 40 }, name)).toBe(true);
  expect(crosses({ x: 30, y: 15 }, { x: 40, y: 18 }, name)).toBe(true);
  expect(crosses({ x: 0, y: 30 }, { x: 80, y: 30 }, name)).toBe(false);
  expect(crosses({ x: 0, y: 0 }, { x: 8, y: 80 }, name)).toBe(false);
  expect(crosses({ x: 0, y: 17 }, { x: 5, y: 17 }, name)).toBe(false);
});
