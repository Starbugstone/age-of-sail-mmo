import type { ChartView } from '@aos/ui';
import { loadOverview, paintSheet, type SheetSpec } from './chartPaint';
import type { SheetRequest } from './chartSheet.worker';
import { bounds } from './geography';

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
    opacity: miniature || !relief ? 0 : Math.min(1, Math.max(0.15, (view.spanM - 65000) / 250000)),
    miniature,
  };
}

const insets = new WeakMap<HTMLCanvasElement, Sheet>();

/**
 * The large chart's coast, engraved in a worker: a sheet takes a sixth of a second. The last sheet
 * stays for the next opening, and stands in, stretched, until a new one is ready.
 */
let chartSheet: Sheet | undefined;
/** The sheet before it, while the new one fades in over it. */
let outgoing: Sheet | undefined;
let arrivedAt = 0;
/** The whole sea, coarse, under the sheet: a fast pan or a far zoom never meets bare paper. */
let basin: Sheet | undefined;
let worker: Worker | undefined;
let drawing: SheetSpec | undefined;
/** The first look at the chart, still to be drawn ahead of its opening. */
let opening: SheetSpec | undefined;
/** The worker has the relief grid. */
let relief = false;
/** The worker's file is missing or fails, so the page draws the coast itself, without the relief. */
let alone = false;
let ready: (() => void) | undefined;
const fadeMs = 140;
const still = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Calls `repaint` whenever a new sheet has arrived, until the returned function is called. */
export function onSheet(repaint: () => void) {
  ready = repaint;
  return () => {
    if (ready === repaint) ready = undefined;
  };
}

function discard(sheet: Sheet | undefined) {
  if (sheet && 'close' in sheet.canvas) sheet.canvas.close();
}

const wholeSea = sheetSpec(
  { center: { x: 0, z: 0 }, spanM: 2.06 * bounds.maxX, rotationRad: 0 },
  { w: 1280, h: 700, d: 1 },
  false,
);
/** The sheet being drawn is the basin. */
let basinDrawing = false;
const basinDue = () => !basin || (relief && !basin.opacity);

function receive(canvas: ImageBitmap) {
  const sheet = { ...drawing!, canvas };
  if (basinDrawing) {
    discard(basin);
    basin = sheet;
  } else {
    discard(outgoing);
    outgoing = chartSheet;
    chartSheet = sheet;
    arrivedAt = performance.now();
  }
  drawing = undefined;
  ready?.();
  if (opening && (basinDue() || !chartSheet)) request(opening);
}

function send(message: SheetRequest) {
  if (!worker) {
    worker = new Worker(new URL('./chartSheet.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<ImageBitmap | null>) => (data ? receive(data) : void giveUp());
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

/**
 * One sheet at a time, and the basin before any other: it needs no surveyed shore, so it is there
 * first. The repaint that follows a sheet asks for the next, if the view has moved on.
 */
function request(spec: SheetSpec) {
  if (drawing || alone) return;
  basinDrawing = basinDue();
  drawing = basinDrawing ? { ...wholeSea, opacity: relief ? 1 : 0 } : spec;
  send({ spec: drawing });
}

/** Gives the worker the relief, then draws the basin and `first`, the view the chart opens on, ahead of its opening. */
export function prepareSheet(grid: Uint8Array, first?: ChartView) {
  if (alone) return;
  const font = new URL(import.meta.env.BASE_URL + 'assets/ui/libre-caslon-text.woff2', document.baseURI).href;
  send({ grid, font });
  relief = true;
  if (first) opening = sheetSpec(first, { w: innerWidth, h: innerHeight, d: Math.min(2, devicePixelRatio) }, false);
  if (basinDue()) request(wholeSea);
}

/** Less than half a margin is left on some side: time to engrave the next sheet, before the edge shows. */
const nearEdge = ({ x, y, dw, dh }: { x: number; y: number; dw: number; dh: number }, { w, h }: Viewport) => {
  const spare = Math.min(240, Math.max(w, h) * 0.2) / 2;
  return Math.min(-x, -y, x + dw - w, y + dh - h) < spare;
};

/** Lays the coast under the chart. Returns whether a new sheet is still fading in. */
export function drawCoast(
  ctx: CanvasRenderingContext2D,
  view: ChartView,
  screen: Viewport,
  miniature: boolean,
  interacting: boolean,
  landing = view,
) {
  const spec = sheetSpec(landing, screen, miniature);
  let sheet = miniature ? insets.get(ctx.canvas) : chartSheet;
  const fits =
    sheet && sheet.detailed === spec.detailed && (interacting || sheet.opacity === spec.opacity)
      ? sheetPlacement(sheet, view, screen, interacting)
      : undefined;
  if (miniature || alone) {
    if (!fits) {
      const canvas = sheet?.canvas instanceof HTMLCanvasElement ? sheet.canvas : document.createElement('canvas');
      paintSheet(canvas, spec, undefined);
      sheet = { ...spec, canvas };
      if (miniature) insets.set(ctx.canvas, sheet);
      else chartSheet = sheet;
    }
  } else if (!fits || nearEdge(fits, screen) || (landing !== view && !sheetPlacement(sheet!, landing, screen, false)))
    request(spec);
  const lay = (picture: Sheet, alpha = 1) => {
    const { x, y, dw, dh } = place(picture, view, screen);
    ctx.globalAlpha = alpha;
    ctx.drawImage(picture.canvas, x, y, dw, dh);
    ctx.globalAlpha = 1;
  };
  if (basin && !fits && !miniature) lay(basin);
  if (!sheet) return false;
  const shown = miniature || still() ? 1 : Math.min(1, (performance.now() - arrivedAt) / fadeMs);
  if (outgoing && !miniature) {
    if (shown < 1) lay(outgoing);
    else {
      discard(outgoing);
      outgoing = undefined;
    }
  }
  lay(sheet, outgoing ? shown : 1);
  return !!outgoing;
}
