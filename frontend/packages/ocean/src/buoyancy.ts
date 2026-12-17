import {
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

export function waterplane(points: readonly Vec3[], length: number, bowBias = 0) {
  const stations = [...new Set(points.map((p) => p.z))].sort((a, b) => a - b);
  const areas = points.map((p) => {
    const i = stations.indexOf(p.z);
    const left = i ? (stations[i - 1]! + p.z) / 2 : -length / 2;
    const right = i + 1 < stations.length ? (stations[i + 1]! + p.z) / 2 : length / 2;
    const group = points.filter((q) => q.z === p.z);
    const area =
      (Math.max(0.001, right - left) * Math.max(0.01, ...group.map((q) => 2 * Math.abs(q.x)))) / group.length;
    return bowBias ? area * Math.exp((bowBias * p.z) / length) : area;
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
    // Paused orbits must preserve the pose exactly, even across a new target.
    if (dt === 0) return;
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

/** Split wave support between the hull's natural motion and a shorter, heavily
 * damped response. Only the water moves both modes. Cargo, squat and external
 * moments keep their full leverage on the mass-dependent natural mode. */
class Response {
  private readonly body = new Mode();
  private readonly support = new Mode();
  private previous = 0;

  constructor(
    private readonly damping: number,
    private readonly share: number,
    private readonly periodScale: number,
    private readonly minPeriod: number,
    private readonly softRange = 0,
  ) {}

  update(wave: number, bias: number, period: number, dt: number, fresh: boolean, limit: number) {
    // The sample is at the end of this frame. Average over the interval so
    // slower frames don't anticipate passing crests by half a frame.
    const mean = fresh ? wave : (wave + this.previous) * 0.5;
    if (fresh || dt > 0) this.previous = wave;
    const target = clamp(mean + bias, -limit, limit);
    const lift = this.share * (target - clamp(bias, -limit, limit));
    this.body.update(target - lift, period, this.damping, dt, fresh, limit);
    this.support.update(lift, Math.max(this.minPeriod, period * this.periodScale), 0.92, dt, fresh, limit);
    // When wind, helm and a crest heel the ship together, ease into the
    // roll limit without flattening the top of every large swing.
    const value = this.body.value + this.support.value;
    const start = limit - this.softRange;
    if (this.softRange && Math.abs(value) > start)
      return Math.sign(value) * (start + this.softRange * Math.tanh((Math.abs(value) - start) / this.softRange));
    return clamp(value, -limit, limit);
  }

  rest(height: number, offset: number) {
    // Partition the bed reaction like water support. Both modes are then at
    // rest if the next waterline is level with the grounded hull.
    this.support.value = this.share * (height - offset);
    this.body.value = height - this.support.value;
    this.body.velocity = this.support.velocity = 0;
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
  // Under way a crest reaches the forward sections before the stern. Fit a
  // second pitch slope favouring those stations, without moving any probes.
  // Three points already determine a unique plane regardless of weights.
  const forward = allPoints.length > 3 ? waterplane(allPoints, spec.lengthM, 5) : full;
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
  const settleSpeedMs = 0.6;
  let previousHeaveM = 0;
  // Minimum support periods keep the small coaster from chasing short chop.
  const yaw = new Mode();
  const heave = new Response(0.48, 0.68, 0.21, 0.6),
    pitch = new Response(0.59, 0.4, 0.4, 1.4),
    roll = new Response(0.44, 0.32, 0.4, 2.2, 0.14);
  let previousSlope = 0,
    meanSlope = 0;
  let resetSerial = sampler.resetSerial;
  let fresh = true,
    previousLoad = -1,
    periods = { gm: 1, heave: 3, pitch: 4, roll: 6, trim: 0, list: 0, draft: refDraft };
  return {
    setLayout: select,
    setQuality(q) {
      select(hull?.physics?.tripodQualities?.includes(q) ? 'tripod' : 'waterplane');
    },
    step(dt, t, input, waterHeightsM) {
      if (sampler.resetSerial !== resetSerial) {
        resetSerial = sampler.resetSerial;
        fresh = true;
      }
      const c = Math.cos(input.headingRad),
        s = Math.sin(input.headingRad);
      const bowWeight = plane === full && !input.grounded ? clamp(input.speedMs / 5.5, 0, 1) : 0;
      let h = 0,
        dx = 0,
        dz = 0,
        forwardDx = 0,
        forwardDz = 0;
      // Only a full waterplane has probes on both sides at both ends.
      // The player reuses this buffer even at zero speed, when spray is off.
      if (waterHeightsM) waterHeightsM.length = plane === full ? points.length : 0;
      for (const [i, p] of points.entries()) {
        const x = input.pos.x + p.x * c + p.z * s,
          z = input.pos.z + p.z * c - p.x * s;
        const height = sampler.heightAt ? sampler.heightAt(x, z, t) : sampler.sample(x, z, t).height;
        if (waterHeightsM?.length) waterHeightsM[i] = height;
        const y = height - p.y;
        const row = plane.rows[i]!;
        h += y * row.h;
        dx += y * row.x;
        dz += y * row.z;
        if (bowWeight) {
          forwardDx += y * forward.rows[i]!.x;
          forwardDz += y * forward.rows[i]!.z;
        }
      }
      const load = clamp(input.loadFraction, 0, 1),
        squat = input.squatM ?? 0;
      if (hull && load !== previousLoad) {
        periods = hydrostatics(hull, load, full.varianceZ);
        previousLoad = load;
      }
      const step = clamp(dt, 0, 0.1),
        offset = (hull ? refDraft - periods.draft : (0.5 - load) * range) - squat;
      // A passing crest lifts the forward stations before it reaches midships.
      // Let some of that transient slope lift the hull instead of pitching
      // the entire ship. The mean follows a steady incline, so the transfer
      // disappears on a plane. Integrate the same interval as the modes.
      const advance = bowWeight * (forwardDz - dz);
      const slope = dz + 0.75 * advance;
      if (fresh) meanSlope = slope;
      else meanSlope += (1 - Math.exp(-step / 1.25)) * ((previousSlope + slope) * 0.5 - meanSlope);
      if (fresh || step > 0) previousSlope = slope;
      const transient = bowWeight * (slope - meanSlope);
      // At full bow weight this looks ahead one tenth of a hull length.
      h += 0.1 * spec.lengthM * transient;
      dz += advance - 0.22 * transient;
      // Only a difference between the bow and whole-hull cross slopes
      // swings the bow. A constant list or steady plane cannot turn it.
      const yawLimit = 0.032;
      const swing = input.waveYaw && bowWeight ? -bowWeight * (forwardDx - dx) * 0.23 : 0;
      yaw.update(
        clamp(swing, -yawLimit, yawLimit),
        periods.pitch * 0.65,
        0.83,
        step,
        fresh || !input.waveYaw || !!input.grounded,
        yawLimit,
      );
      const pitchRad = pitch.update(
        Math.atan(dz),
        periods.trim + squat / spec.lengthM,
        periods.pitch,
        step,
        fresh,
        0.27,
      );
      // Lateral water force acts below the centre of mass. Heel out of a turn, with
      // the same restoring arm and roll inertia as the current cargo distribution.
      const acceleration = input.speedMs * (input.yawRateRadS ?? 0);
      const turnHeel = input.grounded
        ? 0
        : 0.18 * Math.tanh((acceleration * periods.draft * 0.65) / (0.18 * GRAVITY * periods.gm));
      const rollRad = roll.update(
        -Math.atan(dx),
        periods.list + input.windHeelRad - turnHeel,
        periods.roll,
        step,
        fresh,
        0.46,
      );
      let heaveM = heave.update(clamp(h, -5, 5), offset, periods.heave, step, fresh, 5 + Math.abs(offset));
      if (!fresh && step === 0) heaveM = previousHeaveM;
      else if (world && hull) {
        const sp = Math.sin(pitchRad),
          cp = Math.cos(pitchRad),
          sr = Math.sin(rollRad),
          cr = Math.cos(rollRad);
        let floor = -Infinity;
        for (const p of keel) {
          // Babylon Y-X-Z rotation, including the horizontal shift of the tilted keel.
          const localX = p.x * cr - refDraft * sr,
            rolledY = -p.x * sr - refDraft * cr;
          const localZ = p.z * cp - rolledY * sp,
            y = rolledY * cp + p.z * sp;
          // A tilted probe can reach under a jetty. Its deck blocks horizontal travel only.
          const bed = world.elevationAt(input.pos.x + localX * c + localZ * s, input.pos.z + localZ * c - localX * s);
          floor = Math.max(floor, bed - y);
        }
        // A pivot can bring the bed back into reach mid-crest. Clear rising
        // terrain immediately, but settle from the last pose at a bounded rate.
        const supported = input.grounded && floor >= offset - 0.12;
        if (heaveM < floor || supported) {
          heaveM = supported && !fresh ? Math.max(floor, previousHeaveM - settleSpeedMs * step) : floor;
          heave.rest(heaveM, offset);
        }
      }
      previousHeaveM = heaveM;
      fresh = false;
      return {
        pos: input.pos,
        headingRad: input.headingRad,
        waveYawRad: yaw.value,
        heaveM,
        pitchRad,
        rollRad,
      };
    },
    reset() {
      fresh = true;
    },
  };
}
