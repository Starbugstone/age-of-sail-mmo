import { describe, expect, it } from 'vitest';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { BuoyancyInput, EnvironmentState, ShipVisualSpec, WaveSampler } from '@aos/contracts';
import { BEAUFORT_MIN_MS, knotsToMs, sailingWindMs } from '@aos/contracts';
import { MarineClimate, wavesAtSailingWind } from './weather';
import { Spectrum, SwellSpread, WAVE_COUNT, windElevation, swellElevation } from './waves';
import { createBuoyancy } from './buoyancy';
import { buildGrid } from './grid';
import { solarDirection } from './sky';
import { Track } from './wake';
import { waterFragment } from './waterShader';
import {
  bowRise,
  bowToTrail,
  kelvinSpread,
  surfRadiansPerMetre,
  surfRadiansPerSecond,
  wakeTexelM,
  waterline,
} from './wakeGeometry';

const sea: EnvironmentState = { seaState: 'breeze', timeOfDayHours: 17, wind: { fromRad: 1.9, speedMs: 7 } };
function forward(w: Spectrum, px: number, pz: number, t: number) {
  const spread = new SwellSpread().set(px, pz, t);
  let x = px,
    z = pz,
    y = 0;
  for (let i = 0; i < WAVE_COUNT; i++) {
    const j = i * 4;
    const bentX = i < 4 ? px + spread.x : px;
    const bentZ = i < 4 ? pz + spread.z : pz;
    const theta = w.k[j]! * bentX + w.k[j + 1]! * bentZ - w.k[j + 2]! * t + w.k[j + 3]!;
    x += w.a[3 * i + 1]! * Math.cos(theta);
    z += w.a[3 * i + 2]! * Math.cos(theta);
    y +=
      w.a[3 * i]! *
      (i < 4
        ? swellElevation(Math.sin(theta), w.a[3 * i]! * Math.hypot(w.k[j]!, w.k[j + 1]!))
        : windElevation(Math.sin(theta), Math.cos(theta)));
  }
  return { x, z, y };
}
describe('regional sea', () => {
  it('resolves the height and analytic normal at displaced world coordinates', () => {
    for (const speedMs of [0, 7, 12, 16, 25, 33]) {
      const w = new MarineClimate({ ...sea, wind: { ...sea.wind, speedMs } }).waves;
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
    for (const speedMs of BEAUFORT_MIN_MS) {
      for (const heading of [...Array.from({ length: 24 }, (_, i) => 15 * i), 143]) {
        const c = new MarineClimate({ ...sea, wind: { speedMs, fromRad: (heading * Math.PI) / 180 } });
        const w = c.waves;
        let energy = 0,
          xx = 0,
          xz = 0,
          zz = 0;
        for (let i = 0; i < WAVE_COUNT; i++) {
          const j = 4 * i;
          energy += w.a[3 * i]! ** 2 / 2;
          xx += w.a[3 * i + 1]! * w.k[j]!;
          xz += w.a[3 * i + 1]! * w.k[j + 1]!;
          zz += w.a[3 * i + 2]! * w.k[j + 1]!;
        }
        const wind = w.a.filter((_, n) => n >= 12 && n % 3 === 0).map((a) => a * a);
        expect(Math.max(...wind) / wind.reduce((a, b) => a + b, 0)).toBeLessThan(0.35);
        expect(4 * Math.sqrt(energy)).toBeCloseTo(c.weather.significantHeightM, 8);
        expect((xx + zz + Math.hypot(xx - zz, 2 * xz)) / 2).toBeLessThanOrEqual(0.43000001);
      }
    }
  });
  it('builds continuously across every force and caps the most severe seas', () => {
    let last = wavesAtSailingWind(0);
    for (const speed of BEAUFORT_MIN_MS.slice(1)) {
      const next = wavesAtSailingWind(speed);
      const left = wavesAtSailingWind(speed - 1e-6);
      for (const key of ['significantHeightM', 'peakPeriodSec', 'breaking', 'windSeaFraction'] as const) {
        expect(next[key]).toBeGreaterThan(last[key]);
        expect(left[key]).toBeCloseTo(next[key], 5);
      }
      last = next;
    }
    expect(wavesAtSailingWind(60)).toEqual(last);
  });
  it('uses the sailing boost once while leaving the reported wind alone', () => {
    const at = (kn: number) => new MarineClimate({ ...sea, wind: { ...sea.wind, speedMs: knotsToMs(kn) } });
    for (const kn of [0, 2, 4, 8, 12, 16, 18, 24, 35, 45, 55, 65]) {
      const climate = at(kn);
      expect(climate.windSpeedMs).toBe(knotsToMs(kn));
      expect(climate.weather).toMatchObject(wavesAtSailingWind(sailingWindMs(knotsToMs(kn))));
    }
    expect(at(0).weather.significantHeightM).toBeCloseTo(0.79, 2);
    expect(at(8).weather.significantHeightM).toBeCloseTo(1.96, 2);
    expect(at(18).weather.significantHeightM).toBeCloseTo(4.53, 2);
    expect(at(35).weather.significantHeightM).toBeCloseTo(6.54, 2);
  });
  it('builds short wind waves without draining the swell or restarting wave phase', () => {
    const climate = new MarineClimate({ ...sea, wind: { ...sea.wind, speedMs: 0 } });
    const w = climate.waves;
    const phase = w.k.slice();
    const variance = (first: number) =>
      w.a.reduce((sum, a, i) => (i >= first * 3 && i % 3 === 0 ? sum + (a * a) / 2 : sum), 0);
    // Even still weather supplies the light breeze used for sail drive.
    let previous = variance(4);
    let swell = variance(0) - previous;
    expect(previous).toBeGreaterThan(0);
    let breaking = climate.weather.breaking;
    for (const speedMs of [3, 8, 18]) {
      climate.set({ ...sea, wind: { ...sea.wind, speedMs } });
      climate.advance(speedMs * 20);
      expect(w.k).toEqual(phase);
      const nextSwell = variance(0) - variance(4);
      expect(nextSwell).toBeGreaterThanOrEqual(swell - 1e-10);
      swell = nextSwell;
      expect(4 * Math.sqrt(variance(0))).toBeCloseTo(climate.weather.significantHeightM, 8);
      expect(variance(4)).toBeGreaterThan(previous);
      expect(climate.weather.breaking).toBeGreaterThan(breaking);
      breaking = climate.weather.breaking;
      previous = variance(4);
    }
    expect(previous / variance(0)).toBeCloseTo(climate.weather.windSeaFraction, 8);
  });
  it('removes aliased wind-wave harmonics while their longer fundamental still moves the far mesh', () => {
    const w = new MarineClimate(sea).waves;
    const i = 10; // 43 m wind wave.
    w.a.fill(0);
    w.a[3 * i] = 1;
    w.updateSamplingWeights();
    w.footprint.set('high', 0, 0, 12, 8, 24, 0.0015);
    w.k[4 * i + 3] = 0;
    expect(w.heightAt(0, 0, 0)).toBeCloseTo(windElevation(0, 1), 8);
    w.k[4 * i + 3] = -400 * w.k[4 * i]!;
    expect(w.heightAt(400, 0, 0)).toBeCloseTo(0, 8);
    w.k[4 * i + 3] = Math.PI / 2 - 400 * w.k[4 * i]!;
    expect(w.heightAt(400, 0, 0)).toBeGreaterThan(0.2);
  });
  it('retains the dominant swell out to a neighbouring ship 400 metres away', () => {
    for (const seaState of ['breeze', 'rough', 'storm'] as const) {
      const c = new MarineClimate({ ...sea, seaState });
      for (const quality of ['low', 'medium', 'high'] as const) {
        c.waves.footprint.set(quality, 0, 0, 12, 8, 24, 0.0015);
        let variance = 0;
        for (let i = 0; i < 512; i++) {
          const azimuth = i * 2.4;
          const h = c.waves.heightAt(400 * Math.cos(azimuth), 400 * Math.sin(azimuth), 3.17 * i);
          variance += (h * h) / 512;
        }
        // Half of the prescribed significant height still remains in the resolved macro bands.
        expect(4 * Math.sqrt(variance)).toBeGreaterThan(c.weather.significantHeightM * 0.5);
      }
    }
  });
  it('remains finite with no wave energy or an extreme peak period', () => {
    const w = new Spectrum();
    const weather = new MarineClimate(sea).weather;
    for (const peakPeriodSec of [0.001, 1e9])
      for (const significantHeightM of [0, 5]) {
        w.configure({ ...weather, peakPeriodSec, significantHeightM }, sea.wind, 87);
        const s = w.sample(3400, -7400, 1e6);
        expect(Number.isFinite(s.height)).toBe(true);
        expect(s.normal.y).toBeGreaterThan(0);
        if (significantHeightM === 0) expect(s.height).toBe(0);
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
          6,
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
  it('can seek and hold a long weather blend without changing the wave phases', () => {
    const target: EnvironmentState = { ...sea, seaState: 'storm', wind: { fromRad: 4.7, speedMs: 16 } };
    const running = new MarineClimate(sea);
    running.blendTo(target, 100, 60);
    for (let t = 100; t <= 130; t++) running.advance(t);
    const restored = new MarineClimate(sea);
    restored.advance(130);
    restored.blendTo(target, 100, 60);
    expect(restored.weather).toEqual(running.weather);
    expect(restored.windSpeedMs).toBeCloseTo(11.5);
    expect(restored.windFromRad).toBeCloseTo(3.3);
    const held = { ...sea, wind: { fromRad: restored.windFromRad, speedMs: restored.windSpeedMs } };
    restored.hold(held);
    restored.advance(600);
    expect(restored.weather).toEqual(running.weather);
    expect(restored.waves.sample(-3000, 1000, 600)).toEqual(running.waves.sample(-3000, 1000, 600));
    restored.blendTo(target, 600, 30);
    restored.advance(630);
    expect(restored.windSpeedMs).toBe(16);
    expect(restored.weather.precipitation).toBeCloseTo(0.91);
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
  it('covers the horizon with joined rings of consistently wound triangles', () => {
    for (const preset of ['low', 'medium', 'high'] as const) {
      const { positions, indices } = buildGrid(preset);
      const edges = new Map<string, number>();
      let area = 0,
        smallest = Infinity;
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i]!,
          b = indices[i + 1]!,
          c = indices[i + 2]!;
        const x = positions[3 * a]!,
          z = positions[3 * a + 2]!;
        const triangle =
          ((positions[3 * c]! - x) * (positions[3 * b + 2]! - z) -
            (positions[3 * b]! - x) * (positions[3 * c + 2]! - z)) /
          2;
        smallest = Math.min(smallest, triangle);
        area += triangle;
        for (const [x, y] of [
          [a, b],
          [b, c],
          [c, a],
        ] as const) {
          const key = x < y ? `${x}/${y}` : `${y}/${x}`;
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      const border = Math.max(...positions.filter((_, i) => i % 3 === 0));
      expect(smallest).toBeGreaterThan(0);
      expect(border).toBeGreaterThanOrEqual(24000);
      expect(area / (4 * border ** 2)).toBeCloseTo(1, 10);
      for (const [key, count] of edges) {
        if (count === 2) continue;
        const [a, b] = key.split('/').map(Number) as [number, number];
        const onEdge = [0, 2].some((axis) => {
          const v = positions[3 * a + axis]!;
          return v === positions[3 * b + axis] && Math.abs(v) === border;
        });
        expect(onEdge && count === 1, 'open edge ' + key).toBe(true);
      }
    }
  });
  it('holds resolved crests still through a full orbit while filtering bands smaller than a pixel', () => {
    for (const preset of ['low', 'medium', 'high'] as const) {
      const { waves } = new MarineClimate({ ...sea, seaState: 'rough' });
      const fp = waves.footprint;
      const points = [
        [-18, 8],
        [39, -26],
        [57, 48],
        [-105, 80],
        [185, -213],
      ] as const;
      const samples = () => points.map(([x, z]) => structuredClone(waves.sample(x, z, 120)));
      fp.set(preset, 0, 0, 38, 7, 0, 0.001);
      const held = samples();
      for (const radius of [38, 69, 153, 620]) {
        for (let i = 0; i < 32; i++) {
          const angle = (i * Math.PI) / 16;
          fp.set(preset, 0, 0, radius * Math.cos(angle), radius * 0.36, radius * Math.sin(angle), 0.001);
          expect(samples()).toEqual(held);
        }
      }
      fp.set(preset, 0, 0, -550, 310, 230, 0.001);
      expect(fp.spacing(17, -12)).toBeLessThan(2);
      expect(fp.spacing(400, 0)).toBeLessThan(13);
      expect(fp.spacing(1200, -1300)).toBeGreaterThan(100);
      expect(Math.abs(fp.spacing(52.001, 0) - fp.spacing(52, 0))).toBeLessThan(0.01);
      fp.set(preset, 0, 0, 600, 250, 0, 0.003);
      expect(fp.spacing(0, 0)).toBeCloseTo(1.95);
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

it('clears a submerged hull and its lamp immediately, lets its wake fade and reuses the slot on return', async () => {
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
  const { Scene } = await import('@babylonjs/core/scene');
  const { WakeField } = await import('./wake');
  const engine = new NullEngine();
  const field = new WakeField(new Scene(engine));
  let afloat = true;
  let speed = 4;
  field.add({
    afloat: () => afloat,
    position: () => ({ x: 4, z: 2 }),
    headingRad: () => 0,
    speedMs: () => speed,
    lengthM: 30,
    beamM: 8,
  });
  const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
  const checkHull = (time: number, present: boolean) => {
    field.updateContacts(0, 0, 500);
    field.paint(time, 0, 0);
    expect(field.lampCount).toBe(present ? 1 : 0);
    expect(field.sizes[0]).toBe(present ? 30 : 0);
    expect(pixels.some((value, i) => i % 4 === 1 && value > 0)).toBe(present);
  };
  try {
    field.advance(10);
    checkHull(10, true);
    afloat = false;
    checkHull(10, false);
    expect(pixels.some((value, i) => i % 4 === 0 && value > 0)).toBe(true);
    field.advance(11);
    expect(field.stats(11).samples).toBe(1);
    field.advance(30);
    checkHull(30, false);
    expect(pixels.some((value) => value > 0)).toBe(false);
    speed = 0;
    afloat = true;
    checkHull(30, true);
  } finally {
    field.dispose();
    engine.dispose();
  }
});

it('packs visible lanterns beyond the wake window and keeps contact slots stable after despawn', async () => {
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
  const { Scene } = await import('@babylonjs/core/scene');
  const { WakeField } = await import('./wake');
  const engine = new NullEngine();
  const field = new WakeField(new Scene(engine));
  const add = (x: number) =>
    field.add({
      position: () => ({ x, z: 0 }),
      headingRad: () => 0,
      speedMs: () => 0,
      lengthM: 30,
      beamM: 8,
    });
  try {
    const remove = add(600);
    add(900);
    add(1530); // Some water within reach of the lamp is still inside 1500 m visibility.
    add(1540);
    field.updateContacts(0, 0, 1500);
    expect(field.lampCount).toBe(3);
    expect(Array.from(field.lampX.slice(0, field.lampCount))).toEqual([600, 900, 1530]);
    field.paint(0, 0, 0);
    expect(field.activeBounds.z).toBeLessThan(720);
    expect(field.lampBounds.z).toBeGreaterThan(1530);
    remove();
    field.updateContacts(0, 0, 1000);
    expect(field.lampCount).toBe(1);
    expect(field.lampX[0]).toBe(900);
    expect(field.lampX.slice(1).every((x) => x > 1032)).toBe(true);
    expect(field.lampZ.slice(1).every((z) => z > 1032)).toBe(true);
    expect(field.sizes[0]).toBe(0);
    expect(field.poses[4]).toBe(900);
    field.updateContacts(0, 0, 500);
    expect(field.lampCount).toBe(0);
    for (const x of [100, 200, 300, 400, 500]) add(x);
    field.updateContacts(0, 0, 500);
    expect(field.lampCount).toBe(5);
    expect(Array.from(field.lampX.slice(0, field.lampCount))).toEqual([100, 200, 300, 400, 500]);
    for (const x of [25, 50, 75, 125, 450]) add(x);
    field.updateContacts(0, 0, 500);
    expect(field.lampCount).toBe(8);
    expect(Array.from(field.lampX).sort((a, b) => a - b)).toEqual([25, 50, 75, 100, 125, 200, 300, 400]);
    expect(field.lampBounds.z).toBeCloseTo(400 + Math.sqrt(1000));
  } finally {
    field.dispose();
    engine.dispose();
  }
});

describe('churned water (a feeding shoal)', () => {
  it('paints a ragged patch of foam into the wake mask, repaints a paused sea when it changes, and clears', async () => {
    const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
    const { Scene } = await import('@babylonjs/core/scene');
    const { WakeField, CHURN_SLOTS } = await import('./wake');
    const engine = new NullEngine();
    const field = new WakeField(new Scene(engine));
    const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
    const SIZE = 384,
      SPAN = 1440;
    const foamAt = (x: number, z: number): number => {
      const i = Math.round(((x - field.bounds.x) * SIZE) / SPAN - 0.5),
        j = Math.round(((z - field.bounds.y) * SIZE) / SPAN - 0.5);
      return pixels[4 * (j * SIZE + i)]!;
    };
    const lit = () => pixels.reduce((n, v, k) => n + (k % 4 === 0 && v > 0 ? 1 : 0), 0);
    field.paint(100, 1500, -2500);
    expect(lit()).toBe(0);
    // The clock does not move (a paused lab): only the new patch makes the mask repaint.
    field.setChurn(0, 1520, -2480, 19, 1);
    expect(field.churnCount()).toBe(1);
    field.paint(100, 1500, -2500);
    expect(foamAt(1520, -2480)).toBe(255);
    expect(foamAt(1520 + 60, -2480)).toBe(0);
    expect(foamAt(1520, -2480 - 60)).toBe(0);
    // About the patch's own area: 19 m radius at 3.75 m a texel is some 80 texels, ragged at the rim.
    expect(lit()).toBeGreaterThan(40);
    expect(lit()).toBeLessThan(160);
    // A feeding shoal contributes only surface foam.
    expect(pixels.some((v, k) => k % 4 !== 0 && v > 0)).toBe(false);
    // A small move is not worth a repaint; a real one is.
    const before = pixels.slice();
    field.setChurn(0, 1521, -2480, 19, 1);
    field.paint(100, 1500, -2500);
    expect(pixels).toEqual(before);
    field.setChurn(0, 1560, -2480, 19, 1);
    field.paint(100, 1500, -2500);
    expect(foamAt(1560, -2480)).toBe(255);
    expect(foamAt(1520 - 15, -2480)).toBe(0);
    // Bad slots and bad numbers are ignored or cleared, never painted.
    field.setChurn(CHURN_SLOTS, 1500, -2500, 19, 1);
    field.setChurn(-1, 1500, -2500, 19, 1);
    field.setChurn(1, Number.NaN, -2500, 19, 1);
    expect(field.churnCount()).toBe(1);
    field.setChurn(0, 0, 0, 0, 0);
    expect(field.churnCount()).toBe(0);
    field.paint(100, 1500, -2500);
    expect(lit()).toBe(0);
    field.dispose();
    engine.dispose();
  });
  it('keeps the bubble plume after the surface foam fades and switches the pressure train on a paused sea', async () => {
    const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
    const { Scene } = await import('@babylonjs/core/scene');
    const { WakeField } = await import('./wake');
    const engine = new NullEngine();
    const field = new WakeField(new Scene(engine));
    const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
    const painted = (channel: number) => pixels.some((value, i) => i % 4 === channel && value > 0);
    const stop = field.add({
      position: () => ({ x: 4, z: 2 }),
      headingRad: () => 0,
      speedMs: () => 4,
      lengthM: 30,
      beamM: 8,
    });
    try {
      field.advance(10);
      stop();
      for (const quality of ['high', 'low', 'medium'] as const) {
        field.setQuality(quality);
        field.paint(11, 0, 0);
        expect(painted(0)).toBe(true);
        expect(painted(2)).toBe(true);
        expect(painted(3)).toBe(quality !== 'low');
        expect(painted(1)).toBe(false);
      }
      field.paint(17, 0, 0);
      expect(painted(0)).toBe(false);
      expect(painted(2)).toBe(true);
      expect(painted(3)).toBe(false);
      field.advance(24);
      field.paint(24, 0, 0);
      expect(pixels.some((value) => value > 0)).toBe(false);
    } finally {
      field.dispose();
      engine.dispose();
    }
  });
});

describe('waterline, wake and swash geometry', () => {
  it('lets a drifting boat settle and gives a wider hull a stronger wake at the same speed', async () => {
    const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
    const { Scene } = await import('@babylonjs/core/scene');
    const { WakeField } = await import('./wake');
    const engine = new NullEngine();
    const field = new WakeField(new Scene(engine));
    const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
    let speed = 0;
    const source = {
      position: () => ({ x: 0, z: 0 }),
      headingRad: () => 0,
      speedMs: () => speed,
      lengthM: 30,
      beamM: 8,
    };
    field.add(source);
    function sample(speedMs: number, beamM = 8) {
      speed = speedMs;
      source.beamM = beamM;
      field.reset();
      field.advance(0);
      field.updateContacts(0, 0, 1500);
      field.paint(0, 0, 0);
      let foam = 0,
        pressure = 0;
      for (let k = 0; k < pixels.length; k += 4) {
        foam += pixels[k]!;
        pressure += pixels[k + 3]!;
      }
      return { contact: field.sizes[2]!, foam, pressure };
    }
    try {
      expect(sample(0.1)).toEqual({ contact: 0, foam: 0, pressure: 0 });
      const drift = sample(0.35),
        small = sample(4, 4),
        large = sample(4);
      for (const key of ['contact', 'foam', 'pressure'] as const) {
        expect(large[key]).toBeGreaterThan(0);
        expect(drift[key]).toBeLessThan(0.02 * large[key]);
      }
      expect(small.foam).toBeLessThan(large.foam);
      expect(small.pressure).toBeLessThan(large.pressure);
      expect(sample(12).contact).toBe(1);
    } finally {
      field.dispose();
      engine.dispose();
    }
  });
  const specs = import.meta.glob<ShipVisualSpec>('../../ships/src/specs/*.json', { eager: true, import: 'default' });
  it('uses the shipyard waterline and the bow-to-history distance on every hull', () => {
    expect(Object.keys(specs).length).toBeGreaterThan(0);
    for (const spec of Object.values(specs)) {
      expect(spec.anchors.bowWake!.z / spec.lengthM).toBeCloseTo(waterline.bow, 4);
      expect(spec.anchors.sternWake!.z / spec.lengthM).toBeCloseTo(waterline.stern, 4);
      expect(bowToTrail).toBeCloseTo(spec.anchors.bowWake!.z / spec.lengthM + 0.48, 4);
      expect(bowToTrail).toBeCloseTo(0.919, 3);
      for (const point of spec.buoyancyPoints) {
        const along = point.z / spec.lengthM;
        const square = (along / (along > 0 ? waterline.bow : waterline.stern)) ** 2;
        const [linear, cubic] = along > 0 ? waterline.foreTaper : waterline.aftTaper;
        const breadth = spec.beamM * (waterline.halfBeam - square * (linear + cubic * square * square));
        // build.py places the probes at 92% of the design waterline breadth.
        expect(0.92 * breadth).toBeCloseTo(Math.abs(point.x), 2);
      }
    }
  });
  it('paints straight Kelvin ridges on both sides at the bow handover and the downstream envelope', async () => {
    const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
    const { Scene } = await import('@babylonjs/core/scene');
    const { WakeField } = await import('./wake');
    const { default: voyage } = await import('@shared/data/sailing/voyage.json');
    const engine = new NullEngine(),
      field = new WakeField(new Scene(engine));
    const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
    const source = { position: () => ({ x: 0, z: 0 }), headingRad: () => 0, speedMs: () => 5, lengthM: 30, beamM: 8 };
    field.add(source);
    try {
      field.advance(0);
      for (const age of [0, 2.4]) {
        field.paint(age, 0, 0);
        const row = Math.floor((source.lengthM * waterline.trailStation - field.bounds.y) / wakeTexelM);
        for (let side = -1; side <= 1; side += 2) {
          let maximum = 0,
            centre = NaN,
            positive = 0;
          for (let i = 0; i < 384; i++) {
            const x = field.bounds.x + (i + 0.5) * wakeTexelM;
            const a = pixels[4 * (384 * row + i) + 3]!;
            if (x * side <= 0 || !a) continue;
            positive++;
            if (a > maximum) {
              maximum = a;
              centre = x;
            }
          }
          const travel = source.speedMs() * age * voyage.groundScale;
          const expected =
            side * (source.beamM * waterline.bowOffsetBeam + kelvinSpread * (bowToTrail * source.lengthM + travel));
          expect(maximum).toBeGreaterThan(0);
          expect(positive).toBeGreaterThanOrEqual(4);
          expect(Math.abs(centre - expected)).toBeLessThanOrEqual(wakeTexelM / 2);
        }
      }
    } finally {
      field.dispose();
      engine.dispose();
    }
  });
  it('holds the inside arm within the turn radius through a wrapped heading', async () => {
    const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
    const { Scene } = await import('@babylonjs/core/scene');
    const { WakeField } = await import('./wake');
    const { default: voyage } = await import('@shared/data/sailing/voyage.json');
    const engine = new NullEngine();
    const field = new WakeField(new Scene(engine));
    let heading = 2 * Math.PI - 0.1;
    const source = {
      position: () => ({ x: 0, z: 0 }),
      headingRad: () => heading,
      speedMs: () => 5,
      lengthM: 30,
      beamM: 8,
    };
    field.add(source);
    try {
      field.advance(0);
      heading = 0;
      field.advance(0.1);
      const sample = field.tracks[0]!;
      const radius = voyage.groundScale * source.speedMs();
      expect(sample.curvature[1]).toBeCloseTo(1 / radius, 5);
      // Isolate the newest stamp, recorded with the ship pointing north.
      sample.birth[0] = -Infinity;
      field.paint(2.5, 0, 0);
      const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
      const row = Math.floor((sample.z[1]! - field.bounds.y) / wakeTexelM);
      const inside = 0.75 * radius;
      const outside =
        source.beamM * waterline.bowOffsetBeam + kelvinSpread * (bowToTrail * source.lengthM + radius * 2.4);
      for (const [centre, opposite] of [
        [inside, outside],
        [-outside, -inside],
      ] as const) {
        const alpha = (x: number) => pixels[4 * (row * 384 + Math.floor((x - field.bounds.x) / wakeTexelM)) + 3]!;
        expect(alpha(centre)).toBeGreaterThan(0);
        expect(alpha(opposite)).toBe(0);
      }
    } finally {
      field.dispose();
      engine.dispose();
    }
  });
  it('moves a spilling crest toward smaller charted depths as lab time advances', () => {
    // At one location the packet and chop perturbations are fixed.
    const equation = /float phase=([\d.]+)\*depth([+-])surfPhase\+/.exec(waterFragment);
    expect(equation, 'charted depth and the swash clock in the material').not.toBeNull();
    const depthRate = Number(equation![1]);
    const timeRate = (equation![2] === '+' ? 1 : -1) * surfRadiansPerSecond;
    const phase = (depth: number, time: number) => depthRate * depth + timeRate * time;
    const period = (2 * Math.PI) / surfRadiansPerSecond;
    const start = (2 * Math.PI) / surfRadiansPerMetre;
    const end = start - (surfRadiansPerSecond * (period / 4)) / surfRadiansPerMetre;
    expect(end).toBeLessThan(start);
    expect(Math.cos(phase(end, period / 4))).toBeCloseTo(Math.cos(phase(start, 0)), 12);
    expect(Math.cos(phase(start, period / 4))).toBeCloseTo(0, 12);
  });
});

it('rounds out the swell trough without adding mean height or energy', () => {
  let mean = 0,
    variance = 0;
  for (let i = 0; i < 256; i++) {
    const y = swellElevation(Math.sin((i * Math.PI) / 128), 0.14);
    mean += y / 256;
    variance += (y * y) / 256;
  }
  expect(mean).toBeCloseTo(0, 9);
  expect(variance).toBeCloseTo(0.5, 9);
  expect(swellElevation(1, 0.14)).toBeGreaterThan(-swellElevation(-1, 0.14));
  expect(swellElevation(0.47, 0.14, 0)).toBe(0.47);
});
it('limits the local bow wave by speed and beam and removes it when stopped', () => {
  expect(bowRise(0, 9)).toBe(0);
  expect(bowRise(1.85, 9)).toBeGreaterThan(0.09);
  expect(bowRise(4, 9)).toBeCloseTo((16 * 0.95) / (2 * 9.81));
  expect(bowRise(14, 5)).toBeCloseTo(0.65);
  expect(bowRise(14, 11)).toBe(1.15);
});
