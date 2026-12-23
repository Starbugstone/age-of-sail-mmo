import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { species, stands } from './coastalCover';

/** Columns and rows of the canopy sheet. */
export const canopySheet = [4, 6] as const;

function brushes(scene: Scene, name: string, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const texture = new DynamicTexture(name, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  let seed = 16487;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return { ctx, texture, random };
}

/** A repeating land register. Subdivide long plots, give each terrace its own
 * crop and furrows, leave a dirt track or a hedge along some of the boundaries.
 * The shader bends the parcels around the slopes and erodes their edges. */
export function paintFields(scene: Scene) {
  const { ctx, texture, random } = brushes(scene, 'Terraces and vineyards', 512, 512);
  const crops = ['#9b9552', '#b89963', '#ac844e', '#b9ac73', '#85864e', '#767c45', '#81704a', '#737e44', '#a1a060'];
  function plot(x: number, y: number, w: number, h: number) {
    if (Math.max(w, h) > 50 || (w * h > 430 && random() < 0.72)) {
      if (w * (0.8 + random() * 0.4) > h) {
        const half = Math.floor(w * (0.32 + 0.36 * random()));
        plot(x, y, half, h);
        plot(x + half, y, w - half, h);
      } else {
        const half = Math.floor(h * (0.32 + 0.36 * random()));
        plot(x, y, w, half);
        plot(x, y + half, w, h - half);
      }
      return;
    }
    ctx.fillStyle = crops[Math.floor(random() * crops.length)]!;
    ctx.fillRect(x, y, w, h);
    const stride = 2 + Math.floor(3 * random());
    ctx.fillStyle = random() < 0.47 ? 'rgba(255,235,151,.21)' : 'rgba(34,54,30,.27)';
    if (w > h) for (let j = 1; j < h; j += stride) ctx.fillRect(x, y + j, w, 1);
    else for (let i = 1; i < w; i += stride) ctx.fillRect(x + i, y, 1, h);
    const track = random() < 0.37;
    ctx.fillStyle = track ? '#c1ab80' : '#595f37';
    ctx.fillRect(x, y, w, track ? 1 : 1.7);
    if (random() < 0.66) ctx.fillRect(x, y, 1, h);
    if (!track) {
      ctx.fillStyle = '#37472c';
      for (let i = 1; i < w; i += 2 + random() * 5) ctx.fillRect(x + i, y - 1, 2 + random(), 2);
    }
  }
  plot(0, 0, 512, 512);
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.update(false);
  return texture;
}

/** Scattered pockets of shell and fallen limestone. Wrap whole dabs over
 * the edge before mipmapping, so the streaks have no visible tile seam. */
export function paintShingle(scene: Scene) {
  const side = 256;
  const { ctx, texture, random } = brushes(scene, 'Shell and shingle', side, side);
  const chalk = ['#88745e', '#b3a38c', '#8a8268', '#e7d2a4', '#c2ad8b'];
  function chip(x: number, y: number, r: number, tilt: number, stone: string) {
    ctx.fillStyle = '#594637';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.13, y + r * 0.3, 1.08 * r, r * 0.61, tilt, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = stone;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.49, tilt, 0, Math.PI * 2);
    ctx.fill();
    if (r > 2) {
      ctx.fillStyle = '#f3dfb2';
      ctx.fillRect(x + 0.12 * r, y - 0.32 * r, 0.53 * r, 0.57);
    }
  }
  for (let i = 0; i < 190; i++) {
    const u = random() * side,
      v = random() * side;
    for (let j = 0; j < 9; j++) {
      const r = 0.57 + 3.1 * random() ** 3,
        tilt = (random() - 0.5) * 1.3;
      const x = (u + (random() - 0.5) * 36 + side) % side,
        y = (v + (random() - 0.5) * 19 + side) % side;
      const stone = chalk[Math.floor(random() * chalk.length)]!;
      for (let dx = -side; dx <= side; dx += side)
        for (let dy = -side; dy <= side; dy += side) {
          if (x + dx >= -5 && y + dy >= -5 && x + dx < side + 5 && y + dy < side + 5)
            chip(x + dx, y + dy, r, tilt, stone);
        }
    }
  }
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.update(false);
  return texture;
}

