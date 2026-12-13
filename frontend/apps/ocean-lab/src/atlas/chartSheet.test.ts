import { describe, it, expect } from 'vitest';
import { sheetPlacement } from './chartSheet';

const view = { center: { x: -227000, z: 827000 }, spanM: 110000, rotationRad: 0 };
const screen = { w: 981, h: 644, d: 1 };
const sheet = {
  canvas: { width: 1373, height: 1036 },
  center: view.center,
  pixelsPerM: screen.w / view.spanM,
};

describe('Mediterranean chart sheet', () => {
  it('aligns the coast with the exact ship projection after panning to the northeast', () => {
    const east = 8320;
    const north = 3840;
    const center = { x: view.center.x + east, z: view.center.z + north };
    const rect = sheetPlacement(sheet, { ...view, center }, screen, false)!;
    expect(rect.x + rect.dw / 2).toBeCloseTo(screen.w / 2 - east * sheet.pixelsPerM);
    expect(rect.y + rect.dh / 2).toBeCloseTo(screen.h / 2 + north * sheet.pixelsPerM);
  });
  it('uses the cached mask through wheel zooms and redraws at the final scale', () => {
    for (const factor of [0.76, 1.32]) {
      const zoomed = { ...view, spanM: view.spanM * factor };
      const rect = sheetPlacement(sheet, zoomed, screen, true)!;
      expect(rect.dw / sheet.canvas.width).toBeCloseTo(1 / factor);
      expect(sheetPlacement(sheet, zoomed, screen, false)).toBeUndefined();
    }
  });
  it('discards the sheet on a large pan, resize, density change or major zoom', () => {
    for (const [x, z] of [
      [24000, 0],
      [-24000, 0],
      [0, 24000],
      [0, -24000],
    ] as const) {
      const center = { x: view.center.x + x, z: view.center.z + z };
      expect(sheetPlacement(sheet, { ...view, center }, screen, true)).toBeUndefined();
    }
    expect(sheetPlacement(sheet, view, { ...screen, h: 1100 }, false)).toBeUndefined();
    expect(sheetPlacement(sheet, view, { ...screen, d: 2 }, false)).toBeUndefined();
    expect(sheetPlacement(sheet, { ...view, spanM: 50000 }, screen, true)).toBeUndefined();
  });
  it('uses physical pixels for the source and CSS pixels for drawing', () => {
    const hiDpi = {
      ...sheet,
      canvas: { width: sheet.canvas.width * 2, height: sheet.canvas.height * 2 },
      pixelsPerM: sheet.pixelsPerM * 2,
    };
    expect(sheetPlacement(hiDpi, view, { ...screen, d: 2 }, false)).toEqual(sheetPlacement(sheet, view, screen, false));
  });
});
