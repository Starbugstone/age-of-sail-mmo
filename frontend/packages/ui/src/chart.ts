/**
 * Canvas renderer for the nautical chart (minimap and full chart view).
 * Portolan-inspired but readable: parchment sea, ink coastline, text labels, patterned shallows.
 */
import type { Bounds2, ChartData, Vec2 } from '@aos/contracts';

export interface ChartView {
  /** World point at the canvas centre. */
  readonly center: Vec2;
  /** Metres shown across the canvas width. */
  readonly spanM: number;
  /** 0 = north up. Set to the ship heading for heading-up (the heading then points to the top). */
  readonly rotationRad: number;
}

export interface ChartMarker {
  readonly pos: Vec2;
  readonly headingRad: number;
  readonly label?: string;
  readonly kind: 'player' | 'ship' | 'waypoint';
}

export const CHART_COLOURS = {
  sea: '#D9CDAE',
  seaDeep: '#C9BC98',
  land: '#B49A6A',
  ink: '#3B2A1A',
  shallows: '#8FA9A3',
  player: '#173E59',
  route: '#7A4A1E',
} as const;

/** World → canvas transform. North up when rotationRad = 0 (canvas y grows southward). */
export function worldToCanvas(p: Vec2, view: ChartView, w: number, h: number): { x: number; y: number } {
  const s = w / view.spanM;
  const dx = p.x - view.center.x;
  const dz = p.z - view.center.z;
  const c = Math.cos(view.rotationRad);
  const sn = Math.sin(view.rotationRad);
  const rx = dx * c - dz * sn;
  const rz = dx * sn + dz * c;
  return { x: w / 2 + rx * s, y: h / 2 - rz * s };
}

export function canvasToWorld(x: number, y: number, view: ChartView, w: number, h: number): Vec2 {
  const s = w / view.spanM;
  const rx = (x - w / 2) / s;
  const rz = (h / 2 - y) / s;
  const c = Math.cos(-view.rotationRad);
  const sn = Math.sin(-view.rotationRad);
  return { x: view.center.x + rx * c - rz * sn, z: view.center.z + rx * sn + rz * c };
}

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
  opts: { labels: boolean; grid: boolean; route?: ReadonlyArray<Vec2> },
): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.save();
  ctx.fillStyle = CHART_COLOURS.sea;
  ctx.fillRect(0, 0, w, h);

  if (opts.grid) drawGrid(ctx, chart.bounds, view, w, h);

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
    for (const place of chart.places) {
      const c = worldToCanvas(place.pos, view, w, h);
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
  const size = Math.max(7, w / 40);
  ctx.save();
  ctx.translate(c.x, c.y);
  if (m.kind === 'waypoint') {
    ctx.strokeStyle = CHART_COLOURS.route;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-size, 0);
    ctx.lineTo(size, 0);
    ctx.moveTo(0, -size);
    ctx.lineTo(0, size);
    ctx.stroke();
  } else {
    // Ship arrow pointing along heading (chart rotation applied).
    ctx.rotate(m.headingRad - view.rotationRad);
    ctx.fillStyle = m.kind === 'player' ? CHART_COLOURS.player : CHART_COLOURS.ink;
    ctx.strokeStyle = '#F4ECD8';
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
  if (m.label) {
    ctx.fillStyle = CHART_COLOURS.ink;
    ctx.font = `${Math.max(11, Math.round(w / 60))}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText(m.label, c.x, c.y + size * 1.9);
  }
}
