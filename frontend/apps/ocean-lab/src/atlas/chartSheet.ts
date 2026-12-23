import type { Vec2 } from '@aos/contracts';
import type { ChartView } from '@aos/ui';
import overviewUrl from '@shared/data/world/mediterranean/coast.json?url';
import { bounds, clipRing, harbourRings } from './geography';

export type Shading = { land: HTMLCanvasElement; water: HTMLCanvasElement };
interface CoastSheet {
  canvas: HTMLCanvasElement;
  center: Vec2;
  pixelsPerM: number;
  detailed: boolean;
  opacity: number;
  miniature: boolean;
}
/** The simplified coast of the whole basin. Only the chart draws it, so only the chart fetches it. */
let overview: Vec2[][] = [];
export async function loadOverview() {
  if (overview.length) return;
  const response = await fetch(overviewUrl);
  if (!response.ok) throw new Error('Missing chart coastline');
  overview = ((await response.json()) as { coastlines: Vec2[][] }).coastlines;
}
const sheets = new WeakMap<HTMLCanvasElement, CoastSheet>();

interface Viewport {
  w: number;
  h: number;
  d: number;
}

// North-up coast and relief only. The ship, course, labels and hit targets always use the
// current view. A margin lets the same coastline slide underneath as we pan.
export function sheetPlacement(
  sheet: Pick<CoastSheet, 'center' | 'pixelsPerM'> & { canvas: Pick<HTMLCanvasElement, 'width' | 'height'> },
  view: ChartView,
  { w, h, d }: Viewport,
  interacting: boolean,
) {
  const { width, height } = sheet.canvas;
  const scale = w / view.spanM;
  const zoom = (scale * d) / sheet.pixelsPerM;
  if (Math.abs(zoom - 1) > (interacting ? 0.45 : 1e-6)) return;
  const dw = (width * zoom) / d,
    dh = (height * zoom) / d;
  const x = (w - dw) / 2 + (sheet.center.x - view.center.x) * scale;
  const y = (h - dh) / 2 + (view.center.z - sheet.center.z) * scale;
  if (x > 0 || y > 0 || x + dw < w || y + dh < h) return;
  return { x, y, dw, dh };
}

export function drawCoast(
  ctx: CanvasRenderingContext2D,
  view: ChartView,
  viewport: Viewport,
  miniature: boolean,
  tint: Shading | undefined,
  interacting: boolean,
) {
  const { w, h, d } = viewport;
  const s = w / view.spanM;
  const center = view.center;
  const radius = Math.max(w, h) / s;
  const detailed = radius <= 280000;
  const opacity = miniature || !tint ? 0 : Math.min(1, Math.max(0, (view.spanM - 65000) / 250000));
  const previous = sheets.get(ctx.canvas);
  if (
    previous &&
    previous.detailed === detailed &&
    (interacting || previous.opacity === opacity) &&
    previous.miniature === miniature
  ) {
    const rect = sheetPlacement(previous, view, viewport, interacting);
    if (rect) {
      ctx.drawImage(previous.canvas, rect.x, rect.y, rect.dw, rect.dh);
      return;
    }
  }
  const pad = Math.round(Math.min(240, Math.max(w, h) * 0.2) * d);
  const surface = previous?.canvas ?? document.createElement('canvas');
  surface.width = Math.round(w * d) + 2 * pad;
  surface.height = Math.round(h * d) + 2 * pad;
  const layer = surface.getContext('2d', { willReadFrequently: true })!;
  const pixelsPerM = s * d;
  layer.translate(surface.width / 2, surface.height / 2);
  layer.scale(pixelsPerM, pixelsPerM);
  layer.translate(-center.x, center.z);
  const path = new Path2D();
  let vertices = 0;
  const rings = detailed ? harbourRings(center, radius) : undefined;
  for (const ring of rings ?? overview) {
    const points = clipRing(ring, center, radius);
    if (!points.length) continue;
    vertices += points.length;
    path.moveTo(points[0]!.x, -points[0]!.z);
    for (const p of points) path.lineTo(p.x, -p.z);
    path.closePath();
  }
  // The ink and the shallow-water wash sit behind the land mask so
  // their colours stay distinct from the relief tint.
  layer.fillStyle = '#e8d6a8';
  layer.fill(path);
  if (tint && opacity > 0) {
    layer.globalCompositeOperation = 'source-atop';
    layer.globalAlpha = opacity;
    layer.drawImage(tint.land, bounds.minX, -bounds.maxZ, 2 * bounds.maxX, 2 * bounds.maxZ);
  }
  layer.save();
  layer.globalCompositeOperation = 'destination-over';
  layer.globalAlpha = 1;
  if (vertices < 4096) {
    // At harbour scale a few crisp strokes cost less than a full-size blur.
    layer.lineJoin = 'round';
    for (const [width, colour] of [
      [1.9, '#665034'],
      [miniature ? 3 : 6, '#e1f4d893'],
      [miniature ? 5 : 12, '#a8e1cd66'],
    ] as const) {
      layer.lineWidth = width / s;
      layer.strokeStyle = colour;
      layer.stroke(path);
    }
  } else {
    // Large sheets contain thousands of winding channels. Shading their
    // filled silhouettes avoids expensive wide line joins at every bend.
    layer.fillStyle = '#665034';
    layer.shadowBlur = 2.4 * d;
    layer.shadowColor = '#39260f';
    layer.fill(path);
    layer.shadowBlur = (miniature ? 4 : 9) * d;
    layer.shadowColor = '#ccfff1';
    layer.fill(path);
  }
  layer.restore();
  if (tint && opacity > 0) {
    layer.globalCompositeOperation = 'destination-over';
    layer.drawImage(tint.water, bounds.minX, -bounds.maxZ, 2 * bounds.maxX, 2 * bounds.maxZ);
  }
  sheets.set(ctx.canvas, { canvas: surface, center: { ...center }, pixelsPerM, detailed, opacity, miniature });
  ctx.drawImage(
    surface,
    (w - surface.width / d) / 2,
    (h - surface.height / d) / 2,
    surface.width / d,
    surface.height / d,
  );
}
