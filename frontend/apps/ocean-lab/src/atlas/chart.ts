import { feedingBout, fishingGrounds, offshoreGrounds, type Bank } from './fishing';
import { fishingMarks, type FishingMark } from './fishingChart';
import { towns } from './directory';
import type { Vec2 } from '@aos/contracts';
import { worldToCanvas, type ChartView } from '@aos/ui';
import { elevation, loadGrid } from './relief';
import { drawCoast, loadOverview, type Shading } from './chartSheet';
import { mobileWaypoints } from './mobileWaypoints';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { remainingM } from './bound';
import { isChosen } from './course';
import { portRange as range } from './portSearch';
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
};

export type Town = (typeof atlas.towns)[number];
export type Site = (typeof atlas.sites)[number];
export function waterfront(place: Town | Site) {
  return { x: (place.landing.x + place.approach.x) / 2, z: (place.landing.z + place.approach.z) / 2 };
}
export const { bounds } = manifest;
export { towns, findTowns } from './directory';
export const sites = atlas.sites;
const north = 111320;
const east = north * Math.cos((manifest.originLat * Math.PI) / 180);
export const coordinates = (p: Vec2) => ({
  lat: manifest.originLat + p.z / north,
  lon: manifest.originLon + p.x / east,
});
const seas: [string, number, number, number][] = [
  ['MEDITERRANEAN SEA', 17, 34.4, 0],
  ['ALBORAN', -3.25, 36, -0.03],
  ['BALEARIC', 2.2, 39.95, -0.2],
  ['TYRRHENIAN', 12.15, 40.5, -0.35],
  ['ADRIATIC', 15.8, 43, 0.62],
  ['IONIAN', 18.35, 37.75, 0.13],
  ['AEGEAN', 25, 38.5, -1.18],
  ['LEVANTINE', 30.5, 33.5, 0],
  ['LIGURIAN', 8.55, 43.45, 0],
  ['MARMARA', 28.1, 40.72, 0],
  ['BLACK SEA', 33, 43.1, 0],
];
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
}
export type Hit = { x: number; y: number; place: Town | Site; radius: number; square?: boolean };
export type LabelBox = { l: number; t: number; r: number; b: number };

// The NOAA overview grid supplies hill shading and offshore
// tints. Clip them to the vector coast so kilometre-scale samples never draw
// a false coastline. Fade them out before individual samples become visible.
let tint: Shading | undefined;
let dry: ((p: Vec2) => boolean) | undefined;
/** Whether the overview grid has land there. It is too coarse to tell one side of a quay from the other. */
export const onDryLand = (p: Vec2) => !!dry?.(p);
/** `pause` lets a frame through between strips of the shading, when the chart is not open yet. */
export async function prepareChart(pause?: () => Promise<void>) {
  if (tint) return;
  const [grid] = await Promise.all([loadGrid(), loadOverview()]);
  dry = ({ x, z }) => elevation(grid, x, z) > 0;
  const width = 1320,
    height = 540;
  async function layer(dry: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const buffer = ctx.createImageData(width, height);
    const channel = (k: number) => (grid[k]! > 160 ? 0 : grid[k]!);
    for (let y = 0; y < height; y++) {
      if (y % 60 === 0) await pause?.();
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
    }
    ctx.putImageData(buffer, 0, 0);
    return canvas;
  }
  const land = await layer(true);
  tint ??= { land, water: await layer(false) };
}

