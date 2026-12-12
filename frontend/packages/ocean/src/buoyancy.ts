import {
  bedAt,
  GRAVITY,
  SEAWATER_DENSITY,
  waterplaneArea,
  draftAtCargoMass,
  clamp,
  hullFootprint,
  TAU,
  type BuoyancySolver,
  type HullDefinition,
  type ShipVisualSpec,
  type Vec3,
  type BuoyancyLayout,
  type WaveSampler,
  type WorldQuery,
} from '@aos/contracts';

export function waterplane(points: readonly Vec3[], length: number) {
  const stations = [...new Set(points.map((p) => p.z))].sort((a, b) => a - b);
  const areas = points.map((p) => {
    const i = stations.indexOf(p.z);
    const left = i ? (stations[i - 1]! + p.z) / 2 : -length / 2;
    const right = i + 1 < stations.length ? (stations[i + 1]! + p.z) / 2 : length / 2;
    const group = points.filter((q) => q.z === p.z);
    return (Math.max(0.001, right - left) * Math.max(0.01, ...group.map((q) => 2 * Math.abs(q.x)))) / group.length;
  });
  const sum = areas.reduce((a, b) => a + b, 0);
  const w = areas.map((a) => a / sum);
  const mx = points.reduce((s, p, i) => s + w[i]! * p.x, 0);
  const mz = points.reduce((s, p, i) => s + w[i]! * p.z, 0);
  let xx = 0,
    zz = 0,
    xz = 0;
  points.forEach((p, i) => {
    xx += w[i]! * (p.x - mx) ** 2;
    zz += w[i]! * (p.z - mz) ** 2;
    xz += w[i]! * (p.x - mx) * (p.z - mz);
  });
  const det = xx * zz - xz * xz;
  const rows = points.map((p, i) => {
    const x = det > 1e-10 ? (w[i]! * ((p.x - mx) * zz - (p.z - mz) * xz)) / det : 0;
    const z = det > 1e-10 ? (w[i]! * ((p.z - mz) * xx - (p.x - mx) * xz)) / det : 0;
    return { x, z, h: w[i]! - mx * x - mz * z };
  });
  return { weights: w, rows, varianceZ: zz };
}

interface MassElement extends Vec3 {
  readonly massKg: number;
}

export function cargoHydrostatics(hull: HullDefinition, cargo: readonly MassElement[], varianceZ: number) {
  const ph = hull.physics,
    length = hull.lengthM,
    arm = 0.35 * length;
  const empty = ph?.emptyMassShares ?? [0.25, 0.5, 0.25];
  const emptyElements = empty.map((w, i) => ({ massKg: w * hull.massEmptyKg, x: 0, y: 0, z: (i - 1) * arm }));
  const cargoMass = cargo.reduce((sum, p) => {
    if (![p.x, p.y, p.z, p.massKg].every(Number.isFinite) || p.massKg < 0) throw new RangeError('Invalid mass element');
    return sum + p.massKg;
  }, 0);
  const draft = draftAtCargoMass(hull, cargoMass);
  const mass = hull.massEmptyKg + cargoMass,
    elements = [...emptyElements, ...cargo];
  const cg = { x: 0, y: 0, z: 0 };
  for (const p of elements) {
    cg.x += (p.massKg * p.x) / mass;
    cg.y += (p.massKg * p.y) / mass;
    cg.z += (p.massKg * p.z) / mass;
  }
  const inertia = elements.reduce(
    (sum, p) => sum + p.massKg * ((p.y - cg.y) ** 2 + (p.z - cg.z) ** 2),
    mass * (0.1 * length) ** 2,
  );
  const added = ph?.addedMassFactor ?? 1.5,
    stiffness = SEAWATER_DENSITY * GRAVITY * waterplaneArea(hull);
  const pitchStiffness = stiffness * Math.max(varianceZ, length ** 2 * 0.005);
  const gm = ((ph?.metacentricHeightM ?? 1) * hull.massEmptyKg) / mass - cg.y;
  if (gm <= 0) throw new RangeError('Load has no positive metacentric height');
  return {
    mass,
    cg,
    draft,
    gm,
    heave: TAU * Math.sqrt((added * mass) / stiffness),
    pitch: TAU * Math.sqrt((added * inertia) / pitchStiffness),
    roll: (TAU * 0.36 * hull.beamM) / Math.sqrt(GRAVITY * gm),
    trim: clamp((-mass * GRAVITY * cg.z) / pitchStiffness, -0.1, 0.1),
    list: clamp(cg.x / gm, -0.18, 0.18),
  };
}
export function hydrostatics(hull: HullDefinition, load: number, varianceZ: number) {
  const cargoMass = hull.cargoCapacityKg * clamp(load, 0, 1),
    arm = 0.35 * hull.lengthM;
  const shares = hull.physics?.cargoMassShares ?? [0.25, 0.5, 0.25];
  const cargo = shares.map((share, i) => ({ massKg: cargoMass * share, x: 0, y: 0, z: (i - 1) * arm }));
  return cargoHydrostatics(hull, cargo, varianceZ);
}

class Mode {
  value = 0;
  velocity = 0;
  update(target: number, period: number, damping: number, dt: number, fresh: boolean, limit: number) {
    if (fresh) {
      this.value = target;
      this.velocity = 0;
      return;
    }
    const omega = TAU / period,
      decay = damping * omega,
      wd = omega * Math.sqrt(1 - damping * damping);
    const offset = this.value - target,
      e = Math.exp(-decay * dt),
      c = Math.cos(wd * dt),
      s = Math.sin(wd * dt) / wd;
    const next = target + e * (offset * c + (this.velocity + decay * offset) * s);
    this.velocity = e * (this.velocity * c - (decay * this.velocity + omega ** 2 * offset) * s);
    this.value = clamp(next, -limit, limit);
    if (next !== this.value) this.velocity = 0;
  }
}

