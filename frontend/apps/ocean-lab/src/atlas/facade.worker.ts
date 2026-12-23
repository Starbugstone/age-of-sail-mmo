/// <reference lib="webworker" />

/** The two painted sheets cut into layers, first row at the foot of the picture. */
export interface FacadeLayers {
  tile: number;
  paint: Uint8Array<ArrayBuffer>;
  lights: Uint8Array<ArrayBuffer>;
}
export interface FacadeRequest {
  paint: string;
  lights: string;
  /** Texels along a side of one layer. */
  tile: number;
}

const across = 16;

async function layers(url: string, tile: number, channels: 1 | 4) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Missing painted facades');
  const size = tile * across;
  const sheet = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
    resizeWidth: size,
    resizeHeight: size,
    resizeQuality: 'high',
  });
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(sheet, 0, 0);
  const { data } = context.getImageData(0, 0, size, size);
  const out = new Uint8Array(tile * tile * across * across * channels);
  for (let layer = 0, to = 0; layer < across * across; layer++) {
    const left = (layer % across) * tile,
      foot = (Math.floor(layer / across) + 1) * tile - 1;
    for (let y = 0; y < tile; y++) {
      const from = ((foot - y) * size + left) * 4;
      if (channels === 4) out.set(data.subarray(from, from + tile * 4), to);
      else for (let x = 0; x < tile; x++) out[to + x] = data[from + 4 * x]!;
      to += tile * channels;
    }
  }
  return out;
}

self.onmessage = async ({ data }: MessageEvent<FacadeRequest>) => {
  try {
    const [paint, lights] = await Promise.all([
      layers(data.paint, data.tile, 4),
      layers(data.lights, data.tile / 2, 1),
    ]);
    const message: FacadeLayers = { tile: data.tile, paint, lights };
    self.postMessage(message, { transfer: [paint.buffer, lights.buffer] });
  } catch {
    self.postMessage(null);
  }
};
