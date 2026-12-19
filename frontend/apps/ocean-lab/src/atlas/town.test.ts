import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import base from '@shared/data/world/weather-regions.json';
import supplemental from '@shared/data/world/mediterranean/weather.json';
import goods from '@shared/data/economy/port-goods.json';
import { townCode, townPlan, landmarks } from './town';
import { validPortPosition } from '../port/paths';

describe('Mediterranean ports', () => {
  it('derives a full, stable code from every entry in the gazetteer', () => {
    const codes = atlas.towns.map(townCode);
    expect(new Set(codes.map((c) => c.harbour))).toEqual(new Set(['mole', 'beach', 'lagoon', 'fortified']));
    expect(new Set(codes.map((c) => c.slope))).toEqual(new Set(['level', 'rolling', 'steep']));
    expect(new Set(codes.map((c) => c.factions.length))).toEqual(new Set([1, 2]));
    for (const [i, town] of atlas.towns.entries()) {
      const code = codes[i]!;
      expect(code.version).toBe(2);
      expect(code.culture).toBe(town.country);
      expect(code.rank).toBe(town.rank);
      expect(code.region).toBeTruthy();
      expect(code.style).toBeTruthy();
      expect(code.streets.id).toBe(town.id);
      expect(code.factions[0]).toBe('Merchants');
    }
  });
  it('appoints a local producer or exporter at the market of each authored home port', () => {
    const featured = atlas.towns.map(townCode).filter((p) => p.market);
    expect(featured).toHaveLength(32);
    expect(featured.map((p) => p.streets.id)).toEqual(atlas.towns.filter((t) => t.rank === 1).map((t) => t.id));
    for (const field of [
      featured.map((p) => p.market!.name),
      featured.map((p) => p.landmark?.mesh),
      featured.map((p) => p.fronts?.join('/')),
    ]) {
      expect(new Set(field).size).toBe(featured.length);
    }
    for (const port of featured) {
      expect(port.rank).toBe(1);
      const here = goods.towns[port.streets.id as keyof typeof goods.towns];
      expect([here.export, ...here.makes]).toContain(port.market!.good);
      expect(port.landmark?.name).toBeTruthy();
      expect(port.fronts).toHaveLength(2);
      expect(port.quay && port.street && port.market?.name && port.market?.place).toBeTruthy();
      expect(new Set(port.market!.greetings).size).toBeGreaterThanOrEqual(3);
    }
  });
  it('keeps all 32 individually placed landmarks within their own terrace, clear of the street and adjoining lots', () => {
    for (const town of atlas.towns.filter((t) => t.rank === 1)) {
      const { seat, landmark, streets } = townPlan(town);
      const buffer = readFileSync(
        new URL('../../public/assets/world/landmarks/' + landmark!.mesh + '.glb', import.meta.url),
      );
      const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))) as {
        accessors: { min: [number, number, number]; max: [number, number, number] }[];
        meshes: { primitives: { attributes: { POSITION: number; COLOR_0: number } }[] }[];
      };
      expect(gltf.meshes).toHaveLength(1);
      const primitives = gltf.meshes[0]!.primitives;
      expect(primitives).toHaveLength(1);
      const { POSITION, COLOR_0 } = primitives[0]!.attributes;
      expect(COLOR_0).toBeDefined();
      const { min, max } = gltf.accessors[POSITION]!;
      expect(min[1], town.name).toBeCloseTo(0);
      expect(seat.y + max[1] * seat.scale, town.name).toBeGreaterThan(22);
      const c = Math.cos(seat.yaw),
        s = Math.sin(seat.yaw);
      for (const x of [min[0], max[0]])
        for (const z of [min[2], max[2]]) {
          // Babylon converts right-handed glTF at the root before we turn the seat.
          expect(Math.abs(seat.x + seat.scale * (-c * x + s * z)), town.name).toBeLessThan(34);
          const depth = seat.z + seat.scale * (s * x + c * z);
          expect(depth, town.name).toBeGreaterThan(streets.name === 'hill' ? 49 : 34);
          expect(depth, town.name).toBeLessThan(streets.name === 'hill' ? 62 : 90);
        }
    }
  });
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
