import type { QualityPreset } from '@aos/contracts';
import type { Plan } from '../atlas/town';
import { townArt } from '../atlas/townArt';
import type { GlowMesh, LifeMesh } from '../atlas/townLife';
import { houses, lampSites } from './artHouses';
import { Masonry, portRandom } from './artMesh';
import type { MasonryData } from './masonry';
import { quay } from './artQuay';

export interface Waterfront {
  torre: boolean;
  id?: string;
  sites: readonly (readonly [number, number])[];
  quality: QualityPreset;
  buildings: MasonryData;
  lamps: MasonryData;
  /** Everything that moves on the quays and the water, and the lamps, smoke and fireworks over them. */
  life?: LifeMesh;
  glows?: GlowMesh;
}

function packedBytes(data: MasonryData) {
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

const kept = (torre: boolean, quality: QualityPreset, plan?: Plan) =>
  last?.torre === torre && last.quality === quality && last.id === plan?.streets.id ? last : undefined;
function keep(result: Waterfront) {
  const { buildings, lamps } = result;
  last = packedBytes(buildings) + packedBytes(lamps) <= 16 * 1024 * 1024 ? result : undefined;
  return result;
}

export function waterfront(torre: boolean, quality: QualityPreset, plan?: Plan): Waterfront {
  const same = kept(torre, quality, plan);
  if (same) return same;
  last = undefined;
  const art = plan ? townArt(plan, quality) : islandArt(torre, quality);
  return keep({ torre, quality, id: plan?.streets.id, ...art });
}

/** The same buffers built off the main thread, or on it when the worker cannot start. */
export async function waterfrontOffThread(torre: boolean, quality: QualityPreset, plan?: Plan) {
  if (!plan || kept(torre, quality, plan)) return waterfront(torre, quality, plan);
  last = undefined;
  const worker = new Worker(new URL('./quay.worker.ts', import.meta.url), { type: 'module' });
  try {
    const art = await new Promise<ReturnType<typeof townArt>>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<ReturnType<typeof townArt>>) => resolve(data);
      worker.onerror = reject;
      worker.postMessage({ plan, quality });
    });
    return keep({ torre, quality, id: plan.streets.id, ...art });
  } catch {
    return waterfront(torre, quality, plan);
  } finally {
    worker.terminate();
  }
}
