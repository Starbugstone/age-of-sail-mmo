import { towns } from './directory';
import type { Vec2 } from '@aos/contracts';
import { worldToCanvas, type ChartView } from '@aos/ui';
import { loadGrid } from './relief';
import { clipRing, harbourRings } from './geography';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import coast from '@shared/data/world/mediterranean/coast.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';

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
  speed?: number;
  epoch?: number;
  sails?: string;
  rowing?: boolean;
  pos: Vec2;
  headingRad: number;
  target: Vec2 | null;
}
export type Hit = { x: number; y: number; place: Town | Site };
let cached: { center: Vec2; radius: number; path: Path2D } | undefined;
function shoreline(center: Vec2, radius: number) {
  if (
    cached &&
    cached.radius === radius &&
    Math.max(Math.abs(center.x - cached.center.x), Math.abs(center.z - cached.center.z)) < radius / 4
  )
    return cached.path;
  const path = new Path2D();
  const detail = radius <= 280000 ? harbourRings(center, radius) : undefined;
  for (const ring of detail ?? coast.coastlines) {
    const points = clipRing(ring, center, radius);
    if (!points.length) continue;
    path.moveTo(points[0]!.x, -points[0]!.z);
    for (const p of points) path.lineTo(p.x, -p.z);
    path.closePath();
  }
  cached = { center: { ...center }, radius, path };
  return path;
}

// The same NOAA grid as the sailing mesh supplies hill shading and offshore
// tints. Clip them to the vector coast so kilometre-scale samples never draw
// a false coastline. Fade them out before individual samples become visible.
let tint: { land: HTMLCanvasElement; water: HTMLCanvasElement } | undefined;
export async function prepareChart() {
  if (tint) return;
  const grid = await loadGrid();
  const width = 1320,
    height = 540;
  function layer(dry: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const buffer = ctx.createImageData(width, height);
    const channel = (k: number) => (grid[k]! > 160 ? 0 : grid[k]!);
    for (let y = 0; y < height; y++)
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
    ctx.putImageData(buffer, 0, 0);
    return canvas;
  }
  tint = { land: layer(true), water: layer(false) };
}

export function draw(
  canvas: HTMLCanvasElement,
  view: ChartView,
  selected: Town | Site | undefined,
  showSites: boolean,
  ship?: ShipMark,
  miniature = false,
  markVillages = false,
) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  const ctx = canvas.getContext('2d');
  const hits: Hit[] = [];
  if (!ctx || !w || !h) return hits;
  const d = Math.min(2, devicePixelRatio);
  canvas.width = Math.round(w * d);
  canvas.height = Math.round(h * d);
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
  const opacity = miniature ? 0 : Math.min(1, Math.max(0, (view.spanM - 65000) / 250000));
  if (tint && opacity > 0) {
    ctx.globalAlpha = opacity;
    ctx.drawImage(tint.water, left, top, chartWidth, chartHeight);
    ctx.globalAlpha = 1;
  }
  const land = shoreline(view.center, Math.max(w, h) / s);
  ctx.save();
  ctx.translate(origin.x, origin.y);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  for (const [width, col] of [
    [miniature ? 5 : 12, '#a8e1cd66'],
    [miniature ? 3 : 6, '#e1f4d893'],
    [1.9, '#665034'],
  ] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = width / s;
    ctx.stroke(land);
  }
  ctx.fillStyle = '#e8d6a8';
  ctx.fill(land);
  if (tint && opacity > 0) {
    ctx.clip(land);
    ctx.globalAlpha = opacity;
    ctx.drawImage(tint.land, bounds.minX, -bounds.maxZ, 2 * bounds.maxX, 2 * bounds.maxZ);
  }
  ctx.restore();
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
  if (!miniature && view.spanM > 900000) {
    const right = left + chartWidth,
      bottom = top + chartHeight;
    const size = Math.max(7, Math.min(20, chartHeight * 0.05));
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
  const used: { l: number; t: number; r: number; b: number }[] = [];
  const places: (Town | Site)[] = [...towns, ...(showSites ? sites : [])];
  if (selected) places.unshift(selected);
  ctx.textAlign = 'left';
  for (const place of places) {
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
        hits.push({ x, y, place });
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
      ctx.fillStyle = '#15374c';
      ctx.fillRect(quay.x - 4, quay.y - 4, 8, 8);
      ctx.strokeStyle = '#ffedc5';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(quay.x - 4, quay.y - 4, 8, 8);
      hits.push({ ...quay, place });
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
    hits.push({ x, y, place });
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
  if (ship) {
    const p = project(ship.pos);
    if (ship.target) {
      const t = project(ship.target);
      ctx.strokeStyle = '#962d19';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(t.x, t.y, 6, 0, Math.PI * 2);
      ctx.stroke();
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
  return hits;
}
