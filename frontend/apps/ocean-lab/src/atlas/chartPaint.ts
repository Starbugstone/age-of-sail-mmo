import type { Vec2 } from '@aos/contracts';
import overviewUrl from '@shared/data/world/mediterranean/coast.json?url';
import {
  cartouche,
  compassRose,
  graticule,
  neatLine,
  rhumbLines,
  writeSeaNames,
  type Layer,
  type Plate,
} from './chartOrnaments';
import { engraverFont } from './chartNames';
import { hachures, noise, type ChartRelief } from './chartRelief';
import { bounds, clipRing, harbourRings, ports } from './geography';
import { fieldPx, shoreDistance, shoreline } from './shoreDistance';

type Surface = HTMLCanvasElement | OffscreenCanvas;

/** One north-up picture of the coast: which part, at which scale, on how many pixels. */
export interface SheetSpec {
  center: Vec2;
  width: number;
  height: number;
  /** Device pixels per CSS pixel. */
  density: number;
  pixelsPerM: number;
  /** Metres from the centre that the view needs. */
  radius: number;
  /** The surveyed shore instead of the simplified basin. */
  detailed: boolean;
  /** Of the hill shading: none before the relief has loaded. */
  opacity: number;
  miniature: boolean;
}

/** The simplified coast of the whole basin. Only the chart draws it, so only the chart fetches it. */
let overview: Vec2[][] = [];
export async function loadOverview() {
  if (overview.length) return;
  const response = await fetch(overviewUrl);
  if (!response.ok) throw new Error('Missing chart coastline');
  overview = ((await response.json()) as { coastlines: Vec2[][] }).coastlines;
}

function layerOf(surface: Surface) {
  return surface.getContext('2d', { willReadFrequently: true }) as Layer;
}

function landPath({ center, radius, detailed }: SheetSpec) {
  const path = new Path2D();
  const rings = detailed ? harbourRings(center, radius) : undefined;
  for (const ring of rings ?? overview) {
    const points = clipRing(ring, center, radius);
    if (!points.length) continue;
    path.moveTo(points[0]!.x, -points[0]!.z);
    for (const p of points) path.lineTo(p.x, -p.z);
    path.closePath();
  }
  return path;
}

const { min, max, floor, exp, round } = Math;
const tile = 256;
/** Paper: fine fibres, and wide faint stains. Whole levels of brightness, repeated every 256 pixels. */
let paper: Int8Array | undefined;
function paperTile() {
  if (paper) return paper;
  paper = new Int8Array(tile * tile);
  const soft = (x: number, y: number, cell: number, salt: number) => {
    const n = tile / cell,
      i = floor(x / cell),
      j = floor(y / cell);
    let s = x / cell - i,
      t = y / cell - j;
    s = s * s * (3 - 2 * s);
    t = t * t * (3 - 2 * t);
    const at = (a: number, b: number) => noise((a % n) + salt, (b % n) + salt);
    return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
  };
  for (let y = 0; y < tile; y++)
    for (let x = 0; x < tile; x++)
      paper[y * tile + x] = round(
        (soft(x, y, 64, 9) - 0.5) * 11 +
          (soft(x, y, 16, 31) - 0.5) * 7 +
          (noise(x, y) - 0.5) * 7 +
          (noise(x >> 2, y) - 0.5) * 4,
      );
  return paper;
}

