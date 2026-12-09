import {
  bedAt,
  clamp,
  hullFootprint,
  type HullDefinition,
  type Vec2,
  type WorldQuery,
  type ShipMotionState,
} from '@aos/contracts';

import { anchorRadiusM } from './anchor';

const probes = new WeakMap<HullDefinition, readonly Vec2[]>();
export function shallowest(
  world: WorldQuery,
  hull: HullDefinition,
  pos: Vec2,
  heading: number,
  includeFixtures = true,
) {
  let points = probes.get(hull);
  if (!points) {
    points = hullFootprint(hull);
    probes.set(hull, points);
  }
  const c = Math.cos(heading),
    s = Math.sin(heading);
  let elevation = -Infinity,
    x = pos.x,
    z = pos.z;
  for (const p of points) {
    const px = pos.x + p.x * c + p.z * s,
      pz = pos.z + p.z * c - p.x * s;
    const e = includeFixtures ? bedAt(world, px, pz) : world.elevationAt(px, pz);
    if (e > elevation) {
      elevation = e;
      x = px;
      z = pz;
    }
  }
  return { depth: -elevation, x, z };
}

export function squatAt(speed: number, depth: number, draft: number) {
  return Math.min(0.18 * draft, ((0.12 * speed ** 2) / 9.81) * clamp((2 * draft) / Math.max(0.1, depth), 0, 1.5));
}

const SCRAPE_CLEARANCE_M = 0.12;
const REFLOAT_CLEARANCE_M = 0.25;

/** Kinetic friction (m/s²) from effective keel penetration, capped for hard faces. */
export function bottomDrag(clearance: number): number {
  return clamp(-4 * clearance, 0, 2);
}

export function terrainContact(
  world: WorldQuery,
  hull: HullDefinition,
  previous: ShipMotionState,
  next: ShipMotionState,
  draft: number,
  dt: number,
): ShipMotionState {
  const bed = shallowest(world, hull, next.pos, next.headingRad);
  const squat = squatAt(next.speedMs, bed.depth, draft);
  const clearance = bed.depth - draft - squat;
  if (bed.depth >= draft) {
    // A pivot at a vertical face can put every probe back in deep water for a moment.
    // Require room to depart on the new heading before releasing the grounded state.
    let blockedAhead = false;
    if (previous.grounded && clearance >= REFLOAT_CLEARANCE_M) {
      const reach = hull.beamM / 2;
      const ahead = {
        x: next.pos.x + Math.sin(next.headingRad) * reach,
        z: next.pos.z + Math.cos(next.headingRad) * reach,
      };
      blockedAhead = shallowest(world, hull, ahead, next.headingRad).depth < draft;
    }
    const grounded = previous.grounded && (clearance < REFLOAT_CLEARANCE_M || blockedAhead);
    if (grounded) {
      // Allow the pivot, but hold thrust against the bank while the helm works the bow clear.
      const pivot = shallowest(world, hull, previous.pos, next.headingRad);
      if (pivot.depth >= draft && (blockedAhead || pivot.depth > bed.depth + 1e-8)) {
        return {
          ...next,
          pos: previous.pos,
          speedMs: 0,
          grounded,
          scraping: true,
          clearanceM: pivot.depth - draft,
          squatM: 0,
        };
      }
    }
    return {
      ...next,
      grounded,
      clearanceM: clearance,
      squatM: squat,
      scraping: grounded || clearance < SCRAPE_CLEARANCE_M,
    };
  }
  // A swinging stern can touch a pier while there is still water ahead of the bow.
  // Try the translation and pivot separately. Keep the seabed clearance and grounding semantics.
  if ((world.obstructionAt?.(bed.x, bed.z) ?? -Infinity) > world.elevationAt(bed.x, bed.z)) {
    const old = previous.headingRad;
    const travel = Math.min(next.speedMs * dt, Math.hypot(next.pos.x - previous.pos.x, next.pos.z - previous.pos.z));
    const straight = { x: previous.pos.x + Math.sin(old) * travel, z: previous.pos.z + Math.cos(old) * travel };
    const canAdvance = travel > 0 && shallowest(world, hull, straight, old).depth >= draft;
    const canPivot = shallowest(world, hull, previous.pos, next.headingRad).depth >= draft;
    const pos = canAdvance ? straight : previous.pos;
    const headingRad = !canAdvance && canPivot ? next.headingRad : old;
    const speedMs = canAdvance ? next.speedMs : 0;
    const bottom = shallowest(world, hull, pos, headingRad, false).depth;
    const squatM = squatAt(speedMs, bottom, draft);
    const clearanceM = bottom - draft - squatM;
    return {
      ...next,
      pos,
      headingRad,
      speedMs,
      yawRateRadS: headingRad === old ? 0 : next.yawRateRadS,
      scraping: true,
      grounded: clearanceM <= 0,
      clearanceM,
      squatM,
    };
  }
  // Keep the deepest available pose when loading in place has already put the keel on the bottom.
  const prior = shallowest(world, hull, previous.pos, previous.headingRad).depth;
  if (prior < draft && bed.depth > prior + 1e-8)
    return { ...next, clearanceM: clearance, squatM: squat, scraping: true, grounded: true };
  let heading = next.headingRad;
  // The local bed gradient points into shore. A metre-wide stencil also handles a steep rock face.
  const nx = bedAt(world, bed.x + 0.5, bed.z) - bedAt(world, bed.x - 0.5, bed.z);
  const nz = bedAt(world, bed.x, bed.z + 0.5) - bedAt(world, bed.x, bed.z - 0.5);
  const norm = Math.hypot(nx, nz);
  let pos = previous.pos,
    speed = 0;
  if (shallowest(world, hull, pos, heading).depth < Math.min(draft, prior) - 1e-8) {
    // Pivot against the touching bank. Outward displacement cannot exceed the tip's rotation arc.
    const arc = (Math.abs(Math.sin(heading - previous.headingRad)) * hull.lengthM) / 2;
    const pivot = norm > 1e-8 ? { x: pos.x - (arc * nx) / norm, z: pos.z - (arc * nz) / norm } : pos;
    if (shallowest(world, hull, pivot, heading).depth >= Math.min(draft, prior) - 1e-8) pos = pivot;
    else heading = previous.headingRad;
  }
  if (norm > 1e-8) {
    const tx = -nz / norm,
      tz = nx / norm,
      tangent = Math.sin(heading) * tx + Math.cos(heading) * tz;
    if (Math.abs(tangent) > 0.65) {
      const slideSpeed = Math.max(0, next.speedMs - (0.25 + bottomDrag(clearance)) * dt);
      const along = slideSpeed * tangent * dt;
      const slide = { x: pos.x + tx * along, z: pos.z + tz * along };
      if (shallowest(world, hull, slide, heading).depth >= Math.min(draft, prior) - 1e-8) {
        pos = slide;
        speed = slideSpeed;
      }
    }
  }
  const depth = shallowest(world, hull, pos, heading).depth;
  const settledSquat = squatAt(speed, depth, draft);
  return {
    ...next,
    pos,
    headingRad: heading,
    speedMs: speed,
    yawRateRadS: heading === previous.headingRad ? 0 : next.yawRateRadS * Math.exp(-dt * 0.65),
    grounded: previous.grounded || speed === 0,
    scraping: true,
    clearanceM: depth - draft - settledSquat,
    squatM: settledSquat,
  };
}

