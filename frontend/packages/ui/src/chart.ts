/**
 * Canvas renderer for the nautical chart (minimap and full chart view).
 * Portolan-inspired but readable: washed sea, ink coastline, text labels, patterned shallows.
 */
import type { Bounds2, ChartData, Vec2 } from '@aos/contracts';

import { clamp } from '@aos/contracts';
import { worldToCanvas, type ChartView } from './chartView';
import { canvasBearingRotation } from './navigation';

export interface ChartMarker {
  readonly pos: Vec2;
  readonly headingRad: number;
  readonly label?: string;
  readonly kind: 'player' | 'ship' | 'waypoint';
}

export interface ChartRoute {
  readonly origin: Vec2;
  readonly stops: readonly Vec2[];
  readonly currentIndex: number;
  readonly warningLegs: readonly number[];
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
  fishing: '#244C48',
} as const;

const engraved = new WeakMap<ReadonlyArray<ReadonlyArray<Vec2>>, Path2D>();
const labelHalo = 3;
const labelGap = 6;

interface ChartLabel {
  readonly x: number;
  readonly y: number;
  /** Ink extents relative to the centred, alphabetic baseline, including any halo. */
  readonly left: number;
  readonly right: number;
  readonly ascent: number;
  readonly descent: number;
}

function measureLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, halo = 0): ChartLabel {
  const ink = ctx.measureText(text);
  return {
    x,
    y,
    left: ink.actualBoundingBoxLeft + halo,
    right: ink.actualBoundingBoxRight + halo,
    ascent: ink.actualBoundingBoxAscent + halo,
    descent: ink.actualBoundingBoxDescent + halo,
  };
}

