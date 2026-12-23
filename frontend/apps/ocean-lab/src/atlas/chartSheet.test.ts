import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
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

describe('the chart sheet worker', () => {
  const basin = { center: { x: 0, z: 0 }, spanM: 4e6, rotationRad: 0 };
  const posted: unknown[] = [];
  let answer: (picture: unknown) => void;
  const drawImage = vi.fn();
  const ctx = { canvas: {}, drawImage } as unknown as CanvasRenderingContext2D;
  const picture = () => ({ width: 1373, height: 1036, close: vi.fn() });

  beforeEach(() => {
    vi.resetModules();
    posted.length = 0;
    drawImage.mockClear();
    vi.stubGlobal('document', { baseURI: 'http://localhost/' });
    vi.stubGlobal(
      'Worker',
      class {
        onmessage?: (event: { data: unknown }) => void;
        constructor() {
          answer = (data) => this.onmessage!({ data });
        }
        postMessage(message: unknown) {
          posted.push(message);
        }
        terminate() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the last sheet stretched to its true place until the next one is ready', async () => {
    const { drawCoast, onSheet } = await import('./chartSheet');
    drawCoast(ctx, view, screen, false, false);
    answer(picture()); // The basin always comes first.
    posted.length = 0;
    drawImage.mockClear();
    const repaint = vi.fn();
    onSheet(repaint);
    drawCoast(ctx, view, screen, false, false);
    drawCoast(ctx, view, screen, false, false);
    expect(posted).toHaveLength(1);

    const first = picture();
    answer(first);
    expect(repaint).toHaveBeenCalledOnce();
    drawCoast(ctx, view, screen, false, false);
    expect(posted).toHaveLength(1);
    expect(drawImage).toHaveBeenLastCalledWith(first, -196, -196, 1373, 1036);

    drawCoast(ctx, { ...view, spanM: view.spanM / 2 }, screen, false, false);
    expect(posted).toHaveLength(2);
    const [, x, , width] = drawImage.mock.lastCall! as [unknown, number, number, number];
    expect(width).toBeCloseTo(2746);
    expect(x + width / 2).toBeCloseTo(screen.w / 2);
    const second = picture();
    answer(second);
    // The new sheet fades in over the old one, which is let go once it is covered.
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
    expect(first.close).not.toHaveBeenCalled();
    expect(drawCoast(ctx, { ...view, spanM: view.spanM / 2 }, screen, false, false)).toBe(false);
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).not.toHaveBeenCalled();
  });

  it('engraves the whole sea before the view the chart opens on, so no zoom meets bare paper', async () => {
    vi.stubGlobal('innerWidth', 1600);
    vi.stubGlobal('innerHeight', 900);
    vi.stubGlobal('devicePixelRatio', 1);
    const { drawCoast, prepareSheet } = await import('./chartSheet');
    prepareSheet(new Uint8Array(), view);
    expect(posted.at(-1)).toMatchObject({ spec: { detailed: false, center: { x: 0, z: 0 } } });
    const sea = picture();
    answer(sea);
    expect(posted.at(-1)).toMatchObject({ spec: { detailed: true, center: view.center } });
    drawCoast(ctx, basin, screen, false, false);
    expect(drawImage.mock.lastCall![0]).toBe(sea);
  });

  it('draws the sheet again with the relief once that has loaded', async () => {
    const { drawCoast, prepareSheet } = await import('./chartSheet');
    drawCoast(ctx, basin, screen, false, false);
    const bare = picture();
    answer(bare);
    expect(posted.at(-1)).toMatchObject({ spec: { opacity: 0, detailed: false } });
    prepareSheet(new Uint8Array());
    expect(posted.at(-1)).toMatchObject({ spec: { opacity: 1 } });
    answer(picture());
    expect(bare.close).toHaveBeenCalledOnce();
    drawCoast(ctx, basin, screen, false, false);
    expect(posted.at(-1)).toMatchObject({ spec: { opacity: 1, center: { x: 0, z: 0 } } });
  });
});