/** The hand tint along each shore, by country: rose, ochre, sage, saffron and slate, as a colourist set them. */
const tints = [
  [196, 118, 98],
  [206, 158, 74],
  [128, 146, 92],
  [214, 176, 96],
  [122, 138, 146],
] as const;
const washes: Record<string, number> = {
  IT: 0,
  FR: 4,
  ES: 1,
  HR: 2,
  GR: 1,
  TR: 0,
  TN: 2,
  DZ: 3,
  LY: 1,
  EG: 0,
  MA: 0,
  CY: 2,
  SI: 3,
  ME: 3,
  AL: 4,
  MT: 1,
  SY: 1,
  LB: 2,
  IL: 3,
  PS: 3,
  MC: 3,
  GI: 3,
  GB: 3,
  BA: 1,
};
/** Which tint each 13 km square takes: that of the nearest port. */
let colouring: { cells: Uint8Array; cols: number; rows: number; size: number } | undefined;
function colours() {
  if (colouring) return colouring;
  const size = 13000;
  const cols = Math.ceil((2 * bounds.maxX) / size),
    rows = Math.ceil((2 * bounds.maxZ) / size);
  const cells = new Uint8Array(cols * rows),
    range = new Float32Array(cols * rows).fill(1e12);
  const reach = 22;
  for (const { x, z, town } of ports) {
    if (town.rank > 3) continue;
    const u = (x - bounds.minX) / size,
      v = (bounds.maxZ - z) / size;
    for (let j = max(0, floor(v) - reach); j < min(rows, v + reach); j++)
      for (let i = max(0, floor(u) - reach); i < min(cols, u + reach); i++) {
        const d = (i + 0.5 - u) ** 2 + (j + 0.5 - v) ** 2;
        if (d >= range[j * cols + i]!) continue;
        range[j * cols + i] = d;
        cells[j * cols + i] = washes[town.country] ?? 3;
      }
  }
  return (colouring = { cells, cols, rows, size });
}

let sea = new Uint16Array(0),
  land = new Uint16Array(0);

/** Draws the sheet on `surface`: paper, washes, sea lines and hill shading by the pixel, the engraving over them. */
export function paintSheet(surface: Surface, spec: SheetSpec, relief: ChartRelief | undefined) {
  const { center, density: d, pixelsPerM, opacity, miniature } = spec;
  const { width: w, height: h } = spec;
  surface.width = w;
  surface.height = h;
  const layer = layerOf(surface);
  const shore = landPath(spec);
  layer.setTransform(pixelsPerM, 0, 0, pixelsPerM, w / 2 - center.x * pixelsPerM, h / 2 + center.z * pixelsPerM);
  layer.fill(shore);
  layer.setTransform(1, 0, 0, 1, 0, 0);
  const picture = layer.getImageData(0, 0, w, h);
  if (sea.length < w * h) {
    sea = new Uint16Array(w * h);
    land = new Uint16Array(w * h);
  }
  const reach = miniature ? 20 : 40;
  shoreDistance(picture.data, w, h, sea, land, reach * d);
  wash(picture, spec, relief, reach);
  layer.putImageData(picture, 0, 0);

  layer.scale(d, d);
  const scale = pixelsPerM / d;
  const plate: Plate = {
    width: w / d,
    height: h / d,
    scale,
    project: (p) => ({ x: w / d / 2 + (p.x - center.x) * scale, y: h / d / 2 - (p.z - center.z) * scale }),
  };
  if (miniature) return;
  layer.save();
  const a = plate.project({ x: bounds.minX, z: bounds.maxZ }),
    b = plate.project({ x: bounds.maxX, z: bounds.minZ });
  layer.beginPath();
  layer.rect(a.x, a.y, b.x - a.x, b.y - a.y);
  layer.clip();
  graticule(layer, plate);
  rhumbLines(layer, plate);
  if (relief && opacity > 0) {
    engraveHills(layer, plate, relief, center, d);
    soundings(layer, plate, relief, center, d);
  }
  compassRose(layer, plate);
  writeSeaNames(layer, plate);
  layer.restore();
  neatLine(layer, plate);
  cartouche(layer, plate);
}

