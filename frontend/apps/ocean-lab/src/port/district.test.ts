import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import parity from '@shared/data/captain/district-parity.json';
import { districtFor, districts } from './district';
import { berth, clearStreet, nearbyStop, stops, validPortPosition, walkRoute } from './paths';
import { promenades } from './promenades';
import { Walk } from './walk';

describe('the walkable Mediterranean', () => {
  it('matches the server’s walls, shopkeepers and street fixtures in every town', () => {
    // Keep in sync with TownWalkTest. Merchants are visited in service order
    // here and plot order on the server. Compare sorted positions in mm.
    const hash = createHash('sha256');
    const mm = (value: number) => Math.round(value * 1000);
    const ids = atlas.towns.map((t) => t.id).sort();
    expect(ids).toHaveLength(parity.towns);
    for (const id of ids) {
      const district = districtFor(id);
      const walls = district.walls.map(({ left, right, front, back }) => [left, right, front, back].map(mm));
      const circles = district.obstacles.map(({ x, z, r }) => [x, z, r].map(mm));
      circles.sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!);
      hash.update(JSON.stringify([id, walls, circles]) + '\n');
    }
    expect(hash.digest('hex')).toBe(parity.millimetresSha256);
  });
  it('uses both bridges, keeps feet dry on mirrored canals and recovers obsolete saves', () => {
    for (const id of Object.keys(districts.ports)) {
      const plan = districtFor(id);
      if (!plan.canal) continue;
      const across = Math.sign(plan.canal.x) * 12;
      for (const z of [3, 17]) expect(clearStreet({ x: 0, z }, { x: across, z }, plan), id).toBe(true);
      for (const z of [-2, 1.49, 4.51, 15.49, 18.51]) {
        expect(clearStreet({ x: 0, z }, { x: across, z }, plan), id).toBe(false);
      }
      const invalid = new Walk({ x: plan.canal.x, z: -2 }, plan);
      expect(invalid.p).toEqual({ x: berth.x, z: berth.z });
      const saved = { x: plan.canal.x, z: 17 };
      expect(new Walk(saved, plan).p).toEqual(saved);
    }
  });
  it('only configures real ports, unique patterns and known services', () => {
    const ids = new Set(atlas.towns.map((t) => t.id));
    const names = new Set(districts.plans.map((p) => p.name));
    expect(names.size).toBe(districts.plans.length);
    for (const [id, override] of Object.entries(districts.ports)) {
      expect(ids.has(id), id).toBe(true);
      if (override?.plan) expect(names.has(override.plan), id).toBe(true);
    }
    const services = stops
      .filter((s) => s.id !== 'board')
      .map((s) => s.id)
      .sort();
    for (const p of districts.plans) {
      for (const xy of [...p.trees, p.fountain]) {
        expect(xy).toHaveLength(2);
        expect(xy.every(Number.isFinite)).toBe(true);
      }
      expect(
        p.plots
          .map((lot) => lot.use)
          .filter(Boolean)
          .sort(),
        p.name,
      ).toEqual(services);
    }
  });
  it('keeps street traffic away from each building and shopkeeper', () => {
    for (const id of Object.keys(districts.ports)) {
      const plan = districtFor(id);
      const routes = promenades(plan);
      expect(routes, id).toHaveLength(17);
      for (const [x, z, u, v] of routes) expect(clearStreet({ x, z }, { x: u, z: v }, plan), id).toBe(true);
    }
  });
  it('makes a different street plan and a navigable route to every door at each quay', { timeout: 60000 }, () => {
    const layouts = new Set<string>();
    const errors: string[] = [];
    for (const town of atlas.towns) {
      const plan = districtFor(town.id);
      layouts.add(JSON.stringify(plan.walls));
      for (const wall of plan.walls) {
        const center = { x: (wall.left + wall.right) / 2, z: (wall.front + wall.back) / 2 };
        if (validPortPosition(center, plan)) errors.push(town.id + ' wall');
      }
      for (const stop of plan.stops) {
        const route = walkRoute(berth, stop, plan);
        if (route.at(-1) !== stop || route.length > 24 || nearbyStop(stop, plan) !== stop) {
          errors.push(town.id + ' ' + stop.id);
          continue;
        }
        let p = berth as { x: number; z: number };
        for (const q of route) {
          if (!clearStreet(p, q, plan) || !validPortPosition(q, plan)) errors.push(town.id + ' blocked leg');
          p = q;
        }
      }
    }
    expect(errors).toEqual([]);
    expect(layouts.size).toBe(atlas.towns.length);
  });
  it('keeps the Venice street from the quay open where Sète has a covered market', () => {
    const venice = districtFor('gn-3164603');
    const sete = districtFor('gn-2974733');
    const target = { x: 0, z: 20 };
    expect(walkRoute(berth, target, venice)).toEqual([target]);
    expect(walkRoute(berth, target, sete).length).toBeGreaterThan(1);
    // Same corner sequence as the server's TownWalkTest.
    const tavern = sete.stops.find((s) => s.id === 'tavern')!;
    expect(walkRoute(berth, tavern, sete).map(({ x, z }) => [x, z])).toEqual([
      [-18.75, 8.75],
      [-21.5, 14.5],
      [-26.25, 20.375],
    ]);
    expect(districtFor('gn-2974733')).toEqual(sete);
  });
});
