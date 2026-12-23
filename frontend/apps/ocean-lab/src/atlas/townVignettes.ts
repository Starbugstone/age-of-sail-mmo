import type { Layer } from './chartOrnaments';
import { ink } from './chartOrnaments';

type Kind = 'latin' | 'levant' | 'fort';
export const vignette = { width: 42, height: 30 };
const kinds: Record<string, Kind> = {
  TR: 'levant',
  EG: 'levant',
  LB: 'levant',
  SY: 'levant',
  LY: 'levant',
  TN: 'levant',
  DZ: 'levant',
  MA: 'levant',
  IL: 'levant',
  ES: 'fort',
  MT: 'fort',
  GI: 'fort',
  FR: 'fort',
  CY: 'fort',
  GR: 'fort',
};
const roof = '#b5543c',
  stone = '#f4e7c4',
  shade = '#c9ae78';

function block(ctx: Layer, x: number, y: number, w: number, h: number, colour = stone) {
  ctx.fillStyle = colour;
  ctx.fillRect(x, y - h, w, h);
  ctx.fillStyle = shade;
  ctx.fillRect(x + w * 0.62, y - h, w * 0.38, h);
  ctx.strokeRect(x, y - h, w, h);
}
function gable(ctx: Layer, x: number, y: number, w: number, h: number, colour = roof) {
  ctx.beginPath();
  ctx.moveTo(x - 0.8, y);
  ctx.lineTo(x + w / 2, y - h);
  ctx.lineTo(x + w + 0.8, y);
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.stroke();
}
function dome(ctx: Layer, x: number, y: number, r: number, colour: string) {
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.bezierCurveTo(x - r * 1.1, y - r * 1.1, x - r * 0.3, y - r * 1.25, x, y - r * 1.6);
  ctx.bezierCurveTo(x + r * 0.3, y - r * 1.25, x + r * 1.1, y - r * 1.1, x + r, y);
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - r * 1.6);
  ctx.lineTo(x, y - r * 1.6 - 2.4);
  ctx.stroke();
}

/** A great port as the engraver saw it from the sea: towers over a wall, with their feet in the water. */
function engrave(ctx: Layer, kind: Kind) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.75;
  const base = 25;
  if (kind === 'latin') {
    block(ctx, 4, base, 7, 7);
    gable(ctx, 4, base - 7, 7, 3);
    block(ctx, 27, base, 9, 8);
    gable(ctx, 27, base - 8, 9, 3.4);
    block(ctx, 14, base, 12, 8);
    dome(ctx, 20, base - 8, 5, '#7f9c8d');
    block(ctx, 10, base, 4.4, 17);
    gable(ctx, 10, base - 17, 4.4, 6, '#7f9c8d');
  } else if (kind === 'levant') {
    block(ctx, 6, base, 8, 6);
    block(ctx, 28, base, 8, 7);
    block(ctx, 13, base, 16, 8);
    dome(ctx, 21, base - 8, 6.4, '#8fa9a6');
    for (const x of [9.5, 31]) {
      block(ctx, x, base, 2.2, 17);
      gable(ctx, x, base - 17, 2.2, 5, '#53696b');
    }
  } else {
    block(ctx, 5, base, 9, 11);
    block(ctx, 28, base, 9, 9);
    block(ctx, 14, base, 14, 7);
    block(ctx, 17, base - 6, 7, 11);
    for (const [x, y, n] of [
      [5, 14, 3],
      [28, 16, 3],
      [17, 8, 3],
    ] as const)
      for (let i = 0; i < n; i++) block(ctx, x + i * 3.1, y, 1.7, 1.8);
    ctx.beginPath();
    ctx.moveTo(20.5, 6.5);
    ctx.lineTo(20.5, 1.5);
    ctx.lineTo(26, 3);
    ctx.lineTo(20.5, 4.6);
    ctx.fillStyle = roof;
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#e5d19d';
  ctx.fillRect(2, base - 3.4, 38, 3.4);
  ctx.strokeRect(2, base - 3.4, 38, 3.4);
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    ctx.moveTo(5 + i * 4, base - 3.2);
    ctx.lineTo(5 + i * 4, base - 0.4);
  }
  ctx.moveTo(0.5, base + 1.8);
  ctx.quadraticCurveTo(10, base + 0.7, 20, base + 1.9);
  ctx.quadraticCurveTo(30, base + 3, 41, base + 1.6);
  ctx.moveTo(7, base + 3.8);
  ctx.quadraticCurveTo(18, base + 2.8, 34, base + 3.8);
  ctx.stroke();
}

const cut = new Map<string, HTMLCanvasElement>();
/** The picture for a port's country at this pixel density, engraved on first use. */
export function townVignette(country: string, density: number) {
  const kind = kinds[country] ?? 'latin';
  const key = kind + density;
  let picture = cut.get(key);
  if (!picture) {
    picture = document.createElement('canvas');
    picture.width = Math.round(vignette.width * density);
    picture.height = Math.round(vignette.height * density);
    const ctx = picture.getContext('2d')!;
    ctx.scale(density, density);
    engrave(ctx, kind);
    cut.set(key, picture);
  }
  return picture;
}
