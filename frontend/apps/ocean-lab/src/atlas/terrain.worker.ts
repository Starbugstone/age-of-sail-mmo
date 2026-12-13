import type { Vec2 } from '@aos/contracts';
import { Coast } from './geography';
import { relief } from './relief';

async function loadGrid() {
  const response = await fetch(new URL('./elevation.bin', import.meta.url));
  if (!response.ok || !response.body) throw new Error('Missing elevation grid');
  const bytes = new Uint8Array(
    await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
  if (bytes.length !== 2641 * 1081) throw new Error('Invalid elevation grid');
  return bytes;
}
const grid = loadGrid().catch(() => null);
const coast = new Coast(true);
self.onmessage = async ({ data }: MessageEvent<Vec2>) => {
  const heights = await grid;
  if (!heights) {
    self.postMessage(null);
    return;
  }
  const tile = relief(data, coast, heights);
  self.postMessage(tile, {
    transfer: [
      tile.positions.buffer,
      tile.colors.buffer,
      tile.uv.buffer,
      tile.heights.buffer,
      tile.indices.buffer,
      tile.sites.buffer,
    ],
  });
};
