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

interface HullBody {
  readonly id: string;
  readonly hull: Pick<HullDefinition, 'lengthM' | 'beamM' | 'physics'>;
  readonly state: { readonly pos: Vec2; readonly headingRad: number };
}

function capsule(v: HullBody) {
  const r = v.hull.physics?.capsuleRadiusM ?? v.hull.beamM / 2;
  const half = (v.hull.physics?.capsuleLengthM ?? v.hull.lengthM) / 2 - r;
  const dx = half * Math.sin(v.state.headingRad),
    dz = half * Math.cos(v.state.headingRad);
  return { r, dx, dz };
}

/** Shared waterline geometry for traffic and the pirate encounter.
 * Positive penetration means contact. The normal points from a toward b. */
export function hullSeparation(a: HullBody, b: HullBody) {
  const x = b.state.pos.x - a.state.pos.x,
    z = b.state.pos.z - a.state.pos.z;
  const A = capsule(a),
    B = capsule(b);
  let penetration = Infinity,
    nx = 0,
    nz = 0;
  const axis = (dx: number, dz: number) => {
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) return;
    const ux = dx / len,
      uz = dz / len,
      centre = x * ux + z * uz;
    const overlap = A.r + B.r + Math.abs(A.dx * ux + A.dz * uz) + Math.abs(B.dx * ux + B.dz * uz) - Math.abs(centre);
    if (overlap < penetration) {
      // Canonical orientation for coincident centres, including the identical-heading case.
      const sign =
        Math.abs(centre) > 1e-10
          ? Math.sign(centre)
          : (a.id < b.id ? 1 : -1) * (ux < 0 || (ux === 0 && uz < 0) ? -1 : 1);
      penetration = overlap;
      nx = ux * sign;
      nz = uz * sign;
    }
  };
  axis(-A.dz, A.dx);
  axis(-B.dz, B.dx);
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) axis(x + sb * B.dx - sa * A.dx, z + sb * B.dz - sa * A.dz);
  return { penetration, nx, nz };
}
