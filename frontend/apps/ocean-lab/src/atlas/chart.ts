import { questSign } from './quest/questMark';
import type { QuestPin } from './quest/questPins';
import type { Vec2 } from '@aos/contracts';
import { worldToCanvas, type ChartView } from '@aos/ui';
import type atlas from '@shared/data/world/mediterranean/atlas.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { metresEast as east, metresNorth as north } from './chartInk';
import type { LabelBox } from './chartLabels';
import { washSheet } from './chartPaint';
import { place, sheetPlacement, sheetSpec, type Sheet, type Viewport } from './chartPlace';
import { isChosen } from './course';
import { towns } from './directory';
import { feedingBout, fishingGrounds, offshoreGrounds, type Bank } from './fishing';
import { loadedCoast } from './geography';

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
export const coordinates = (p: Vec2) => ({
  lat: manifest.originLat + p.z / north,
  lon: manifest.originLon + p.x / east,
});
export interface ShipMark {
  /** Where somebody waits for the captain, for the small chart. */
  quests?: readonly QuestPin[];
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

export const paperInk = '#2e1f10',
  halo = '#f1e4c1',
  stopFill = '#fff4ce',
  badgeRadius = 8.5;
const courseRed = '#962d19';

/** Sizes the canvas to its box and clears it to paper. */
export function layPaper(canvas: HTMLCanvasElement, view: ChartView) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !w || !h) return;
  const d = Math.min(2, devicePixelRatio);
  if (canvas.width !== Math.round(w * d)) canvas.width = Math.round(w * d);
  if (canvas.height !== Math.round(h * d)) canvas.height = Math.round(h * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.fillStyle = '#ebdcb4';
  ctx.fillRect(0, 0, w, h);
  return { ctx, w, h, d, project: (p: Vec2) => worldToCanvas(p, view, w, h) };
}

export function drawTown(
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

export type Point = { x: number; y: number };
export function trace(ctx: CanvasRenderingContext2D, points: readonly Point[]) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
}

const groundInks = {
  shoal: { wash: 'rgba(20, 148, 168, 0.24)', line: '#0f5c6b', dash: [5, 4] },
  bank: { wash: 'rgba(196, 152, 68, 0.3)', line: '#8b5c1a', dash: [2, 3] },
  lamp: { wash: 'rgba(72, 74, 148, 0.26)', line: '#3c3684', dash: [6, 3] },
  'trolling-lane': { wash: 'rgba(24, 138, 102, 0.28)', line: '#116d52', dash: [7, 5] },
} as const;

