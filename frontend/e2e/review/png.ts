// Reads the PNGs Playwright writes (8-bit RGB or RGBA, not interlaced) and measures how two differ.
// Node only: the pair report needs numbers, not a browser.
import { inflateSync } from 'node:zlib';

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Bytes per pixel: 3 (RGB) or 4 (RGBA). */
  readonly channels: 3 | 4;
  readonly data: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function decodePng(file: Uint8Array): Pixels {
  if (SIGNATURE.some((byte, i) => file[i] !== byte)) throw new Error('not a PNG file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let width = 0,
    height = 0,
    channels: 3 | 4 = 4;
  const packed: Uint8Array[] = [];
  for (let at = 8; at + 8 <= file.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const [depth, colour, , , interlace] = body.subarray(8);
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0)
        throw new Error(`unsupported PNG (bit depth ${depth}, colour type ${colour}, interlace ${interlace})`);
      channels = colour === 2 ? 3 : 4;
    } else if (type === 'IDAT') packed.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  if (!width || !height) throw new Error('PNG has no header');
  const raw = inflateSync(Buffer.concat(packed));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) throw new Error('PNG data does not match its size');
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? data[to + x - channels]! : 0;
      const up = y ? data[to + x - stride]! : 0;
      const corner = y && x >= channels ? data[to + x - stride - channels]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const pa = Math.abs(p - left),
          pb = Math.abs(p - up),
          pc = Math.abs(p - corner);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      } else if (filter !== 0) throw new Error(`unknown PNG row filter ${filter}`);
      data[to + x] = (raw[from + x]! + predicted) & 255;
    }
  }
  return { width, height, channels, data };
}

export interface Difference {
  /** Share of pixels with any colour difference, percent. */
  readonly changedPct: number;
  /** Share of pixels where a channel differs by more than `NOTICEABLE` levels, percent. */
  readonly noticeablePct: number;
  /** Mean absolute difference per colour channel over the whole image, 0–255. */
  readonly meanDiff: number;
  readonly maxDiff: number;
  /** Smallest rectangle holding every changed pixel, or null when the images are identical. */
  readonly box: { x: number; y: number; w: number; h: number } | null;
}

/** A difference under this many 8-bit levels is hard to see even when flipping two frames. */
export const NOTICEABLE = 8;

export function difference(a: Pixels, b: Pixels): Difference {
  if (a.width !== b.width || a.height !== b.height)
    throw new Error(`sizes differ: ${a.width}×${a.height} against ${b.width}×${b.height}`);
  let changed = 0,
    noticeable = 0,
    sum = 0,
    max = 0;
  let minX = a.width,
    minY = a.height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < a.height; y++)
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * a.channels;
      const j = (y * b.width + x) * b.channels;
      let worst = 0;
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(a.data[i + c]! - b.data[j + c]!);
        sum += d;
        if (d > worst) worst = d;
      }
      if (!worst) continue;
      changed++;
      if (worst > NOTICEABLE) noticeable++;
      if (worst > max) max = worst;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  const pixels = a.width * a.height;
  return {
    changedPct: (100 * changed) / pixels,
    noticeablePct: (100 * noticeable) / pixels,
    meanDiff: sum / (pixels * 3),
    maxDiff: max,
    box: changed ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null,
  };
}
