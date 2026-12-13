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
  fishing: '#073F43',
  fishingHalo: '#FFF1C7',
} as const;

// Shared by the canvas and the chart key. The eye is cut out of the ink with the even-odd fill rule.
export const FISH_SYMBOL =
  'M-12 0 Q-10 -3.4 -6 -4.3 Q-4 -6 -1 -6 L-1 -4.5 Q3 -4 6.5 -1.3 L12 -4.6 L10.8 0 L12 4.6 L6.5 1.3 Q2 4.6 -2 4.5 L-3 6 L-5 4.3 Q-9 3.8 -12 0 Z M-6 -1 a1.2 1.2 0 1 1 -2.4 0 a1.2 1.2 0 1 1 2.4 0';
let fishPath: Path2D | undefined;

// Two shallow folds in the fly. The red quarters share the cloth's curved hem.
export const DISTRESS_SIGNAL = {
  cloth: 'M0 0 Q4.5 -2 9 0 T18 0 V12 Q13.5 14 9 12 T0 12 Z',
  quarters: 'M0 0 Q4.5 -2 9 0 V6 Q4.5 4 0 6 Z M9 6 Q13.5 8 18 6 V12 Q13.5 14 9 12 Z',
  ivory: '#fff3ce',
  red: '#c92d22',
  ink: '#39231d',
};
let clothPath: Path2D | undefined;
let quartersPath: Path2D | undefined;

const engraved = new WeakMap<ReadonlyArray<ReadonlyArray<Vec2>>, Path2D>();
const labelHalo = 3;
const labelGap = 6;
// Permit subpixel roundoff when a label is placed exactly one gap away from a symbol.
const clearGap = labelGap - 1e-8;
const anchorRadius = 7;

function fishMark(x: number, radius: number, width: number, fullChart: boolean) {
  const halfWidth = fullChart ? clamp(radius - 4, 10, 16) : clamp(radius - 3, 7, 10);
  const distance = radius >= halfWidth + 3 ? 0 : radius + halfWidth + 3;
  // Keep the entire fish and its halo on the sheet when a daily bank is near the eastern edge.
  const offset = x + distance + halfWidth + 1.5 > width ? -distance : distance;
  return { halfWidth, offset, scale: halfWidth / 12 };
}

/** Project taps on an offshore anchor or an offset fish back to the surveyed point. */
export function snapToChartSymbol(
  pos: Vec2,
  places: ChartData['places'],
  view: ChartView,
  width: number,
  fullChart: boolean,
  ctx: Pick<CanvasRenderingContext2D, 'isPointInPath'>,
): Vec2 {
  const radiusM = (anchorRadius * view.spanM) / width;
  for (const place of places) {
    if (place.kind === 'port' && Math.hypot(pos.x - place.pos.x, pos.z - place.pos.z) <= radiusM) return place.pos;
    if (place.kind !== 'fishing-ground') continue;
    const centre = worldToCanvas(place.pos, view, width, width);
    const { offset, scale } = fishMark(centre.x, (place.radiusM * width) / view.spanM, width, fullChart);
    if (!offset) continue;
    // The paint transform is restored after every frame. Test the tap in the fish path's local coordinates.
    const tap = worldToCanvas(pos, view, width, width);
    fishPath ??= new Path2D(FISH_SYMBOL);
    if (ctx.isPointInPath(fishPath, (tap.x - centre.x - offset) / scale, (tap.y - centre.y) / scale)) return place.pos;
  }
  return pos;
}

interface ChartLabel {
  readonly x: number;
  readonly y: number;
  /** Ink extents relative to the centred, alphabetic baseline, including any halo. */
  readonly left: number;
  readonly right: number;
  readonly ascent: number;
  readonly descent: number;
}

interface RescueFlag extends ChartLabel {
  readonly pos: Vec2;
}

/** Hit the cloth where it was painted, even if traffic has moved since the last frame. */
export function rescueAt(flag: RescueFlag | undefined, x: number, y: number): Vec2 | undefined {
  if (flag && Math.abs(x - flag.x) <= flag.left + 2 && Math.abs(y - flag.y) <= flag.ascent + 2) return flag.pos;
}