/** The offshore grounds at their true size: a disc for each, a corridor for a trolling lane. */
export function drawGrounds(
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

/**
 * Ships in sight: a small hull for each, red under a pirate's flag. Far out they would only cover the ship.
 * Returns those drawn, pirates last.
 */
export function drawContacts(ctx: CanvasRenderingContext2D, ship: ShipMark, at: Point, project: (p: Vec2) => Point) {
  const seen = (ship.contacts ?? [])
    .map((contact) => ({ name: contact.name, ...project(contact), pirate: contact.passage?.faction === 'Pirates' }))
    .filter((p) => Math.hypot(p.x - at.x, p.y - at.y) >= 16)
    .sort((a, b) => Number(a.pirate) - Number(b.pirate));
  for (const { pirate, x, y } of seen) {
    ctx.beginPath();
    if (pirate) {
      ctx.moveTo(x, y - 5.5);
      ctx.lineTo(x + 5.5, y + 4.5);
      ctx.lineTo(x - 5.5, y + 4.5);
      ctx.closePath();
    } else ctx.arc(x, y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = pirate ? '#7c1410' : '#2f6d78';
    ctx.strokeStyle = stopFill;
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
  }
  return seen;
}

export const stopsOf = (ship: ShipMark) => (ship.legs?.length ? ship.legs : ship.target ? [ship.target] : []);

/**
 * The whole course, always, with a number at each stop the captain chose. `badges` may move or leave
 * out a number that has no room. Returns where the numbers went, by stop.
 */
export function drawCourse(
  ctx: CanvasRenderingContext2D,
  ship: ShipMark,
  p: Point,
  project: (p: Vec2) => Point,
  miniature: boolean,
  badges?: (points: Point[]) => Map<number, Point>,
) {
  const stops = stopsOf(ship);
  if (!stops.length) return [];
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
  const placed = badges?.(chosen.map((i) => marks[i]!));
  return chosen.flatMap((index, i) => {
    const point = marks[index]!;
    const t = placed ? placed.get(i) : point;
    if (!t) return [];
    ctx.font = `bold ${miniature ? 9 : 11}px Georgia`;
    if (t.x !== point.x || t.y !== point.y) {
      trace(ctx, [point, t]);
      ctx.strokeStyle = courseRed;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(t.x, t.y, miniature ? 6.5 : badgeRadius, 0, Math.PI * 2);
    ctx.fillStyle = stopFill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = courseRed;
    ctx.stroke();
    ctx.fillStyle = '#7a2414';
    ctx.fillText(String(i + 1), t.x, t.y + (miniature ? 3 : 4));
    return [{ index, x: t.x, y: t.y }];
  });
}

export function drawShip(ctx: CanvasRenderingContext2D, { x, y }: Point, headingRad: number, size: number) {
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

const coasts = new WeakMap<HTMLCanvasElement, Sheet>();
/** The washes and sea lines alone, on the page's own thread: it is small, and slides on its margin. */
function layCoast(ctx: CanvasRenderingContext2D, view: ChartView, screen: Viewport) {
  let sheet = coasts.get(ctx.canvas);
  let rect = sheet && sheetPlacement(sheet, view, screen, false);
  if (!sheet || !rect) {
    const spec = { ...sheetSpec(view, screen, false), miniature: true };
    const picture = sheet?.canvas instanceof HTMLCanvasElement ? sheet.canvas : document.createElement('canvas');
    washSheet(picture, spec, undefined);
    sheet = { ...spec, canvas: picture };
    coasts.set(ctx.canvas, sheet);
    rect = place(sheet, view, screen);
  }
  ctx.drawImage(sheet.canvas, rect.x, rect.y, rect.dw, rect.dh);
}

const lastInset = new WeakMap<HTMLCanvasElement, string>();
/** Everything the small chart shows, to the quarter pixel and the degree. */
function insetState(canvas: HTMLCanvasElement, view: ChartView, ship: ShipMark, round: boolean) {
  const step = view.spanM / (canvas.clientWidth || 1) / 4;
  const spot = (p: Vec2) => Math.round(p.x / step) + ',' + Math.round(p.z / step);
  return [
    !!loadedCoast(),
    round,
    canvas.clientWidth,
    canvas.clientHeight,
    devicePixelRatio,
    spot(ship.pos),
    Math.round(ship.headingRad * 57),
    Math.floor((ship.utcMs ?? 0) / 60000),
    ...(ship.legs ?? (ship.target ? [ship.target] : [])).map(spot),
    ...(ship.contacts ?? []).map(spot),
    ...(ship.quests ?? []).map(({ at, mark }) => mark + spot(at)),
  ].join(' ');
}

/** The small chart beside the helm: the water round the ship, its grounds and its course. Drawn only when it would change. */
export function drawInset(canvas: HTMLCanvasElement, view: ChartView, ship: ShipMark, round = false) {
  const state = insetState(canvas, view, ship, round);
  if (lastInset.get(canvas) === state) return;
  const sheet = layPaper(canvas, view);
  if (!sheet) return;
  layCoast(sheet.ctx, view, sheet);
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
  drawContacts(ctx, ship, at, project);
  drawCourse(ctx, ship, at, project, true);
  drawShip(ctx, at, ship.headingRad, 1);
  for (const quest of ship.quests ?? []) drawQuest(ctx, project(quest.at), questSign[quest.mark], w, h, round);
}

/** Where a sign stands on the small chart. One beyond the edge stands on it, inside the brass, and shows the way. */
export function questSpot({ x, y }: Point, w: number, h: number, round: boolean): Point {
  const cx = w / 2,
    cy = h / 2,
    dx = x - cx,
    dy = y - cy;
  const share = round
    ? (Math.min(cx, cy) - QUEST_R - 5) / (Math.hypot(dx, dy) || 1)
    : Math.min((cx - QUEST_R - 2) / (Math.abs(dx) || 1), (cy - QUEST_R - 2) / (Math.abs(dy) || 1));
  const k = Math.min(1, share);
  return { x: cx + dx * k, y: cy + dy * k };
}
const QUEST_R = 8;
/** The gilt sign of `quest/questMark.css`. */
function drawQuest(ctx: CanvasRenderingContext2D, at: Point, sign: string, w: number, h: number, round: boolean) {
  const { x: px, y: py } = questSpot(at, w, h, round);
  ctx.beginPath();
  ctx.arc(px, py, QUEST_R, 0, Math.PI * 2);
  ctx.fillStyle = '#f0bd49';
  ctx.strokeStyle = '#3b2408';
  ctx.lineWidth = 1.6;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#33200a';
  ctx.font = '800 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sign, px, py + 0.5);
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
