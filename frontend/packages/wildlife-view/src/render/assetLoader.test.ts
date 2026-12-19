import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeSpeciesAsset } from './asset';
import { SHIPPED_SPECIES, loadWildlifeAssets } from './assetLoader';
import { WildlifeRenderer } from './renderer';
import { buildCatalogue } from './visuals';

const catalogue = buildCatalogue();
const GULL = 'yellow-legged-gull',
  SHAG = 'mediterranean-shag';
const glb = (id: string): Uint8Array => {
  const s = catalogue.species.find((v) => v.id === id)!;
  return writeSpeciesAsset(s.asset, s.params.shape, [s.lods[0]]);
};

/** The browser's image decoder, as far as the loader uses it: an 8 × 8 grey atlas. */
function stubDecoder(): void {
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 8, height: 8, close: () => undefined }));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray(8 * 8 * 4).fill(128) }),
        };
      }
    },
  );
}

/** A server with the given files; anything else is a 404. Returns the paths that were asked for. */
function serve(files: Readonly<Record<string, Uint8Array>>): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    const body = files[url];
    return Promise.resolve(
      body
        ? { ok: true, status: 200, blob: () => Promise.resolve(new Blob([])), arrayBuffer: () => Promise.resolve(body) }
        : { ok: false, status: 404 },
    );
  });
  return asked;
}

let engine: NullEngine | undefined;
afterEach(() => {
  vi.unstubAllGlobals();
  engine?.dispose();
  engine = undefined;
});
/** What the frames after loading would do: take every waiting step. */
async function settle(view: WildlifeRenderer, loading: { done: Promise<void> }): Promise<void> {
  await loading.done;
  while (view.adoptStep());
}
function renderer(): WildlifeRenderer {
  engine = new NullEngine();
  return new WildlifeRenderer(new Scene(engine), 'high');
}

describe('the wildlife asset loader', () => {
  it('asks for the atlas and one file per species, and nothing else', async () => {
    stubDecoder();
    const asked = serve({ '/a/wildlife.png': new Uint8Array(1), [`/a/${GULL}.glb`]: glb(GULL) });
    const view = renderer();
    await settle(view, loadWildlifeAssets(view, { baseUrl: '/a/', species: [GULL, SHAG] }));
    expect(asked).toEqual(['/a/wildlife.png', `/a/${GULL}.glb`, `/a/${SHAG}.glb`]);
    // The gull has its model; the shag's file is missing, so the shag stays procedural.
    expect(view.assets.loaded).toEqual([GULL]);
    expect(view.assets.failed).toEqual([`${SHAG}: HTTP 404`]);
  });

  it('asks for every shipped species when none is named, and for nothing when there is none', async () => {
    stubDecoder();
    const asked = serve({});
    await loadWildlifeAssets(renderer(), { baseUrl: '/a/', species: [] }).done;
    expect(asked).toEqual([]);
    engine?.dispose();
    await loadWildlifeAssets(renderer(), { baseUrl: '/b/' }).done;
    // No atlas: no model could be painted, so no model is fetched.
    expect(asked).toEqual(['/b/wildlife.png']);
    expect(SHIPPED_SPECIES).toHaveLength(11);
  });

  it('leaves every species procedural when the atlas cannot be had', async () => {
    stubDecoder();
    serve({ [`/a/${GULL}.glb`]: glb(GULL) });
    const view = renderer();
    await settle(view, loadWildlifeAssets(view, { baseUrl: '/a/', species: [GULL] }));
    expect(view.assets).toEqual({ loaded: [], failed: ['wildlife.png: HTTP 404'] });
    // A network failure is a refusal too, never an unhandled rejection.
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    await settle(view, loadWildlifeAssets(view, { baseUrl: '/a/', species: [GULL] }));
    expect(view.assets.failed).toEqual(['wildlife.png: HTTP 404', 'wildlife.png: offline']);
  });

  it('refuses a file that breaks the contract and keeps the others', async () => {
    stubDecoder();
    serve({
      '/a/wildlife.png': new Uint8Array(1),
      [`/a/${GULL}.glb`]: new Uint8Array(64),
      [`/a/${SHAG}.glb`]: glb(SHAG),
    });
    const view = renderer();
    await settle(view, loadWildlifeAssets(view, { baseUrl: '/a/', species: [GULL, SHAG] }));
    expect(view.assets).toEqual({ loaded: [SHAG], failed: [`${GULL}: not a glb file`] });
  });

  it('uses nothing that arrives after it was cancelled', async () => {
    stubDecoder();
    serve({ '/a/wildlife.png': new Uint8Array(1), [`/a/${GULL}.glb`]: glb(GULL) });
    const view = renderer();
    const loading = loadWildlifeAssets(view, { baseUrl: '/a/', species: [GULL] });
    loading.cancel();
    await settle(view, loading);
    expect(view.assets).toEqual({ loaded: [], failed: [] });
  });
});
