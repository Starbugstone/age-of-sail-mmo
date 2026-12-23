import type { Vec2 } from '@aos/contracts';
import overviewUrl from '@shared/data/world/mediterranean/coast.json?url';
import { bounds, clipRing, harbourRings } from './geography';

type Surface = HTMLCanvasElement | OffscreenCanvas;
type Layer = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Shading = Record<'land' | 'water', CanvasImageSource>;

/** One north-up picture of the coast: which part, at which scale, on how many pixels. */
export interface SheetSpec {
  center: Vec2;
  width: number;
  height: number;
  /** Device pixels per CSS pixel. */
  density: number;
  pixelsPerM: number;
  /** Metres from the centre that the view needs. */
  radius: number;
  /** The surveyed shore instead of the simplified basin. */
  detailed: boolean;
  /** Of the relief tint. */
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

export function layerOf(surface: Surface) {
  return surface.getContext('2d', { willReadFrequently: true }) as Layer;
}

// The NOAA overview grid supplies hill shading and offshore tints. The sheet clips them to the
// vector coast so kilometre-scale samples never draw a false coastline, and fades them out before
// individual samples become visible.
export function shade(grid: Uint8Array, dry: boolean, canvas: Surface) {
  const width = 1320,
    height = 540;
  canvas.width = width;
  canvas.height = height;
  const ctx = layerOf(canvas);
  const buffer = ctx.createImageData(width, height);
  const channel = (k: number) => (grid[k]! > 160 ? 0 : grid[k]!);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const n = (1079 - 2 * y) * 2641 + 2 * x + 1;
      const i = 4 * (y * width + x);
      const value = grid[n]!;
      if (dry) {
        const h = channel(n);
        const slope = channel(n + 1) - channel(n - 1) + channel(n - 2641) - channel(n + 2641);
        const shadow = Math.max(-48, Math.min(34, slope * 1.35));
        const arid = Math.max(0, Math.min(1, (y - 320) / 80));
        buffer.data[i] = 222 + arid * 15 - h * 0.58 + shadow;
        buffer.data[i + 1] = 209 - arid * 6 - h * 0.67 + shadow;
        buffer.data[i + 2] = 164 - arid * 25 - h * 0.56 + shadow;
      } else {
        const depth = value > 160 ? value - 160 : 0;
        buffer.data[i] = 153 - depth * 1.5;
        buffer.data[i + 1] = 203 - depth * 0.98;
        buffer.data[i + 2] = 194 - depth * 0.53;
      }
      buffer.data[i + 3] = 255;
    }
  ctx.putImageData(buffer, 0, 0);
  return canvas;
}

export function paintSheet(surface: Surface, spec: SheetSpec, tint: Shading | undefined) {
  const { center, density: d, pixelsPerM, radius, detailed, opacity, miniature } = spec;
  const s = pixelsPerM / d;
  surface.width = spec.width;
  surface.height = spec.height;
  const layer = layerOf(surface);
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
}
