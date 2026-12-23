import type { Vec2 } from '@aos/contracts';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { atCoordinates, engraverFont, metresEast, metresNorth, seaNames } from './chartNames';

export type Layer = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Where a sheet lies: `project` gives CSS pixels from its top left corner. */
export interface Plate {
  width: number;
  height: number;
  /** CSS pixels per metre. */
  scale: number;
  project: (p: Vec2) => { x: number; y: number };
}
const { bounds } = manifest;
const { PI, sin, cos, min, max } = Math;
export const ink = '#3a2716';
const red = '#8f3f2b';
const verdigris = '#3e6b5c';

/** The heart of the rhumb network, in the open water between Malta and Crete. */
const heart = atCoordinates(18.35, 35.1);

/** Lines of the winds from the great rose and from eight lesser hubs round it, as the portolan makers ruled them. */
export function rhumbLines(ctx: Layer, plate: Plate) {
  const { width, height, scale, project } = plate;
  const reach = 5e6 * scale;
  const ring = 980000;
  const hubs = [heart];
  for (let i = 0; i < 8; i++)
    hubs.push({ x: heart.x + ring * sin((i * PI) / 4), z: heart.z + ring * cos((i * PI) / 4) });
  ctx.lineWidth = 0.55;
  for (const [k, colour] of [
    [0, ink],
    [1, verdigris],
    [2, red],
  ] as const) {
    ctx.beginPath();
    hubs.forEach((hub, h) => {
      const { x, y } = project(hub);
      const winds = h ? 16 : 32;
      for (let i = 0; i < winds; i++) {
        const quarter = (i * 32) / winds;
        const kind = quarter % 4 === 0 ? 0 : quarter % 2 === 0 ? 1 : 2;
        if (kind !== k) continue;
        const dx = sin((2 * PI * i) / winds),
          dy = -cos((2 * PI * i) / winds);
        // The side of the sheet each line crosses: none of its length is spent off the paper.
        const line = crossing(x, y, dx, dy, reach, width, height);
        if (!line) continue;
        ctx.moveTo(x + dx * line[0], y + dy * line[0]);
        ctx.lineTo(x + dx * line[1], y + dy * line[1]);
      }
    });
    ctx.strokeStyle = colour;
    ctx.globalAlpha = k === 0 ? 0.26 : 0.2;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function crossing(x: number, y: number, dx: number, dy: number, reach: number, w: number, h: number) {
  let near = 0,
    far = reach;
  for (const [p, d, limit] of [
    [x, dx, w],
    [y, dy, h],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < 0 || p > limit) return;
      continue;
    }
    const a = -p / d,
      b = (limit - p) / d;
    near = max(near, min(a, b));
    far = min(far, max(a, b));
  }
  return near < far ? ([near, far] as const) : undefined;
}

/** The great rose: thirty-two points in two tones, a ring of quarter winds and a lily for the north. */
export function compassRose(ctx: Layer, { width, height, scale, project }: Plate) {
  const { x, y } = project(heart);
  const r = min(118, max(20, 205000 * scale));
  if (x < -1.5 * r || y < -1.5 * r || x > width + 1.5 * r || y > height + 1.5 * r) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.8, 0, 2 * PI);
  ctx.fillStyle = '#f0e3bfe6';
  ctx.fill();
  const point = (angle: number, length: number, waist: number, light: string, dark: string) => {
    for (const side of [-1, 1]) {
      const a = angle + side * (PI / 16) * waist;
      const inner = length * 0.27 * (0.7 + waist * 0.3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(sin(a) * inner, -cos(a) * inner);
      ctx.lineTo(sin(angle) * length, -cos(angle) * length);
      ctx.closePath();
      ctx.fillStyle = side < 0 ? light : dark;
      ctx.fill();
      ctx.stroke();
    }
  };
  ctx.strokeStyle = ink;
  ctx.lineWidth = max(0.4, r / 170);
  for (let i = 0; i < 16; i++) point(((2 * i + 1) * PI) / 16, r * 0.56, 0.7, '#efe0b9', '#b89a63');
  for (const radius of [0.8, 0.765, 0.6, 0.575]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * radius, 0, 2 * PI);
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i < 64; i++) {
    const a = (i * PI) / 32,
      from = i % 2 ? 0.72 : 0.68;
    ctx.moveTo(sin(a) * r * from, -cos(a) * r * from);
    ctx.lineTo(sin(a) * r * 0.765, -cos(a) * r * 0.765);
  }
  ctx.stroke();
  for (let i = 0; i < 8; i++) point(((2 * i + 1) * PI) / 8, r * 0.68, 0.95, '#d6c08a', verdigris);
  for (let i = 0; i < 4; i++) point(((2 * i + 1) * PI) / 4, r * 0.82, 1.15, '#ead7a6', red);
  for (let i = 0; i < 4; i++) point((i * PI) / 2, r, 1.35, '#e7c778', '#27414a');
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.1, 0, 2 * PI);
  ctx.fillStyle = '#c99b46';
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.translate(0, -r * 1.02);
  ctx.scale(r / 72, r / 72);
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.bezierCurveTo(7, -13, 6, -7, 0, 0);
  ctx.bezierCurveTo(-6, -7, -7, -13, 0, -20);
  for (const s of [1, -1]) {
    ctx.moveTo(0, -1);
    ctx.bezierCurveTo(s * 2, -11, s * 13, -14, s * 11, -5);
    ctx.bezierCurveTo(s * 9, -8, s * 6, -5, s * 3, 1);
  }
  ctx.fillStyle = '#27414a';
  ctx.fill();
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (r > 44) {
    ctx.font = `700 ${r * 0.15}px ${engraverFont}`;
    ctx.fillText('E', r * 1.12, 0);
    ctx.fillText('S', 0, r * 1.13);
    ctx.fillText('W', -r * 1.13, 0);
  }
  ctx.restore();
}

