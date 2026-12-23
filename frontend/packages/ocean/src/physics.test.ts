import { sprayStrength } from './wakeGeometry';
import { SwellSpread, windElevation, swellElevation } from './waves';
import { BEAUFORT_MIN_MS, draftAtCargoMass, knotsToMs } from '@aos/contracts';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import type { BuoyancyInput, ShipVisualSpec, Vec3, WaveSampler, WorldQuery } from '@aos/contracts';
import voyage from '@shared/data/sailing/voyage.json';
import brig from '@shared/data/ships/hero-merchant.json';
import coaster from '@shared/data/ships/lateen-coaster.json';
import trader from '@shared/data/ships/three-mast-trader.json';
import { createBuoyancy, cargoHydrostatics, hydrostatics, waterplane } from './buoyancy';
import { PhaseAtlas, finiteWaveNumber, phaseCacheSlot, shoaling } from './dispersion';
import { gridEdge, gridMaxEdge } from './grid';
import { createOcean } from './ocean';
import { createEnvironment } from './sky';
import { MarineClimate } from './weather';

const exportedShips = import.meta.glob<ShipVisualSpec>('../../ships/src/specs/*.json', {
  eager: true,
  import: 'default',
});
const brigVisual = Object.values(exportedShips).find((s) => s.id === brig.id)!;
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
  it('carries a brig up and down the swell on a Force 5 beam reach', () => {
    const headingRad = (277 * Math.PI) / 180;
    const speedMs = knotsToMs(12.4);
    const wind = { fromRad: Math.PI, speedMs: knotsToMs(19.4) };
    const { waves } = new MarineClimate({ seaState: 'breeze', wind, timeOfDayHours: 15 });
    // Six seconds to settle, then one minute at constant chart speed without wind heel.
    const frames = 60 * 30;
    const solver = createBuoyancy(brigVisual, waves, brig);
    let pitch = 0,
      heave = 0,
      roll = 0;
    for (let frame = -180; frame < frames; frame++) {
      const t = frame / 30;
      const distance = speedMs * voyage.groundScale * t;
      const pos = { x: distance * Math.sin(headingRad), z: distance * Math.cos(headingRad) };
      waves.footprint.set('medium', pos.x, pos.z, pos.x + 64, 15, pos.z + 12, 0.0012);
      const pose = solver.step(1 / 30, 100 + t, { ...input, pos, headingRad, speedMs });
      if (frame < 0) continue;
      pitch += pose.pitchRad ** 2;
      heave += pose.heaveM ** 2;
      roll += pose.rollRad ** 2;
    }
    const rmsDegrees = (sum: number) => (Math.sqrt(sum / frames) * 180) / Math.PI;
    expect(Math.sqrt(heave / frames)).toBeGreaterThan(0.6);
    expect(rmsDegrees(pitch)).toBeGreaterThan(2);
    expect(rmsDegrees(roll)).toBeGreaterThan(5);
    expect(rmsDegrees(roll)).toBeLessThan(8);
  });

  it.each([0, 1])('shares the eight existing wave heights at rest, independently of load %s', (loadFraction) => {
    let queries = 0;
    const waves = sample((x, z, t) => {
      queries++;
      return 0.01 * x - 0.02 * z + t / 10;
    });
    const solver = createBuoyancy(brigVisual, waves, brig);
    const heights: number[] = [];
    const stopped = { ...input, headingRad: Math.PI / 2, pos: { x: 16, z: -13 }, loadFraction };
    const pose = solver.step(0, 7, stopped, heights);
    expect(queries).toBe(8);
    expect(heights).toHaveLength(8);
    brigVisual.buoyancyPoints.forEach(({ x, z }, i) => {
      expect(heights[i]).toBeCloseTo(0.01 * (16 + z) - 0.02 * (-13 - x) + 0.7, 10);
    });
    expect(pose).toEqual(createBuoyancy(brigVisual, waves, brig).step(0, 7, stopped));
    expect(Math.sign(pose.heaveM - 1.12)).toBe(loadFraction ? -1 : 1);
    solver.setLayout!('tripod');
    queries = 0;
    solver.step(0, 7, stopped, heights);
    expect(queries).toBe(3);
    expect(heights).toEqual([]);
    solver.setLayout!('waterplane');
    solver.reset();
    solver.step(0, 7, { ...stopped, pos: { x: 116, z: -13 } }, heights);
    const { x, z } = brigVisual.buoyancyPoints[0]!;
    expect(heights[0]).toBeCloseTo(2.12 + 0.01 * z + 0.02 * x, 10);
  });

  it('refits each paused hull only when the sea is replaced instantly', () => {
    const calm = { seaState: 'calm', timeOfDayHours: 12, wind: { fromRad: 1.7, speedMs: 2 } } as const;
    const storm = { ...calm, seaState: 'storm', wind: { fromRad: 2.4, speedMs: 15 } } as const;
    for (const hull of Object.values(exportedShips)) {
      const climate = new MarineClimate(calm);
      climate.advance(40);
      const pose = { ...input, pos: { x: 550, z: -1470 } };
      const solver = createBuoyancy(hull, climate.waves);
      const before = solver.step(0, 40, pose);
      climate.set(storm, true);
      const after = solver.step(0, 40, pose);
      expect(after).toEqual(createBuoyancy(hull, climate.waves).step(0, 40, pose));
      expect(Math.abs(after.heaveM - before.heaveM) + Math.abs(after.rollRad - before.rollRad)).toBeGreaterThan(0.01);
      // Build some momentum. Reapplying the same preset, changing the hour,
      // or starting a continuous transition must leave that momentum intact.
      const moving = solver.step(0.1, 40.1, pose);
      climate.set({ ...storm, timeOfDayHours: 17 }, true);
      expect(solver.step(0, 40.1, pose)).toEqual(moving);
      climate.set(calm);
      expect(solver.step(0, 40.1, pose)).toEqual(moving);
    }
  });

  it('fits a paused reset and subsequent unrendered steps to the sea at the new position', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const wind = { fromRad: (244 * Math.PI) / 180, speedMs: 16 };
    const environment = createEnvironment(scene, { initial: { seaState: 'storm', wind, timeOfDayHours: 16 } });
    const ocean = createOcean(scene, { environment });
    try {
      const focus = new Vector3(0, 0, -180);
      const camera = new ArcRotateCamera('orbit', -Math.PI / 2, 1.2, 65, focus, scene);
      const ctx = { focus, camera, dtSec: 0, timeSec: 40 };
      const solver = createBuoyancy(brigVisual, ocean.sampler, brig);
      ocean.update(ctx);
      solver.step(0, 40, { ...input, pos: focus });
      solver.reset();

      const spawn = { ...input, pos: { x: 0, z: -1470 }, headingRad: 0.07516, loadFraction: 0 };
      ocean.advance(40, spawn.pos);
      const first = solver.step(0, 40, spawn);
      focus.z = spawn.pos.z;
      ocean.update(ctx);
      const fresh = createBuoyancy(brigVisual, ocean.sampler, brig).step(0, 40, spawn);
      expect(first).toEqual(fresh);
      expect(solver.step(0, 40, spawn)).toEqual(fresh);

      // Advance several slices without updating the camera or drawing the sea.
      const fp = environment.optics.climate.waves.footprint;
      const eye = { ...fp.eye };
      const lod = { ...fp.lod };
      ocean.setQuality('low');
      for (let i = 1; i <= 600; i++) {
        const pos = { x: i, z: spawn.pos.z + i };
        ocean.advance(40 + i / 30, pos);
        expect(fp.x).toBe(pos.x);
        expect(fp.z).toBe(pos.z);
      }
      expect(fp.spacing(fp.x, fp.z)).toBe(gridEdge('low'));
      expect(fp.spacing(fp.x - 100, fp.z)).toBe(gridMaxEdge('low'));
      expect(fp.eye).toEqual(eye);
      expect(fp.lod.z).toBe(lod.z);
      expect(fp.lod.w).toBe(lod.w);
    } finally {
      ocean.dispose();
      environment.dispose();
      engine.dispose();
    }
  });

  it(
    'carries a fast brig over a growing swell without losing the depth limit in sheltered water',
    { timeout: 30_000, tags: 'slow' },
    () => {
      // Hold the track and wind heel of the 18 kn reach fixed to isolate wave motion.
      const speedMs = 6;
      let previousHeave = 0,
        previousPitch = 0;
      for (const observed of [...BEAUFORT_MIN_MS, knotsToMs(18)].sort((a, b) => a - b)) {
        const wind = { fromRad: 1.5 * Math.PI, speedMs: observed };
        const { waves } = new MarineClimate({ seaState: 'breeze', wind, timeOfDayHours: 12 });
        const solver = createBuoyancy(brigVisual, waves, brig);
        const windHeelRad = 0.205;
        const ticks = 120 * 30;
        let avg = 0,
          square = 0,
          roll = 0,
          pitch = 0,
          maxRoll = 0;
        for (let i = -10 * 30; i < ticks; i++) {
          const t = i / 30;
          const pos = { x: 0, z: t * voyage.groundScale * speedMs };
          const pose = solver.step(1 / 30, t, { ...input, pos, loadFraction: 0, speedMs, windHeelRad });
          if (i < 0) continue;
          avg += pose.heaveM / ticks;
          square += pose.heaveM ** 2 / ticks;
          pitch += pose.pitchRad ** 2 / ticks;
          roll += pose.rollRad / ticks;
          maxRoll = Math.max(maxRoll, Math.abs(pose.rollRad));
        }
        const heave = Math.sqrt(square - avg * avg);
        expect(heave).toBeGreaterThan(previousHeave);
        expect(pitch).toBeGreaterThan(previousPitch);
        previousPitch = pitch;
        expect(maxRoll).toBeLessThan(0.46);
        if (observed === knotsToMs(18)) {
          expect(roll).toBeGreaterThan(0.18);
          expect(heave).toBeGreaterThan(0.65);
        }
        previousHeave = heave;
        // The deep-water target must still break down over a four-metre shoal.
        waves.depthAt = () => 4;
        for (let i = 0; i < 120; i++) expect(Math.abs(waves.heightAt(0, 0, i))).toBeLessThan(4 * 0.4);
      }
    },
  );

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
    expect(solve(6, 0.28)).toBeLessThan(-0.15);
    expect(solve(6, 0.28)).toBeLessThan(solve(2, 0.28));
    expect(solve(80, 1)).toBeCloseTo(-0.18);
  });
  it('swings only the visible bow in crossing waves, preserving the helm and quiet modes', () => {
    const solver = createBuoyancy(
      spec,
      sample((x, z, t) => x * z * Math.sin(t) * 0.12),
      brig,
    );
    const moving = { ...input, waveYaw: true, speedMs: 5 };
    const samples = Array.from({ length: 360 }, (_, i) => solver.step(1 / 30, i / 30, moving));
    const offsets = samples.map((p) => p.waveYawRad!);
    expect(Math.max(...offsets)).toBeGreaterThan(0.01);
    expect(Math.min(...offsets)).toBeLessThan(-0.01);
    expect(samples.every((p) => p.headingRad === input.headingRad && Math.abs(p.waveYawRad!) <= 0.032)).toBe(true);
    expect(solver.step(0, 12, { ...moving, waveYaw: false }).waveYawRad).toBeCloseTo(0);
    expect(solver.step(1 / 30, 13, { ...moving, grounded: true }).waveYawRad).toBeCloseTo(0);
    const slope = createBuoyancy(
      spec,
      sample((x) => x * 0.2),
      brig,
    );
    expect(slope.step(0, 0, moving).waveYawRad).toBeCloseTo(0);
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
  it('gives a crest under the bow more leverage under way, with no heave or heel from speed alone', () => {
    const solver = createBuoyancy(
      spec,
      sample((_x, z) => (z > 10 ? 1 : 0)),
      brig,
    );
    const initialPose = (speedMs: number, grounded = false) => {
      solver.reset();
      return solver.step(0, 0, { ...input, speedMs, grounded });
    };
    const still = initialPose(0);
    const sailing = initialPose(5);
    expect(sailing.pitchRad).toBeGreaterThan(still.pitchRad);
    expect(sailing.heaveM).toBeCloseTo(still.heaveM, 10);
    expect(sailing.rollRad).toBeCloseTo(still.rollRad, 10);
    expect(initialPose(5, true).pitchRad).toBeCloseTo(still.pitchRad, 10);
  });

  it('transfers only a changing wave slope into heave and forgets it on reset', () => {
    const solver = createBuoyancy(
      spec,
      sample((_x, z, t) => (t > 0 ? z * 0.07 : 0)),
      brig,
    );
    const underway = { ...input, speedMs: 5.5 };
    const start = solver.step(0, 0, underway);
    let response = start;
    let rise = 0;
    for (let i = 1; i <= 30 * 20; i++) {
      response = solver.step(1 / 30, i / 30, underway);
      rise = Math.max(rise, response.heaveM - start.heaveM);
    }
    expect(rise).toBeGreaterThan(0.08);
    expect(response.heaveM).toBeCloseTo(start.heaveM, 4);
    solver.reset();
    expect(solver.step(0, 0, underway)).toEqual(start);
  });

  it('carries the bow over short oncoming crests without jolting the whole brig', () => {
    const ship = brigVisual;
    const wind = { fromRad: (244 * Math.PI) / 180, speedMs: 16 };
    const { waves, weather } = new MarineClimate({ seaState: 'storm', wind, timeOfDayHours: 16 }, 1805);
    const solver = createBuoyancy(ship, waves, brig);
    const headingRad = weather.swellToRad + Math.PI;
    const s = Math.sin(headingRad),
      c = Math.cos(headingRad);
    const speedMs = 4.5;
    const bow = Math.max(...ship.buoyancyPoints.map((p) => p.z));
    const liftEmpty = 0.5 * (brig.draftLoadedM - brig.draftEmptyM);
    let pitch = 0,
      rate = 0,
      bowError = 0,
      acceleration = 0,
      count = 0;
    for (let i = 0; i < 40 * 30; i++) {
      const t = 40 + i / 30;
      const distance = (i / 30) * speedMs * voyage.groundScale;
      const pos = { x: s * distance, z: -1470 + c * distance };
      waves.footprint.set('medium', pos.x, pos.z, pos.x - 60 * s, 25, pos.z - 60 * c, 0.001);
      const pose = solver.step(1 / 30, t, { ...input, pos, headingRad, speedMs, loadFraction: 0 });
      const nextRate = (pose.pitchRad - pitch) * 30;
      if (i >= 6 * 30) {
        const height = pose.heaveM - liftEmpty + bow * Math.sin(pose.pitchRad);
        bowError += (height - waves.heightAt(pos.x + s * bow, pos.z + c * bow, t)) ** 2;
        acceleration += ((nextRate - rate) * 30) ** 2;
        count++;
      }
      rate = nextRate;
      pitch = pose.pitchRad;
    }
    // Measure both together. Freezing the pitch or snapping to the surface
    // should not pass by scoring well on one of the two.
    expect(Math.sqrt(acceleration / count)).toBeLessThan(0.68);
    expect(Math.sqrt(bowError / count)).toBeLessThan(1.82);
  });

  it('limits bow error and angular acceleration as a loaded brig overtakes storm swell at 30 and 120 Hz', () => {
    const ship = brigVisual;
    const bow = Math.max(...ship.buoyancyPoints.map((p) => p.z));
    const wind = { fromRad: (244 * Math.PI) / 180, speedMs: 16 };
    const { waves, weather } = new MarineClimate({ seaState: 'storm', wind, timeOfDayHours: 16 }, 1805);
    const headingRad = weather.swellToRad;
    // Prescribe the same chart track at both frame rates, including voyage compression.
    const speedMs = 4.5;
    const groundSpeed = speedMs * voyage.groundScale;
    const along = (distance: number) => ({
      x: distance * Math.sin(headingRad),
      z: -1470 + distance * Math.cos(headingRad),
    });
    const replay = (hz: number) => {
      const solver = createBuoyancy(ship, waves, brig);
      const poses = [];
      for (let i = 0; i < 20 * hz; i++) {
        const pos = along((groundSpeed * i) / hz);
        const pose = solver.step(1 / hz, 40 + i / hz, { ...input, pos, headingRad, speedMs, loadFraction: 1 });
        if (i % (hz / 30) === 0) poses.push(pose);
      }
      return poses;
    };
    const poses = replay(30);
    const reference = replay(120);
    let bowError = 0,
      acceleration = 0,
      maxHeight = 0,
      maxAngle = 0;
    // Discard initial settling. Check an independent centreline point between
    // the two forward probes, removing the full-load draft displacement.
    const start = 6 * 30;
    for (let i = start; i < poses.length; i++) {
      const pose = poses[i]!,
        ref = reference[i]!;
      const { x, z } = along((groundSpeed * i) / 30 + bow);
      const y = pose.heaveM + (brig.draftLoadedM - brig.draftEmptyM) / 2 + bow * Math.sin(pose.pitchRad);
      bowError += (y - waves.heightAt(x, z, 40 + i / 30)) ** 2;
      maxHeight = Math.max(maxHeight, Math.abs(pose.heaveM - ref.heaveM));
      for (const axis of ['pitchRad', 'rollRad'] as const) {
        maxAngle = Math.max(maxAngle, Math.abs(pose[axis] - ref[axis]));
        acceleration += ((pose[axis] - 2 * poses[i - 1]![axis] + poses[i - 2]![axis]) * 30 ** 2) ** 2;
      }
    }
    expect(Math.sqrt(bowError / (poses.length - start))).toBeLessThan(1.4);
    expect(Math.sqrt(acceleration / (poses.length - start))).toBeLessThan(0.35);
    expect(maxHeight).toBeLessThan(0.004);
    expect(maxAngle).toBeLessThan(0.0004);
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
  it('supports a tilted keel on terrain but never on a jetty deck above deep water', () => {
    // At this heel the port aft shoulder moves just beyond the 4 m half-beam.
    const shoulder = (x: number, z: number) => x < -4.1 && z < -10;
    const world: WorldQuery = {
      bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
      elevationAt: () => -10,
      obstructionAt: (x, z) => (shoulder(x, z) ? 1.65 : -Infinity),
    };
    const loaded = { ...input, loadFraction: 1, windHeelRad: 0.055 };
    const sea = sample(() => 0);
    const solver = createBuoyancy(spec, sea, brig, world);
    expect(solver.step(0, 0, { ...loaded, windHeelRad: 0 }).heaveM).toBeCloseTo(-0.5, 10);
    for (let i = 1; i <= 180; i++) expect(solver.step(1 / 30, i / 30, loaded).heaveM).toBeCloseTo(-0.5, 10);

    const bank = createBuoyancy(spec, sea, brig, {
      ...world,
      elevationAt: (x, z) => (shoulder(x, z) ? -3 : -10),
    });
    const roll = loaded.windHeelRad;
    expect(bank.step(0, 0, loaded).heaveM).toBeCloseTo(3.1 * Math.cos(roll) - 4 * Math.sin(roll) - 3, 10);
  });

  it('settles continuously as a grounded pivot crosses the support threshold at 30, 60 and 120 Hz', () => {
    const grounded = { ...input, loadFraction: 1, grounded: true };
    const replay = (hz: number) => {
      // Cala, frames 1222–1223. Reproduce the effective floor with a level keel.
      let floor = -0.62506;
      const world: WorldQuery = {
        bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
        elevationAt: () => floor - 3.1,
      };
      const solver = createBuoyancy(
        spec,
        sample(() => 0.244),
        brig,
        world,
      );
      const start = solver.step(0, 0, grounded);
      expect(start.heaveM).toBeCloseTo(-0.256, 10);
      floor = -0.6186;
      const heights = [];
      let previous = start;
      for (let i = 1; i <= hz; i++) {
        const pose = solver.step(1 / hz, i / hz, grounded);
        expect(previous.heaveM - pose.heaveM).toBeLessThanOrEqual(0.6 / hz + 1e-10);
        expect(pose.heaveM).toBeLessThanOrEqual(previous.heaveM);
        expect(solver.step(0, i / hz, grounded)).toEqual(pose);
        if (i % (hz / 30) === 0) heights.push(pose.heaveM);
        previous = pose;
      }
      expect(previous.heaveM).toBeCloseTo(floor, 10);
      floor = -0.1;
      expect(solver.step(1 / hz, 1 + 1 / hz, grounded).heaveM).toBeCloseTo(floor, 10);
      floor = -0.6;
      solver.reset();
      expect(solver.step(0, 0, grounded).heaveM).toBeCloseTo(floor, 10);
      return heights;
    };
    const reference = replay(30);
    for (const hz of [60, 120]) replay(hz).forEach((h, i) => expect(h).toBeCloseTo(reference[i]!, 8));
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

  it('leaves no spring kick when the bed gives way to water at the same height', () => {
    let bed = -3.2;
    const world: WorldQuery = { bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 }, elevationAt: () => bed };
    const solver = createBuoyancy(
      spec,
      sample(() => 0.4),
      brig,
      world,
    );
    const loaded = { ...input, loadFraction: 1 };
    const grounded = solver.step(0, 0, { ...loaded, grounded: true });
    expect(grounded.heaveM).toBeCloseTo(-0.1, 10);
    bed = -50;
    for (let i = 1; i <= 30; i++) expect(solver.step(1 / 30, i / 30, loaded).heaveM).toBeCloseTo(grounded.heaveM, 10);
  });
});

describe('stationary finite-depth waves', () => {
  it('takes a table built elsewhere, whatever the position of the patch', () => {
    const bed = (x: number, z: number) =>
      14 + 9 * Math.sin(x / 90) + 6 * Math.cos(z / 70) - 12 * Math.exp(-(x * x) / 9e4);
    const [x0, z0] = [-4096, 2048];
    const bounds = { minX: x0, minZ: z0, maxX: x0 + 2048, maxZ: z0 + 2048 };
    const here = new PhaseAtlas(bounds, (x, z) => bed(x - x0, z - z0));
    const worker = new PhaseAtlas({ minX: 0, minZ: 0, maxX: 2048, maxZ: 2048 }, bed);
    expect(worker.data).toEqual(here.data);
    const never = () => {
      throw new Error('The table was built twice');
    };
    const ready = new PhaseAtlas(bounds, never, undefined, worker.data);
    const [a, b] = [new Float64Array(12), new Float64Array(12)];
    expect(ready.sample(x0 + 700, z0 + 311, a)).toBe(here.sample(x0 + 700, z0 + 311, b));
    expect(a).toEqual(b);
  });

  it('shelters an enclosed bay continuously without damping open water or rotating phase', () => {
    const bounds = { minX: -800, minZ: -800, maxX: 800, maxZ: 800 };
    const depth = (x: number, z: number) => (Math.hypot(x, z) > 75 && Math.hypot(x, z) < 195 && z > -90 ? -10 : 80);
    const atlas = new PhaseAtlas(bounds, depth, 129);
    const phases = new Float64Array(12);
    expect(atlas.sample(-600, 0, phases)).toBe(1);
    const shelter = atlas.sample(0, 0, phases);
    // Land all round but for one mouth: a tenth of the sea at least, and no more than ripples.
    expect(shelter).toBeGreaterThan(0.05);
    expect(shelter).toBeLessThan(0.3);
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
    expect(rms(0)).toBeLessThan(0.3 * exposed);
    expect(rms(0)).toBeGreaterThan(0.02 * exposed);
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
      // The strips of the wind sea hold the shelter and openness of the coast instead (dispersion.ts).
      for (let band = 0; band < 4; band++) {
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
