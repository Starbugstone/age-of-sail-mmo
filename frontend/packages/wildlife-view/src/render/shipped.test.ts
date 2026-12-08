import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ASSET_ATLAS_PX, readSpeciesAsset } from './asset';
import { SHIPPED_SPECIES } from './assetLoader';
import { buildCatalogue } from './visuals';

/** The files the lab serves: the contract is checked on the bytes that ship, not on a copy. */
const DIR = fileURLToPath(new URL('../../../../apps/ocean-lab/public/assets/wildlife/', import.meta.url));
const catalogue = buildCatalogue();

describe('the shipped wildlife files (docs/wildlife.md §9.7)', () => {
  it('are one glb for each species the loader asks for, and the atlas', () => {
    expect(existsSync(DIR)).toBe(true);
    const files = readdirSync(DIR).sort();
    expect(files).toEqual([...SHIPPED_SPECIES.map((id) => `${id}.glb`), 'wildlife.png'].sort());
    for (const id of SHIPPED_SPECIES) expect(catalogue.species.map((s) => s.id)).toContain(id);
  });

  it('carry an atlas of the agreed size: an opaque 8-bit RGB PNG', () => {
    const png = readFileSync(`${DIR}wildlife.png`);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([ASSET_ATLAS_PX, ASSET_ATLAS_PX]);
    // Bit depth 8, colour type 2 (RGB, no alpha).
    expect([png[24], png[25]]).toEqual([8, 2]);
  });

  for (const id of SHIPPED_SPECIES) {
    it(`${id} meets the contract`, () => {
      const visual = catalogue.species.find((s) => s.id === id)!;
      const asset = readSpeciesAsset(readFileSync(`${DIR}${id}.glb`), visual.asset, visual.params.shape);
      const [close, full, simple] = asset.levels;
      expect(close.triangles).toBeLessThanOrEqual(visual.asset.triangles[0]);
      // The close model is the detailed one: more triangles than the procedural mesh it stands in for.
      expect(close.triangles).toBeGreaterThan(visual.lods[0].triangles);
      expect(close.uvs?.length).toBe((close.positions.length / 3) * 2);
      // These files carry the close level only: the procedural meshes stay beyond the near band.
      expect([full, simple]).toEqual([undefined, undefined]);
      // The pivots the shader bends about are finite numbers taken from the file's joints.
      for (const value of asset.shape) expect(Number.isFinite(value)).toBe(true);
      // Held poses are there with their own normals, and each differs from the cycle's base pose.
      for (const pose of visual.asset.poses) {
        const [positions, normals] =
          pose === 'rest' ? [close.rest, close.restNormals] : [close.perch, close.perchNormals];
        expect(positions?.length, pose).toBe(close.positions.length);
        expect(normals?.length, pose).toBe(close.positions.length);
        let moved = 0;
        for (let i = 0; i < close.positions.length; i++)
          moved = Math.max(moved, Math.abs(positions![i]! - close.positions[i]!));
        expect(moved, pose).toBeGreaterThan(0.01);
      }
    });
  }
});
