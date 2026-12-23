import { feedingBout, fishingGrounds, offshoreGrounds, type Bank } from './fishing';
import { fishingMarks, type FishingMark } from './fishingChart';
import { towns } from './directory';
import type { Vec2 } from '@aos/contracts';
import { worldToCanvas, type ChartView } from '@aos/ui';
import { elevation, loadGrid } from './relief';
import { drawCoast, prepareSheet } from './chartSheet';
import { ink } from './chartOrnaments';
import { mobileWaypoints } from './mobileWaypoints';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { remainingM } from './bound';
import { isChosen } from './course';
import { crosses, overlaps, type LabelBox } from './chartLabels';
import { loadedCoast } from './geography';
import { portRange as range } from './portSearch';
import { engraverFont, metresEast as east, metresNorth as north, seaNames } from './chartNames';
import { townVignette, vignette } from './townVignettes';
import manifest from '@shared/data/world/mediterranean/manifest.json';

/** What the chart draws beyond the coast and the towns. */
export type ChartLayers = {
  pins: boolean;
  prices: boolean;
  food: boolean;
  fishing: boolean;
  villages: boolean;
  sites: boolean;
  sights: boolean;
  ships: boolean;
  goal: boolean;
};

export type Town = (typeof atlas.towns)[number];
export type Site = (typeof atlas.sites)[number];
export function waterfront(place: Town | Site) {
  return { x: (place.landing.x + place.approach.x) / 2, z: (place.landing.z + place.approach.z) / 2 };
}
export const { bounds } = manifest;
export { towns, findTowns } from './directory';
export const sites = atlas.sites;
export const coordinates = (p: Vec2) => ({
  lat: manifest.originLat + p.z / north,
  lon: manifest.originLon + p.x / east,
});
export interface ShipMark {
  message?: string;
  anchored?: boolean;
  bank?: Bank;
  offshoreBank?: Bank;
  utcMs?: number;
  speed?: number;
  epoch?: number;
  sails?: string;
  rowing?: boolean;
  pos: Vec2;
  headingRad: number;
  target: Vec2 | null;
  /** Stops still ahead, active stop first. Defaults to the target alone. */
  legs?: readonly Vec2[];
  /** The stops the captain chose (course.ts, isChosen). */
  picks?: readonly Vec2[];
  /** Ships in sight of the deck. */
  contacts?: readonly { x: number; z: number; name: string; passage?: { faction?: string } }[];
  windFromRad?: number;
  windSpeedMs?: number;
}
export type { LabelBox };
export type Hit = { x: number; y: number; place: Town | Site; radius: number; square?: boolean };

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

const paperInk = '#2e1f10',
  halo = '#f1e4c1',
  courseRed = '#962d19',
  stopFill = '#fff4ce';

/** Sizes the canvas to its box, clears it to paper and lays the coast. */
function lay(canvas: HTMLCanvasElement, view: ChartView, miniature: boolean, interacting = false, landing = view) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !w || !h) return;
  const d = Math.min(2, devicePixelRatio);
  if (canvas.width !== Math.round(w * d)) canvas.width = Math.round(w * d);
  if (canvas.height !== Math.round(h * d)) canvas.height = Math.round(h * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.fillStyle = '#ebdcb4';
  ctx.fillRect(0, 0, w, h);
  const fading = drawCoast(ctx, view, { w, h, d }, miniature, interacting, landing);
  return { ctx, w, h, d, fading, project: (p: Vec2) => worldToCanvas(p, view, w, h) };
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
  const sheet = lay(canvas, view, false, interacting, options.landing);
  if (!sheet) return { hits, labels: used, fading: false };
  const { ctx, w, h, d, project, fading } = sheet;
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
    drawContacts(ctx, ship, at, project, s, used);
    drawCourse(ctx, ship, at, project, { w, h, used, compact, miniature: false, times });
    drawShip(ctx, at, ship.headingRad, 1.15);
  }
  return { hits, labels: used, fading };
}

