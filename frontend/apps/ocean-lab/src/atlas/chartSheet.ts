import type { ChartView } from '@aos/ui';
import { paintSheet } from './chartEngraving';
import { loadOverview, type SheetSpec } from './chartPaint';
import { place, sheetPlacement, sheetSpec, type Sheet, type Viewport } from './chartPlace';
import type { SheetRequest } from './chartSheet.worker';
import { bounds } from './geography';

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
  if (first) opening = sheetSpec(first, { w: innerWidth, h: innerHeight, d: Math.min(2, devicePixelRatio) }, true);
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
  interacting: boolean,
  landing = view,
) {
  const spec = sheetSpec(landing, screen, relief);
  let sheet = chartSheet;
  const fits =
    sheet && sheet.detailed === spec.detailed && (interacting || sheet.opacity === spec.opacity)
      ? sheetPlacement(sheet, view, screen, interacting)
      : undefined;
  if (alone) {
    if (!fits) {
      const canvas = sheet?.canvas instanceof HTMLCanvasElement ? sheet.canvas : document.createElement('canvas');
      paintSheet(canvas, spec, undefined);
      sheet = chartSheet = { ...spec, canvas };
    }
  } else if (!fits || nearEdge(fits, screen) || (landing !== view && !sheetPlacement(sheet!, landing, screen, false)))
    request(spec);
  const lay = (picture: Sheet, alpha = 1) => {
    const { x, y, dw, dh } = place(picture, view, screen);
    ctx.globalAlpha = alpha;
    ctx.drawImage(picture.canvas, x, y, dw, dh);
    ctx.globalAlpha = 1;
  };
  if (basin && !fits) lay(basin);
  if (!sheet) return false;
  const shown = still() ? 1 : Math.min(1, (performance.now() - arrivedAt) / fadeMs);
  if (outgoing) {
    if (shown < 1) lay(outgoing);
    else {
      discard(outgoing);
      outgoing = undefined;
    }
  }
  lay(sheet, outgoing ? shown : 1);
  return !!outgoing;
}
