import type { ChartView } from '@aos/ui';
import type { SheetSpec } from './chartPaint';

export type Sheet = SheetSpec & { canvas: HTMLCanvasElement | ImageBitmap };

export interface Viewport {
  w: number;
  h: number;
  d: number;
}

type Placed = Pick<SheetSpec, 'center' | 'pixelsPerM'> & { canvas: Pick<HTMLCanvasElement, 'width' | 'height'> };

// North-up coast and relief only. The ship, course, labels and hit targets always use the
// current view. A margin lets the same coastline slide underneath as we pan.
export function place(sheet: Placed, view: ChartView, { w, h, d }: Viewport) {
  const { width, height } = sheet.canvas;
  const scale = w / view.spanM;
  const zoom = (scale * d) / sheet.pixelsPerM;
  const dw = (width * zoom) / d,
    dh = (height * zoom) / d;
  const x = (w - dw) / 2 + (sheet.center.x - view.center.x) * scale;
  const y = (h - dh) / 2 + (view.center.z - sheet.center.z) * scale;
  return { x, y, dw, dh, zoom };
}

export function sheetPlacement(sheet: Placed, view: ChartView, screen: Viewport, interacting: boolean) {
  const { zoom, ...rect } = place(sheet, view, screen);
  if (Math.abs(zoom - 1) > (interacting ? 0.45 : 1e-6)) return;
  const { x, y, dw, dh } = rect;
  if (x > 0 || y > 0 || x + dw < screen.w || y + dh < screen.h) return;
  return rect;
}

/** The sheet for a view. Its hills are drawn when `shaded`: the relief has loaded. */
export function sheetSpec(view: ChartView, { w, h, d }: Viewport, shaded: boolean): SheetSpec {
  const s = w / view.spanM;
  const radius = Math.max(w, h) / s;
  const pad = Math.round(Math.min(240, Math.max(w, h) * 0.2) * d);
  return {
    center: { x: view.center.x, z: view.center.z },
    width: Math.round(w * d) + 2 * pad,
    height: Math.round(h * d) + 2 * pad,
    density: d,
    pixelsPerM: s * d,
    radius,
    detailed: radius <= 280000,
    opacity: shaded ? Math.min(1, Math.max(0.15, (view.spanM - 65000) / 250000)) : 0,
    miniature: false,
  };
}