export function draw(
  canvas: HTMLCanvasElement,
  view: ChartView,
  selected: Town | Site | undefined,
  showSites: boolean,
  ship?: ShipMark,
  miniature = false,
  markVillages = false,
  interacting = false,
  fishingLayer?: (marks: FishingMark[]) => void,
  market?: (id: string) => { color: string; label: string } | undefined,
  compact = false,
) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  const ctx = canvas.getContext('2d');
  const hits: Hit[] = [];
  const used: LabelBox[] = [];
  if (!ctx || !w || !h) return { hits, labels: used };
  const d = Math.min(2, devicePixelRatio);
  if (canvas.width !== Math.round(w * d)) canvas.width = Math.round(w * d);
  if (canvas.height !== Math.round(h * d)) canvas.height = Math.round(h * d);
  ctx.save();
  ctx.scale(d, d);
  const project = (p: Vec2) => worldToCanvas(p, view, w, h);
  const s = w / view.spanM;
  const origin = project({ x: 0, z: 0 });
  const left = origin.x + bounds.minX * s,
    top = origin.y - bounds.maxZ * s;
  ctx.fillStyle = '#e2cf9d';
  ctx.fillRect(0, 0, w, h);
  ctx.beginPath();
  const chartWidth = 2 * bounds.maxX * s,
    chartHeight = 2 * bounds.maxZ * s;
  // Snap the outer data clip to device pixels. Partially covered pixels
  // otherwise retain a dark hairline after repeated translucent draws.
  const x0 = Math.floor(left * d) / d,
    y0 = Math.floor(top * d) / d;
  ctx.rect(x0, y0, Math.ceil((left + chartWidth) * d) / d - x0, Math.ceil((top + chartHeight) * d) / d - y0);
  ctx.clip();
  const blue = ctx.createLinearGradient(0, 0, w, h);
  blue.addColorStop(0, '#acd5cb');
  blue.addColorStop(0.55, '#80b6bc');
  blue.addColorStop(1, '#62939f');
  ctx.fillStyle = blue;
  ctx.fillRect(0, 0, w, h);
  drawCoast(ctx, view, { w, h, d }, miniature, tint, interacting);
  ctx.strokeStyle = '#39544c22';
  ctx.lineWidth = 0.8;
  const step = s * east > 1900 ? 0.05 : s * east > 260 ? 0.25 : s * east > 60 ? 1 : 5;
  ctx.beginPath();
  for (let i = -48; i <= 48; i += step) {
    const x = origin.x + s * i * east,
      y = origin.y - s * i * north;
    if (x >= 0 && x < w) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    if (y >= 0 && y < h) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
  }
  ctx.stroke();
  // Let the basin sheet fade into the surrounding paper. The rectangular
  // truncation of the dataset must never look like a stretch of coastline.
  if (!miniature && (compact || view.spanM > 900000)) {
    const right = left + chartWidth,
      bottom = top + chartHeight;
    const size = Math.max(7, Math.min(compact ? 48 : 20, chartHeight * 0.05));
    for (const [x, y, dx, dy] of [
      [left, top, size, 0],
      [right, top, -size, 0],
      [left, top, 0, size],
      [left, bottom, 0, -size],
    ] as const) {
      const wash = ctx.createLinearGradient(x, y, x + dx, y + dy);
      wash.addColorStop(0, '#e2cf9d');
      wash.addColorStop(0.15, '#e2cf9dfc');
      wash.addColorStop(1, '#e2cf9d00');
      ctx.fillStyle = wash;
      ctx.fillRect(left - 1, top - 1, chartWidth + 2, chartHeight + 2);
    }
  }
  ctx.fillStyle = '#143a46';
  ctx.textAlign = 'center';
  if (!miniature)
    for (const [name, lon, lat, angle] of seas) {
      const pt = project({ x: (lon - manifest.originLon) * east, z: (lat - manifest.originLat) * north });
      if (s * east < 32 && !['MEDITERRANEAN SEA', 'BLACK SEA'].includes(name)) continue;
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(angle);
      ctx.font = 'italic 15px Georgia';
      ctx.strokeStyle = '#adcfcbba';
      ctx.lineWidth = 2;
      ctx.strokeText(name, 0, 0);
      ctx.fillText(name, 0, 0);
      ctx.restore();
    }
  const places: (Town | Site)[] = showSites ? [...towns, ...sites] : towns;
  const markers: (Town | Site)[] = selected ? [selected, ...places] : places;
  ctx.textAlign = 'left';
  for (const place of markers) {
    const active = place === selected;
    if (active && hits[0]?.place === place) continue;
    const town = 'name' in place;
    if (!active && markVillages && town && place.rank !== 4) continue;
    const quay = project(waterfront(place));
    const { x, y } = town && !miniature ? project(place.pos) : quay;
    if (!active && town && place.rank === 4 && s * east <= 175 && (markVillages || s * east > 65)) {
      if (x >= 0 && y >= 0 && x < w && y < h) {
        ctx.fillStyle = '#135653';
        ctx.beginPath();
        ctx.arc(x, y, markVillages ? 2.75 : 1.75, 0, Math.PI * 2);
        ctx.fill();
        hits.push({ x, y, place, radius: markVillages ? 3 : 2 });
      }
      continue;
    }
    if (town && !miniature && view.spanM <= 60000 && (active || Math.hypot(quay.x - x, quay.y - y) > 10)) {
      if (active) {
        ctx.strokeStyle = '#49331c';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(quay.x, quay.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (quay.x >= -4 && quay.y >= -4 && quay.x <= w + 4 && quay.y <= h + 4) {
        ctx.fillStyle = '#15374c';
        ctx.fillRect(quay.x - 4, quay.y - 4, 8, 8);
        ctx.strokeStyle = '#ffedc5';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(quay.x - 4, quay.y - 4, 8, 8);
        hits.push({ ...quay, place, radius: 5, square: true });
      }
    }
    if (!active && (x < 0 || y < 0 || x > w || y > h)) continue;
    if (
      !active &&
      (town ? place.rank > (s * east > 175 ? 4 : s * east > 115 ? 3 : s * east > 40 ? 2 : 1) : s * east < 100)
    )
      continue;
    const name = miniature ? '' : town ? place.name : active ? 'Shore site' : '';
    ctx.font = (active ? 'bold 16px' : town && place.rank === 1 ? 'bold 14px' : '13px') + ' Georgia';
    const length = name ? ctx.measureText(name).width : 0;
    const tx = x + length + 10 > w ? x - 8 - length : x + 8;
    const l = Math.min(x - 5, tx - 2),
      r = Math.max(x + 5, tx + length + 3);
    if (!active && used.some((box) => l < box.r && r > box.l && y - 9 < box.b && y + 9 > box.t)) continue;
    used.push({ l, r, t: y - 9, b: y + 9 });
    hits.push({ x, y, place, radius: active ? 8 : town && place.rank === 4 ? 4 : 5 });
    ctx.lineWidth = active ? 3 : 1.6;
    ctx.strokeStyle = '#fff4ce';
    ctx.fillStyle = active ? '#b32c13' : town && place.rank === 4 ? '#195351' : town ? '#763724' : '#165e5d';
    ctx.beginPath();
    if (town) ctx.arc(x, y, active ? 6 : place.rank === 4 ? 3 : 4, 0, Math.PI * 2);
    else {
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x, y + 5);
      ctx.lineTo(x - 5, y);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    if (name) {
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.strokeText(name, tx, y + 5);
      ctx.fillStyle = active ? '#882511' : '#392816';
      ctx.fillText(name, tx, y + 5);
    }
    if (active && s > 0.016) {
      const a = project(place.approach),
        b = project(place.landing);
      ctx.strokeStyle = '#15374c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.fillStyle = '#fff7d4';
      ctx.beginPath();
      ctx.arc(a.x, a.y, 4, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#832c1d';
      ctx.fillRect(b.x - 3, b.y - 3, 6, 6);
    }
  }
  if (fishingLayer && ship?.utcMs !== undefined) {
    ctx.save();
    for (const g of offshoreGrounds(ship.utcMs)) {
      const r = (g.radiusM * w) / view.spanM;
      if (g.kind === 'trolling-lane' && g.from && g.to) {
        const a = project(g.from);
        const b = project(g.to);
        if (
          Math.max(a.x, b.x) < -r - 20 ||
          Math.min(a.x, b.x) > w + r + 20 ||
          Math.max(a.y, b.y) < -r - 20 ||
          Math.min(a.y, b.y) > h + r + 20
        )
          continue;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(24, 138, 102, 0.24)';
        ctx.lineWidth = Math.max(7, 2 * r);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = '#116d52';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        continue;
      }
      const c = project(g);
      const drawR = Math.max(g.kind === 'shoal' ? 7 : 6, r);
      if (c.x < -drawR || c.y < -drawR || c.x > w + drawR || c.y > h + drawR) continue;
      const bout = feedingBout(g, ship.utcMs);
      ctx.beginPath();
      ctx.arc(c.x, c.y, drawR, 0, Math.PI * 2);
      if (g.kind === 'shoal') {
        ctx.fillStyle = bout ? 'rgba(18, 178, 184, 0.34)' : 'rgba(20, 148, 168, 0.22)';
        ctx.strokeStyle = bout ? '#0a6c74' : '#0f5c6b';
        ctx.lineWidth = bout ? 2.2 : 1.5;
        ctx.setLineDash(bout ? [] : [5, 4]);
      } else if (g.kind === 'bank') {
        ctx.fillStyle = 'rgba(196, 152, 68, 0.28)';
        ctx.strokeStyle = '#8b5c1a';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([2, 3]);
      } else {
        ctx.fillStyle = 'rgba(72, 74, 148, 0.24)';
        ctx.strokeStyle = '#3c3684';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 3]);
      }
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    fishingLayer(fishingMarks(view.spanM, w, h, ship.utcMs, project, used));
  }
  if (miniature && ship?.utcMs !== undefined) {
    ctx.save();
    for (const g of offshoreGrounds(ship.utcMs)) {
      const r = (g.radiusM * w) / view.spanM;
      if (g.kind === 'trolling-lane' && g.from && g.to) {
        const a = project(g.from);
        const b = project(g.to);
        if (
          Math.max(a.x, b.x) < -r ||
          Math.min(a.x, b.x) > w + r ||
          Math.max(a.y, b.y) < -r ||
          Math.min(a.y, b.y) > h + r
        )
          continue;
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(24, 138, 102, 0.32)';
        ctx.lineWidth = Math.max(4, 2 * r);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = '#116d52';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        continue;
      }
      const mark = project(g);
      const drawR = Math.max(4, r);
      if (mark.x < -drawR || mark.y < -drawR || mark.x > w + drawR || mark.y > h + drawR) continue;
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, drawR, 0, Math.PI * 2);
      ctx.fillStyle =
        g.kind === 'bank'
          ? 'rgba(196, 152, 68, 0.34)'
          : g.kind === 'lamp'
            ? 'rgba(72, 74, 148, 0.30)'
            : 'rgba(20, 148, 168, 0.28)';
      ctx.strokeStyle = g.kind === 'bank' ? '#8b5c1a' : g.kind === 'lamp' ? '#3c3684' : '#0f5c6b';
      ctx.lineWidth = 1.4;
      ctx.fill();
      ctx.stroke();
    }
    ctx.font = 'bold 12px Georgia';
    ctx.textAlign = 'left';
    for (const bank of fishingGrounds(ship.utcMs)) {
      if (bank.offshore) continue;
      const mark = project(bank);
      const radius = (bank.radiusM * w) / view.spanM;
      if (mark.x < -radius || mark.y < -radius || mark.x > w + radius || mark.y > h + radius) continue;
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(22, 205, 197, 0.4)';
      ctx.strokeStyle = '#065252';
      ctx.lineWidth = 1.4;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#136e69';
      ctx.strokeStyle = '#fff4cd';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(mark.x, mark.y, 6, 3, 0, 0, Math.PI * 2);
      ctx.moveTo(mark.x - 5, mark.y);
      ctx.lineTo(mark.x - 10, mark.y - 4);
      ctx.lineTo(mark.x - 10, mark.y + 4);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    ctx.restore();
  }
  if (ship) {
    const p = project(ship.pos);
    const stops = ship.legs?.length ? ship.legs : ship.target ? [ship.target] : [];
    if (stops.length) {
      // Always draw the entire course. Phone labels can move or disappear when
      // compressed, with the current waypoint also named above the chart.
      const marks = stops.map(project);
      ctx.strokeStyle = '#962d19';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (const t of marks) ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const radius = miniature ? 6.5 : 8.5;
      ctx.textAlign = 'center';
      ctx.font = `bold ${miniature ? 9 : 11}px Georgia`;
      // Number only the stops the captain chose. The pilot's marks round the coast are small dots.
      const chosen = marks.filter((_, i) => isChosen(stops, i, ship.picks));
      ctx.fillStyle = '#962d19';
      for (const mark of marks) {
        if (chosen.includes(mark)) continue;
        ctx.beginPath();
        ctx.arc(mark.x, mark.y, miniature ? 1.8 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
      const badges = compact ? mobileWaypoints(chosen, p, used, w, h) : null;
      chosen.forEach((point, i) => {
        const t = badges ? badges.get(i) : point;
        if (!t) return;
        if (t.x !== point.x || t.y !== point.y) {
          ctx.beginPath();
          ctx.moveTo(point.x, point.y);
          ctx.lineTo(t.x, t.y);
          ctx.strokeStyle = '#962d19';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(t.x, t.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = '#fff4ce';
        ctx.fill();
        ctx.strokeStyle = '#962d19';
        ctx.stroke();
        ctx.fillStyle = '#7a2414';
        ctx.fillText(String(i + 1), t.x, t.y + (miniature ? 3 : 4));
      });
      if (!miniature && !compact) {
        // The whole way still to sail, under the last mark and clear of the port's name.
        const t = marks.at(-1)!;
        const text = range(remainingM(ship.pos, stops));
        ctx.font = 'bold 13px Georgia';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.5;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#fff4ce';
        ctx.strokeText(text, t.x, t.y + radius + 14);
        ctx.fillStyle = '#7a2414';
        ctx.fillText(text, t.x, t.y + radius + 14);
      }
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ship.headingRad);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(7, 9);
    ctx.lineTo(0, 5);
    ctx.lineTo(-7, 9);
    ctx.closePath();
    ctx.fillStyle = '#153447';
    ctx.strokeStyle = '#fff9de';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  if (market) {
    for (const hit of hits) {
      if (!('rank' in hit.place) || hit.square) continue;
      const mark = market(hit.place.id);
      if (!mark) continue;
      ctx.beginPath();
      ctx.arc(hit.x, hit.y, hit.radius + 1, 0, Math.PI * 2);
      ctx.strokeStyle = mark.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
  return { hits, labels: used };
}
