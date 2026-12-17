import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng, difference, type Pixels } from './png';

/** A PNG whose rows use the given filter types in turn: the decoder must undo each of them. */
function encodePng(width: number, height: number, channels: 3 | 4, data: Uint8Array, filters: number[]): Uint8Array {
  const stride = width * channels;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const filter = filters[y % filters.length]!;
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? data[y * stride + x - channels]! : 0;
      const up = y ? data[(y - 1) * stride + x]! : 0;
      const corner = y && x >= channels ? data[(y - 1) * stride + x - channels]! : 0;
      const p = left + up - corner;
      const paeth =
        Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - corner)
          ? left
          : Math.abs(p - up) <= Math.abs(p - corner)
            ? up
            : corner;
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter]!;
      raw[y * (stride + 1) + 1 + x] = (data[y * stride + x]! - predicted) & 255;
    }
  }
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    new DataView(out.buffer).setUint32(0, body.length);
    out.set(
      [...type].map((c) => c.charCodeAt(0)),
      4,
    );
    out.set(body, 8);
    return out; // The decoder does not check the CRC, so it stays zero.
  };
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, channels === 3 ? 2 : 6, 0, 0, 0], 8);
  const packed = deflateSync(raw);
  // Two IDAT chunks, as larger screenshots have.
  const half = packed.length >> 1;
  return Buffer.concat([
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', packed.subarray(0, half)),
    chunk('IDAT', packed.subarray(half)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

function noise(width: number, height: number, channels: 3 | 4): Uint8Array {
  const data = new Uint8Array(width * height * channels);
  let seed = 12345;
  for (let i = 0; i < data.length; i++) data[i] = (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16;
  return data;
}

const image = (width: number, height: number, fill: number): Pixels => ({
  width,
  height,
  channels: 3,
  data: new Uint8Array(width * height * 3).fill(fill),
});

describe('reading a screenshot', () => {
  it('undoes every row filter, in RGB and RGBA', () => {
    for (const channels of [3, 4] as const) {
      const data = noise(7, 6, channels);
      const read = decodePng(encodePng(7, 6, channels, data, [0, 1, 2, 3, 4]));
      expect([read.width, read.height, read.channels]).toEqual([7, 6, channels]);
      expect(Array.from(read.data)).toEqual(Array.from(data));
    }
  });

  it('refuses what it cannot read exactly', () => {
    expect(() => decodePng(new Uint8Array(40))).toThrow('not a PNG');
    const png = encodePng(2, 2, 4, noise(2, 2, 4), [0]);
    png[24] = 16; // bit depth
    expect(() => decodePng(png)).toThrow('unsupported PNG');
  });
});

describe('measuring a difference', () => {
  it('finds none between identical pictures', () => {
    expect(difference(image(40, 20, 90), image(40, 20, 90))).toEqual({
      changedPct: 0,
      noticeablePct: 0,
      meanDiff: 0,
      maxDiff: 0,
      box: null,
    });
  });

  it('counts changed pixels, tells faint from noticeable and boxes them', () => {
    const before = image(40, 20, 90);
    const after = image(40, 20, 90);
    const set = (x: number, y: number, value: number) => (after.data[(y * 40 + x) * 3 + 1] = value);
    set(10, 5, 91); // one level: rounding noise
    set(12, 9, 120); // thirty levels: visible
    const d = difference(before, after);
    expect(d.changedPct).toBeCloseTo((100 * 2) / 800, 10);
    expect(d.noticeablePct).toBeCloseTo((100 * 1) / 800, 10);
    expect(d.maxDiff).toBe(30);
    expect(d.meanDiff).toBeCloseTo(31 / (800 * 3), 10);
    expect(d.box).toEqual({ x: 10, y: 5, w: 3, h: 5 });
  });

  it('ignores alpha and compares RGB with RGBA', () => {
    const rgba: Pixels = { width: 2, height: 1, channels: 4, data: Uint8Array.from([1, 2, 3, 255, 4, 5, 6, 0]) };
    const rgb: Pixels = { width: 2, height: 1, channels: 3, data: Uint8Array.from([1, 2, 3, 4, 5, 6]) };
    expect(difference(rgba, rgb).box).toBeNull();
  });

  it('refuses pictures of different sizes', () => {
    expect(() => difference(image(40, 20, 0), image(20, 40, 0))).toThrow('sizes differ');
  });
});
