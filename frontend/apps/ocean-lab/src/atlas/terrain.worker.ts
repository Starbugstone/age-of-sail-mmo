import { coastalDem } from './coastalDem';
import type { Vec2 } from '@aos/contracts';
import { loadCoast } from './geography';
import { relief, loadGrid } from './relief';

const geography = Promise.all([loadGrid(), loadCoast()]).catch(() => null);
self.onmessage = async ({ data }: MessageEvent<{ center: Vec2; base: string }>) => {
  const [dataReady, dem] = await Promise.all([geography, coastalDem(data.center, data.base)]);
  if (!dataReady) {
    self.postMessage(null);
    return;
  }
  const [heights, coast] = dataReady;
  const tile = relief(data.center, coast, heights, dem);
  self.postMessage(tile, {
    transfer: [
      tile.positions.buffer,
      tile.colors.buffer,
      tile.normals.buffer,
      tile.sky.buffer,
      tile.contact.buffer,
      tile.plants.data.buffer,
      tile.trees.data.buffer,
      tile.stones.data.buffer,
      tile.heights.buffer,
      tile.indices.buffer,
      tile.sites.buffer,
    ],
  });
};
