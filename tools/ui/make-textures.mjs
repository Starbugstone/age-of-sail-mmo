// Draws the interface's two repeating textures as raw RGB: lacquered walnut and aged paper.
// node tools/ui/make-textures.mjs <dir>, then encode with ffmpeg (docs/provenance/interface.md).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SIZE = 256;

function lattice(seed) {
  let state = seed;
  return Float32Array.from({ length: 65536 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  });
}

/** Value noise that repeats every `px` by `py` cells, so the tile has no seam. */
function noise(cells, x, y, px, py) {
  const xi = Math.floor(x),
    yi = Math.floor(y);
  const fade = (t) => t * t * (3 - 2 * t);
  const at = (i, j) => cells[(((j % py) + py) % py) * 256 + (((i % px) + px) % px)];
  const u = fade(x - xi),
    v = fade(y - yi);
  const top = at(xi, yi) * (1 - u) + at(xi + 1, yi) * u;
  const low = at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u;
  return top * (1 - v) + low * v;
}

const cells = lattice(1762);
const sample = (u, v, px, py) => noise(cells, u * px, v * py, px, py);

function wood(u, v) {
  const bend = sample(u, v, 3, 4) * 0.055 + sample(u, v, 7, 9) * 0.014;
  const rings = 0.5 + 0.5 * Math.sin((v + bend) * Math.PI * 2 * 11);
  const fibre = sample(u, v, 5, 128) * 0.6 + sample(u, v, 11, 223) * 0.4;
  const pore = sample(u, v, 24, 200) > 0.86 ? -9 : 0;
  const light = 7 * rings + 15 * (fibre - 0.5) + 9 * (sample(u, v, 2, 3) - 0.5) + pore;
  return [36 + light * 1.1, 24 + light * 0.78, 17 + light * 0.55];
}

function paper(u, v) {
  const cloud = sample(u, v, 3, 3) * 0.55 + sample(u, v, 7, 7) * 0.3 + sample(u, v, 17, 17) * 0.15;
  const fleck = sample(u, v, 128, 128) - 0.5;
  const laid = Math.sin(v * Math.PI * 2 * 64) * 0.9;
  const light = 22 * (cloud - 0.5) + 7 * fleck + laid;
  return [233 + light, 217 + light * 1.08, 181 + light * 1.3];
}

const folder = process.argv[2] ?? '.';
for (const [name, colour] of Object.entries({ wood, paper })) {
  const pixels = Buffer.alloc(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      colour(x / SIZE, y / SIZE).forEach((value, channel) => {
        pixels[(y * SIZE + x) * 3 + channel] = Math.max(0, Math.min(255, Math.round(value)));
      });
  writeFileSync(join(folder, name + '.ppm'), Buffer.concat([Buffer.from(`P6\n${SIZE} ${SIZE}\n255\n`), pixels]));
}
