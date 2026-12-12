import { sprayStrength } from './wakeGeometry';
import { SwellSpread, windElevation, swellElevation } from './waves';
import { draftAtCargoMass } from '@aos/contracts';
import { describe, expect, it } from 'vitest';
import type { BuoyancyInput, ShipVisualSpec, Vec3, WaveSampler, WorldQuery } from '@aos/contracts';
import brig from '@shared/data/ships/hero-merchant.json';
import coaster from '@shared/data/ships/lateen-coaster.json';
import trader from '@shared/data/ships/three-mast-trader.json';
import { createBuoyancy, cargoHydrostatics, hydrostatics, waterplane } from './buoyancy';
import { PhaseAtlas, finiteWaveNumber, phaseCacheSlot, shoaling } from './dispersion';
import { MarineClimate } from './weather';

const tripod = [
  { x: 0, z: 12, y: 0 },
  { x: -3, z: -8, y: 0 },
  { x: 3, z: -8, y: 0 },
];
const stations = [
  [-12, 2],
  [-6, 3.3],
  [4.5, 3.3],
  [12, 1.2],
].flatMap(([z, x]) => [-1, 1].map((side) => ({ x: x! * side, z: z!, y: 0 })));
const spec: ShipVisualSpec = { id: brig.id, beamM: 8, lengthM: 30, buoyancyPoints: stations, anchors: {} };
const input: BuoyancyInput = { pos: { x: 0, z: 0 }, headingRad: 0, speedMs: 0, windHeelRad: 0, loadFraction: 0.5 };
const sample = (heightAt: (x: number, z: number, t: number) => number): WaveSampler => ({
  heightAt,
  sample: (x, z, t) => ({ height: heightAt(x, z, t), normal: { x: 0, y: 1, z: 0 } }),
});