// Use the region edges, not the viewport, so a pan translates each name with its bank.
function sheetBounds(bounds: Bounds2, view: ChartView, width: number, height: number) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const corners = [minX, maxX].flatMap((x) => [minZ, maxZ].map((z) => worldToCanvas({ x, z }, view, width, height)));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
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
): RescueFlag | undefined {
  const { width: w, height: h } = opts;
  ctx.save();
  ctx.scale(ctx.canvas.width / w, ctx.canvas.height / h);
  ctx.fillStyle = CHART_COLOURS.sea;
  ctx.fillRect(0, 0, w, h);

  if (opts.grid) drawGrid(ctx, chart.bounds, view, w, h);

  const scale = w / view.spanM;
  const ports = chart.places.filter((place) => place.kind === 'port');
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
  // The stone quay and timber jetty project beyond the waterline. Fill overlapping
  // footprints together so the salt yard cannot cut a hole in the quay.
  ctx.fillStyle = '#b37b49';
  ctx.lineWidth = 0.9 / scale;
  for (const port of ports) {
    const landing = plate(port.landing);
    ctx.fill(landing);
    ctx.stroke(landing);
  }
  ctx.restore();

  const grounds = chart.places.filter((place) => place.kind === 'fishing-ground' || place.kind === 'patrol');
  const distress = chart.places.find((place) => place.kind === 'distress');
  const groundSymbols = new Map<string, ChartLabel>();
  for (const ground of grounds) {
    const { x, y } = worldToCanvas(ground.pos, view, w, h);
    const radius = ground.radiusM * scale;
    groundSymbols.set(
      ground.id,
      ground.kind === 'patrol' ? drawPatrol(ctx, x, y, radius) : drawFishingGround(ctx, x, y, radius, w, opts.labels),
    );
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

  const placeNames: ChartLabel[] = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const symbols = ports.flatMap((port) => {
    const town = worldToCanvas(port.settlement, view, w, h);
    ctx.beginPath();
    ctx.arc(town.x, town.y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#953f29';
    ctx.strokeStyle = '#fff1cb';
    ctx.lineWidth = 1.25;
    ctx.fill();
    ctx.stroke();
    // At small scales the anchorage takes priority if the two marks overlap.
    const { x, y } = worldToCanvas(port.pos, view, w, h);
    drawHarbour(ctx, x, y);
    return [
      { ...town, left: 4, right: 4, ascent: 4, descent: 4 },
      { x, y, left: anchorRadius, right: anchorRadius, ascent: anchorRadius, descent: anchorRadius },
    ];
  });
  symbols.sort((a, b) => a.y - b.y);
  // Use heading-independent footprints so turning a ship cannot move a name.
  const size = markerSize(w);
  const markerBounds = markers.map((m) => ({
    ...worldToCanvas(m.pos, view, w, h),
    left: size,
    right: size,
    ascent: size,
    descent: size,
  }));
  const stopRadius = w < 220 ? 8 : 10;
  const compact = opts.labels && w < 350;
  let flag: RescueFlag | undefined;
  const named = opts.labels ? chart.places : distress ? [...ports, distress] : ports;
  if (named.length) {
    ctx.fillStyle = CHART_COLOURS.ink;
    ctx.font = `italic ${Math.max(11, w / 55)}px Georgia, 'Times New Roman', serif`;
    ctx.lineWidth = labelHalo;
    ctx.strokeStyle = 'rgba(242,226,189,.9)';
    ctx.lineJoin = 'round';
    const placeName = (place: (typeof named)[number]) =>
      opts.labels && w >= 480 && place.kind === 'port' && place.owner ? `${place.name} · ${place.owner}` : place.name;
    const nameAnchor = (place: (typeof named)[number]) => {
      const c = worldToCanvas(place.kind === 'port' ? place.settlement : place.pos, view, w, h);
      return measureLabel(ctx, placeName(place), c.x, c.y, labelHalo / 2);
    };

    // Reserve the first line above each town before placing nearby geographic names.
    const towns = ports.map(nameAnchor);
    const harbourLabels = placeLabels(towns, symbols);
    const occupied = [...symbols, ...groundSymbols.values()];
    const positions = new Map<string, ChartLabel>();
    const traffic = [...markerBounds];
    if (compact || distress) {
      route?.stops.forEach((stop, i) => {
        const r = stopRadius + (i === opts.selectedStop ? 3 : 0);
        traffic.push({ ...worldToCanvas(stop, view, w, h), left: r, right: r, ascent: r, descent: r });
      });
    }
    // The scale overlays up to a quarter of the chart in the top right.
    const scaleBar = { x: w, y: 0, left: w / 4 + 14, right: 0, ascent: 0, descent: 36 };
    if (distress) {
      const anchor = nameAnchor(distress);
      const r = distress.radiusM * scale;
      const circle = { x: anchor.x, y: anchor.y, left: r, right: r, ascent: r, descent: r };
      flag = drawDistress(ctx, distress.pos, circle, traffic, occupied, w, h, opts.labels);
      occupied.push(circle, flag);
      const blocked = [...occupied, ...traffic];
      if (compact) blocked.push(scaleBar);
      const label = rescueName(anchor, flag, blocked, w, h, opts.labels);
      if (label) {
        occupied.push(label);
        positions.set(distress.id, label);
      }
    }
    if (compact) occupied.push(...traffic, scaleBar);
    const reserve = (id: string, anchor: ChartLabel, preferred: ChartLabel) => {
      const label = compact ? compactName(anchor, preferred, occupied, positions, w, h) : preferred;
      if (!label) return;
      occupied.push(label);
      positions.set(id, label);
    };
    ports.forEach((port, i) => {
      const town = towns[i]!;
      const above = harbourLabels[i]!;
      // On a narrow chart a fishing symbol can fill the gap above a town.
      // Try the same line as the town dot before crossing another landmark.
      const beside = { ...town, x: town.x + 4 + labelGap + town.left, y: town.y + (town.ascent - town.descent) / 2 };
      const label =
        [above, beside].find((candidate) => occupied.every((o) => labelsClear(candidate, o))) ??
        placeSecondaryLabel(above, occupied);
      reserve(port.id, town, label);
    });
    if (opts.labels) {
      // Keep bay and island names off the surveyed quay and jetty when zooming in.
      for (const port of ports) {
        for (const ring of port.landing) {
          if (!ring.length) continue;
          const points = ring.map((point) => worldToCanvas(point, view, w, h));
          const xs = points.map((point) => point.x);
          const ys = points.map((point) => point.y);
          const x = Math.min(...xs);
          const y = Math.min(...ys);
          occupied.push({ x, y, left: 0, right: Math.max(...xs) - x, ascent: 0, descent: Math.max(...ys) - y });
        }
      }
      const sheet = sheetBounds(chart.bounds, view, w, h);
      for (const ground of grounds) {
        const anchor = nameAnchor(ground);
        const label = placeGroundLabel(
          anchor,
          ground.radiusM * scale,
          occupied,
          groundSymbols.get(ground.id),
          sheet,
          markerBounds,
        );
        reserve(ground.id, anchor, label);
      }
      for (const place of named) {
        if (place.kind === 'port' || 'radiusM' in place) continue;
        const anchor = nameAnchor(place);
        reserve(place.id, anchor, placeSecondaryLabel(anchor, occupied));
      }
    }
    for (const place of named) {
      const label = positions.get(place.id);
      if (!label) continue;
      ctx.fillStyle = place.kind === 'distress' ? '#702419' : CHART_COLOURS.ink;
      drawLabel(ctx, placeName(place), label);
      placeNames.push(label);
    }
  }

  if (flag) placeNames.push(flag);
  markers.forEach((m, i) => {
    const duplicate = distress && m.kind === 'waypoint' && m.label === distress.name;
    drawMarker(
      ctx,
      duplicate ? { ...m, label: '' } : m,
      markerBounds[i]!,
      view,
      w,
      placeNames,
      markerBounds,
      compact ? h : undefined,
    );
  });
  if (route) {
    route.stops.forEach((pos, i) => {
      const c = worldToCanvas(pos, view, w, h);
      const current = i === route.currentIndex;
      const selected = i === opts.selectedStop;
      const radius = stopRadius;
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
  return flag;
}

function drawLabel(ctx: CanvasRenderingContext2D, name: string, { x, y }: ChartLabel): void {
  ctx.strokeText(name, x, y);
  ctx.fillText(name, x, y);
}

/** On small full charts keep the ink on the canvas, with tighter clearance around symbols than between names. */
function compactName(
  anchor: ChartLabel,
  preferred: ChartLabel,
  blocked: readonly ChartLabel[],
  positions: ReadonlyMap<string, ChartLabel>,
  width: number,
  height: number,
): ChartLabel | undefined {
  const { x, y, left, right, ascent, descent } = anchor;
  if (x < 0 || x > width || y < 0 || y > height || left + right > width - 2) return;
  if (
    preferred.x >= left + 1 &&
    preferred.x + right <= width - 1 &&
    preferred.y >= ascent + 1 &&
    preferred.y + descent <= height - 1 &&
    Math.abs(preferred.y - y) <= 2 * (ascent + descent)
  )
    return preferred;

  // A closest free position either lines up with the anchor or touches a clearance boundary.
  const names = new Set(positions.values());
  const gap = (b: ChartLabel) => (names.has(b) ? labelGap : 2);
  const middle = y + (ascent - descent) / 2;
  const lines = blocked.flatMap((b) => [b.y - b.ascent - descent - gap(b), b.y + b.descent + ascent + gap(b)]);
  const columns = [
    clamp(x, left + 1, width - right - 1),
    ...blocked.flatMap((b) => [b.x - b.left - right - gap(b), b.x + b.right + left + gap(b)]),
  ];
  let best: ChartLabel | undefined;
  // A name across the map would identify the wrong feature.
  let distance = (Math.min(width, height) / 3) ** 2;
  for (const baseline of [clamp(middle, ascent, height - descent), ...lines]) {
    if (baseline < ascent || baseline + descent > height) continue;
    for (const centre of columns) {
      if (centre < left + 1 || centre + right > width - 1) continue;
      const d = (centre - x) ** 2 + (baseline - middle) ** 2;
      if (d >= distance) continue;
      const candidate = { ...anchor, x: centre, y: baseline };
      if (blocked.every((b) => labelsClear(candidate, b, gap(b) - 1e-8))) {
        distance = d;
        best = candidate;
      }
    }
  }
  return best;
}

/** Try the flag's own line, then the nearest free line. Omit a name that cannot fit the disc. */
function rescueName(
  name: ChartLabel,
  flag: RescueFlag,
  blocked: readonly ChartLabel[],
  width: number,
  height: number,
  fullChart: boolean,
): ChartLabel | undefined {
  const cx = width / 2,
    cy = height / 2;
  if (
    fullChart
      ? name.x < 0 || name.x > width || name.y < 0 || name.y > height
      : Math.hypot(name.x - cx, name.y - cy) > cx
  )
    return;
  const { left, right, ascent, descent } = name;
  const middle = flag.y + (ascent - descent) / 2;
  const gap = fullChart ? labelGap : 3;
  const lines = blocked.flatMap((b) => [b.y - b.ascent - descent - gap, b.y + b.descent + ascent + gap]);
  lines.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  for (const y of [middle, ...lines]) {
    const dy = Math.max(cy - y + ascent, y + descent - cy);
    if (dy > cy) continue;
    const span = fullChart ? cx - 1 : Math.sqrt(Math.max(0, (cx - 1) ** 2 - dy ** 2));
    if (2 * span < left + right) continue;
    for (const target of [name.x, flag.x - flag.left - right - gap, flag.x + flag.right + left + gap]) {
      const x = clamp(target, cx - span + left, cx + span - right);
      const candidate = { ...name, x, y };
      if (blocked.every((b) => labelsClear(candidate, b, fullChart ? clearGap : 2))) return candidate;
    }
  }
}

function drawDistress(
  ctx: CanvasRenderingContext2D,
  pos: Vec2,
  { x, y, left: radius }: ChartLabel,
  traffic: readonly ChartLabel[],
  symbols: readonly ChartLabel[],
  width: number,
  height: number,
  fullChart: boolean,
): RescueFlag {
  const scale = fullChart ? 1 : 0.75;
  const half = 9 * scale;
  const left = half + 1;
  const ascent = 7 * scale + 1;
  // Keep the flag close unless a ship, waypoint or stop already occupies the site.
  const clear = fullChart ? 16 : 13;
  const candidates = [5, clear, -clear].flatMap((rise) =>
    [1, -1].map((side) => ({
      pos,
      side,
      x: x + side * half,
      y: y - rise - Math.sign(rise) * ascent,
      left,
      right: left,
      ascent,
      descent: ascent,
    })),
  );
  const fits = (c: RescueFlag) =>
    fullChart
      ? c.x >= left && c.x <= width - left && c.y >= ascent && c.y <= height - ascent
      : Math.hypot(Math.abs(c.x - width / 2) + left, Math.abs(c.y - height / 2) + ascent) <= width / 2;
  const visible = candidates.filter(fits);
  const free = visible.filter((c) => traffic.every((b) => labelsClear(c, b, 2)));
  const flag = free.find((c) => symbols.every((b) => labelsClear(c, b, 2))) ?? free[0] ?? visible[0] ?? candidates[0]!;
  const { ivory, ink, red } = DISTRESS_SIGNAL;
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.strokeStyle = ivory;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.strokeStyle = red;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.translate(x, flag.y - 6 * scale);
  ctx.scale(flag.side * scale, scale);
  clothPath ??= new Path2D(DISTRESS_SIGNAL.cloth);
  quartersPath ??= new Path2D(DISTRESS_SIGNAL.quarters);
  ctx.beginPath();
  // Stop the staff at a small ring's rim, so its fine outline stays closed.
  const end = radius < Math.abs(y - flag.y) - ascent ? y + Math.sign(flag.y - y) * radius : y;
  ctx.moveTo(0, (end - flag.y) / scale + 6);
  ctx.lineTo(0, flag.y < y ? -2 : 14);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = ivory;
  ctx.stroke();
  ctx.stroke(clothPath);
  ctx.lineWidth = 2;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.fillStyle = ivory;
  ctx.fill(clothPath);
  ctx.fillStyle = red;
  ctx.fill(quartersPath);
  ctx.lineWidth = 1.25;
  ctx.stroke(clothPath);
  ctx.restore();
  return flag;
}

function drawPatrol(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number): ChartLabel {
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
  const extent = Math.max(radius, size);
  return { x, y, left: extent, right: extent, ascent: extent, descent: extent };
}

function drawFishingGround(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  width: number,
  fullChart: boolean,
): ChartLabel {
  ctx.save();
  ctx.fillStyle = '#8edfc9ad';
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = CHART_COLOURS.fishingHalo;
  ctx.lineWidth = fullChart ? 5 : 3.5;
  ctx.stroke();
  ctx.strokeStyle = CHART_COLOURS.fishing;
  ctx.lineWidth = fullChart ? 2.25 : 1.75;
  ctx.stroke();
  ctx.clip();
  // Parallel chords across the whole disk, evenly spaced in CSS pixels.
  ctx.beginPath();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.48;
  for (let offset = -2 * radius; offset < 2 * radius; offset += 9) {
    ctx.moveTo(x + offset - radius, y + radius);
    ctx.lineTo(x + offset + radius, y - radius);
  }
  ctx.stroke();
  ctx.restore();

  // Keep the true casting boundary visible even when the fish no longer fits inside it.
  const { halfWidth, offset, scale } = fishMark(x, radius, width, fullChart);
  fishPath ??= new Path2D(FISH_SYMBOL);
  ctx.save();
  ctx.translate(x + offset, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 / scale;
  ctx.strokeStyle = CHART_COLOURS.fishingHalo;
  ctx.stroke(fishPath);
  ctx.fillStyle = CHART_COLOURS.fishing;
  ctx.fill(fishPath, 'evenodd');
  ctx.restore();
  const left = Math.max(radius, halfWidth + 1.5 - offset);
  const right = Math.max(radius, offset + halfWidth + 1.5);
  const height = Math.max(radius, halfWidth / 2 + 1.5);
  return { x, y, left, right, ascent: height, descent: height };
}

function drawHarbour(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = CHART_COLOURS.player;
  ctx.fillStyle = '#f6e5bb';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(0, 0, anchorRadius, 0, Math.PI * 2);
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
    // Keep names on or above a symbol clear of its ink.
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

function labelsClear(a: ChartLabel, b: ChartLabel, gap = clearGap): boolean {
  return (
    horizontalGap(a, b) >= gap || a.y - a.ascent >= b.y + b.descent + gap || b.y - b.ascent >= a.y + a.descent + gap
  );
}

/**
 * Name each ground next to its true boundary. On narrow charts an offset fish can leave
 * too little room to its right, so try nesting the name just above the fish first.
 */
export function placeGroundLabel(
  anchor: ChartLabel,
  radiusPx: number,
  occupied: readonly ChartLabel[],
  symbol?: ChartLabel,
  sheet?: ReturnType<typeof sheetBounds>,
  markers: readonly ChartLabel[] = [],
): ChartLabel {
  const middle = anchor.y + (anchor.ascent - anchor.descent) / 2;
  const height = symbol?.ascent ?? radiusPx;
  const above = anchor.y - height - anchor.descent - labelGap;
  const x = sheet ? clamp(anchor.x, sheet.left + anchor.left, sheet.right - anchor.right) : anchor.x;
  const candidates: ChartLabel[] = [
    { ...anchor, x, y: anchor.y + height + anchor.ascent + labelGap },
    { ...anchor, x: anchor.x + (symbol?.right ?? radiusPx) + labelGap + anchor.left, y: middle },
    { ...anchor, x, y: above },
    { ...anchor, x: anchor.x - (symbol?.left ?? radiusPx) - labelGap - anchor.right, y: middle },
  ];
  if (symbol && symbol.right > symbol.left) {
    candidates.splice(1, 0, { ...candidates[2]!, x: anchor.x + 2 * labelGap + anchor.left });
  }
  const fits = (c: ChartLabel) =>
    !sheet ||
    (c.x - c.left >= sheet.left &&
      c.x + c.right <= sheet.right &&
      c.y - c.ascent >= sheet.top &&
      c.y + c.descent <= sheet.bottom);
  // Traffic can change the preferred side, but never drag the baseline along with it.
  const available = (c: ChartLabel) => fits(c) && occupied.every((o) => labelsClear(c, o));
  const clearOfMarkers = (c: ChartLabel) => markers.every((m) => labelsClear(c, m, 1));
  const free = candidates.filter(available);
  const preferred = free.find(clearOfMarkers);
  if (preferred) return preferred;
  const below = candidates[0]!;
  if (!free.length) return placeSecondaryLabel(below, occupied);
  // Keep one end aligned with the mark. Allow at most one extra line below a crowded flag.
  const offset = Math.max(0, Math.min(anchor.left, anchor.right) - height);
  for (const y of [below.y, above, below.y + anchor.ascent + anchor.descent]) {
    for (const x of [anchor.x + offset, anchor.x - offset]) {
      const tucked = { ...anchor, x, y };
      if (available(tucked) && clearOfMarkers(tucked)) return tucked;
    }
  }
  return free[0]!;
}

/** Find the nearest free line around the labels and symbols already placed. */
function placeSecondaryLabel(anchor: ChartLabel, occupied: readonly ChartLabel[]): ChartLabel {
  const ranges = occupied
    .filter((label) => horizontalGap(anchor, label) < clearGap)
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

function markerSize(width: number): number {
  return clamp(width / 40, 7, 13);
}

function drawMarker(
  ctx: CanvasRenderingContext2D,
  m: ChartMarker,
  c: ChartLabel,
  view: ChartView,
  w: number,
  placeNames: readonly ChartLabel[],
  markerBounds: readonly ChartLabel[],
  compactHeight?: number,
): void {
  const size = markerSize(w);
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
    let name = measureLabel(ctx, m.label, c.x, c.y + size * 1.9);
    if (compactHeight !== undefined) {
      if (c.x < 0 || c.x > w || c.y < 0 || c.y > compactHeight || name.left + name.right > w - 2) return;
      const x = clamp(c.x, name.left + 1, w - name.right - 1);
      const y = name.y + name.descent > compactHeight ? c.y - size - name.descent - 2 : name.y;
      name = { ...name, x, y };
    }
    const clear =
      placeNames.every((place) => labelsClear(name, place)) &&
      markerBounds.every((other) => other === c || labelsClear(name, other, 1));
    if (clear) ctx.fillText(m.label, name.x, name.y);
  }
}
