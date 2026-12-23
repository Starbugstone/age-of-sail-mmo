import type { Vec2 } from '@aos/contracts';
import type { ChartView } from '@aos/ui';
import { sites } from '@shared/data/world/mediterranean/atlas.json?sites';
import { remainingM } from './bound';
import {
  badgeRadius,
  drawContacts,
  drawCourse,
  drawGrounds,
  drawShip,
  drawTown,
  halo,
  layPaper,
  paperInk,
  stopFill,
  stopsOf,
  trace,
  waterfront,
  type Hit,
  type Point,
  type ShipMark,
  type Site,
  type Town,
} from './chart';
import { engraverFont, ink, metresEast as east } from './chartInk';
import { crosses, overlaps, type LabelBox } from './chartLabels';
import { seaNames } from './chartNames';
import { drawCoast, prepareSheet } from './chartSheet';
import { isChosen } from './course';
import { towns } from './directory';
import { fishingMarks, type FishingMark } from './fishingChart';
import { mobileWaypoints } from './mobileWaypoints';
import { portRange as range } from './portSearch';
import { elevation, loadGrid } from './relief';
import { townVignette, vignette } from './townVignettes';

/** Everything only the opened chart needs. It loads after the helm (later.ts), so the start imports none of it. */
export { sites };

let dry: ((p: Vec2) => boolean) | undefined;
/** Whether the overview grid has land there. It is too coarse to tell one side of a quay from the other. */
export const onDryLand = (p: Vec2) => !!dry?.(p);
/** Of the chart around the ship, as it opens. */
export const openingSpanM = 240000;
/** Loads the relief. With a `ship`, also draws the coast around it ahead of the first opening. */
export async function prepareChart(ship?: Vec2) {
  if (dry) return;
  const grid = await loadGrid();
  dry = ({ x, z }) => elevation(grid, x, z) > 0;
  prepareSheet(grid, ship && { center: ship, spanM: openingSpanM, rotationRad: 0 });
}

/** What the chart writes under a port: how its prices stand, and what the hold's cargo fetches there. */
export interface PortMark {
  /** Absent while its prices are unknown. */
  color?: string;
  sale?: { text: string; best: boolean };
}
export interface ChartOptions {
  selected?: Town | Site;
  sites?: boolean;
  ship?: ShipMark;
  villages?: boolean;
  /** A wheel, pinch or glide is under way: the last coast sheet may stand in, scaled. */
  interacting?: boolean;
  /** Where an easing zoom will come to rest: the next sheet is engraved for it at once. */
  landing?: ChartView;
  /** Receives the fishing marks. Absent while that layer is off. */
  fishing?: (marks: FishingMark[]) => void;
  market?: (id: string) => PortMark | undefined;
  compact?: boolean;
  /** Time to each stop ahead, in words. */
  times?: readonly string[];
  /** The place the captain's log points to, under its medallion. */
  goal?: Vec2;
}

const widths = new Map<string, number>();
function widthOf(ctx: CanvasRenderingContext2D, font: string, text: string) {
  const key = font + text;
  let width = widths.get(key);
  if (width === undefined) {
    ctx.font = font;
    width = ctx.measureText(text).width;
    // The face may still be on its way: remember only what it measured.
    if (document.fonts.check(font)) widths.set(key, width);
  }
  return width;
}

