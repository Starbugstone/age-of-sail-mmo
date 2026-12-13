import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { QualityPreset } from '@aos/contracts';
import { houses } from './artHouses';
import { Masonry, portRandom } from './artMesh';
import { quay } from './artQuay';

interface Waterfront {
  torre: boolean;
  quality: QualityPreset;
  buildings: VertexData;
  lamps: VertexData;
}

function packedBytes(data: VertexData) {
  return [data.positions, data.normals, data.uvs, data.colors, data.indices].reduce(
    (bytes, buffer) => bytes + (ArrayBuffer.isView(buffer) ? buffer.buffer.byteLength : Infinity),
    0,
  );
}

// One visit's immutable CPU buffers only. Never hold a scene or accumulate port/preset pairs.
let last: Waterfront | undefined;

export function waterfront(torre: boolean, quality: QualityPreset): Waterfront {
  if (last?.torre === torre && last.quality === quality) return last;
  last = undefined;
  const random = portRandom();
  const town = new Masonry();
  const glass = new Masonry();
  houses(town, random, glass, torre);
  quay(town, random, quality === 'low' ? 0.28 : quality === 'medium' ? 0.66 : 1, torre);
  const buildings = town.data('render');
  const lamps = glass.data('render');
  const result = { torre, quality, buildings, lamps };
  if (packedBytes(buildings) + packedBytes(lamps) <= 16 * 1024 * 1024) last = result;
  return result;
}
