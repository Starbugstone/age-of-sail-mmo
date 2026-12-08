import { describe, expect, it } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { BuoyancyInput, EnvironmentState, ShipVisualSpec, WaveSampler } from '@aos/contracts';
import { MarineClimate } from './weather';
import { type Spectrum, WAVE_COUNT } from './waves';
import { createBuoyancy } from './buoyancy';
import { buildGrid } from './grid';
import { solarDirection } from './sky';
import { Track } from './wake';

const sea: EnvironmentState = { seaState: 'breeze', timeOfDayHours: 17, wind: { fromRad: 1.9, speedMs: 7 } };
function forward(w: Spectrum, px: number, pz: number, t: number) {
  let x = px,
    z = pz,
    y = 0;
  for (let i = 0; i < WAVE_COUNT; i++) {
    const j = i * 4;
    const theta = w.k[j]! * px + w.k[j + 1]! * pz - w.k[j + 2]! * t + w.k[j + 3]!;
    x += w.a[j + 1]! * Math.cos(theta);
    z += w.a[j + 2]! * Math.cos(theta);
    y += w.a[j]! * Math.sin(theta);
  }
  return { x, z, y };
}
describe('regional sea', () => {
  it('resolves the height and analytic normal at displaced world coordinates', () => {
    for (const seaState of ['calm', 'breeze', 'rough', 'storm'] as const) {
      const w = new MarineClimate({ ...sea, seaState }).waves;
      for (const t of [0, 103.75, 86399])
        for (let i = 0; i < 30; i++) {
          const p = forward(w, Math.cos(i) * 3700, Math.sin(i) * 2690, t);
          const s = w.sample(p.x, p.z, t);
          expect(Math.abs(s.height - p.y)).toBeLessThan(0.001);
          const nx = (w.heightAt(p.x - 0.02, p.z, t) - w.heightAt(p.x + 0.02, p.z, t)) / 0.04;
          const nz = (w.heightAt(p.x, p.z - 0.02, t) - w.heightAt(p.x, p.z + 0.02, t)) / 0.04;
          expect(s.normal.x / s.normal.y).toBeCloseTo(nx, 3);
          expect(s.normal.z / s.normal.y).toBeCloseTo(nz, 3);
        }
    }
  });
  it('reuses the full sample and preserves it across height-only hull probes', () => {
    const w = new MarineClimate(sea).waves;
    const borrowed = w.sample(27, -13, 30);
    const saved = structuredClone(borrowed);
    expect(w.heightAt(27, -13, 30)).toBe(saved.height);
    w.heightAt(110, 63, 54);
    expect(borrowed).toEqual(saved);
    const normal = borrowed.normal;
    expect(w.sample(110, 63, 54)).toBe(borrowed);
    expect(borrowed.normal).toBe(normal);
    expect(borrowed.height).not.toBe(saved.height);
  });
  it('keeps the height variance and worst aligned horizontal compression bounded for any wind heading', () => {
    for (const seaState of ['calm', 'breeze', 'rough', 'storm'] as const) {
      for (let heading = 0; heading < 360; heading += 15) {
        const c = new MarineClimate({ ...sea, seaState, wind: { ...sea.wind, fromRad: (heading * Math.PI) / 180 } });
        const w = c.waves;
        let energy = 0,
          xx = 0,
          xz = 0,
          zz = 0;
        for (let j = 0; j < w.a.length; j += 4) {
          energy += w.a[j]! ** 2 / 2;
          xx += w.a[j + 1]! * w.k[j]!;
          xz += w.a[j + 1]! * w.k[j + 1]!;
          zz += w.a[j + 2]! * w.k[j + 1]!;
        }
        expect(4 * Math.sqrt(energy)).toBeCloseTo(c.weather.significantHeightM, 8);
        expect((xx + zz + Math.hypot(xx - zz, 2 * xz)) / 2).toBeLessThanOrEqual(0.43000001);
      }
    }
  });
  it('preserves physical phase across clock rebases and the largest URL start time', () => {
    const w = new MarineClimate(sea).waves;
    for (const t of [1023.999, 1024, 1024.001, 999999.93, 1000000]) {
      const local = w.shaderTime(t);
      expect(local).toBeGreaterThanOrEqual(0);
      expect(local).toBeLessThan(1024);
      for (let j = 0; j < w.k.length; j += 4) {
        const worldPhase = 1572 * w.k[j]! - 2683 * w.k[j + 1]!;
        expect(Math.sin(worldPhase + w.shaderK[j + 3]! - local * w.k[j + 2]!)).toBeCloseTo(
          Math.sin(worldPhase + w.k[j + 3]! - t * w.k[j + 2]!),
          8,
        );
      }
    }
  });
  it('crossfades revisions on lab time, including interrupted blends and a changed seed', () => {
    const c = new MarineClimate(sea);
    c.advance(70);
    const start = structuredClone(c.waves.sample(1400, -1920, 70));
    c.set({ ...sea, seaState: 'storm' }, false, 22);
    expect(c.waves.sample(1400, -1920, 70)).toEqual(start);
    c.advance(77);
    expect(c.weather.precipitation).toBeCloseTo(0.455);
    const mid = structuredClone(c.waves.sample(1400, -1920, 77));
    c.set({ ...sea, seaState: 'rough' });
    expect(c.waves.sample(1400, -1920, 77)).toEqual(mid);
    c.advance(1000);
    expect(c.weather.precipitation).toBeCloseTo(0.08);
  });
  it('has a western sunset at 19 h and an eastern sunrise at 6 h', () => {
    const d = new Vector3();
    solarDirection(19, d);
    expect(d.x).toBeLessThan(-0.9);
    expect(d.y).toBeCloseTo(0);
    solarDirection(19.2, d);
    expect(d.y).toBeLessThan(0);
    solarDirection(6, d);
    expect(d.x).toBeGreaterThan(0.9);
    expect(d.y).toBeCloseTo(0);
  });
  it('has concentric, connected surfaces with exactly one outer boundary', () => {
    for (const q of ['low', 'medium', 'high'] as const) {
      const { positions, indices } = buildGrid(q);
      const n = positions.length / 3,
        edges = new Map<number, number>();
      for (let i = 0; i < indices.length; i += 3)
        for (let j = 0; j < 3; j++) {
          const a = indices[i + j]!,
            b = indices[i + ((j + 1) % 3)]!,
            key = Math.min(a, b) * n + Math.max(a, b);
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      const outerRadius = Math.hypot(positions[n * 3 - 3]!, positions[n * 3 - 1]!);
      let bad = 0;
      for (const [key, count] of edges) {
        if (count === 2) continue;
        const i = key % n;
        if (count !== 1 || Math.abs(Math.hypot(positions[i * 3]!, positions[i * 3 + 2]!) - outerRadius) > 0.0001) bad++;
      }
      expect(bad).toBe(0);
    }
  });
  it('keeps full wave displacement across the hull footprint and filters progressively coarser rings', () => {
    for (const preset of ['low', 'medium', 'high'] as const) {
      const { positions } = buildGrid(preset);
      let previous = 0;
      for (let i = 0; i < positions.length; i += 3) {
        const radius = Math.hypot(positions[i]!, positions[i + 2]!);
        const spacing = positions[i + 1]!;
        if (radius <= 24 && spacing !== 0) throw Error('Filtered wave band inside the hull footprint');
        if (spacing < previous) throw Error('Wave filter spacing decreased between rings');
        previous = spacing;
      }
      expect(previous).toBeGreaterThan(104);
    }
  });
  it('keeps emitted stern positions anchored after the helm turns', () => {
    const pos = { x: 11, z: 75 };
    let h = 0;
    const t = new Track({ position: () => pos, headingRad: () => h, speedMs: () => 3, lengthM: 30, beamM: 8 });
    t.record(10);
    pos.x += 8;
    h = Math.PI / 2;
    t.record(11);
    expect(t.x[0]).toBe(11);
    expect(t.z[0]).toBeCloseTo(60.6);
    expect(t.heading[0]).toBe(0);
    expect(t.x[1]).toBeCloseTo(4.6);
    expect(t.z[1]).toBe(75);
  });
});

const spec: ShipVisualSpec = {
  id: 'test',
  lengthM: 20,
  beamM: 5,
  anchors: {},
  buoyancyPoints: [
    { x: -2, y: 0, z: -8 },
    { x: 2, y: 0, z: -7 },
    { x: 1, y: 0, z: 9 },
    { x: -1, y: 0, z: 6 },
  ],
};
const input: BuoyancyInput = { pos: { x: 12, z: 3 }, headingRad: 0, speedMs: 1, windHeelRad: 0, loadFraction: 0.5 };
describe('waterline fit', () => {
  it('fits a sloped plane under a rotated asymmetric hull and sinks by its cargo draft range', () => {
    const sampler: WaveSampler = { sample: (x, z) => ({ height: x * 0.08 - z * 0.02, normal: { x: 0, y: 1, z: 0 } }) };
    const solver = createBuoyancy(spec, sampler, 1.3);
    const pose = solver.step(0, 0, { ...input, headingRad: Math.PI / 2 });
    expect(pose.pitchRad).toBeCloseTo(Math.atan(0.08));
    expect(pose.rollRad).toBeCloseTo(-Math.atan(0.02));
    expect(pose.heaveM).toBeCloseTo(0.9);
    expect(pose.pos).toEqual(input.pos);
    solver.reset();
    expect(solver.step(0, 0, { ...input, loadFraction: 1 }).heaveM).toBeCloseTo(0.25);
  });
  it('preserves bounded motion after a long frame and damps consistently across frame rates', () => {
    const sampler: WaveSampler = { sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) };
    function roll(hz: number) {
      const s = createBuoyancy(spec, sampler);
      s.step(0, 0, input);
      let r = 0;
      for (let i = 0; i < hz; i++) r = s.step(1 / hz, i / hz, { ...input, windHeelRad: 1.2 }).rollRad;
      expect(s.step(100, 101, { ...input, windHeelRad: 4 }).rollRad).toBeLessThanOrEqual(0.46);
      return r;
    }
    expect(roll(12)).toBeCloseTo(roll(144), 9);
  });
});
