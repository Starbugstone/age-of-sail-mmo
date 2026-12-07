/**
 * Canvas renderer for the nautical chart (minimap and full chart view).
 * Portolan-inspired but readable: parchment sea, ink coastline, text labels, patterned shallows.
 */
import type { Bounds2, ChartData, Vec2 } from '@aos/contracts';
import { worldToCanvas, type ChartView } from './chartView';
import { canvasBearingRotation } from './navigation';

export interface ChartMarker {
  readonly pos: Vec2;
  readonly headingRad: number;
  readonly label?: string;
  readonly kind: 'player' | 'ship' | 'waypoint';
}

export const CHART_COLOURS = {
  sea: '#b8cbbd',
  seaDeep: '#C9BC98',
  land: '#d3b88a',
  ink: '#3B2A1A',
  shallows: '#52786d',
  player: '#173E59',
  route: '#7A4A1E',
} as const;

function ring(ctx: CanvasRenderingContext2D, pts: ReadonlyArray<Vec2>, view: ChartView, w: number, h: number): void {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const c = worldToCanvas(p, view, w, h);
    if (i === 0) ctx.moveTo(c.x, c.y);
    else ctx.lineTo(c.x, c.y);
  });
  ctx.closePath();
}

export function drawChart(
  ctx: CanvasRenderingContext2D,
  chart: ChartData,
  view: ChartView,
  markers: ReadonlyArray<ChartMarker>,
  opts: { labels: boolean; grid: boolean; route?: ReadonlyArray<Vec2>; dpr?: number },
): void {
  const dpr = opts.dpr ?? 1;
  const w = ctx.canvas.width / dpr;
  const h = ctx.canvas.height / dpr;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.fillStyle = CHART_COLOURS.sea;
  ctx.fillRect(0, 0, w, h);

  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = CHART_COLOURS.shallows;
  ctx.lineWidth = 1;
  for (const s of chart.shallows) {
    ring(ctx, s, view, w, h);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  ctx.fillStyle = CHART_COLOURS.land;
  ctx.strokeStyle = CHART_COLOURS.ink;
  ctx.lineWidth = Math.max(1, w / 300);
  for (const c of chart.coastlines) {
    ring(ctx, c, view, w, h);
    ctx.fill();
    ctx.stroke();
  }

  if (opts.grid) drawGrid(ctx, chart.bounds, view, w, h);

  if (opts.route && opts.route.length > 1) {
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = CHART_COLOURS.route;
    ctx.lineWidth = 2;
    ctx.beginPath();
    opts.route.forEach((p, i) => {
      const c = worldToCanvas(p, view, w, h);
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (opts.labels) {
    ctx.fillStyle = CHART_COLOURS.ink;
    ctx.font = `italic ${Math.max(11, Math.round(w / 55))}px Georgia, 'Times New Roman', serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#e9ddbf';
    for (const place of chart.places) {
      const c = worldToCanvas(place.pos, view, w, h);
      ctx.strokeText(place.name, c.x, c.y);
      ctx.fillText(place.name, c.x, c.y);
    }
  }

  for (const m of markers) drawMarker(ctx, m, view, w, h);
  ctx.restore();
}

function drawGrid(ctx: CanvasRenderingContext2D, b: Bounds2, view: ChartView, w: number, h: number): void {
  const step = 1000;
  ctx.strokeStyle = 'rgba(59,42,26,0.18)';
  ctx.lineWidth = 1;
  for (let x = Math.ceil(b.minX / step) * step; x <= b.maxX; x += step) {
    const a = worldToCanvas({ x, z: b.minZ }, view, w, h);
    const c = worldToCanvas({ x, z: b.maxZ }, view, w, h);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
  }
  for (let z = Math.ceil(b.minZ / step) * step; z <= b.maxZ; z += step) {
    const a = worldToCanvas({ x: b.minX, z }, view, w, h);
    const c = worldToCanvas({ x: b.maxX, z }, view, w, h);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
  }
}

function drawMarker(ctx: CanvasRenderingContext2D, m: ChartMarker, view: ChartView, w: number, h: number): void {
  const c = worldToCanvas(m.pos, view, w, h);
  const size = Math.max(7, Math.min(13, w / 40));
  ctx.save();
  ctx.translate(c.x, c.y);
  if (m.kind === 'waypoint') {
    ctx.strokeStyle = CHART_COLOURS.route;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.85);
    ctx.lineTo(size * 0.72, 0);
    ctx.lineTo(0, size * 0.85);
    ctx.lineTo(-size * 0.72, 0);
    ctx.closePath();
    ctx.fillStyle = '#fbe5af';
    ctx.fill();
    ctx.stroke();
  } else {
    // Ship arrow pointing along heading (chart rotation applied).
    ctx.rotate(canvasBearingRotation(m.headingRad, view.rotationRad));
    ctx.fillStyle = m.kind === 'player' ? CHART_COLOURS.player : '#fbe5af';
    ctx.strokeStyle = m.kind === 'player' ? '#f4ecd8' : CHART_COLOURS.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.55, size * 0.7);
    ctx.lineTo(0, size * 0.35);
    ctx.lineTo(-size * 0.55, size * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  if (m.label && w >= 250) {
    ctx.fillStyle = CHART_COLOURS.ink;
    ctx.font = `${Math.max(11, Math.round(w / 60))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText(m.label, c.x, c.y + size * 1.9);
  }
}
