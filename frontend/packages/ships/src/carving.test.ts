import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { ornaments } from '@shared/data/captain/stories/ornaments.json';
import { expect, it } from 'vitest';
import { carve, FIGUREHEADS } from './carving';
import { loadShip } from './index';
import { FLAGS, SAIL_MARKS } from './livery';

function resolveAssetUrl(url: string) {
  const data = readFileSync('apps/ocean-lab/public/assets/ships/' + basename(url));
  return 'data:' + (url.endsWith('.glb') ? 'model/gltf-binary' : 'image/png') + ';base64,' + data.toString('base64');
}

it('knows how to make every ornament a captain can win', () => {
  for (const { id, slot, look } of ornaments) {
    const { pattern, design, board } = look as { pattern?: string; design?: string; board?: string };
    if (slot === 'figurehead') expect(FIGUREHEADS).toContain(id.slice('figurehead-'.length));
    if (slot === 'emblem') expect(SAIL_MARKS).toHaveProperty(pattern!);
    if (slot === 'pennant') expect(FLAGS).toHaveProperty(design!);
    if (board) expect(board).toMatch(/^[A-Z ]{1,18}$/);
  }
});

it('carves within the stem and the stern board, with sound facets', () => {
  for (const { slot, id, look } of ornaments) {
    const board = 'board' in look ? look.board : undefined;
    if (slot !== 'figurehead' && !board) continue;
    const { positions, normals, indices } = carve(slot === 'figurehead' ? id.slice(11) : undefined, board);
    expect(indices.length / 3, id).toBeGreaterThan(80);
    expect(indices.length / 3, id).toBeLessThan(1400);
    expect(Math.max(...indices)).toBeLessThan(positions.length / 3);
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.slice(i, i + 3) as [number, number, number];
      expect(Math.abs(x), id).toBeLessThan(board ? 2.8 : 0.9);
      if (board) expect(y > 4.3 && y < 5.3 && z < -14.9, id).toBe(true);
      else expect(y > 3 && y < 5.5 && z > 16.3 && z < 18.6, id).toBe(true);
      expect(Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!)).toBeCloseTo(1, 4);
    }
  }
});

it('joins the carving to the hull and takes it off again without another mesh', async () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    new FreeCamera('Chase', new Vector3(0, 8, -42), scene);
    const ship = await loadShip(scene, { id: 'hero-merchant', resolveAssetUrl });
    const hull = ship.root.getChildMeshes(false, (m) => m.name === 'LOD0_Hull')[0] as Mesh;
    const meshes = scene.meshes.length;
    const bare = [hull.getTotalVertices(), hull.getTotalIndices()];
    ship.setDress({});
    expect(hull.getTotalVertices()).toBe(bare[0]);
    ship.setDress({ figurehead: 'lion', board: 'TURTLE', lantern: [0, 1, 0] });
    const { positions, indices } = carve('lion', 'TURTLE');
    expect(hull.getTotalVertices()).toBe(bare[0]! + positions.length / 3);
    expect(hull.getTotalIndices()).toBe(bare[1]! + indices.length);
    expect(hull.subMeshes).toHaveLength(1);
    expect(hull.subMeshes[0]!.indexCount).toBe(hull.getTotalIndices());
    ship.setDress({});
    expect([hull.getTotalVertices(), hull.getTotalIndices()]).toEqual(bare);
    expect(scene.meshes).toHaveLength(meshes);
    ship.dispose();
  } finally {
    engine.dispose();
  }
});