export interface ContactHull {
  readonly id: string;
  readonly hull: HullDefinition;
  readonly state: ShipMotionState;
  readonly draft: number;
}
function capsule(v: ContactHull) {
  const r = v.hull.physics?.capsuleRadiusM ?? v.hull.beamM / 2;
  const half = (v.hull.physics?.capsuleLengthM ?? v.hull.lengthM) / 2 - r;
  const dx = half * Math.sin(v.state.headingRad),
    dz = half * Math.cos(v.state.headingRad);
  return { r, dx, dz };
}

/** Separating axes for the swept discs: two segment normals and the endpoint-to-endpoint directions. */
export function resolvePair(
  a: ContactHull,
  b: ContactHull,
  world: WorldQuery,
): readonly [ShipMotionState, ShipMotionState] | null {
  if (a.id > b.id) {
    const reversed = resolvePair(b, a, world);
    return reversed ? [reversed[1], reversed[0]] : null;
  }
  const x = b.state.pos.x - a.state.pos.x,
    z = b.state.pos.z - a.state.pos.z;
  if (
    Math.hypot(x, z) >
    ((a.hull.physics?.capsuleLengthM ?? a.hull.lengthM) + (b.hull.physics?.capsuleLengthM ?? b.hull.lengthM)) / 2
  )
    return null;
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
  if (penetration <= 1e-8 || !Number.isFinite(penetration)) return null;
  const distance = penetration + 0.00001;
  function movable(v: ContactHull, sign: number, amount: number) {
    if (v.state.mooredAt) return null;
    const pos = { x: v.state.pos.x + sign * amount * nx, z: v.state.pos.z + sign * amount * nz };
    const anchor = v.state.anchor;
    if (anchor && Math.hypot(pos.x - anchor.point.x, pos.z - anchor.point.z) > anchorRadiusM(v.hull)) return null;
    return shallowest(world, v.hull, pos, v.state.headingRad).depth >= v.draft ? pos : null;
  }
  let pa = movable(a, -1, distance / 2),
    pb = movable(b, 1, distance / 2);
  if (!pa) pb = movable(b, 1, distance) ?? pb;
  if (!pb) pa = movable(a, -1, distance) ?? pa;
  function response(v: ContactHull, pos: Vec2 | null, sign: number) {
    if (v.state.mooredAt) return v.state;
    const closing = Math.max(0, sign * (Math.sin(v.state.headingRad) * nx + Math.cos(v.state.headingRad) * nz));
    const speed = v.state.speedMs * (1 - closing) * 0.92;
    const depth = shallowest(world, v.hull, pos ?? v.state.pos, v.state.headingRad).depth;
    const squat = squatAt(speed, depth, v.draft);
    return {
      ...v.state,
      pos: pos ?? v.state.pos,
      speedMs: speed,
      yawRateRadS: v.state.yawRateRadS * 0.6,
      clearanceM: depth - v.draft - squat,
      squatM: squat,
    };
  }
  return [response(a, pa, 1), response(b, pb, -1)];
}

/** Caller supplies one tick's tentative states. Stable IDs also fix the order in a pile-up. */
export function resolveFleet(input: readonly ContactHull[], world: WorldQuery) {
  const bodies = input.map((v) => ({ ...v })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const contacts = new Map<string, Set<string>>();
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (let i = 0; i < bodies.length; i++)
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i]!,
          b = bodies[j]!;
        const pair = resolvePair(a, b, world);
        if (!pair) continue;
        hit = true;
        a.state = pair[0];
        b.state = pair[1];
        if (!contacts.has(a.id)) contacts.set(a.id, new Set());
        if (!contacts.has(b.id)) contacts.set(b.id, new Set());
        contacts.get(a.id)!.add(b.id);
        contacts.get(b.id)!.add(a.id);
      }
    if (!hit) break;
  }
  return { bodies, contacts };
}