/** A numeric third argument preserves the original visual-only sampler API. */
export function createBuoyancy(
  spec: ShipVisualSpec,
  sampler: WaveSampler,
  hullOrRange: HullDefinition | number = 1,
  world?: WorldQuery,
): BuoyancySolver {
  const hull = typeof hullOrRange === 'number' ? undefined : hullOrRange;
  const range = typeof hullOrRange === 'number' ? hullOrRange : hullOrRange.draftLoadedM - hullOrRange.draftEmptyM;
  const allPoints = spec.buoyancyPoints.length ? spec.buoyancyPoints : [{ x: 0, y: 0, z: 0 }];
  const full = waterplane(allPoints, spec.lengthM);
  const triangle = hull?.physics?.tripodPoints;
  const three = triangle?.length === 3 ? waterplane(triangle, spec.lengthM) : undefined;
  let points = allPoints,
    plane = full;
  const select = (layout: BuoyancyLayout) => {
    const useTripod = layout === 'tripod' && triangle && three;
    points = useTripod ? triangle : allPoints;
    plane = useTripod ? three : full;
  };
  const keel = hullFootprint(hull ?? spec);
  const refDraft = hull ? (hull.draftEmptyM + hull.draftLoadedM) / 2 : 0;
  const heave = new Mode(),
    lift = new Mode(),
    pitch = new Mode(),
    roll = new Mode();
  let fresh = true,
    previousLoad = -1,
    periods = { gm: 1, heave: 3, pitch: 4, roll: 6, trim: 0, list: 0, draft: refDraft };
  return {
    setLayout: select,
    setQuality(q) {
      select(hull?.physics?.tripodQualities?.includes(q) ? 'tripod' : 'waterplane');
    },
    step(dt, t, input) {
      const c = Math.cos(input.headingRad),
        s = Math.sin(input.headingRad);
      let h = 0,
        dx = 0,
        dz = 0;
      for (const [i, p] of points.entries()) {
        const x = input.pos.x + p.x * c + p.z * s,
          z = input.pos.z + p.z * c - p.x * s;
        const y = (sampler.heightAt ? sampler.heightAt(x, z, t) : sampler.sample(x, z, t).height) - p.y;
        const row = plane.rows[i]!;
        h += y * row.h;
        dx += y * row.x;
        dz += y * row.z;
      }
      const load = clamp(input.loadFraction, 0, 1),
        squat = input.squatM ?? 0;
      if (hull && load !== previousLoad) {
        periods = hydrostatics(hull, load, full.varianceZ);
        previousLoad = load;
      }
      const step = clamp(dt, 0, 0.1),
        offset = (hull ? refDraft - periods.draft : (0.5 - load) * range) - squat;
      pitch.update(
        clamp(Math.atan(dz) + periods.trim + squat / spec.lengthM, -0.27, 0.27),
        periods.pitch,
        0.59,
        step,
        fresh,
        0.27,
      );
      // Lateral water force acts below the centre of mass. Heel out of a turn, with
      // the same restoring arm and roll inertia as the current cargo distribution.
      const acceleration = input.speedMs * (input.yawRateRadS ?? 0);
      const turnHeel = input.grounded
        ? 0
        : clamp(Math.atan((acceleration * periods.draft * 0.5) / (GRAVITY * periods.gm)), -0.105, 0.105);
      roll.update(
        clamp(-Math.atan(dx) + periods.list + input.windHeelRad - turnHeel, -0.46, 0.46),
        periods.roll,
        0.44,
        step,
        fresh,
        0.46,
      );
      const waterline = clamp(h, -5, 5) + offset;
      const limit = 5 + Math.abs(offset);
      heave.update(waterline, periods.heave, 0.48, step, fresh, limit);
      // A fast, heavily damped component carries part of the hull with the moving water.
      // Filtering the plane instead of differentiating it suppresses station noise in chop.
      lift.update(waterline, periods.heave * 0.22, 0.92, step, fresh, limit);
      let heaveM = heave.value + 0.48 * (lift.value - heave.value);
      if (world && hull) {
        const sp = Math.sin(pitch.value),
          cp = Math.cos(pitch.value),
          sr = Math.sin(roll.value),
          cr = Math.cos(roll.value);
        let floor = -Infinity;
        for (const p of keel) {
          // Babylon Y-X-Z rotation, including the horizontal shift of the tilted keel.
          const localX = p.x * cr - refDraft * sr,
            rolledY = -p.x * sr - refDraft * cr;
          const localZ = p.z * cp - rolledY * sp,
            y = rolledY * cp + p.z * sp;
          floor = Math.max(
            floor,
            bedAt(world, input.pos.x + localX * c + localZ * s, input.pos.z + localZ * c - localX * s) - y,
          );
        }
        // A vertical wall can block the bow above deep water. Only a bed near
        // the static keel can support the hull downwards through a passing crest.
        if (heaveM < floor || (input.grounded && floor >= offset - 0.12)) {
          heaveM = heave.value = lift.value = floor;
          heave.velocity = lift.velocity = 0;
        }
      }
      fresh = false;
      return {
        pos: input.pos,
        headingRad: input.headingRad,
        heaveM,
        pitchRad: pitch.value,
        rollRad: roll.value,
      };
    },
    reset() {
      fresh = true;
    },
  };
}