describe('waterplane support and displacement', () => {
  it('heels out of a turn, with bounded load response and no roll from rudder alone', () => {
    const solve = (speedMs: number, yawRateRadS: number, loadFraction = 0, grounded = false) => {
      const solver = createBuoyancy(
        spec,
        sample(() => 0),
        brig,
      );
      return solver.step(0, 0, { ...input, speedMs, yawRateRadS, loadFraction, grounded }).rollRad;
    };
    expect(solve(0, 1)).toBe(0);
    expect(solve(4, 0.05, 1, true)).toBe(0);
    expect(solve(4, 0.05)).toBeLessThan(0);
    expect(solve(4, 0.05, 1)).toBeLessThan(solve(4, 0.05));
    expect(solve(4, -0.05)).toBeCloseTo(-solve(4, 0.05), 12);
    expect(solve(80, 1)).toBeCloseTo(-0.105);
  });
  it('throws more spray into an oncoming face and keeps the pool bounded', () => {
    expect(sprayStrength(0, 1, 1)).toBe(0);
    expect(sprayStrength(4, 0.6, 0.18)).toBeGreaterThan(sprayStrength(4, 0.6, -0.18));
    expect(sprayStrength(10, 1, 1)).toBe(1);
  });
  it('recovers all three plane coefficients with positive area shares summing to one', () => {
    for (const points of [tripod, stations]) {
      const { weights, rows } = waterplane(points, 30);
      expect(weights.every((w) => w > 0)).toBe(true);
      expect(weights.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
      for (const [key, value] of [
        ['h', 1.25],
        ['x', -0.13],
        ['z', 0.06],
      ] as const) {
        expect(
          rows.reduce((sum, row, i) => sum + row[key] * (1.25 - 0.13 * points[i]!.x + 0.06 * points[i]!.z), 0),
        ).toBeCloseTo(value, 10);
      }
    }
  });
  it('the eight-point fit aliases less short-wave energy into heave than the tripod', () => {
    const rms = (points: Vec3[]) => {
      const { rows } = waterplane(points, 30);
      let energy = 0;
      for (let wavelength = 5; wavelength <= 12; wavelength++)
        for (let angle = 0; angle < 12; angle++)
          for (let phase = 0; phase < 12; phase++) {
            const a = (angle * Math.PI) / 12;
            const h = points.reduce(
              (s, p, i) =>
                s +
                rows[i]!.h *
                  Math.sin(2 * Math.PI * ((p.x * Math.sin(a) + p.z * Math.cos(a)) / wavelength + phase / 12)),
              0,
            );
            energy += h * h;
          }
      return Math.sqrt(energy / (8 * 12 * 12));
    };
    expect(rms(stations)).toBeLessThan(0.85 * rms(tripod));
  });
  it('recovers the natural periods from three independent free decays and settles in calm', () => {
    const dt = 1 / 240;
    const natural = hydrostatics(brig, 0.5, waterplane(stations, 30).varianceZ);
    for (const [axis, period, damping] of [
      ['heaveM', natural.heave, 0.48],
      ['pitchRad', natural.pitch, 0.59],
      ['rollRad', natural.roll, 0.44],
    ] as const) {
      const solver = createBuoyancy(
        spec,
        sample((x, z, t) => (t === 0 ? 0.8 + 0.04 * z - 0.07 * x : 0)),
        brig,
      );
      let prev = solver.step(0, 0, input)[axis];
      const crossings: number[] = [];
      for (let i = 1; i <= 240 * 50; i++) {
        const next = solver.step(dt, i * dt, input)[axis];
        if (next <= 0 && prev > 0) crossings.push((i - 1 + prev / (prev - next)) * dt);
        prev = next;
      }
      const measured = (crossings[1]! - crossings[0]!) * Math.sqrt(1 - damping ** 2);
      expect(Math.abs(measured / period - 1)).toBeLessThan(0.1);
      expect(Math.abs(prev)).toBeLessThan(0.00001);
    }
    for (const hull of [trader, coaster])
      for (const axis of ['pitch', 'heave', 'roll'] as const) {
        expect(hydrostatics(hull, 1, hull.lengthM ** 2 * 0.07)[axis]).toBeGreaterThan(
          hydrostatics(hull, 0, hull.lengthM ** 2 * 0.07)[axis],
        );
      }
    expect(hydrostatics(trader, 1, 51).heave).toBeGreaterThan(hydrostatics(coaster, 0, 18).heave);
  });
  it('follows a passing swell without copying rapid chop into the hull', () => {
    for (const hz of [30, 120]) {
      const swell = (t: number) => Math.sin((2 * Math.PI * t) / 8);
      const solver = createBuoyancy(
        spec,
        sample((_x, _z, t) => swell(t) + 0.3 * Math.sin(8 * Math.PI * t)),
        brig,
      );
      let error = 0;
      for (let i = 0; i < 32 * hz; i++) {
        const t = i / hz;
        const pose = solver.step(1 / hz, t, input);
        if (t >= 8) error += (pose.heaveM - swell(t)) ** 2;
      }
      expect(Math.sqrt(error / (24 * hz))).toBeLessThan(0.28);
      solver.reset();
      expect(solver.step(0, 0, input).heaveM).toBeCloseTo(0, 8);
    }
  });
  it('bounds calm-to-storm impulse, frame gaps and horizontal state at every time step', () => {
    for (const dt of [1 / 240, 1 / 60, 1 / 30, 0.1]) {
      const solver = createBuoyancy(
        spec,
        sample((x, z, t) => (t < 1 ? 0 : 8 * Math.sin(0.09 * x + 0.1 * z - t))),
        brig,
      );
      const frozen = Object.freeze({ ...input, pos: Object.freeze({ x: 8, z: -11 }), headingRad: 1.28, speedMs: 4 });
      for (let i = 0; i < 8 / dt; i++) {
        const pose = solver.step(i === Math.floor(4 / dt) ? 30 : dt, i * dt, frozen);
        expect(pose.pos).toEqual({ x: 8, z: -11 });
        expect(pose.headingRad).toBe(1.28);
        expect(Math.abs(pose.heaveM)).toBeLessThanOrEqual(5);
        expect(Math.abs(pose.pitchRad)).toBeLessThanOrEqual(0.27);
        expect(Math.abs(pose.rollRad)).toBeLessThanOrEqual(0.46);
      }
    }
  });
  it('rests on a flat shoal through successive crests and troughs', () => {
    const world: WorldQuery = { bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, elevationAt: () => -2.8 };
    const solver = createBuoyancy(
      spec,
      sample((_x, _z, t) => 2 * Math.cos(t)),
      brig,
      world,
    );
    for (let i = 0; i < 300; i++)
      expect(solver.step(1 / 30, i / 30, { ...input, grounded: true }).heaveM).toBeCloseTo(0.3, 8);
  });
});

describe('stationary finite-depth waves', () => {
  it('shelters an enclosed bay continuously without damping open water or rotating phase', () => {
    const bounds = { minX: -800, minZ: -800, maxX: 800, maxZ: 800 };
    const depth = (x: number, z: number) => (Math.hypot(x, z) > 75 && Math.hypot(x, z) < 195 && z > -90 ? -10 : 80);
    const atlas = new PhaseAtlas(bounds, depth, 129);
    const phases = new Float64Array(12);
    expect(atlas.sample(-600, 0, phases)).toBe(1);
    const shelter = atlas.sample(0, 0, phases);
    expect(shelter).toBeGreaterThan(0.29);
    expect(shelter).toBeLessThan(0.58);
    expect(atlas.sample(-0.00001, -75, phases)).toBeCloseTo(atlas.sample(0.00001, -75, phases), 5);
    const waves = new MarineClimate({ seaState: 'rough', wind: { fromRad: 1, speedMs: 11 }, timeOfDayHours: 12 }).waves;
    waves.depthAt = depth;
    const rms = (x: number) => {
      let sum = 0;
      for (let i = 0; i < 240; i++) sum += waves.heightAt(x, 0, i / 4) ** 2;
      return Math.sqrt(sum / 240);
    };
    waves.atlas = new PhaseAtlas(bounds, () => 80, 129);
    const offshore = rms(-600),
      exposed = rms(0);
    waves.atlas = atlas;
    expect(rms(-600)).toBeCloseTo(offshore, 6);
    expect(rms(0)).toBeLessThan(0.72 * exposed);
    expect(rms(0)).toBeGreaterThan(0.18 * exposed);
  });
  it('solves dispersion and progressively shortens the wavelength while shoaling', () => {
    for (const deep of [0.06, 0.4, 1.35]) {
      let previous = 0;
      for (const h of [100, 20, 8, 4, 2, 1, 0.5]) {
        const k = finiteWaveNumber(deep, h);
        expect(k * Math.tanh(k * h)).toBeCloseTo(deep, 7);
        expect(k).toBeGreaterThanOrEqual(previous);
        previous = k;
      }
    }
    expect([8, 4, 2, 1].map(shoaling)).toEqual([1, 2 ** 0.25, 4 ** 0.25, 8 ** 0.25]);
  });
  it('integrates the local wave number along a ray and preserves continuous phase across a cell edge', () => {
    const atlas = new PhaseAtlas({ minX: 0, maxX: 100, minZ: 0, maxZ: 100 }, () => 2, 41);
    const samplePhase = (x: number, z: number) => {
      const a = new Float64Array(12);
      atlas.sample(x, z, a);
      return a[0]!;
    };
    const angle = (47 * Math.PI) / 180,
      k = (2 * Math.PI) / 104;
    const delta = samplePhase(50 + Math.sin(angle), 50 + Math.cos(angle)) - samplePhase(50, 50);
    expect(delta + k).toBeCloseTo(finiteWaveNumber(k, 2), 5);
    expect(Math.abs(samplePhase(50.00001, 50) - samplePhase(49.99999, 50))).toBeLessThan(0.0001);
  });
  it('keeps neighbouring probes in separate cache slots on a 257-node shore', () => {
    const slots = new Set<number>();
    for (let i = 0; i < 4; i++) {
      expect(phaseCacheSlot(i + 2, 0)).not.toBe(phaseCacheSlot(i, 1));
      slots.add(phaseCacheSlot(i, 0));
      slots.add(phaseCacheSlot(i, 1));
    }
    expect(slots.size).toBe(8);
  });
  it('matches the nine shader taps after moving between and revisiting spline cells', () => {
    const n = 33;
    const atlas = new PhaseAtlas(
      { minX: 0, minZ: 0, maxX: 32, maxZ: 32 },
      (x, z) => 4 + 0.1 * x + 0.4 * Math.sin(z),
      n,
    );
    const out = new Float64Array(12),
      gx = out.slice(),
      gz = out.slice();
    const weights = (f: number) => [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2];
    const derivatives = (f: number) => [f - 0.5, -2 * f, f + 0.5];
    const clampNode = (v: number) => Math.min(n - 1, Math.max(0, v));
    for (const [x, z] of [
      [6.37, 8.5],
      [6.45, 8.49],
      [-10, 4],
      [31.99, 34],
      [4.1, 25.3],
      [6.37, 8.5],
    ] as const) {
      const u = Math.min(n - 0.5, Math.max(-0.5, x)),
        v = Math.min(n - 0.5, Math.max(-0.5, z));
      const ix = Math.floor(u + 0.5),
        iz = Math.floor(v + 0.5);
      const wx = weights(u - ix),
        wz = weights(v - iz),
        dx = derivatives(u - ix),
        dz = derivatives(v - iz);
      atlas.sample(x, z, out, gx, gz);
      for (let band = 0; band < out.length; band++) {
        let phase = 0,
          xSlope = 0,
          zSlope = 0;
        for (let j = 0; j < 3; j++)
          for (let i = 0; i < 3; i++) {
            const index = ((band >> 2) * n + clampNode(iz + j - 1)) * n + clampNode(ix + i - 1);
            const value = atlas.data[4 * index + (band % 4)]!;
            phase += wx[i]! * wz[j]! * value;
            xSlope += dx[i]! * wz[j]! * value;
            zSlope += wx[i]! * dz[j]! * value;
          }
        expect(out[band]).toBeCloseTo(phase, 11);
        expect(gx[band]).toBeCloseTo(xSlope, 11);
        expect(gz[band]).toBeCloseTo(zSlope, 11);
      }
    }
  });
  it('keeps cliff phase continuous and the horizontal Jacobian positive through shoals', () => {
    const bounds = { minX: -64, minZ: -64, maxX: 64, maxZ: 64 };
    const depth = (x: number, z: number) => (x < 0 && z > 10 ? -30 : Math.min(16, Math.max(0.4, 4 + 0.19 * z)));
    const atlas = new PhaseAtlas(bounds, depth, 65);
    const phases = new Float64Array(12),
      gx = phases.slice(),
      gz = phases.slice();
    for (const seaState of ['calm', 'breeze', 'rough', 'storm'] as const) {
      const w = new MarineClimate({ seaState, wind: { fromRad: 1.9, speedMs: 20 }, timeOfDayHours: 17 }).waves;
      for (const x of [-14, -0.001, 0.001, 4, 36])
        for (const z of [-32, -8, 8, 12, 30]) {
          atlas.sample(x, z, phases, gx, gz);
          const bend = new SwellSpread().set(x, z, 1e6);
          const breaker = Math.min(shoaling(depth(x, z)), (0.39 * Math.max(0, depth(x, z))) / w.amplitudeSum);
          let worstCompression = 0;
          for (let i = 0; i < 12; i++) {
            const kx = w.k[4 * i]!,
              kz = w.k[4 * i + 1]!;
            const gradX = kx + gx[i]! + (i < 4 ? kx * bend.xx + kz * bend.zx : 0);
            const gradZ = kz + gz[i]! + (i < 4 ? kx * bend.xz + kz * bend.zz : 0);
            const k = Math.hypot(gradX, gradZ);
            const scale = Math.min(breaker, (w.slopeHeadroom * Math.hypot(kx, kz)) / Math.max(0.00001, k));
            worstCompression += Math.hypot(w.a[3 * i + 1]!, w.a[3 * i + 2]!) * scale * k;
          }
          // Bounds both singular values away from zero at every phase, including t=1e6.
          expect(worstCompression).toBeLessThan(1);
        }
    }
    const before = phases.slice();
    atlas.sample(-0.0001, 18, before);
    atlas.sample(0.0001, 18, phases);
    expect(Math.max(...phases.map((v, i) => Math.abs(v - before[i]!)))).toBeLessThan(0.001);
  });
  it('inverts the shallow shader surface at a shoaling crest and at the breaker limit', () => {
    const waves = new MarineClimate({ seaState: 'storm', wind: { fromRad: 1, speedMs: 7 }, timeOfDayHours: 17 }).waves;
    for (const depth of [9, 3, 1, 0.25]) {
      const atlas = new PhaseAtlas({ minX: 0, minZ: 0, maxX: 100, maxZ: 100 }, () => depth, 33);
      waves.depthAt = () => depth;
      waves.atlas = atlas;
      for (const t of [0, 5, 50, 86399]) {
        const phases = new Float64Array(12),
          gx = phases.slice(),
          gz = phases.slice();
        atlas.sample(50, 45, phases, gx, gz);
        const bend = new SwellSpread().set(50, 45, t);
        let x = 50,
          z = 45,
          y = 0;
        for (let i = 0; i < 12; i++) {
          const j = i * 4,
            kx = waves.k[j]!,
            kz = waves.k[j + 1]!,
            a = waves.a[3 * i]!;
          const gradX = kx + gx[i]! + (i < 4 ? kx * bend.xx + kz * bend.zx : 0);
          const gradZ = kz + gz[i]! + (i < 4 ? kx * bend.xz + kz * bend.zz : 0);
          const gain = Math.min(
            shoaling(depth),
            (0.33 * depth) / waves.amplitudeSum,
            (waves.slopeHeadroom * Math.hypot(kx, kz)) / Math.max(0.00001, Math.hypot(gradX, gradZ)),
          );
          const phase =
            kx * 50 +
            kz * 45 +
            (i < 4 ? kx * bend.x + kz * bend.z : 0) +
            phases[i]! -
            waves.k[j + 2]! * t +
            waves.k[j + 3]!;
          x += gain * waves.a[3 * i + 1]! * Math.cos(phase);
          z += gain * waves.a[3 * i + 2]! * Math.cos(phase);
          y +=
            gain *
            a *
            (i < 4
              ? swellElevation(Math.sin(phase), a * Math.hypot(kx, kz))
              : windElevation(Math.sin(phase), Math.cos(phase)));
        }
        expect(Math.abs(y)).toBeLessThanOrEqual(0.39 * depth);
        expect(waves.heightAt(x, z, t)).toBeCloseTo(y, 3);
      }
    }
  });
});

it('stays afloat when a vertical quarry wall blocks a bow over deep water', () => {
  const sea: WorldQuery = { bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, elevationAt: () => -40 };
  const solver = createBuoyancy(
    spec,
    sample(() => 0),
    brig,
    sea,
  );
  expect(solver.step(1 / 30, 0, { ...input, grounded: true }).heaveM).toBeCloseTo(0);
});

describe('mass-driven loading and sampling choice', () => {
  it('balances centred cargo, lowers the loaded side, and bounds or rejects unstable loads', () => {
    const massKg = 40000;
    const props = (x: number, y: number, z: number) => cargoHydrostatics(brig, [{ x, y, z, massKg }], 65);
    const centred = props(0, 0, 0),
      bow = props(0, 0, 5),
      aft = props(0, 0, -5);
    expect(centred.cg).toEqual({ x: 0, y: 0, z: 0 });
    expect(centred.draft).toBeCloseTo(2.6 + massKg / 120000);
    expect(bow.cg.z).toBeCloseTo(1);
    expect(bow.trim).toBeLessThan(0);
    expect(aft.trim).toBeCloseTo(-bow.trim);
    expect(props(1, 0, 0).list).toBeGreaterThan(0);
    expect(props(-1, 0, 0).list).toBeLessThan(0);
    expect(props(2, 0, 14).list).toBeLessThanOrEqual(0.18);
    expect(Math.abs(props(2, 0, 14).trim)).toBeLessThanOrEqual(0.1);
    expect(props(0, 1, 0).gm).toBeLessThan(props(0, -1, 0).gm);
    expect(() => props(0, 10, 0)).toThrow(RangeError);
    expect(() => cargoHydrostatics(brig, [{ x: 0, y: 0, z: 0, massKg: brig.cargoCapacityKg + 1 }], 65)).toThrow(
      RangeError,
    );
    expect(hydrostatics(brig, 1, 65).cg.z).toBeCloseTo(0);
  });
  it('changes sample count by hull and quality while preserving the motion and hydrostatic periods', () => {
    const tuned = { ...brig, physics: { ...brig.physics, tripodQualities: ['low'] } };
    let count = 0;
    const b = createBuoyancy(
      spec,
      sample((x, z) => {
        count++;
        return 0.02 * x + 0.08 * z;
      }),
      tuned,
    );
    b.setQuality?.('low');
    const a = b.step(1 / 30, 0, input);
    expect(count).toBe(3);
    b.setQuality?.('high');
    count = 0;
    const c = b.step(1 / 30, 1 / 30, input);
    expect(count).toBe(8);
    expect(c.pitchRad).toBeCloseTo(a.pitchRad, 10);
    expect(c.rollRad).toBeCloseTo(a.rollRad, 10);
    expect(c.pos).toEqual(a.pos);
  });
});

it('matches rendered sinkage and authoritative draft change for every hull and sample layout', () => {
  for (const hull of [brig, coaster, trader])
    for (const layout of ['waterplane', 'tripod'] as const) {
      const solver = createBuoyancy(
        { ...spec, lengthM: hull.lengthM, beamM: hull.beamM },
        sample(() => 0),
        hull,
      );
      solver.setLayout?.(layout);
      const empty = solver.step(0, 0, { ...input, loadFraction: 0 }).heaveM;
      let full = empty;
      for (let tick = 0; tick < 1500; tick++)
        full = solver.step(1 / 30, tick / 30, { ...input, loadFraction: 1 }).heaveM;
      expect(empty - full).toBeCloseTo(hull.draftLoadedM - hull.draftEmptyM, 6);
      expect(empty - full).toBeCloseTo(draftAtCargoMass(hull, hull.cargoCapacityKg) - draftAtCargoMass(hull, 0), 6);
    }
});
