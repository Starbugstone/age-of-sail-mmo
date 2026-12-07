import { describe, expect, it } from 'vitest';
import { canvasToWorld, worldToCanvas, type ChartView } from './chart';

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