export function writeSeaNames(ctx: Layer, { width, height, scale, project }: Plate) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2b4b52';
  ctx.strokeStyle = '#d9e0c999';
  ctx.lineJoin = 'round';
  for (const { size, letters } of seaNames(scale, project, width, height)) {
    ctx.font = `italic 500 ${size}px ${engraverFont}`;
    ctx.lineWidth = 2.5;
    for (const { char, x, y, angle } of letters) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.strokeText(char, 0, 0);
      ctx.fillText(char, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Parallels and meridians, a hair wide. */
export function graticule(ctx: Layer, { width, height, scale, project }: Plate) {
  const degree = scale * metresEast;
  const step = degree > 1900 ? 0.05 : degree > 260 ? 0.25 : degree > 60 ? 1 : 5;
  const origin = project(atCoordinates(0, 0));
  ctx.beginPath();
  for (let i = Math.ceil(-origin.x / degree / step) * step; origin.x + i * degree < width; i += step) {
    ctx.moveTo(origin.x + i * degree, 0);
    ctx.lineTo(origin.x + i * degree, height);
  }
  const north = scale * metresNorth;
  for (let i = Math.ceil((origin.y - height) / north / step) * step; origin.y - i * north > 0; i += step) {
    ctx.moveTo(0, origin.y - i * north);
    ctx.lineTo(width, origin.y - i * north);
  }
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.13;
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** The neat line round the survey, with its scale of degrees in black and white. */
export function neatLine(ctx: Layer, { width, height, scale, project }: Plate) {
  const a = project({ x: bounds.minX, z: bounds.maxZ }),
    b = project({ x: bounds.maxX, z: bounds.minZ });
  if (a.x < -30 && a.y < -30 && b.x > width + 30 && b.y > height + 30) return;
  const band = min(9, max(4, (b.x - a.x) / 160));
  const w = b.x - a.x,
    h = b.y - a.y;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#efe2bd';
  ctx.beginPath();
  ctx.rect(a.x - band, a.y - band, w + 2 * band, h + 2 * band);
  ctx.rect(a.x, a.y, w, h);
  ctx.fill('evenodd');
  ctx.fillStyle = ink;
  const step = scale * metresEast > 260 ? 0.25 : 1;
  const inner = band * 0.3,
    thick = band * 0.4;
  const origin = project(atCoordinates(0, 0));
  const east = scale * metresEast * step,
    north = scale * metresNorth * step;
  for (let i = Math.floor((a.x - origin.x) / east); origin.x + i * east < b.x; i++) {
    if (i % 2) continue;
    const from = max(a.x, origin.x + i * east),
      to = min(b.x, origin.x + (i + 1) * east);
    if (to < 0 || from > width || to <= from) continue;
    ctx.fillRect(from, a.y - inner - thick, to - from, thick);
    ctx.fillRect(from, b.y + inner, to - from, thick);
  }
  for (let i = Math.floor((origin.y - b.y) / north); origin.y - i * north > a.y; i++) {
    if (i % 2) continue;
    const from = max(a.y, origin.y - (i + 1) * north),
      to = min(b.y, origin.y - i * north);
    if (to < 0 || from > height || to <= from) continue;
    ctx.fillRect(a.x - inner - thick, from, thick, to - from);
    ctx.fillRect(b.x + inner, from, thick, to - from);
  }
  for (const [out, line] of [
    [0, 0.9],
    [inner, 0.5],
    [inner + thick, 0.5],
    [band, 1.6],
  ] as const) {
    ctx.lineWidth = line;
    ctx.strokeRect(a.x - out, a.y - out, w + 2 * out, h + 2 * out);
  }
  ctx.restore();
}

/** The title, on a scroll laid over the empty desert. */
export function cartouche(ctx: Layer, { width, height, scale, project }: Plate) {
  if (scale * metresEast > 90) return;
  let { x, y } = project(atCoordinates(3.4, 31.2));
  let k = min(1.25, (scale * metresEast * 9.4) / 250);
  if (k < 0.55) {
    // Too small for the desert: a tall page has room for it above the frame.
    const top = project({ x: 0, z: bounds.maxZ });
    const sea = (bounds.maxX - bounds.minX) * scale;
    if (top.y < 0.3 * height || sea < 300) return;
    k = min(1, sea / 370);
    x = top.x;
    y = top.y - 74 * k;
  }
  if (x < -160 * k || y < -80 * k || x > width + 160 * k || y > height + 80 * k) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.1;
  // The ends of the scroll curl behind it.
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 112, -36);
    ctx.bezierCurveTo(s * 140, -44, s * 146, -20, s * 128, -18);
    ctx.bezierCurveTo(s * 120, -18, s * 120, -28, s * 127, -27);
    ctx.lineTo(s * 124, 30);
    ctx.bezierCurveTo(s * 142, 28, s * 142, 48, s * 122, 45);
    ctx.lineTo(s * 108, 38);
    ctx.closePath();
    ctx.fillStyle = '#cfb27a';
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-116, -40);
  ctx.bezierCurveTo(-60, -52, 60, -52, 116, -40);
  ctx.bezierCurveTo(112, -14, 112, 14, 116, 40);
  ctx.bezierCurveTo(60, 50, -60, 50, -116, 40);
  ctx.bezierCurveTo(-112, 14, -112, -14, -116, -40);
  ctx.fillStyle = '#f3e6c2';
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.scale(0.955, 0.9);
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.restore();
  // Shading under the curl, cut line by line.
  ctx.beginPath();
  for (let i = 0; i < 16; i++)
    for (const s of [-1, 1]) {
      const yy = -33 + i * 4.4;
      ctx.moveTo(s * 109, yy);
      ctx.lineTo(s * (102 - 4 * sin(i * 1.7)), yy);
    }
  ctx.globalAlpha = 0.45;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 500 10px ${engraverFont}`;
  ctx.fillText('A New and Exact Chart of the', 0, -22);
  ctx.fillStyle = red;
  ctx.font = `700 19px ${engraverFont}`;
  ctx.fillText('MEDITERRANEAN', 0, -1);
  ctx.fillStyle = ink;
  ctx.font = `italic 500 9.5px ${engraverFont}`;
  ctx.fillText('with its Ports, Roads and Soundings', 0, 14);
  ctx.font = `500 8px ${engraverFont}`;
  ctx.fillText('SOUNDINGS IN FATHOMS', 0, 30);
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(s * 12, 19.5);
    ctx.lineTo(s * 52, 19.5);
  }
  ctx.moveTo(0, 16.5);
  ctx.lineTo(3, 19.5);
  ctx.lineTo(0, 22.5);
  ctx.lineTo(-3, 19.5);
  ctx.closePath();
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();
}