/** Original opaque brush marks on a cutout sheet. Higher boughs catch the
 * light, with small gaps between sprays. Each stand uses two crossing profiles
 * so the trunk stays rooted and the crown has volume as the camera orbits. */
export function paintCanopies(scene: Scene) {
  const cell = 192;
  const { ctx, texture, random } = brushes(
    scene,
    'Stone pine, cypress, olive and salt meadow',
    cell * canopySheet[0],
    cell * canopySheet[1],
  );
  const tau = Math.PI * 2;
  const between = (from: number, to: number) => from + random() * (to - from);
  function stroke(
    colour: string,
    width: number,
    x: number,
    y: number,
    bend: number,
    mid: number,
    end: number,
    top: number,
  ) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(bend, mid, end, top);
    ctx.stroke();
  }
  function mark(colour: string, x: number, y: number, a: number, b: number, angle: number) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, angle, 0, tau);
    ctx.fill();
  }
  const olive = ['#323d30', '#46513a', '#606b46', '#7b8350', '#979858', '#b5b575'];
  const pine = ['#223830', '#30462c', '#45582d', '#5b6b32', '#7d853c', '#9c9b50'];
  const cypress = ['#1e322b', '#203c2e', '#314932', '#405632', '#5a6934', '#7b843f'];
  const oak = ['#26321f', '#34432a', '#465732', '#5b6b3a', '#74803f', '#929a50'];
  const scrub = ['#373c25', '#4c5028', '#686733', '#787d38', '#95934e', '#b0aa61'];
  function spray(palette: string[], x: number, y: number, w: number, h: number) {
    // Layer broken dabs from the cool underskirt up to the sunlit tips.
    const tilt = between(-0.29, 0.29);
    mark(palette[0]!, x, y + h * 0.1, 0.85 * w, 0.8 * h, tilt);
    for (let i = 0; i < 60; i++) {
      const t = between(-1, 1);
      const u = between(-1, 1) * Math.sqrt(1 - t * t);
      const v = 0.96 - i / 30 + between(-0.21, 0.21);
      const a = u * w,
        b = h * v * Math.sqrt(1 - u * u) + a * tilt;
      const tone = Math.max(0, Math.min(5, Math.floor(2.2 - 1.6 * v + between(-1.3, 1.5) + 0.52 * u)));
      mark(palette[tone]!, x + a, y + b, between(0.1, 0.34) * w, between(0.08, 0.27) * h, between(-0.6, 0.6));
      if (i > 18)
        mark(palette[Math.min(5, tone + 1)]!, x + a + w * 0.12, y + b - h * 0.14, w * 0.12, h * 0.06, tilt - 0.28);
    }
  }
  for (const [index, kind] of species.entries()) {
    for (let variant = 0; variant < 2; variant++) {
      const tile = index * 2 + variant;
      ctx.save();
      ctx.translate((tile % 4) * cell, Math.floor(tile / 4) * cell);
      ctx.beginPath();
      ctx.rect(3, 3, cell - 6, cell - 6);
      ctx.clip();
      ctx.lineCap = 'round';
      if (kind === 'reed' || kind === 'grass') {
        const reeds = kind === 'reed';
        const stems = reeds
          ? variant
            ? ['#3b4127', '#52552b', '#717239', '#8e8a43', '#ab9e55']
            : ['#303c21', '#3c5129', '#586635', '#737837', '#939442']
          : ['#4d5427', '#706b33', '#8b8b43', '#b29c56', '#c2ad65'];
        for (let i = 0; i < 12; i++) {
          const base = between(25, 167);
          const height = between(52, 137) * (1 - (0.4 * Math.abs(base - 96)) / 96);
          for (let j = 0; j < 39; j++) {
            const start = base + between(-17, 17);
            const end = start + (start - 96) * 0.16 + between(-18, 20);
            const top = 182 - height * between(0.34, 1.17);
            const tone = Math.floor(4.99 * random());
            stroke(stems[tone]!, between(1.2, 3.8), start, 189, start, top + 18, end, top);
            if (j % 8 === 0)
              mark(
                reeds ? '#ba984f' : variant ? '#a4889d' : '#deb768',
                end,
                top,
                1.8,
                reeds ? 8 : 3.2,
                (end - start) * 0.02,
              );
          }
        }
      } else if (kind === 'scrub') {
        for (let i = 0; i < 17; i++) {
          const x = between(24, 166);
          const y = between(60, 160) + Math.abs(96 - x) * 0.47;
          const h = between(19, 38);
          spray(variant ? olive : scrub, x, y, between(13, 28), h);
          if (i % 4 === 0)
            for (let j = 0; j < 9; j++) {
              const dye = variant ? '#be91af' : '#dbb041';
              mark(
                j % 3 ? dye : '#e4c990',
                x + between(-14, 14),
                y - 0.64 * h + between(-7, 9),
                between(1.1, 3.8),
                between(1.3, 3.4),
                -0.34,
              );
            }
        }
      } else if (kind === 'cypress') {
        stroke('#493821', 10, 96, 189, 99, 110, 93, 15);
        for (let i = 0; i < 27; i++) {
          const t = i / 27,
            width = (0.77 - t * 0.6) * Math.sin(Math.PI * (0.17 + 0.79 * t));
          const x = 96 + width * between(-47, 47) + t * 8 * (variant ? -1 : 1);
          spray(cypress, x, 157 - t * 134, 7 + width * 56, 15 + width * 31);
        }
      } else {
        const umbrella = kind === 'pine';
        const fork = umbrella ? 118 : 143;
        const bend = between(-15, 15);
        stroke('#3f3229', umbrella ? 9 : 13, 96, 189, 96 - bend, 173, 96 + bend, fork);
        stroke('#886b4c', 3, 99, 189, 99 - bend, 173, 99 + bend, fork);
        const boughs = Array.from({ length: umbrella ? 10 : 14 }, (_, i) => {
          const x = 26 + (i / (umbrella ? 9 : 13)) * 140;
          return { x, y: between(33, umbrella ? 66 : 109) + Math.abs(x - 96) * 0.26 };
        });
        for (const { x, y } of boughs) {
          stroke('#443629', between(2, 5), 96 + bend, fork + 2, x + between(-18, 18), fork - 26, x, y);
          stroke('#705338', 1.8, x, y + 21, x + 13, y + 15, x + 19, y);
        }
        for (const { x, y } of boughs.sort((a, b) => b.y - a.y)) {
          spray(umbrella ? pine : olive, x, y, between(17, 29), umbrella ? between(15, 26) : between(23, 37));
        }
      }
      ctx.restore();
    }
  }
  for (const [index, kind] of stands.entries())
    for (let variant = 0; variant < 2; variant++) {
      ctx.save();
      ctx.translate(((index * 2 + variant) % 4) * cell, (4 + Math.floor(index / 2)) * cell);
      ctx.beginPath();
      ctx.rect(3, 3, cell - 6, cell - 6);
      ctx.clip();
      ctx.lineCap = 'round';
      if (kind === 'palm') {
        const lean = variant ? 13 : -9;
        stroke('#5b4631', 10, 96, 189, 96 + lean * 0.2, 130, 96 + lean, 62);
        stroke('#9a7c55', 4, 98, 189, 98 + lean * 0.2, 130, 97 + lean, 62);
        for (let i = 0; i < 40; i++)
          stroke(
            '#6c5438',
            1.4,
            91 + lean * 0.4 * (i / 40),
            186 - i * 3,
            96,
            184 - i * 3,
            101 + lean * 0.4 * (i / 40),
            186 - i * 3,
          );
        const green = ['#2c3a22', '#3c4e29', '#546632', '#74803c', '#97994c'];
        for (let i = 0; i < 23; i++) {
          const turn = (i / 23) * tau + between(-0.1, 0.1);
          const reach = between(56, 82) * (0.62 + 0.38 * Math.abs(Math.cos(turn)));
          const x = 96 + lean,
            y = 58;
          const ex = x + Math.cos(turn) * reach,
            ey = y - Math.sin(turn) * reach * 0.62 + 30 * Math.abs(Math.cos(turn));
          const mx = x + Math.cos(turn) * reach * 0.55,
            my = y - Math.sin(turn) * reach * 0.62 - 15;
          const tone = Math.min(4, Math.max(0, Math.round(1.4 + 2 * Math.sin(turn) + between(-0.7, 0.9))));
          stroke(green[tone]!, 3, x, y, mx, my, ex, ey);
          // Leaflets hang from both sides of the rib.
          for (let k = 2; k < 15; k++) {
            const t = k / 14,
              u = (1 - t) ** 2 * x + 2 * t * (1 - t) * mx + t * t * ex,
              v = (1 - t) ** 2 * y + 2 * t * (1 - t) * my + t * t * ey;
            stroke(
              green[Math.min(4, tone + (k % 2))]!,
              1.7,
              u,
              v,
              u + between(-3, 3),
              v + 6,
              u + between(-7, 7),
              v + between(9, 17),
            );
          }
        }
        for (let i = 0; i < 9; i++) mark('#a9742f', 96 + lean + between(-11, 11), 68 + between(0, 9), 3, 5, 0);
      } else if (kind === 'maquis') {
        for (let i = 0; i < 26; i++) {
          const x = between(16, 176);
          const y = between(118, 172) - 22 * Math.sin((x / 192) * Math.PI);
          spray(i % 3 ? oak : scrub, x, y, between(13, 24), between(17, 31));
        }
      } else {
        // Trunks first, then crowns from the back row to the front.
        const pines = kind === 'pinewood';
        const crowns = Array.from({ length: pines ? 13 : 15 }, (_, i) => ({
          x: between(20, 172),
          y: pines ? between(44, 112) : between(74, 136),
          back: i < 5,
        }));
        for (const { x, y } of crowns) {
          stroke('#3d3127', 4, x, 189, x + between(-4, 4), 160, x, y);
          stroke('#7c6248', 1.4, x + 1.6, 189, x + between(-4, 4), 160, x + 1.6, y);
        }
        for (const { x, y } of crowns.sort((a, b) => a.y - b.y)) {
          const wide = pines ? between(20, 31) : between(21, 33);
          for (const side of [-0.6, 0.6, 0])
            spray(
              pines ? pine : oak,
              x + side * wide,
              y + between(-3, 5),
              wide * 0.72,
              pines ? between(17, 26) : between(20, 30),
            );
        }
        if (!pines)
          for (let i = 0; i < 9; i++) spray(oak, between(18, 174), between(148, 172), between(12, 20), between(12, 19));
      }
      ctx.restore();
    }
  // Three-dimensional trees use separate branch clusters and solid bark.
  for (const [i, palette] of [olive, pine].entries()) {
    ctx.save();
    ctx.translate(i * cell, 3 * cell);
    ctx.beginPath();
    ctx.rect(3, 3, cell - 6, cell - 6);
    ctx.clip();
    for (let j = 0; j < 12; j++) {
      const t = (j / 12) * tau;
      spray(
        palette,
        96 + Math.cos(t) * between(34, 56),
        91 + Math.sin(t) * between(25, 49),
        between(25, 40),
        between(27, 46),
      );
    }
    spray(palette, 96, 98, 54, 49);
    ctx.restore();
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell * 3, cell * 3, cell, cell);
  ctx.clip();
  ctx.fillStyle = '#624b36';
  ctx.fillRect(cell * 3, cell * 3, cell, cell);
  for (let i = 0; i < 94; i++) {
    const x = cell * 3 + random() * cell;
    const y = cell * 3 + random() * cell;
    stroke(i % 2 ? '#74563d' : '#4e402f', between(1, 5), x, y, x + 7, y - 14, x - 2, Math.max(cell * 3, y - 66));
  }
  ctx.restore();
  texture.hasAlpha = true;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  texture.update(false);
  return texture;
}
