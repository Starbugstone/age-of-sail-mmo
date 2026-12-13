import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { limewash, Masonry, masonryMesh } from './artMesh';
import { waterfront } from './waterfront';

it('packs flat faces after placement and keeps full precision for camera tests', () => {
  const town = new Masonry();
  town.face(0xff0000, [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]);
  town.place(0.1, 2, Math.PI / 2, () => {
    town.face(0x00ff00, [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], 0.5);
  });
  const data = town.data('render');
  expect(data.indices).toEqual(new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]));
  expect(data.normals![2]).toBe(-1);
  expect(data.uvs!.slice(8)).toEqual(new Float32Array([0, 0, 0.25, 0, 0.25, 0.25, 0, 0.25]));
  for (let i = 4; i < 8; i++) {
    expect(data.normals![3 * i]).toBe(-1);
    expect(data.colors!.slice(4 * i, 4 * i + 4)).toEqual(new Float32Array([0, 0.5, 0, 1]));
  }
  expect(data.positions![12]).toBe(Math.fround(0.1));
  expect(town.data('collision').positions![12]).toBe(0.1);
});

it('reuses CPU data across visits but gives the new scene independent textures and geometry', () => {
  const engine = new NullEngine();
  const upload = vi.spyOn(RawTexture, 'CreateRGBATexture');
  try {
    const scene = new Scene(engine);
    const town = waterfront(false, 'low');
    const texture = limewash(scene);
    const mesh = masonryMesh(scene, 'town', town.buildings);
    const geometry = mesh.geometry;
    const internal = texture.getInternalTexture();
    scene.dispose();

    const fresh = new Scene(engine);
    const next = waterfront(false, 'low');
    const painted = limewash(fresh);
    const rebuilt = masonryMesh(fresh, 'town', next.buildings);
    expect(next).toBe(town);
    expect(upload.mock.calls[1]![0]).toBe(upload.mock.calls[0]![0]);
    expect(painted).not.toBe(texture);
    expect(painted.getInternalTexture()).not.toBe(internal);
    expect(painted.getScene()).toBe(fresh);
    expect(rebuilt.geometry).not.toBe(geometry);
    expect(rebuilt.getScene()).toBe(fresh);
    expect(rebuilt.getTotalVertices()).toBeGreaterThan(65535);
    expect(rebuilt.getIndices()).toBeInstanceOf(Uint32Array);
    expect(rebuilt.getIndices()!.at(-1)).toBe(rebuilt.getTotalVertices() - 1);
  } finally {
    upload.mockRestore();
    engine.dispose();
  }
});

it('replaces the single cached waterfront on either a port or quality change', () => {
  const first = waterfront(false, 'low');
  const torre = waterfront(true, 'low');
  expect(torre.buildings.positions!.length).not.toBe(first.buildings.positions!.length);
  const high = waterfront(true, 'high');
  expect(high.buildings.positions!.length).toBeGreaterThan(torre.buildings.positions!.length);
  expect(waterfront(true, 'high')).toBe(high);
  expect(waterfront(false, 'low')).not.toBe(first);
});
