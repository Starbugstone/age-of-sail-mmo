import { hash } from 'node:crypto';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { swatch } from './finish';

it.each([
  ['twill', 1.1, '84c10e100e5ebf176fd940cf1e3c3782f7085041572004b0d67e95b31f06be4b'],
  ['grain', 1, '442c3c2610186da4be60a170823d74a1a1a39deaefe21c3cedbe7132c2f2ae39'],
] as const)('reuses the original %s pixels while each visit owns its texture', (finish, level, digest) => {
  const engine = new NullEngine();
  const upload = vi.spyOn(engine, 'createRawTexture');
  try {
    const first = new Scene(engine);
    const texture = swatch(first, finish);
    expect(swatch(first, finish)).toBe(texture);
    expect(upload).toHaveBeenCalledTimes(1);
    const pixels = upload.mock.calls[0]![0] as Uint8Array;
    expect(pixels.byteLength).toBe(256 * 256 * 4);
    expect(hash('sha256', pixels)).toBe(digest);
    first.dispose();
    expect(texture.getInternalTexture()).toBeNull();

    const next = new Scene(engine);
    const fresh = swatch(next, finish);
    expect(fresh).not.toBe(texture);
    expect(fresh.getScene()).toBe(next);
    expect(fresh.getSize()).toMatchObject({ width: 256, height: 256 });
    expect(fresh.getInternalTexture()!.generateMipMaps).toBe(true);
    expect(fresh.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
    expect(fresh.wrapV).toBe(Texture.WRAP_ADDRESSMODE);
    expect(fresh.level).toBe(level);
    expect(fresh.anisotropicFilteringLevel).toBe(2);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]![0]).toBe(pixels);
  } finally {
    engine.dispose();
  }
});
