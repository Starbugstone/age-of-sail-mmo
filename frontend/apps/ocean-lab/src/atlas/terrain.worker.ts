import type { Vec2 } from '@aos/contracts';
import { loadCoast } from './geography';
import { relief, loadGrid } from './relief';

const geography = Promise.all([loadGrid(), loadCoast()]).catch(() => null);
self.onmessage = async ({ data }: MessageEvent<Vec2>) => {
  const dataReady = await geography;
  if (!dataReady) {
    self.postMessage(null);
    return;
  }
  const [heights, coast] = dataReady;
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
