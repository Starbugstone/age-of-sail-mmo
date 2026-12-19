/**
 * Fetches the Blender-built wildlife files and hands them to the renderer (docs/wildlife.md §9.7).
 * Nothing waits for it: the renderer draws its procedural meshes until a file has arrived, adopts
 * the files one a frame, and keeps the procedural mesh of a species whose file is missing or refused. Browser only: it needs fetch and an
 * image decoder. What it loads is checked by `asset.ts`, which the unit tests cover.
 */
import type { WildlifeRenderer } from './renderer';

/**
 * Species whose files ship in `assets/wildlife/`, the first batch first. A species is added here
 * when its model has been reviewed in the lab, so a missing file is never requested;
 * `shipped.test.ts` checks every file named here against the contract.
 */
export const SHIPPED_SPECIES: readonly string[] = [
  'yellow-legged-gull',
  'mediterranean-shag',
  'bottlenose-dolphin',
  'scopolis-shearwater',
  'grey-heron',
  'monk-seal',
  'goat',
  'fin-whale',
  'striped-dolphin',
  'blue-shark',
  'sperm-whale',
];

export interface AssetSource {
  /** Where the files are: the app's base path followed by `assets/wildlife/`. */
  readonly baseUrl: string;
  /** Which species to load; `SHIPPED_SPECIES` when left out. */
  readonly species?: readonly string[];
}

/** The atlas as RGBA rows from the top, as the files' UVs expect. */
async function decode(blob: Blob): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
  // The painted colours are used as they are stored: no colour-space conversion, no premultiplying.
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const { width, height } = image;
  const canvas =
    typeof OffscreenCanvas === 'undefined'
      ? Object.assign(document.createElement('canvas'), { width, height })
      : new OffscreenCanvas(width, height);
  const context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = canvas.getContext('2d', {
    willReadFrequently: true,
  });
  if (!context) throw new Error('no 2D canvas to decode the atlas with');
  context.drawImage(image, 0, 0);
  image.close();
  return { pixels: context.getImageData(0, 0, width, height).data, width, height };
}

export interface AssetLoading {
  /**
   * Settles when every file has been handed to the renderer or refused; it never rejects. The
   * renderer adopts what it was handed one step a frame (`WildlifeRenderer.adoptStep`).
   */
  readonly done: Promise<void>;
  /** Stops anything still on its way from being used. */
  cancel(): void;
}

/** Starts loading and returns at once. */
export function loadWildlifeAssets(renderer: WildlifeRenderer, source: AssetSource): AssetLoading {
  const species = source.species ?? SHIPPED_SPECIES;
  let cancelled = false;
  const fetched = async (file: string): Promise<Response> => {
    const response = await fetch(source.baseUrl + file);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  };
  const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));
  const run = async (): Promise<void> => {
    if (species.length === 0) return;
    try {
      const atlas = await decode(await (await fetched('wildlife.png')).blob());
      if (cancelled) return;
      renderer.queueAtlas(atlas.pixels, atlas.width, atlas.height);
    } catch (error) {
      // Without its paint no model can be drawn: every species keeps its procedural mesh.
      if (!cancelled) renderer.refuse('wildlife.png', reason(error));
      return;
    }
    await Promise.all(
      species.map(async (id) => {
        try {
          const bytes = await (await fetched(`${id}.glb`)).arrayBuffer();
          if (!cancelled) renderer.queueAsset(id, bytes);
        } catch (error) {
          if (!cancelled) renderer.refuse(id, reason(error));
        }
      }),
    );
  };
  return {
    done: run(),
    cancel() {
      cancelled = true;
    },
  };
}
