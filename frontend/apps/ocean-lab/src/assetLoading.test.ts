import { gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { decodesOffThread, packedFiles } from './assetLoading';

afterEach(() => vi.unstubAllGlobals());

const load = (binary: boolean) =>
  new Promise<unknown>((resolve) =>
    packedFiles.loadFile('ship.glb', resolve, undefined, () => resolve('failed'), binary),
  );

it('gives the model loader the unpacked file and passes a failure back to Babylon', async () => {
  const model = new Uint8Array([103, 108, 84, 70, 2, 0, 0, 0]);
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(gzipSync(model))));
  expect(new Uint8Array((await load(true)) as ArrayBuffer)).toEqual(model);
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
  expect(await load(true)).toBe('failed');
  vi.stubGlobal('fetch', async () => new Response('text'));
  expect(await load(false)).toBe('text');
});

it('starts a model request only after the scene has its file source', async () => {
  const ready = vi.fn();
  expect(AbstractEngine.OfflineProviderFactory('ship.glb', ready, false)).toBe(packedFiles);
  expect(ready).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(ready).toHaveBeenCalledOnce();
});

it('decodes off the main thread only where the browser reads the options that protect the data', () => {
  vi.stubGlobal('ImageData', class {});
  const reads = (...keys: string[]) =>
    vi.stubGlobal('createImageBitmap', async (_image: unknown, options: Record<string, unknown>) => {
      for (const key of keys) void options[key];
      return { close() {} };
    });
  reads('premultiplyAlpha', 'colorSpaceConversion', 'imageOrientation', 'resizeWidth');
  expect(decodesOffThread()).toBe(true);
  reads('resizeWidth');
  expect(decodesOffThread()).toBe(false);
  vi.stubGlobal('createImageBitmap', undefined);
  expect(decodesOffThread()).toBe(false);
});
