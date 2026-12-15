import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import base from '@shared/data/world/weather-regions.json';
import supplemental from '@shared/data/world/mediterranean/weather.json';
import { townPlan, landmarks } from './town';
import { validPortPosition } from '../port/paths';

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
  it('places every street building on the same plot as its collision wall', () => {
    const errors: string[] = [];
    for (const town of atlas.towns) {
      const plan = townPlan(town);
      if (JSON.stringify(plan.houses) !== JSON.stringify(townPlan(town).houses)) errors.push(town.id + ' seed');
      for (const [i, h] of plan.houses.entries()) {
        const wall = plan.streets.walls[i]!;
        if (
          wall.left !== h.x - h.width / 2 - 0.5 ||
          wall.front !== h.z - 1 ||
          validPortPosition({ x: h.x, z: h.z + 1 }, plan.streets)
        )
          errors.push(town.id + ' lot ' + i);
      }
    }
    expect(errors).toEqual([]);
  });
});