function drawTown(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  { active, town, first, ring }: { active: boolean; town: boolean; first: boolean; ring?: string },
) {
  ctx.lineWidth = active ? 2.5 : 1.4;
  ctx.strokeStyle = active ? stopFill : paperInk;
  ctx.fillStyle = active ? '#b32c13' : town ? (first ? '#a63d28' : '#c98a52') : '#165e5d';
  ctx.beginPath();
  if (town) ctx.arc(x, y, active ? 6 : first ? 4.2 : 3.2, 0, Math.PI * 2);
  else {
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x + 5, y);
    ctx.lineTo(x, y + 5);
    ctx.lineTo(x - 5, y);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  if (!ring) return;
  ctx.beginPath();
  ctx.arc(x, y, active ? 9 : 6.4, 0, Math.PI * 2);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 2;
  ctx.stroke();
}

type Point = { x: number; y: number };
function trace(ctx: CanvasRenderingContext2D, points: readonly Point[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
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

const groundInks = {
  shoal: { wash: 'rgba(20, 148, 168, 0.24)', line: '#0f5c6b', dash: [5, 4] },
  bank: { wash: 'rgba(196, 152, 68, 0.3)', line: '#8b5c1a', dash: [2, 3] },
  lamp: { wash: 'rgba(72, 74, 148, 0.26)', line: '#3c3684', dash: [6, 3] },
  'trolling-lane': { wash: 'rgba(24, 138, 102, 0.28)', line: '#116d52', dash: [7, 5] },
} as const;

/** The offshore grounds at their true size: a disc for each, a corridor for a trolling lane. */
function drawGrounds(
  ctx: CanvasRenderingContext2D,
  s: number,
  w: number,
  h: number,
  utcMs: number,
  project: (p: Vec2) => Point,
  miniature: boolean,
) {
  ctx.save();
  for (const g of offshoreGrounds(utcMs)) {
    const r = g.radiusM * s;
    const { wash, line, dash } = groundInks[g.kind as keyof typeof groundInks] ?? groundInks.shoal;
    const lane = g.kind === 'trolling-lane' && g.from && g.to;
    const ends = lane ? [project(g.from!), project(g.to!)] : [project(g)];
    const size = Math.max(miniature ? 4 : 6, r);
    if (ends.every((p) => p.x < -size) || ends.every((p) => p.x > w + size)) continue;
    if (ends.every((p) => p.y < -size) || ends.every((p) => p.y > h + size)) continue;
    const bout = g.kind === 'shoal' && !!feedingBout(g, utcMs);
    ctx.lineCap = 'round';
    if (lane) {
      trace(ctx, ends);
      ctx.strokeStyle = wash;
      ctx.lineWidth = Math.max(miniature ? 4 : 7, 2 * r);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(ends[0]!.x, ends[0]!.y, size, 0, Math.PI * 2);
      ctx.fillStyle = wash;
      ctx.fill();
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = miniature ? 1.3 : bout ? 2.2 : 1.6;
    ctx.setLineDash(bout ? [] : dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/** Ships in sight: a small hull for each, red under a pirate's flag. Far out they would only cover the ship. */
function drawContacts(
  ctx: CanvasRenderingContext2D,
  ship: ShipMark,
  at: Point,
  project: (p: Vec2) => Point,
  s: number,
  used: LabelBox[],
) {
  // Pirates last, over the others. Their names come first, so in a crowd they are the ones written.
  const seen = (ship.contacts ?? [])
    .map((contact) => ({ ...contact, ...project(contact), pirate: contact.passage?.faction === 'Pirates' }))
    .filter((p) => Math.hypot(p.x - at.x, p.y - at.y) >= 16)
    .sort((a, b) => Number(a.pirate) - Number(b.pirate));
  for (const { pirate, ...p } of seen) {
    ctx.beginPath();
    if (pirate) {
      ctx.moveTo(p.x, p.y - 5.5);
      ctx.lineTo(p.x + 5.5, p.y + 4.5);
      ctx.lineTo(p.x - 5.5, p.y + 4.5);
      ctx.closePath();
    } else ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = pirate ? '#7c1410' : '#2f6d78';
    ctx.strokeStyle = stopFill;
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    used.push({ l: p.x - 5, r: p.x + 5, t: p.y - 5, b: p.y + 5 });
  }
  if (s < 0.02) return;
  const font = `500 11px ${engraverFont}`;
  ctx.textAlign = 'left';
  ctx.strokeStyle = halo;
  for (const { pirate, name, ...p } of seen.reverse()) {
    const label = (pirate ? 'Pirate · ' : '') + name;
    const box = { l: p.x + 6, r: p.x + 8 + widthOf(ctx, font, label), t: p.y - 7, b: p.y + 7 };
    if (used.some((b) => overlaps(box, b))) continue;
    used.push(box);
    ctx.font = font;
    ctx.lineWidth = 3;
    ctx.strokeText(label, p.x + 7, p.y + 4);
    ctx.fillStyle = pirate ? '#7c1410' : '#1f4b54';
    ctx.fillText(label, p.x + 7, p.y + 4);
  }
}

const stopsOf = (ship: ShipMark) => (ship.legs?.length ? ship.legs : ship.target ? [ship.target] : []);

function drawCourse(
  ctx: CanvasRenderingContext2D,
  ship: ShipMark,
  p: Point,
  project: (p: Vec2) => Point,
  {
    w,
    h,
    used,
    compact,
    miniature,
    times,
  }: {
    w: number;
    h: number;
    used: LabelBox[];
    compact: boolean;
    miniature: boolean;
    times?: readonly string[];
  },
) {
  const stops = stopsOf(ship);
  if (!stops.length) return;
  // Always draw the entire course. Phone labels can move or disappear when
  // compressed, with the current waypoint also named above the chart.
  const marks = stops.map(project);
  trace(ctx, [p, ...marks]);
  if (!miniature) {
    ctx.strokeStyle = '#fff4ceb0';
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  ctx.strokeStyle = courseRed;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  const radius = miniature ? 6.5 : 8.5;
  ctx.textAlign = 'center';
  // Number only the stops the captain chose. The pilot's marks round the coast are small dots.
  const chosen = marks.map((_, i) => i).filter((i) => isChosen(stops, i, ship.picks));
  ctx.fillStyle = courseRed;
  marks.forEach((mark, i) => {
    if (chosen.includes(i)) return;
    ctx.beginPath();
    ctx.arc(mark.x, mark.y, miniature ? 1.8 : 3, 0, Math.PI * 2);
    ctx.fill();
  });
  const badges = compact
    ? mobileWaypoints(
        chosen.map((i) => marks[i]!),
        p,
        used,
        w,
        h,
      )
    : null;
  chosen.forEach((index, i) => {
    const point = marks[index]!;
    const t = badges ? badges.get(i) : point;
    if (!t) return;
    ctx.font = `bold ${miniature ? 9 : 11}px Georgia`;
    if (t.x !== point.x || t.y !== point.y) {
      trace(ctx, [point, t]);
      ctx.strokeStyle = courseRed;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(t.x, t.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = stopFill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = courseRed;
    ctx.stroke();
    ctx.fillStyle = '#7a2414';
    ctx.fillText(String(i + 1), t.x, t.y + (miniature ? 3 : 4));
    if (miniature) return;
    // Under each mark, the time to it. The last also gives the whole way still to sail.
    const last = index === stops.length - 1;
    const text = [last && !compact ? range(remainingM(ship.pos, stops)) : '', times?.[index]]
      .filter(Boolean)
      .join(' · ');
    if (!text) return;
    ctx.font = `700 12.5px ${engraverFont}`;
    const half = widthOf(ctx, ctx.font, text) / 2 + 3;
    const box = [t.y + radius + 14, t.y - radius - 6, t.y + radius + 30, t.y - radius - 22]
      .map((y) => ({ l: t.x - half, r: t.x + half, t: y - 11, b: y + 4 }))
      .find((b) => !used.some((o) => overlaps(b, o)));
    if (!box && !last) return;
    const y = box ? box.b - 4 : t.y + radius + 14;
    if (box) used.push(box);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = stopFill;
    ctx.strokeText(text, t.x, y);
    ctx.fillStyle = '#7a2414';
    ctx.fillText(text, t.x, y);
  });
}

function drawShip(ctx: CanvasRenderingContext2D, { x, y }: Point, headingRad: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(headingRad);
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.quadraticCurveTo(7, -3, 6, 9);
  ctx.lineTo(0, 6);
  ctx.lineTo(-6, 9);
  ctx.quadraticCurveTo(-7, -3, 0, -12);
  ctx.closePath();
  ctx.fillStyle = '#153447';
  ctx.strokeStyle = '#fff9de';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

const lastInset = new WeakMap<HTMLCanvasElement, string>();
/** Everything the small chart shows, to the quarter pixel and the degree. */
function insetState(canvas: HTMLCanvasElement, view: ChartView, ship: ShipMark) {
  const step = view.spanM / (canvas.clientWidth || 1) / 4;
  const spot = (p: Vec2) => Math.round(p.x / step) + ',' + Math.round(p.z / step);
  return [
    !!loadedCoast(),
    canvas.clientWidth,
    canvas.clientHeight,
    devicePixelRatio,
    spot(ship.pos),
    Math.round(ship.headingRad * 57),
    Math.floor((ship.utcMs ?? 0) / 60000),
    ...(ship.legs ?? (ship.target ? [ship.target] : [])).map(spot),
    ...(ship.contacts ?? []).map(spot),
  ].join(' ');
}

/** The small chart beside the helm: the water round the ship, its grounds and its course. Drawn only when it would change. */
export function drawInset(canvas: HTMLCanvasElement, view: ChartView, ship: ShipMark) {
  const state = insetState(canvas, view, ship);
  if (lastInset.get(canvas) === state) return;
  const sheet = lay(canvas, view, true);
  if (!sheet) return;
  lastInset.set(canvas, state);
  const { ctx, w, h, project } = sheet;
  const s = w / view.spanM;
  for (const place of towns) {
    const quay = project(waterfront(place));
    if (quay.x < 0 || quay.y < 0 || quay.x > w || quay.y > h) continue;
    drawTown(ctx, quay.x, quay.y, { active: false, town: true, first: place.rank === 1 });
  }
  if (ship.utcMs !== undefined) {
    drawGrounds(ctx, s, w, h, ship.utcMs, project, true);
    for (const bank of fishingGrounds(ship.utcMs)) {
      if (bank.offshore) continue;
      const mark = project(bank);
      const radius = bank.radiusM * s;
      if (mark.x < -radius || mark.y < -radius || mark.x > w + radius || mark.y > h + radius) continue;
      drawReef(ctx, mark, radius);
    }
  }
  const at = project(ship.pos);
  drawContacts(ctx, ship, at, project, 0, []);
  drawCourse(ctx, ship, at, project, { w, h, used: [], compact: false, miniature: true });
  drawShip(ctx, at, ship.headingRad, 1);
}

function drawReef(ctx: CanvasRenderingContext2D, { x, y }: Point, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(22, 205, 197, 0.3)';
  ctx.strokeStyle = '#065252';
  ctx.lineWidth = 1.4;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#136e69';
  ctx.strokeStyle = '#fff4cd';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y, 6, 3, 0, 0, Math.PI * 2);
  ctx.moveTo(x - 5, y);
  ctx.lineTo(x - 10, y - 4);
  ctx.lineTo(x - 10, y + 4);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
}
