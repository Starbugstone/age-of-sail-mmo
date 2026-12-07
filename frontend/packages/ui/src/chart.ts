/**
 * Canvas renderer for the nautical chart (minimap and full chart view).
 * Portolan-inspired but readable: washed sea, ink coastline, text labels, patterned shallows.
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
  sea: '#98B4B0',
  seaDeep: '#6E9296',
  land: '#E1C798',
  ink: '#3B2A1A',
  shallows: '#D7D1AD',
  soundingInk: '#52786D',
  player: '#173E59',
  route: '#7A4A1E',
} as const;

const engraved = new WeakMap<ReadonlyArray<ReadonlyArray<Vec2>>, Path2D>();

function plate(rings: ReadonlyArray<ReadonlyArray<Vec2>>): Path2D {
  let path = engraved.get(rings);
  if (!path) {
    path = new Path2D();
    for (const ring of rings) {
      if (!ring.length) continue;
      path.moveTo(ring[0]!.x, ring[0]!.z);
      for (let i = 1; i < ring.length; i++) path.lineTo(ring[i]!.x, ring[i]!.z);
      path.closePath();
    }
    engraved.set(rings, path);
  }
  return path;
}

export function drawChart(
  ctx: CanvasRenderingContext2D,
  chart: ChartData,
  view: ChartView,
  markers: ReadonlyArray<ChartMarker>,
  opts: { width: number; height: number; labels: boolean; grid: boolean; route?: ReadonlyArray<Vec2> },
): void {
  const { width: w, height: h } = opts;
  ctx.save();
  ctx.scale(ctx.canvas.width / w, ctx.canvas.height / h);
  ctx.fillStyle = CHART_COLOURS.sea;
  ctx.fillRect(0, 0, w, h);

  if (opts.grid) drawGrid(ctx, chart.bounds, view, w, h);

  const scale = w / view.spanM;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(scale, -scale);
  ctx.rotate(view.rotationRad);
  ctx.translate(-view.center.x, -view.center.z);
  const shore = plate(chart.coastlines);
  const soundings = plate(chart.shallows);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = CHART_COLOURS.seaDeep;
  ctx.lineWidth = 5 / scale;
  ctx.stroke(soundings);
  ctx.fillStyle = CHART_COLOURS.shallows;
  ctx.fill(soundings, 'evenodd');
  ctx.setLineDash([1.3 / scale, 2.4 / scale]);
  ctx.strokeStyle = CHART_COLOURS.soundingInk;
  ctx.lineWidth = 1.5 / scale;
  ctx.stroke(soundings);
  ctx.setLineDash([]);
  ctx.fillStyle = CHART_COLOURS.land;
  ctx.fill(shore, 'evenodd');
  if (chart.relief) {
    ctx.fillStyle = 'rgba(151,115,70,.15)';
    ctx.strokeStyle = 'rgba(113,81,56,.32)';
    ctx.lineWidth = 0.65 / scale;
    for (const level of chart.relief) {
      const path = plate(level.rings);
      ctx.fill(path, 'evenodd');
      ctx.stroke(path);
    }
  }
  ctx.strokeStyle = CHART_COLOURS.ink;
  ctx.lineWidth = Math.max(0.85, w / 820) / scale;
  ctx.stroke(shore);
  ctx.restore();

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
    const lineHeight = Math.max(11, Math.round(w / 55));
    const anchors = chart.places.map((place) => {
      const c = worldToCanvas(place.pos, view, w, h);
      return { x: c.x, y: c.y, width: ctx.measureText(place.name).width };
    });
    const spots = placeLabels(anchors, lineHeight);
    for (let i = 0; i < chart.places.length; i++) {
      const place = chart.places[i]!;
      const c = spots[i]!;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(242,226,189,.9)';
      ctx.lineJoin = 'round';
      ctx.strokeText(place.name, c.x, c.y);
      ctx.fillText(place.name, c.x, c.y);
    }
  }

  for (const m of markers) drawMarker(ctx, m, view, w, h);
  ctx.restore();
}

/**
 * Keep place names apart on a small sheet (a phone chart at "Fit region" put two names on one
 * line). Greedy and stable: each name keeps its anchor when free, otherwise it takes the nearest
 * free line below or above. Positions are text baselines with centred alignment, in CSS pixels.
 */
export function placeLabels(
  anchors: ReadonlyArray<{ readonly x: number; readonly y: number; readonly width: number }>,
  lineHeight: number,
): Array<{ x: number; y: number }> {
  const placed: Array<{ x: number; y: number; half: number }> = [];
  const gap = 4;
  const clear = (x: number, y: number, half: number) =>
    placed.every((p) => Math.abs(p.x - x) >= p.half + half + gap || Math.abs(p.y - y) >= lineHeight);
  return anchors.map((a) => {
    const half = a.width / 2;
    let y = a.y;
    for (const lines of [0, 1, -1, 2, -2]) {
      y = a.y + lines * lineHeight * 1.15;
      if (clear(a.x, y, half)) break;
      y = a.y;
    }
    placed.push({ x: a.x, y, half });
    return { x: a.x, y };
  });
}

function drawGrid(ctx: CanvasRenderingContext2D, b: Bounds2, view: ChartView, w: number, h: number): void {
  // Rhumb bearings radiate from a fixed windrose on the sheet, beneath the coast ink.
  const hub = worldToCanvas({ x: b.minX + (b.maxX - b.minX) * 0.12, z: b.minZ + (b.maxZ - b.minZ) * 0.21 }, view, w, h);
  const reach = Math.hypot(w, h);
  ctx.strokeStyle = 'rgba(104,76,45,.22)';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const bearing = (i * Math.PI) / 8 - view.rotationRad;
    ctx.moveTo(hub.x, hub.y);
    ctx.lineTo(hub.x + Math.sin(bearing) * reach, hub.y - Math.cos(bearing) * reach);
  }
  ctx.stroke();
  const arm = Math.max(9, w / 46);
  ctx.save();
  ctx.translate(hub.x, hub.y);
  ctx.rotate(-view.rotationRad);
  ctx.lineWidth = 1;
  ctx.strokeStyle = CHART_COLOURS.ink;
  ctx.beginPath();
  ctx.arc(0, 0, arm * 0.61, 0, 2 * Math.PI);
  ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const length = i % 2 ? arm * 0.55 : arm;
    ctx.fillStyle = i % 2 ? '#B88850' : '#62482D';
    ctx.beginPath();
    ctx.moveTo(0, -length);
    ctx.lineTo(arm * 0.15, 0);
    ctx.lineTo(0, arm * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(Math.PI / 4);
  }
  ctx.fillStyle = CHART_COLOURS.ink;
  ctx.font = `bold ${Math.max(11, w / 65)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('N', 0, -arm - 4);
  ctx.restore();
  const step = 1000;
  ctx.strokeStyle = 'rgba(59,42,26,0.10)';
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
