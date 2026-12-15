import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { QualityPreset } from '@aos/contracts';
import type { Plan } from '../atlas/town';
import { townArt } from '../atlas/townArt';
import { houses, lampSites } from './artHouses';
import { Masonry, portRandom } from './artMesh';
import { quay } from './artQuay';

interface Waterfront {
  torre: boolean;
  id?: string;
  sites: readonly (readonly [number, number])[];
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

function islandArt(torre: boolean, quality: QualityPreset) {
  const random = portRandom();
  const town = new Masonry();
  const glass = new Masonry();
  houses(town, random, glass, torre);
  quay(town, random, quality === 'low' ? 0.28 : quality === 'medium' ? 0.66 : 1, torre);
  const buildings = town.data('render');
  const lamps = glass.data('render');
  return { buildings, lamps, sites: lampSites };
}

export function waterfront(torre: boolean, quality: QualityPreset, plan?: Plan): Waterfront {
  const id = plan?.streets.id;
  if (last?.torre === torre && last.quality === quality && last.id === id) return last;
  last = undefined;
  const result = { torre, quality, id, ...(plan ? townArt(plan, quality) : islandArt(torre, quality)) };
  const { buildings, lamps } = result;
  if (packedBytes(buildings) + packedBytes(lamps) <= 16 * 1024 * 1024) last = result;
  return result;
}
