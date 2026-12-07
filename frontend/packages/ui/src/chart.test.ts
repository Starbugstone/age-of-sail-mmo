import { describe, expect, it } from 'vitest';
import { canvasBearingRotation } from './navigation';
import { canvasToWorld, chartScale, panChart, worldToCanvas, zoomChartAt, type ChartView } from './chartView';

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

  it('aligns the player marker rotation and the projected course in a rotated view', () => {
    const rotated = { ...view, rotationRad: Math.PI / 2 };
    const east = worldToCanvas({ x: 1500, z: 200 }, rotated, 400, 400);
    expect(east.x).toBeCloseTo(200);
    expect(east.y).toBeLessThan(200);
    const north = worldToCanvas({ x: 100, z: 2000 }, rotated, 400, 400);
    expect(north.x).toBeLessThan(200);
    expect(north.y).toBeCloseTo(200);
    expect(canvasBearingRotation(Math.PI / 2, rotated.rotationRad)).toBe(0);
    expect(canvasBearingRotation(0, rotated.rotationRad)).toBeCloseTo(-Math.PI / 2);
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

  it('shows a real nautical mile scale as a fraction of the canvas width', () => {
    expect(chartScale(18520)).toEqual({ nm: 2, percent: 20 });
    expect(chartScale(1852)).toEqual({ nm: 0.2, percent: 20 });
  });
});