export function draw(canvas: HTMLCanvasElement, view: ChartView, options: ChartOptions = {}) {
  const { selected, ship, villages = false, interacting = false, compact = false, market, times } = options;
  const hits: Hit[] = [];
  const used: LabelBox[] = [];
  const paper = layPaper(canvas, view);
  if (!paper) return { hits, labels: used, fading: false };
  const { ctx, w, h, d, project } = paper;
  const fading = drawCoast(ctx, view, paper, interacting, options.landing);
  const s = w / view.spanM;
  const degree = s * east;
  // The numbered stops keep their places: no name or picture goes under them.
  const stops: LabelBox[] = [];
  const free = (box: LabelBox) => !used.some((b) => overlaps(box, b)) && !stops.some((b) => overlaps(box, b));

  const at = ship && project(ship.pos);
  if (at) used.push({ l: at.x - 11, r: at.x + 11, t: at.y - 12, b: at.y + 12 });
  if (options.goal) {
    const { x, y } = project(options.goal);
    used.push({ l: x - 20, r: x + 20, t: y - 47, b: y - 4 });
  }
  const course = ship && at ? [at, ...stopsOf(ship).map(project)] : [];
  course.slice(1).forEach(({ x, y }, i) => {
    if (isChosen(stopsOf(ship!), i, ship!.picks)) stops.push({ l: x - 9, r: x + 9, t: y - 9, b: y + 9 });
  });
  const onCourse = (box: LabelBox) => course.some((p, i) => i > 0 && crosses(course[i - 1]!, p, box));
  for (const { size, letters } of seaNames(s, project, w, h))
    for (const { x, y } of letters)
      used.push({ l: x - size * 0.4, r: x + size * 0.4, t: y - size * 0.45, b: y + size * 0.45 });

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const places: (Town | Site)[] = options.sites ? [...towns, ...sites] : towns;
  const markers: (Town | Site)[] = selected ? [selected, ...places] : places;
  const great: { x: number; y: number; country: string }[] = [];
  const deepest = degree > 175 ? 4 : degree > 115 ? 3 : degree > 40 ? 2 : 1;
  const hamlets = degree <= 175 && (villages || degree > 65);
  for (const place of markers) {
    const active = place === selected;
    if (active && hits[0]?.place === place) continue;
    const town = 'name' in place;
    if (!active && villages && town && place.rank !== 4) continue;
    const hamlet = town && place.rank === 4 && hamlets;
    if (!active && !hamlet && (town ? place.rank > deepest : degree < 100)) continue;
    const { x, y } = town ? project(place.pos) : project(waterfront(place));
    if (!active && (x < -260 || y < -20 || x > w + 260 || y > h + 20)) continue;
    if (!active && hamlet) {
      if (x < 0 || y < 0 || x > w || y > h) continue;
      if (villages || free({ l: x, r: x, t: y, b: y })) {
        ctx.fillStyle = '#5b3a20';
        ctx.beginPath();
        ctx.arc(x, y, villages ? 2.75 : 1.75, 0, Math.PI * 2);
        ctx.fill();
      }
      hits.push({ x, y, place, radius: villages ? 3 : 2 });
      continue;
    }
    if (town && view.spanM <= 60000) {
      const quay = project(waterfront(place));
      if (active || Math.hypot(quay.x - x, quay.y - y) > 10) drawQuay(ctx, { x, y }, quay, active);
      if (quay.x >= -4 && quay.y >= -4 && quay.x <= w + 4 && quay.y <= h + 4)
        hits.push({ ...quay, place, radius: 5, square: true });
    }
    if (!active && (x < 0 || y < 0 || x > w || y > h)) continue;
    const name = town ? place.name : active ? 'Shore site' : '';
    const first = town && place.rank === 1;
    const font = `${active || first ? 700 : 500} ${active ? 16 : first ? 14.5 : 12.5}px ${engraverFont}`;
    const length = name ? widthOf(ctx, font, name) : 0;
    const known = market && town ? market(place.id) : undefined;
    const sale = known?.sale;
    const saleFont = `700 11px ${engraverFont}`;
    const wide = Math.max(length, sale ? widthOf(ctx, saleFont, sale.text) + 13 : 0);
    const tall = sale ? 22 : 9;
    // Beside the dot if there is room, then on its other side, below it or above.
    const box = (left: number, base: number): LabelBox => ({
      l: left - 3,
      r: left + wide + 3,
      t: base - 13,
      b: base + tall - 4,
    });
    const spots = [
      [x + 9, y + 5],
      [x - 9 - wide, y + 5],
      [x - wide / 2, y + 20],
      [x - wide / 2, y - 9 - (sale ? 13 : 0)],
      // Further off, clear of the ship lying at the quay.
      [x + 18, y + 7],
      [x - 18 - wide, y + 7],
      [x - wide / 2, y + 30],
    ] as const;
    const inside = (b: LabelBox) => b.l >= 0 && b.r <= w;
    const open = spots.filter(([l, base], i) => (i < 4 || first) && inside(box(l, base)) && free(box(l, base)));
    const spot =
      open.find(([l, base]) => !onCourse(box(l, base))) ??
      open[0] ??
      (active ? (spots.find(([l, base]) => inside(box(l, base))) ?? spots[0]) : undefined);
    const dot = { l: x - 5, r: x + 5, t: y - 5, b: y + 5 };
    if (!spot && !free(dot)) continue;
    used.push(dot);
    hits.push({ x, y, place, radius: active ? 8 : 5 });
    drawTown(ctx, x, y, { active, town, first, ring: known?.color });
    if (!spot || !name) continue;
    const [tx, base] = spot;
    used.push(box(tx, base));
    ctx.font = font;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = halo;
    ctx.strokeText(name, tx, base);
    ctx.fillStyle = active ? '#872412' : paperInk;
    ctx.fillText(name, tx, base);
    if (sale) {
      ctx.font = saleFont;
      ctx.lineWidth = 3;
      ctx.strokeText(sale.text, tx + 12, base + 13);
      ctx.fillStyle = sale.best ? '#1c5a33' : '#54401f';
      ctx.fillText(sale.text, tx + 12, base + 13);
      ctx.beginPath();
      ctx.arc(tx + 5, base + 9, 4, 0, Math.PI * 2);
      ctx.fillStyle = sale.best ? '#d9a83f' : '#cdbb92';
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    if (active && s > 0.016) drawBerth(ctx, project(place.approach), project(place.landing));
    if (first && degree < 900) great.push({ x, y, country: place.country });
  }
  // The pictures of the great ports take whatever room the names have left.
  for (const { x, y, country } of great) {
    const size = degree < 40 ? 0.8 : 1;
    const pw = vignette.width * size,
      ph = vignette.height * size;
    const box = [
      [x - pw / 2, y - ph - 5],
      [x - pw - 6, y - ph + 4],
      [x + 6, y - ph - 6],
      [x - pw / 2, y + 7],
    ]
      .map(([l, t]) => ({ l: l!, r: l! + pw, t: t!, b: t! + ph }))
      .find((b) => b.t > 0 && b.l > 0 && b.r < w && free(b));
    if (!box) continue;
    used.push(box);
    ctx.drawImage(townVignette(country, d * size), box.l, box.t, pw, ph);
  }
  if (options.fishing && ship?.utcMs !== undefined) {
    drawGrounds(ctx, s, w, h, ship.utcMs, project, false);
    options.fishing(fishingMarks(view.spanM, w, h, ship.utcMs, project, used));
  }
  if (ship && at) {
    const seen = drawContacts(ctx, ship, at, project);
    for (const { x, y } of seen) used.push({ l: x - 5, r: x + 5, t: y - 5, b: y + 5 });
    if (s >= 0.02) nameContacts(ctx, seen, used);
    const badges = compact ? (points: Point[]) => mobileWaypoints(points, at, used, w, h) : undefined;
    noteStops(ctx, ship, drawCourse(ctx, ship, at, project, false, badges), { compact, times, used });
    drawShip(ctx, at, ship.headingRad, 1.15);
  }
  return { hits, labels: used, fading };
}

/** The names of the ships in sight, where there is room. Pirates choose first. */
function nameContacts(ctx: CanvasRenderingContext2D, seen: ReturnType<typeof drawContacts>, used: LabelBox[]) {
  const font = `500 11px ${engraverFont}`;
  ctx.textAlign = 'left';
  ctx.strokeStyle = halo;
  for (const { pirate, name, x, y } of [...seen].reverse()) {
    const label = (pirate ? 'Pirate · ' : '') + name;
    const box = { l: x + 6, r: x + 8 + widthOf(ctx, font, label), t: y - 7, b: y + 7 };
    if (used.some((b) => overlaps(box, b))) continue;
    used.push(box);
    ctx.font = font;
    ctx.lineWidth = 3;
    ctx.strokeText(label, x + 7, y + 4);
    ctx.fillStyle = pirate ? '#7c1410' : '#1f4b54';
    ctx.fillText(label, x + 7, y + 4);
  }
}

/** Under each numbered stop, the time to it. The last also gives the whole way still to sail. */
function noteStops(
  ctx: CanvasRenderingContext2D,
  ship: ShipMark,
  marks: ReturnType<typeof drawCourse>,
  { compact, times, used }: { compact: boolean; times?: readonly string[]; used: LabelBox[] },
) {
  const stops = stopsOf(ship);
  for (const { index, x, y } of marks) {
    const last = index === stops.length - 1;
    const text = [last && !compact ? range(remainingM(ship.pos, stops)) : '', times?.[index]]
      .filter(Boolean)
      .join(' · ');
    if (!text) continue;
    const font = `700 12.5px ${engraverFont}`;
    const half = widthOf(ctx, font, text) / 2 + 3;
    const under = badgeRadius + 14,
      over = badgeRadius + 6;
    const box = [under, -over, under + 16, -over - 16]
      .map((dy) => ({ l: x - half, r: x + half, t: y + dy - 11, b: y + dy + 4 }))
      .find((b) => !used.some((o) => overlaps(b, o)));
    if (!box && !last) continue;
    const base = box ? box.b - 4 : y + under;
    if (box) used.push(box);
    ctx.font = font;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = stopFill;
    ctx.strokeText(text, x, base);
    ctx.fillStyle = '#7a2414';
    ctx.fillText(text, x, base);
  }
}

function drawQuay(ctx: CanvasRenderingContext2D, town: Point, quay: Point, active: boolean) {
  if (active) {
    ctx.strokeStyle = '#49331c';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 5]);
    trace(ctx, [town, quay]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = '#15374c';
  ctx.fillRect(quay.x - 4, quay.y - 4, 8, 8);
  ctx.strokeStyle = halo;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(quay.x - 4, quay.y - 4, 8, 8);
}

function drawBerth(ctx: CanvasRenderingContext2D, approach: Point, landing: Point) {
  ctx.strokeStyle = '#15374c';
  ctx.lineWidth = 2;
  trace(ctx, [approach, landing]);
  ctx.stroke();
  ctx.fillStyle = '#fff7d4';
  ctx.beginPath();
  ctx.arc(approach.x, approach.y, 4, 0, 2 * Math.PI);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#832c1d';
  ctx.fillRect(landing.x - 3, landing.y - 3, 6, 6);
}
