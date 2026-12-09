import type { ChartData } from '@aos/contracts';
import catalogue from '@shared/data/economy/settlements.json';
import region from '@shared/data/world/lab-region/manifest.json';
import { describe, expect, it, vi } from 'vitest';
import { drawChart, placeGroundLabel, placeLabels } from './chart';
import {
  boundedChartCentre,
  canvasToWorld,
  chartScale,
  panChart,
  transformChart,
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

  it.each([
    [0.01, 800],
    [0.5, 2000],
    [4, 12_800],
  ])('anchors a moving pinch midpoint at scale %s, including at the zoom limits', (factor, spanM) => {
    const rotated = { ...view, spanM: 4000, rotationRad: Math.PI / 3 };
    const from = { x: 190, y: 60 };
    const to = { x: 210, y: 112 };
    const size = [300, 240] as const;
    const result = transformChart(rotated, { factor, from, to }, ...size, 800, 12_800);
    const before = canvasToWorld(from.x, from.y, rotated, ...size);
    const after = canvasToWorld(to.x, to.y, result, ...size);
    expect(result.spanM).toBe(spanM);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.z).toBeCloseTo(before.z);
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
  const ink = { left: 36, right: 38, ascent: 9, descent: 4 };

  it('leaves names that are apart on their anchors', () => {
    const anchors = [
      { x: 60, y: 100, ...ink },
      { x: 220, y: 102, ...ink },
      { x: 60, y: 140, ...ink },
    ];
    expect(placeLabels(anchors)).toEqual(anchors);
  });

  it('finds space even when a cluster fills more than five lines', () => {
    const anchors = Array.from({ length: 10 }, () => ({ x: 180, y: 300, ...ink }));
    const labels = placeLabels(anchors);
    expect(labels.map(({ y }) => y)).toEqual(anchors.map((_, i) => 300 + 19 * i));
  });

  it.each([
    [390, 844, 12],
    [1280, 720, 14],
    [1920, 1080, 14],
  ])('keeps the real region names apart at %i×%i throughout the zoom range', (width, height, uiFont) => {
    // ChartPanel's square sheet at 100% interface scale. Playwright also checks the browser's real font metrics.
    const size = Math.min(0.91 * width, height - 11.4 * uiFont, 52 * uiFont);
    const { minX, maxX, minZ, maxZ } = region.bounds;
    const center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
    const fit = Math.max(maxX - minX, maxZ - minZ) * 1.05;
    const font = Math.max(11, size / 55);
    const places = [
      ...region.places,
      ...catalogue.settlements.map((p) => ({ name: p.name, pos: p.harbour, kind: 'port' })),
    ];
    const layout = (view: ChartView) =>
      placeLabels(
        places.map(({ name, pos, kind }) => {
          const half = name.length * font * 0.29;
          const c = worldToCanvas(pos, view, size, size);
          return { ...c, y: c.y + (kind === 'port' ? 22 : 0), ...ink, left: half + 1, right: half + 3 };
        }),
        catalogue.settlements
          .map(({ harbour }) => ({
            ...worldToCanvas(harbour, view, size, size),
            left: 7,
            right: 7,
            ascent: 7,
            descent: 7,
          }))
          .sort((a, b) => a.y - b.y),
      );
    for (const zoom of [1 / 12, 0.16, 0.33, 0.64, 0.8, 1, 1.25, 1.5]) {
      const view = { center, spanM: fit * zoom, rotationRad: 0 };
      const labels = layout(view);
      expect(layout(view)).toEqual(labels);
      labels.forEach((a, i) => {
        labels.slice(i + 1).forEach((b, j) => {
          const gapX = Math.max(b.x - b.left - a.x - a.right, a.x - a.left - b.x - b.right);
          const gapY = Math.max(b.y - b.ascent - a.y - a.descent, a.y - a.ascent - b.y - b.descent);
          const pair = `${places[i]!.name} and ${places[i + j + 1]!.name}, zoom ${zoom}`;
          expect(Math.max(gapX, gapY), pair).toBeGreaterThanOrEqual(6 - 1e-8);
        });
      });

      const panned = layout({ ...view, center: panChart(view, -137, 54, size, size) });
      for (const [i, label] of labels.entries()) {
        expect(panned[i]!.x - label.x).toBeCloseTo(-137);
        expect(panned[i]!.y - label.y).toBeCloseTo(54);
      }
    }
  });
});

describe('fishing ground names', () => {
  const ink = { left: 40, right: 40, ascent: 9, descent: 4 };
  const centre = { x: 300, y: 200, ...ink };

  it('sits under the circle when that line is free', () => {
    expect(placeGroundLabel(centre, 10, []).y).toBe(200 + 10 + 9 + 6);
    expect(placeGroundLabel(centre, 10, []).x).toBe(300);
  });

  it('moves beside its own circle instead of stacking down past a neighbour', () => {
    // A cape name already takes the line under the circle, as Capo dei Franti does at Secca dei Franti.
    const cape = { x: 300, y: 222, ...ink };
    const label = placeGroundLabel(centre, 10, [cape]);
    expect(label.x).toBe(300 + 10 + 6 + 40);
    expect(Math.abs(label.y - 200)).toBeLessThan(ink.ascent);
  });

  it('falls back to the nearest free line only when all four sides are taken', () => {
    const around = [
      { x: 300, y: 222, ...ink },
      { x: 356, y: 202, ...ink },
      { x: 300, y: 184, ...ink },
      { x: 244, y: 202, ...ink },
    ];
    const label = placeGroundLabel(centre, 10, around);
    expect(label.x).toBe(300);
    expect(label.y).toBeGreaterThan(222);
  });
});
