import { describe, expect, it } from 'vitest';
import {
  describeEvent,
  describePoint,
  eventsAt,
  moveCursor,
  pointAt,
  priceScale,
  project,
  shapeHistory,
  stepPath,
  summarise,
  type History,
} from './priceHistory';

const tickMs = 1_800_000;
const from = 984_000;
function history(points: History['points'], opening = { buy: 186, sell: 168, recorded: false }): History {
  return {
    port: 'gn-3164603',
    commodity: 'grain',
    ports: 1,
    tickMs,
    from,
    opening,
    points,
    live: { tick: from + 10, atMs: (from + 10) * tickMs + 120_000, buy: 190, sell: 171 },
  };
}
const at = (tick: number) => tick * tickMs;

describe('price history chart data', () => {
  it('opens the window, marks observed trades apart from projections and ends at the live price', () => {
    const shaped = shapeHistory(
      history([
        { tick: from + 2, atMs: at(from + 2), buy: 200, sell: 181, bought: 40, sold: 0 },
        { tick: from + 3, atMs: at(from + 3), buy: 195, sell: 176, bought: 0, sold: 0 },
        { tick: from + 6, atMs: at(from + 6), buy: 180, sell: 163, bought: 0, sold: 12 },
      ]),
    );
    expect(shaped.points.map((p) => p.kind)).toEqual(['opening', 'traded', 'projected', 'traded', 'live']);
    expect(shaped.points[0]).toMatchObject({ atMs: at(from), buy: 186, sell: 168 });
    expect(shaped.points.at(-1)).toMatchObject({ atMs: at(from + 10) + 120_000, buy: 190, sell: 171 });
    expect(shaped).toMatchObject({ startMs: at(from), low: 163, high: 200, maxVolume: 40, traded: 52 });
  });

  it('drops the opening price when the first sample sits at the window start', () => {
    const shaped = shapeHistory(history([{ tick: from, atMs: at(from), buy: 200, sell: 181, bought: 0, sold: 0 }]));
    expect(shaped.points.map((p) => p.kind)).toEqual(['projected', 'live']);
  });

  it('draws a flat line from the default when the line never moved', () => {
    const shaped = shapeHistory({ ...history([]), live: { tick: from + 3, atMs: at(from + 3), buy: 186, sell: 168 } });
    expect(shaped.points.map((p) => [p.kind, p.buy])).toEqual([
      ['opening', 186],
      ['live', 186],
    ]);
    const box = { width: 400, height: 200, left: 40, right: 10, top: 10, bottom: 30 };
    const { x, y } = project(shaped, box);
    expect(stepPath(shaped.points, 'buy', x, y)).toBe('M40 ' + y(186) + 'H390V' + y(186));
  });

  it('holds each price until the next sample (step after)', () => {
    const shaped = shapeHistory(
      history([{ tick: from + 5, atMs: at(from + 5), buy: 220, sell: 200, bought: 1, sold: 0 }]),
    );
    const box = { width: 1000, height: 300, left: 0, right: 0, top: 0, bottom: 0 };
    const { x, y } = project(shaped, box);
    const end = shaped.endMs - shaped.startMs;
    const mid = Math.round(((at(from + 5) - at(from)) / end) * 10000) / 10;
    expect(stepPath(shaped.points, 'sell', x, y)).toBe('M0 ' + y(168) + 'H' + mid + 'V' + y(200) + 'H1000V' + y(171));
    expect(y(168)).toBeGreaterThan(y(200));
  });

  it('keeps every price inside a whole-soldo axis with headroom', () => {
    for (const [low, high] of [
      [163, 200],
      [5, 5],
      [9_800, 12_400],
      [1, 3],
    ] as const) {
      const s = priceScale(low, high);
      expect(s.min).toBeLessThan(low);
      expect(s.max).toBeGreaterThan(high);
      expect(s.min).toBeGreaterThanOrEqual(0);
      expect(s.values.length).toBeGreaterThanOrEqual(2);
      expect(s.values.length).toBeLessThanOrEqual(8);
      expect(s.values.every((v) => Number.isInteger(v))).toBe(true);
    }
  });

  it('describes points and the window in words, not colour', () => {
    const shaped = shapeHistory(
      history([{ tick: from + 2, atMs: at(from + 2), buy: 200, sell: 181, bought: 40, sold: 5 }]),
    );
    expect(describePoint(shaped.points[1]!, 'UTC')).toBe(
      'Mon 01:00 · Traded · Buy 2.00 · Sell 1.81 · 40 bought, 5 sold',
    );
    expect(describePoint(shaped.points[0]!, 'UTC')).toBe('Mon 00:00 · Opening price · Buy 1.86 · Sell 1.68');
    expect(describePoint(shaped.points.at(-1)!, 'UTC')).toMatch(/Live price now · Buy 1\.90 · Sell 1\.71$/);
    expect(summarise(shaped)).toBe(
      'Buy 1.86 → 1.90 (+2.2%) · Sell 1.68 → 1.71 (+1.8%) · Range 1.68–2.00 · 45 units traded · over 1 day',
    );
  });

  it('moves the keyboard cursor within the points and finds the step under the pointer', () => {
    expect(moveCursor(3, 'ArrowLeft', 5)).toBe(2);
    expect(moveCursor(4, 'ArrowRight', 5)).toBe(4);
    expect(moveCursor(2, 'PageUp', 5)).toBe(0);
    expect(moveCursor(0, 'End', 5)).toBe(4);
    expect(moveCursor(2, 'Enter', 5)).toBeNull();
    const shaped = shapeHistory(
      history([{ tick: from + 2, atMs: at(from + 2), buy: 200, sell: 181, bought: 0, sold: 0 }]),
    );
    expect(pointAt(shaped.points, at(from + 1))).toBe(0);
    expect(pointAt(shaped.points, at(from + 2))).toBe(1);
    expect(pointAt(shaped.points, at(from + 99))).toBe(2);
  });

  it('clips regional events to the window, numbers them and names them in words', () => {
    const event = (key: string, start: number, end: number, active: boolean) => ({
      key,
      kind: 'harvest-failure',
      label: 'Harvest failure',
      region: 'sicily',
      regionName: 'Sicily and Malta',
      commodity: 'grain',
      startMs: at(start),
      fullMs: at(start + 12),
      easeMs: at(end - 12),
      endMs: at(end),
      valuePercent: 30,
      targetPercent: -40,
      active,
    });
    const shaped = shapeHistory({
      ...history([{ tick: from + 4, atMs: at(from + 4), buy: 230, sell: 210, bought: 0, sold: 0 }]),
      events: [
        event('sicily/1/harvest-failure/grain/1-2', from - 40, from + 3, false),
        event('sicily/2/harvest-failure/grain/3-4', from + 4, from + 200, true),
        event('sicily/0/harvest-failure/grain/0-1', from - 90, from - 10, false),
        { key: 'malformed' },
      ],
    });
    expect(shaped.events.map((e) => [e.n, e.fromMs, e.toMs])).toEqual([
      [1, at(from), at(from + 3)],
      [2, at(from + 4), shaped.endMs],
    ]);
    expect(describeEvent(shaped.events[0]!, 'UTC')).toBe(
      '1 · Harvest failure · Sicily and Malta: prices +30%, supply −40% at full strength · Sun 04:00 to Mon 01:30',
    );
    expect(describeEvent(shaped.events[1]!, 'UTC')).toMatch(/^2 · .* · Mon 02:00, still in force$/);
    expect(eventsAt(shaped.events, at(from + 3)).map((e) => e.n)).toEqual([]);
    expect(describePoint(shaped.points[1]!, 'UTC', shaped.events)).toBe(
      'Mon 02:00 · Projected, no trades · Buy 2.30 · Sell 2.10 · Harvest failure (2)',
    );
    const box = { width: 400, height: 200, left: 40, right: 10, top: 10, bottom: 30 };
    expect(project(shaped, box).x(shaped.events[0]!.fromMs)).toBe(40);
  });

  it('draws no bands when the server sends no events', () => {
    expect(shapeHistory(history([])).events).toEqual([]);
  });
});
