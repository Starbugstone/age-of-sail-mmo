import { clamp, METRES_PER_NM, type Bounds2, type Vec2 } from '@aos/contracts';
import type { AnchoredZoom } from './pointerGesture';

export interface ChartView {
  /** World point at the canvas centre. */
  readonly center: Vec2;
  /** Metres shown across the canvas width. */
  readonly spanM: number;
  /** World bearing that points towards the top of the canvas (zero for north-up). */
  readonly rotationRad: number;
}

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

export function boundedChartCentre(center: Vec2, bounds: Bounds2): Vec2 {
  return { x: clamp(center.x, bounds.minX, bounds.maxX), z: clamp(center.z, bounds.minZ, bounds.maxZ) };
}

/** A drag moves the world under the pointer. The camera centre moves in the opposite direction. */
export function panChart(view: ChartView, dx: number, dy: number, width: number, height: number): Vec2 {
  return canvasToWorld(width / 2 - dx, height / 2 - dy, view, width, height);
}

/** Keep the same world point under the pointer when the horizontal span changes. */
export function zoomChartAt(view: ChartView, spanM: number, x: number, y: number, width: number, height: number): Vec2 {
  const before = canvasToWorld(x, y, view, width, height);
  const after = canvasToWorld(x, y, { ...view, spanM }, width, height);
  return { x: view.center.x + before.x - after.x, z: view.center.z + before.z - after.z };
}

/** Move the world point at the old midpoint to the new midpoint, across a change of scale. */
export function transformChart(
  view: ChartView,
  { factor, from, to }: AnchoredZoom,
  width: number,
  height: number,
  minSpan: number,
  maxSpan: number,
): ChartView {
  const spanM = clamp(view.spanM * factor, minSpan, maxSpan);
  const scaled = { ...view, spanM, center: zoomChartAt(view, spanM, from.x, from.y, width, height) };
  return { ...scaled, center: panChart(scaled, to.x - from.x, to.y - from.y, width, height) };
}

/** A labelled nautical mile increment no wider than a quarter of the chart. */
export function chartScale(spanM: number): { nm: number; percent: number } {
  const limit = spanM / METRES_PER_NM / 4;
  const magnitude = 10 ** Math.floor(Math.log10(limit));
  const increment = [5, 2, 1].find((candidate) => candidate * magnitude <= limit) ?? 1;
  const nm = Number((increment * magnitude).toPrecision(2));
  return { nm, percent: (nm * METRES_PER_NM * 100) / spanM };
}