function engraveHills(ctx: Layer, { width, height, scale }: Plate, relief: ChartRelief, center: Vec2, density: number) {
  ctx.fillStyle = '#4a3018';
  ctx.globalAlpha = 0.72;
  // Many small paths: one of twenty thousand strokes takes ten times as long to fill.
  let strokes = new Path2D(),
    held = 0;
  const corner = { x: center.x - width / 2 / scale, z: center.z + height / 2 / scale };
  hachures(
    relief,
    corner,
    1 / scale,
    width,
    height,
    ([a, b, c, d, e, f]) => {
      strokes.moveTo(a, b);
      strokes.lineTo(c, d);
      strokes.lineTo(e, f);
      strokes.closePath();
      if (++held % 200) return;
      ctx.fill(strokes);
      strokes = new Path2D();
    },
    density,
  );
  ctx.fill(strokes);
  ctx.globalAlpha = 1;
}

/** Depths in fathoms, clear of the shore, on a scatter that keeps its place while the chart moves. */
function soundings(ctx: Layer, { width, height, scale }: Plate, relief: ChartRelief, center: Vec2, density: number) {
  const cell = 2 ** round(Math.log2(66 / scale));
  const left = center.x - width / 2 / scale,
    top = center.z + height / 2 / scale;
  ctx.fillStyle = '#39514f';
  ctx.globalAlpha = 0.62;
  ctx.font = `italic 500 9px ${engraverFont}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = round(width * density);
  for (let j = floor(-top / cell); j * cell < -top + height / scale; j++)
    for (let i = floor(left / cell); i * cell < left + width / scale; i++) {
      if (noise(i, j) < 0.36) continue;
      const wx = (i + 0.7 * noise(i, j + 7919)) * cell,
        wz = -(j + 0.7 * noise(i + 7919, j)) * cell;
      const x = (wx - left) * scale,
        y = (top - wz) * scale;
      const near = sea[round(y * density) * w + round(x * density)];
      if (near === undefined || near < 17 * density * fieldPx) continue;
      const depth = -relief.at(wx, wz, 2000);
      const fathoms = round(depth / 1.8288);
      // Shoal water reads the same for miles: a few figures say it.
      if (fathoms > 1 && (fathoms > 5 || noise(j, i) > 0.6)) ctx.fillText(String(fathoms), x, y);
    }
  ctx.globalAlpha = 1;
}

/** Every pixel of paper, land and water. The distance to the shore gives the washes, the coast line and the sea lines. */
function wash(picture: ImageData, spec: SheetSpec, relief: ChartRelief | undefined, reach: number) {
  const { width: w, height: h, data } = picture;
  const { center, pixelsPerM, density: d, opacity, miniature } = spec;
  const mpp = 1 / pixelsPerM;
  const fibres = paperTile();
  const map = colours();
  const steps = reach * d * fieldPx + shoreline + 1;
  // What each distance from the shore does to the colour, worked out once a sheet.
  const wet = new Float32Array(steps),
    line = new Float32Array(steps),
    edge = new Float32Array(steps),
    coast = new Float32Array(steps);
  const bold = miniature ? 0.8 : min(0.66, 0.46 + 0.035 * Math.log2(max(1, (mpp * d) / 20)));
  const count = miniature ? 4 : 8;
  for (let i = 0; i < steps; i++) {
    const px = Math.abs(i - shoreline) / fieldPx / d;
    const fade = max(0, 1 - px / reach);
    wet[i] = 0.8 * exp(-px / 11) * min(1, 4 * fade);
    edge[i] = (0.2 + 0.62 * exp(-((px / 3.6) ** 2))) * max(0, 1 - px / 13);
    coast[i] = max(0, min(1, (bold - px) * d + 0.5));
    let cut = 0;
    for (let k = 0, at = 3.1; k < count; k++, at += 2.7 + k * 0.62) {
      const thick = 0.36 - 0.018 * k;
      cut = max(cut, max(0, min(1, (thick - Math.abs(px - at)) * d + 0.5)) * (0.62 - 0.066 * k));
    }
    line[i] = cut;
  }
  // Depth and hill shading on a coarse lattice, read between its posts.
  const q = 6 * d;
  const cols = Math.ceil(w / q) + 2,
    rows = Math.ceil(h / q) + 2;
  const deep = new Float32Array(cols * rows),
    lit = new Float32Array(cols * rows);
  const left = center.x - (w / 2) * mpp,
    top = center.z + (h / 2) * mpp;
  if (relief && opacity > 0) {
    const grain = max(1700, q * mpp * 1.4);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) deep[j * cols + i] = relief.at(left + i * q * mpp, top - j * q * mpp, grain);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const n = j * cols + i;
        const slope =
          max(0, deep[n + (i < cols - 1 ? 1 : 0)]!) -
          max(0, deep[n - (i ? 1 : 0)]!) +
          max(0, deep[n + (j < rows - 1 ? cols : 0)]!) -
          max(0, deep[n - (j ? cols : 0)]!);
        lit[n] = opacity * max(-26, min(15, (slope / (2 * q * mpp)) * 330)) - min(26, max(0, deep[n]!) / 80) * opacity;
      }
    for (let n = 0; n < deep.length; n++) deep[n] = min(1, Math.sqrt(max(0, -deep[n]!) / 3200));
  }
  const ox = round(left * pixelsPerM),
    oy = round(-top * pixelsPerM);
  const x0 = (bounds.minX - left) * pixelsPerM,
    x1 = (bounds.maxX - left) * pixelsPerM,
    y0 = (top - bounds.maxZ) * pixelsPerM,
    y1 = (top - bounds.minZ) * pixelsPerM;
  for (let y = 0, n = 0, k = 0; y < h; y++) {
    const row = ((y + oy) & 255) * tile;
    const v = y / q,
      j = floor(v),
      t = v - j;
    const band = min(map.rows - 1, max(0, floor((bounds.maxZ - top + y * mpp) / map.size))) * map.cols;
    const out = y < y0 || y >= y1;
    let cell = -1,
      deepA = 0,
      deepB = 0,
      litA = 0,
      litB = 0;
    for (let x = 0; x < w; x++, n++, k += 4) {
      const fibre = fibres[row + ((x + ox) & 255)]!;
      let r = 235,
        g = 220,
        b = 180;
      if (!out && x >= x0 && x < x1) {
        const u = x / q,
          i = floor(u),
          s = u - i;
        if (i !== cell) {
          cell = i;
          const m = j * cols + i;
          deepA = deep[m]! * (1 - t) + deep[m + cols]! * t;
          deepB = deep[m + 1]! * (1 - t) + deep[m + cols + 1]! * t;
          litA = lit[m]! * (1 - t) + lit[m + cols]! * t;
          litB = lit[m + 1]! * (1 - t) + lit[m + cols + 1]! * t;
        }
        const inland = land[n]!;
        let mark: number;
        if (inland > sea[n]!) {
          const shade = litA * (1 - s) + litB * s;
          r = 239 + shade;
          g = 225 + shade * 1.05;
          b = 187 + shade * 1.1;
          if (inland < steps - 1) {
            const tint =
              tints[map.cells[band + min(map.cols - 1, max(0, floor((left - bounds.minX + x * mpp) / map.size)))]!]!;
            const f = edge[inland]!;
            r += (tint[0] - r) * f;
            g += (tint[1] - g) * f;
            b += (tint[2] - b) * f;
          }
          mark = coast[inland]!;
        } else {
          const depth = deepA * (1 - s) + deepB * s;
          r = 196 - 66 * depth;
          g = 211 - 43 * depth;
          b = 190 - 22 * depth;
          const off = sea[n]!;
          if (off < steps - 1) {
            const f = wet[off]!;
            r += (112 - r) * f;
            g += (172 - g) * f;
            b += (165 - b) * f;
          }
          mark = max(coast[off]!, line[off]! * (0.86 + fibre * 0.03));
        }
        r += (52 - r) * mark;
        g += (40 - g) * mark;
        b += (28 - b) * mark;
      }
      data[k] = r + fibre;
      data[k + 1] = g + fibre;
      data[k + 2] = b + fibre * 0.9;
      data[k + 3] = 255;
    }
  }
}