function horizontalGap(a: ChartLabel, b: ChartLabel): number {
  return Math.max(b.x - a.x - b.left - a.right, a.x - b.x - a.left - b.right);
}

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
  opts: {
    width: number;
    height: number;
    labels: boolean;
    grid: boolean;
    waypointLine?: readonly Vec2[];
    route?: ChartRoute;
    selectedStop?: number;
  },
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

  const grounds = chart.places.filter((place) => 'radiusM' in place);
  for (const ground of grounds) {
    const { x, y } = worldToCanvas(ground.pos, view, w, h);
    if (ground.kind === 'patrol') drawPatrol(ctx, x, y, ground.radiusM * scale);
    else drawFishingGround(ctx, x, y, ground.radiusM * scale);
  }

  const route = opts.route;
  const points = route ? [route.origin, ...route.stops] : (opts.waypointLine ?? []);
  ctx.strokeStyle = CHART_COLOURS.route;
  ctx.lineWidth = 2;
  for (let i = 1; i < points.length; i++) {
    const from = worldToCanvas(points[i - 1]!, view, w, h);
    const to = worldToCanvas(points[i]!, view, w, h);
    ctx.globalAlpha = route && i - 1 < route.currentIndex ? 0.53 : 1;
    ctx.setLineDash(!route || route.warningLegs.includes(i - 1) ? [6, 5] : []);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);

  let placeNames: readonly ChartLabel[] = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const ports = chart.places.filter((place) => place.kind === 'port');
  const symbols = ports.map((port) => {
    const { x, y } = worldToCanvas(port.pos, view, w, h);
    drawHarbour(ctx, x, y);
    return { x, y, left: 7, right: 7, ascent: 7, descent: 7 };
  });
  symbols.sort((a, b) => a.y - b.y);
  const named = opts.labels ? chart.places : ports;
  if (named.length) {
    ctx.fillStyle = CHART_COLOURS.ink;
    ctx.font = `italic ${Math.max(11, w / 55)}px Georgia, 'Times New Roman', serif`;
    ctx.lineWidth = labelHalo;
    ctx.strokeStyle = 'rgba(242,226,189,.9)';
    ctx.lineJoin = 'round';
    const nameAnchor = (place: (typeof named)[number], offset = 0) => {
      const c = worldToCanvas(place.pos, view, w, h);
      return measureLabel(ctx, place.name, c.x, c.y + offset, labelHalo / 2);
    };

    // Harbour names keep their first line under the anchor symbol. Nearby names yield around them.
    const harbourLabels = placeLabels(
      ports.map((place) => nameAnchor(place, 22)),
      symbols,
    );
    const positions = new Map(ports.map((port, i) => [port.id, harbourLabels[i]!]));
    const occupied = [...symbols, ...harbourLabels];
    const positionName = (id: string, anchor: ChartLabel) => {
      const label = placeSecondaryLabel(anchor, occupied);
      occupied.push(label);
      positions.set(id, label);
    };
    if (opts.labels) {
      const geographic = named.filter((place) => place.kind !== 'port' && !('radiusM' in place));
      const geographicLabels = placeLabels(
        geographic.map((place) => nameAnchor(place)),
        symbols,
      );
      geographic.forEach((place, i) => positionName(place.id, geographicLabels[i]!));
      for (const ground of grounds) {
        const label = placeGroundLabel(nameAnchor(ground), ground.radiusM * scale, occupied);
        occupied.push(label);
        positions.set(ground.id, label);
      }
    }
    placeNames = named.map((place) => {
      const label = positions.get(place.id)!;
      drawLabel(ctx, place.name, label);
      return label;
    });
  }

  for (const m of markers) drawMarker(ctx, m, view, w, h, placeNames);
  if (route) {
    route.stops.forEach((pos, i) => {
      const c = worldToCanvas(pos, view, w, h);
      const current = i === route.currentIndex;
      const selected = i === opts.selectedStop;
      const radius = w < 220 ? 8 : 10;
      ctx.fillStyle = current ? '#173E59' : i < route.currentIndex ? '#d9cdae' : '#fbe5af';
      ctx.strokeStyle = current ? '#fff1cb' : CHART_COLOURS.route;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (selected) {
        ctx.strokeStyle = '#173E59';
        ctx.beginPath();
        ctx.arc(c.x, c.y, radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = current ? '#fff1cb' : CHART_COLOURS.ink;
      ctx.font = `700 ${w < 220 ? 10 : 12}px system-ui, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), c.x, c.y);
    });
  }
  ctx.restore();
}

function drawLabel(ctx: CanvasRenderingContext2D, name: string, { x, y }: ChartLabel): void {
  ctx.strokeText(name, x, y);
  ctx.fillText(name, x, y);
}

function drawPatrol(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  const size = 10;
  ctx.save();
  ctx.translate(x, y);

  ctx.strokeStyle = '#7b3627';
  ctx.fillStyle = '#8d3624';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(-3, size * 0.6);
  ctx.lineTo(-3, -size);
  ctx.lineTo(size, -size * 0.65);
  ctx.lineTo(-3, -size * 0.25);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawFishingGround(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  ctx.save();
  ctx.strokeStyle = CHART_COLOURS.fishing;
  ctx.fillStyle = '#e5e3b973';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.clip();
  ctx.beginPath();
  ctx.lineWidth = 1;
  for (let offset = -2 * radius; offset < 2 * radius; offset += 5) {
    ctx.moveTo(x + offset, y + radius);
    ctx.lineTo(x + offset + 2 * radius, y - radius);
  }
  ctx.stroke();
  ctx.restore();
}

function drawHarbour(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = CHART_COLOURS.player;
  ctx.fillStyle = '#f6e5bb';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -3.7, 1.15, 0, Math.PI * 2);
  ctx.moveTo(0, -2.5);
  ctx.lineTo(0, 4.2);
  ctx.moveTo(-2.2, -1);
  ctx.lineTo(2.2, -1);
  ctx.moveTo(-4, 0.8);
  ctx.quadraticCurveTo(-3.6, 3.8, 0, 4.5);
  ctx.quadraticCurveTo(3.6, 3.8, 4, 0.8);
  ctx.stroke();
  ctx.restore();
}

export function placeLabels(anchors: readonly ChartLabel[], symbols: readonly ChartLabel[] = []): ChartLabel[] {
  // Lay out the whole sheet top to bottom, even off-screen, so panning only translates the ink.
  const order = anchors.map((_, i) => i).sort((a, b) => anchors[a]!.y - anchors[b]!.y);
  const labels = [...anchors];
  const placed: ChartLabel[] = [];
  for (const i of order) {
    const anchor = anchors[i]!;
    let y = anchor.y;
    // Give a geographic name above a quay its own line above the engraved symbol.
    // The port name uses the first line below it.
    for (const symbol of symbols) {
      if (
        anchor.y <= symbol.y &&
        anchor.y + anchor.descent + labelGap > symbol.y - symbol.ascent &&
        horizontalGap(symbol, anchor) < labelGap
      )
        y = Math.min(y, symbol.y - symbol.ascent - anchor.descent - labelGap);
    }
    const baseline = y;
    for (const above of placed) {
      // Keep full vertical clearance until the ink is safely apart horizontally, then ease
      // back to the anchor over another gap. Zooming never flips a label across its neighbour.
      const gap = horizontalGap(above, anchor);
      const separation = clamp(2 - gap / labelGap, 0, 1);
      const below = above.y + above.descent + anchor.ascent + labelGap;
      y = Math.max(y, baseline + Math.max(0, below - baseline) * separation);
    }
    for (const symbol of symbols) {
      if (
        horizontalGap(symbol, anchor) < labelGap &&
        y + anchor.descent + labelGap > symbol.y - symbol.ascent &&
        y - anchor.ascent - labelGap < symbol.y + symbol.descent
      )
        y = symbol.y + symbol.descent + anchor.ascent + labelGap;
    }
    const label = { ...anchor, y };
    labels[i] = label;
    placed.push(label);
  }
  return labels;
}

function labelsClear(a: ChartLabel, b: ChartLabel): boolean {
  return (
    horizontalGap(a, b) >= labelGap ||
    a.y - a.ascent >= b.y + b.descent + labelGap ||
    b.y - b.ascent >= a.y + a.descent + labelGap
  );
}

/**
 * Name a fishing ground next to its circle: below, then right, above or left, whichever is free first.
 * Only when all four sides are taken does it fall back to the nearest free line below the circle,
 * so the name never drifts across a neighbouring harbour while space beside its own symbol is open.
 */
export function placeGroundLabel(anchor: ChartLabel, radiusPx: number, occupied: readonly ChartLabel[]): ChartLabel {
  const middle = anchor.y + (anchor.ascent - anchor.descent) / 2;
  const candidates: ChartLabel[] = [
    { ...anchor, y: anchor.y + radiusPx + anchor.ascent + labelGap },
    { ...anchor, x: anchor.x + radiusPx + labelGap + anchor.left, y: middle },
    { ...anchor, y: anchor.y - radiusPx - anchor.descent - labelGap },
    { ...anchor, x: anchor.x - radiusPx - labelGap - anchor.right, y: middle },
  ];
  return (
    candidates.find((c) => occupied.every((o) => labelsClear(c, o))) ?? placeSecondaryLabel(candidates[0]!, occupied)
  );
}

/** Find the nearest free line around the labels and symbols already placed. */
function placeSecondaryLabel(anchor: ChartLabel, occupied: readonly ChartLabel[]): ChartLabel {
  const ranges = occupied
    .filter((label) => horizontalGap(anchor, label) < labelGap)
    .map((label) => ({
      start: label.y - label.ascent - anchor.descent - labelGap,
      end: label.y + label.descent + anchor.ascent + labelGap,
    }))
    .sort((a, b) => a.start - b.start);
  let below = anchor.y;
  let above = anchor.y;
  for (const range of ranges) {
    if (range.start < below && below < range.end) below = range.end;
  }
  for (const range of ranges.reverse()) {
    if (range.start < above && above < range.end) above = range.start;
  }
  return { ...anchor, y: anchor.y - above <= below - anchor.y ? above : below };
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

function drawMarker(
  ctx: CanvasRenderingContext2D,
  m: ChartMarker,
  view: ChartView,
  w: number,
  h: number,
  placeNames: readonly ChartLabel[],
): void {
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
    const name = measureLabel(ctx, m.label, c.x, c.y + size * 1.9);
    const clear = placeNames.every(
      (place) =>
        horizontalGap(name, place) >= labelGap ||
        name.y - name.ascent >= place.y + place.descent + labelGap ||
        place.y - place.ascent >= name.y + name.descent + labelGap,
    );
    if (clear) ctx.fillText(m.label, name.x, name.y);
  }
}
