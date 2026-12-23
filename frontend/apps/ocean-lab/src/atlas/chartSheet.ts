import type { ChartView } from '@aos/ui';
import { loadOverview, paintSheet, type SheetSpec } from './chartPaint';
import type { SheetRequest } from './chartSheet.worker';

type Sheet = SheetSpec & { canvas: HTMLCanvasElement | ImageBitmap };

interface Viewport {
  w: number;
  h: number;
  d: number;
}

type Placed = Pick<SheetSpec, 'center' | 'pixelsPerM'> & { canvas: Pick<HTMLCanvasElement, 'width' | 'height'> };

// North-up coast and relief only. The ship, course, labels and hit targets always use the
// current view. A margin lets the same coastline slide underneath as we pan.
function place(sheet: Placed, view: ChartView, { w, h, d }: Viewport) {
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

export function sheetSpec(view: ChartView, { w, h, d }: Viewport, miniature: boolean): SheetSpec {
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
    opacity: miniature || !relief ? 0 : Math.min(1, Math.max(0, (view.spanM - 65000) / 250000)),
    miniature,
  };
}

const insets = new WeakMap<HTMLCanvasElement, Sheet>();

/**
 * The large chart's coast, drawn in a worker: a full shore takes a third of a second. The last sheet
 * stays for the next opening, and stands in, stretched, until a new one is ready.
 */
let chartSheet: Sheet | undefined;
let worker: Worker | undefined;
let drawing: SheetSpec | undefined;
/** The worker has the relief grid. */
let relief = false;
/** The worker's file is missing or fails, so the page draws the coast itself, without the relief. */
let alone = false;
let ready: (() => void) | undefined;

/** Calls `repaint` whenever a new sheet has arrived, until the returned function is called. */
export function onSheet(repaint: () => void) {
  ready = repaint;
  return () => {
    if (ready === repaint) ready = undefined;
  };
}

function send(message: SheetRequest) {
  if (!worker) {
    worker = new Worker(new URL('./chartSheet.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<ImageBitmap | null>) => {
      if (!data) return void giveUp();
      if (chartSheet && 'close' in chartSheet.canvas) chartSheet.canvas.close();
      chartSheet = { ...drawing!, canvas: data };
      drawing = undefined;
      ready?.();
    };
    worker.onerror = () => void giveUp();
  }
  worker.postMessage(message);
}

async function giveUp() {
  worker?.terminate();
  await loadOverview().catch(() => undefined);
  alone = true;
  ready?.();
}

/** One sheet at a time. The repaint that follows it asks for the next, if the view has moved on. */
function request(spec: SheetSpec) {
  if (drawing) return;
  drawing = spec;
  send({ spec });
}

/** Gives the worker the relief, and draws `opening` ahead of the first look at the chart. */
export function prepareSheet(grid: Uint8Array, opening?: ChartView) {
  if (alone) return;
  send({ grid });
  relief = true;
  if (!opening || chartSheet) return;
  request(sheetSpec(opening, { w: innerWidth, h: innerHeight, d: Math.min(2, devicePixelRatio) }, false));
}

export function drawCoast(
  ctx: CanvasRenderingContext2D,
  view: ChartView,
  screen: Viewport,
  miniature: boolean,
  interacting: boolean,
) {
  const spec = sheetSpec(view, screen, miniature);
  let sheet = miniature ? insets.get(ctx.canvas) : chartSheet;
  const fits =
    sheet && sheet.detailed === spec.detailed && (interacting || sheet.opacity === spec.opacity)
      ? sheetPlacement(sheet, view, screen, interacting)
      : undefined;
  if (!fits) {
    if (miniature || alone) {
      const canvas = sheet?.canvas instanceof HTMLCanvasElement ? sheet.canvas : document.createElement('canvas');
      paintSheet(canvas, spec, undefined);
      sheet = { ...spec, canvas };
      if (miniature) insets.set(ctx.canvas, sheet);
      else chartSheet = sheet;
    } else request(spec);
  }
  if (!sheet) return;
  const { x, y, dw, dh } = fits ?? place(sheet, view, screen);
  ctx.drawImage(sheet.canvas, x, y, dw, dh);
}
