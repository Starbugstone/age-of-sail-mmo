import type { HullDefinition, Vec2, WorldQuery } from './model';

/** Local bed probes on the bounding capsule, shared with the visual keel constraint. */
export function hullFootprint(hull: Pick<HullDefinition, 'physics' | 'lengthM' | 'beamM'>): Vec2[] {
  const r = hull.physics?.capsuleRadiusM ?? hull.beamM / 2;
  const end = (hull.physics?.capsuleLengthM ?? hull.lengthM) / 2;
  const points = [
    { x: 0, z: 0 },
    { x: -r, z: 0 },
    { x: r, z: 0 },
  ];
  for (const sign of [-1, 1]) {
    const shoulder = sign * (end - r);
    points.push({ x: 0, z: sign * end });
    for (const side of [-1, 1]) {
      points.push({ x: side * r, z: shoulder }, { x: side * r * Math.SQRT1_2, z: shoulder + sign * r * Math.SQRT1_2 });
    }
  }
  return points;
}

export function bedAt(world: WorldQuery, x: number, z: number): number {
  const terrain = world.elevationAt(x, z);
  return world.obstructionAt ? Math.max(terrain, world.obstructionAt(x, z)) : terrain;
}
