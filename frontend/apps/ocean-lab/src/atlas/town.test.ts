import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import base from '@shared/data/world/weather-regions.json';
import supplemental from '@shared/data/world/mediterranean/weather.json';
import { townPlan, canWalk, landmarks } from './town';

describe('Mediterranean ports', () => {
  it('checks the dedicated weather stations and every landmark a real town', () => {
    const ids = new Set(atlas.towns.map((t) => t.id));
    const stations = new Set([...base.regions, ...supplemental].filter((r) => r.kind === 'port').map((r) => r.id));
    expect(ids.size).toBe(atlas.towns.length);
    for (const t of atlas.towns) if (t.weatherId) expect(stations.has(t.weatherId)).toBe(true);
    expect(atlas.towns.filter((t) => t.rank === 4).length).toBeGreaterThan(600);
    for (const id of Object.keys(landmarks)) expect(ids.has(id), id).toBe(true);
  });
  it('ships only the selected skyline in each town asset', () => {
    for (const { mesh } of Object.values(landmarks)) {
      const buffer = readFileSync(new URL('../../public/assets/world/landmarks/' + mesh + '.glb', import.meta.url));
      expect(buffer.toString('ascii', 0, 4)).toBe('glTF');
      const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))) as {
        nodes: { name: string }[];
      };
      expect(gltf.nodes.map((n) => n.name)).toEqual([mesh]);
    }
  });
  it('keeps a clear path from the quay to the square in each distinct street plan', () => {
    const layouts = new Set<string>();
    for (const town of atlas.towns) {
      const plan = townPlan(town);
      expect(plan).toEqual(townPlan(town));
      layouts.add(JSON.stringify(plan.houses.map((h) => [h.x, h.z, h.width, h.depth].map(Math.round))));
      const blocked = plan.houses.filter((h) => canWalk(plan, { x: h.x, z: h.z + 1 }));
      expect(blocked, town.name).toEqual([]);
      for (let z = 1; z < plan.plaza; z++) expect(canWalk(plan, { x: 0, z }), town.name).toBe(true);
      expect(canWalk(plan, { x: 0, z: -1 })).toBe(false);
    }
    expect(layouts.size).toBe(atlas.towns.length);
  });
});
