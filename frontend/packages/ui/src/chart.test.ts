import type { ChartData } from '@aos/contracts';
import { describe, expect, it, vi } from 'vitest';
import { drawChart, placeLabels } from './chart';
import {
  boundedChartCentre,
  canvasToWorld,
  chartScale,
  panChart,
  worldToCanvas,
  zoomChartAt,
  type ChartView,
} from './chartView';

describe('chart projection', () => {
  const view: ChartView = { center: { x: 100, z: 200 }, spanM: 2000, rotationRad: 0.7 };

  it('puts north up and round-trips canvas ↔ world', () => {
    const north = worldToCanvas({ x: 100, z: 700 }, { ...view, rotationRad: 0 }, 400, 400);
    expect(north.x).toBeCloseTo(200);
    expect(north.y).toBeLessThan(200);
    const p = { x: 340, z: -55 };
    const c = worldToCanvas(p, view, 400, 300);
    const back = canvasToWorld(c.x, c.y, view, 400, 300);
    expect(back.x).toBeCloseTo(p.x, 6);
    expect(back.z).toBeCloseTo(p.z, 6);
  });
});

describe('chart navigation view', () => {
  const view: ChartView = { center: { x: 100, z: 200 }, spanM: 18520, rotationRad: 0 };

  it('draws the player marker tip along the projected course in a rotated view', () => {
    const rotated = { ...view, rotationRad: Math.PI / 2 };
    const chart: ChartData = {
      regionId: 'fixture',
      bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 },
      coastlines: [],
      shallows: [],
      places: [],
    };
    vi.stubGlobal('Path2D', class {});
    try {
      for (const [headingRad, ahead] of [
        [0, { x: 100, z: 1200 }],
        [Math.PI / 2, { x: 1100, z: 200 }],
      ] as const) {
        const noop = () => {};
        const rotate = vi.fn<(angle: number) => void>();
        const moveTo = vi.fn<(x: number, y: number) => void>();
        const ctx = {
          canvas: { width: 400, height: 400 },
          save: noop,
          restore: noop,
          scale: noop,
          translate: noop,
          fillRect: noop,
          setLineDash: noop,
          stroke: noop,
          fill: noop,
          beginPath: noop,
          lineTo: noop,
          closePath: noop,
          rotate,
          moveTo,
        } as unknown as CanvasRenderingContext2D;
        drawChart(ctx, chart, rotated, [{ kind: 'player', pos: view.center, headingRad }], {
          width: 400,
          height: 400,
          labels: false,
          grid: false,
        });
        const [rotation] = rotate.mock.calls.at(-1)!;
        const [x, y] = moveTo.mock.calls[0]!;
        const tip = {
          x: x * Math.cos(rotation) - y * Math.sin(rotation),
          y: x * Math.sin(rotation) + y * Math.cos(rotation),
        };
        const target = worldToCanvas(ahead, rotated, 400, 400);
        const dx = target.x - 200;
        const dy = target.y - 200;
        expect((tip.x * dx + tip.y * dy) / (Math.hypot(tip.x, tip.y) * Math.hypot(dx, dy))).toBeCloseTo(1);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('drags the map along the pointer and keeps a zoom anchor under the pointer', () => {
    const size = [400, 400] as const;
    const off = panChart(view, 100, -100, ...size);
    expect(off).toEqual({ x: -4530, z: -4430 });
    const pos = canvasToWorld(300, 100, view, ...size);
    const spanM = view.spanM / 2;
    const center = zoomChartAt(view, spanM, 300, 100, ...size);
    expect(canvasToWorld(300, 100, { ...view, center, spanM }, ...size)).toEqual(pos);
  });

  it('clamps both axes, including asymmetric bounds, and leaves interior centres alone', () => {
    const bounds = { minX: -400, maxX: 800, minZ: -600, maxZ: 200 };
    expect(boundedChartCentre({ x: -500, z: 350 }, bounds)).toEqual({ x: -400, z: 200 });
    expect(boundedChartCentre({ x: 1000, z: -900 }, bounds)).toEqual({ x: 800, z: -600 });
    expect(boundedChartCentre({ x: 0, z: -100 }, bounds)).toEqual({ x: 0, z: -100 });
  });

  it.each([
    [7_408, 1, 25],
    [18_520, 2, 20],
    [37_040, 5, 25],
    [1_852, 0.2, 20],
  ])('uses the largest 1/2/5 scale increment up to a quarter of %s m', (span, nm, percent) => {
    expect(chartScale(span)).toEqual({ nm, percent });
  });
});

describe('chart place names', () => {
  it('leaves names that are apart on their anchors', () => {
    const anchors = [
      { x: 60, y: 100, width: 70 },
      { x: 220, y: 102, width: 80 },
      { x: 60, y: 140, width: 70 },
    ];
    expect(placeLabels(anchors, 12)).toEqual(anchors.map(({ x, y }) => ({ x, y })));
  });

  it('moves the later of two colliding names to a free line and keeps the result stable', () => {
    // Cala Velastra and Capo dei Franti on a 390 px phone chart at "Fit region".
    const anchors = [
      { x: 180, y: 300, width: 74 },
      { x: 232, y: 300.5, width: 86 },
      { x: 205, y: 311, width: 60 },
    ];
    const spots = placeLabels(anchors, 12);
    expect(spots[0]).toEqual({ x: 180, y: 300 });
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const apartX = Math.abs(spots[i]!.x - spots[j]!.x) >= (anchors[i]!.width + anchors[j]!.width) / 2;
        const apartY = Math.abs(spots[i]!.y - spots[j]!.y) >= 12;
        expect(apartX || apartY, `names ${i} and ${j} overlap`).toBe(true);
      }
    expect(spots[1]!.x).toBe(232);
    expect(Math.abs(spots[1]!.y - 300.5)).toBeLessThanOrEqual(2 * 12 * 1.15);
    expect(placeLabels(anchors, 12)).toEqual(spots);
  });
});
