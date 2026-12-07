import {
  bedAt,
  clamp,
  hullFootprint,
  TAU,
  type BuoyancySolver,
  type HullDefinition,
  type ShipVisualSpec,
  type Vec3,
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

export function hydrostatics(hull: HullDefinition, load: number, varianceZ: number) {
  const ph = hull.physics;
  const cargo = hull.cargoCapacityKg * load,
    mass = hull.massEmptyKg + cargo;
  const length = hull.lengthM,
    draftRange = hull.draftLoadedM - hull.draftEmptyM;
  const area = hull.cargoCapacityKg / (1025 * draftRange);
  const stiffness = 1025 * 9.81 * area;
  const added = ph?.addedMassFactor ?? 1.5;
  const empty = ph?.emptyMassShares ?? [0.25, 0.5, 0.25],
    shares = ph?.cargoMassShares ?? [0.25, 0.5, 0.25];
  const arm = 0.35 * length;
  const cargoArm = arm * (shares[2]! - shares[0]!);
  const moment = arm * hull.massEmptyKg * (empty[2]! - empty[0]!) + cargo * cargoArm;
  const inertia =
    mass * (0.1 * length) ** 2 +
    arm ** 2 * (hull.massEmptyKg * (empty[0]! + empty[2]!) + cargo * (shares[0]! + shares[2]!)) -
    moment ** 2 / mass;
  const pitchStiffness = stiffness * Math.max(varianceZ, length ** 2 * 0.005);
  const gm = ((ph?.metacentricHeightM ?? 1) * hull.massEmptyKg) / mass;
  return {
    heave: TAU * Math.sqrt((added * mass) / stiffness),
    pitch: TAU * Math.sqrt((added * inertia) / pitchStiffness),
    roll: (TAU * 0.36 * hull.beamM) / Math.sqrt(9.81 * gm),
    trim: (-(load - 0.5) * hull.cargoCapacityKg * cargoArm * 9.81) / pitchStiffness,
  };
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
  const points = spec.buoyancyPoints.length ? spec.buoyancyPoints : [{ x: 0, y: 0, z: 0 }];
  const plane = waterplane(points, spec.lengthM),
    keel = hullFootprint(hull ?? spec);
  const refDraft = hull ? (hull.draftEmptyM + hull.draftLoadedM) / 2 : 0;
  const heave = new Mode(),
    pitch = new Mode(),
    roll = new Mode();
  let fresh = true,
    previousLoad = -1,
    periods = { heave: 3, pitch: 4, roll: 6, trim: 0 };
  return {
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
        periods = hydrostatics(hull, load, plane.varianceZ);
        previousLoad = load;
      }
      const step = clamp(dt, 0, 0.1),
        offset = (0.5 - load) * range - squat;
      pitch.update(
        clamp(Math.atan(dz) + periods.trim + squat / spec.lengthM, -0.27, 0.27),
        periods.pitch,
        0.45,
        step,
        fresh,
        0.27,
      );
      roll.update(clamp(-Math.atan(dx) + input.windHeelRad, -0.46, 0.46), periods.roll, 0.32, step, fresh, 0.46);
      heave.update(clamp(h, -5, 5) + offset, periods.heave, 0.48, step, fresh, 5 + Math.abs(offset));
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
        if (heave.value < floor || (input.grounded && floor >= offset - 0.12)) {
          heave.value = floor;
          heave.velocity = 0;
        }
      }
      fresh = false;
      return {
        pos: input.pos,
        headingRad: input.headingRad,
        heaveM: heave.value,
        pitchRad: pitch.value,
        rollRad: roll.value,
      };
    },
    reset() {
      fresh = true;
    },
  };
}
