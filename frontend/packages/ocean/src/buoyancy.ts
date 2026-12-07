import { clamp, type BuoyancyInput, type BuoyancySolver, type ShipVisualSpec, type WaveSampler } from '@aos/contracts';

/** Least-squares plane over the actual waterline footprint. Precompute its three rows once.
 * X and Z need not be symmetric (a tapered bow or an off-centre anchor is valid). */
export function createBuoyancy(spec: ShipVisualSpec, sampler: WaveSampler, draftRangeM = 1): BuoyancySolver {
  const pts = spec.buoyancyPoints.length ? spec.buoyancyPoints : [{ x: 0, y: 0, z: 0 }];
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n,
    mz = pts.reduce((s, p) => s + p.z, 0) / n;
  let xx = 0,
    xz = 0,
    zz = 0;
  for (const p of pts) {
    xx += (p.x - mx) ** 2;
    zz += (p.z - mz) ** 2;
    xz += (p.x - mx) * (p.z - mz);
  }
  const det = xx * zz - xz * xz;
  const weights = pts.map((p) => {
    const x = det > 1e-8 ? ((p.x - mx) * zz - (p.z - mz) * xz) / det : 0;
    const z = det > 1e-8 ? ((p.z - mz) * xx - (p.x - mx) * xz) / det : 0;
    return { x, z, h: 1 / n - mx * x - mz * z };
  });
  const result = { pos: { x: 0, z: 0 }, headingRad: 0, heaveM: 0, pitchRad: 0, rollRad: 0 };
  let fresh = true;
  return {
    step(dt: number, t: number, input: BuoyancyInput) {
      const c = Math.cos(input.headingRad),
        s = Math.sin(input.headingRad);
      let h = 0,
        dx = 0,
        dz = 0;
      for (let i = 0; i < n; i++) {
        const p = pts[i]!,
          w = weights[i]!,
          x = input.pos.x + p.x * c + p.z * s,
          z = input.pos.z + p.z * c - p.x * s;
        const y = (sampler.heightAt ? sampler.heightAt(x, z, t) : sampler.sample(x, z, t).height) - p.y;
        h += y * w.h;
        dx += y * w.x;
        dz += y * w.z;
      }
      const load = clamp(input.loadFraction, 0, 1);
      const dampingTime = fresh ? -Infinity : -Math.max(0, dt) / (1 + 0.65 * load);
      result.pos.x = input.pos.x;
      result.pos.z = input.pos.z;
      result.headingRad = input.headingRad;
      result.heaveM += (clamp(h, -5, 5) + (0.5 - load) * draftRangeM - result.heaveM) * -Math.expm1(dampingTime / 0.35);
      result.pitchRad += (clamp(Math.atan(dz), -0.27, 0.27) - result.pitchRad) * -Math.expm1(dampingTime / 0.56);
      result.rollRad +=
        (clamp(-Math.atan(dx) + input.windHeelRad, -0.46, 0.46) - result.rollRad) * -Math.expm1(dampingTime / 0.79);
      fresh = false;
      return result;
    },
    reset() {
      fresh = true;
    },
  };
}
