import { describe, expect, it } from 'vitest';
import {
  knotsToMs,
  type FrameContext,
  type QualityPreset,
  type WildlifeEvent,
  type WildlifeConditions,
} from '@aos/contracts';
import { createWildlifeMotion } from './index';
import { POSE_STATES, POSE_STRIDE, REST_SURFACE } from '../pose';
const summer: WildlifeConditions = { season: 'summer', seaState: 'breeze', dayPhase: 'day', visibilityM: 12500 };
function event(speciesId: string, x: number, z: number, count: number): WildlifeEvent {
  return {
    key: speciesId + '/' + x,
    speciesId,
    layer: 'cell',
    startUtcSec: 0,
    endUtcSec: 600,
    count,
    track: { kind: 'loiter', centre: { x, z }, radiusM: 0, periodSec: 0 },
  };
}
const frame = (t: number, reducedMotion = false) =>
  ({ timeSec: t, dtSec: 1 / 60, reducedMotion, camera: { globalPosition: { x: 0, z: 0 } } }) as FrameContext;
function lab(q: QualityPreset, speed = 0, elevationAt: (x: number, z: number) => number = () => -2) {
  let sampled = 0;
  const ship = { pos: { x: 0, z: 0 }, headingRad: 0, speedMs: speed };
  const height = (x: number, z: number, t: number) => Math.sin(x / 12 + t) * Math.cos(z / 17);
  const motion = createWildlifeMotion({
    quality: q,
    ship: () => ship,
    world: { bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 }, elevationAt },
    sampler: {
      heightAt: (x, z, t) => {
        sampled++;
        return height(x, z, t);
      },
      sample: () => {
        throw Error('allocating wave sample');
      },
    },
  });
  return {
    motion,
    ship,
    height,
    sampled: () => sampled,
    draw: (id: string) => motion.batches.find((b) => b.speciesId === id)!,
  };
}

describe('wildlife motion', () => {
  it.each([
    ['low', 13, 40],
    ['medium', 40, 120],
    ['high', 80, 240],
  ] as const)(
    'shares one %s budget across swimmers, skimmers, look-ahead and resting normals',
    (q, limit, animalCap) => {
      const l = lab(q);
      const pod = event('bottlenose-dolphin', 25, 20, 7);
      const birds = { ...event('yellow-legged-gull', 90, 100, 30), siteId: 'rock' };
      const flock = event('scopolis-shearwater', 180, 150, 80);
      l.motion.setEvents([birds, pod, flock], summer, 20);
      const buffers = l.motion.batches.map((b) => b.data);
      l.motion.update(frame(20));
      expect(l.sampled()).toBe(l.motion.samplesUsed);
      expect(l.motion.samplesUsed).toBeLessThanOrEqual(limit);
      expect(l.motion.sampleBudget).toBe(limit);
      const resting = l.draw('yellow-legged-gull');
      expect(resting.count).toBeGreaterThan(0);
      expect(resting.data[7]).toBe(POSE_STATES.indexOf('rest'));
      for (const b of l.motion.batches)
        for (let j = 0; j < b.count; j++) {
          const o = j * POSE_STRIDE,
            h = l.height(b.data[o]!, b.data[o + 2]!, 20);
          expect(b.data[o + 1]).toBeGreaterThan(-2);
          if (b.data[o + 7] === POSE_STATES.indexOf('rest')) expect(b.data[o + 1]).toBeCloseTo(h, 5);
          if (b.data[o + 7] === POSE_STATES.indexOf('glide') || b.data[o + 7] === POSE_STATES.indexOf('fly'))
            expect(b.data[o + 1]! - h).toBeGreaterThanOrEqual(0.3);
        }
      const shoals = Array.from({ length: 6 }, (_, i) => event('bluefin-tuna', 800 + i, 100, 80));
      l.motion.setEvents(shoals, summer, 21);
      l.motion.update(frame(21));
      expect(l.motion.animals).toBe(animalCap);
      expect(l.motion.batches.every((b, i) => b.data === buffers[i])).toBe(true);
      const sample = l.draw('bluefin-tuna').data.slice();
      l.motion.setEvents([...shoals].reverse(), summer, 21);
      l.motion.update(frame(21));
      expect(l.draw('bluefin-tuna').data).toEqual(sample);
    },
  );
  it('keeps canonical tracks identical across tabs and returns a local bow ride to the pod', () => {
    const a = lab('high', knotsToMs(4)),
      b = lab('low'),
      c = lab('medium');
    const pod = {
      ...event('bottlenose-dolphin', 0, 0, 6),
      track: {
        kind: 'lane',
        laneId: 'shelf',
        from: { x: 24, z: 0 },
        to: { x: 224, z: 0 },
        startM: 0,
        speedMs: 1,
        direction: 1,
      },
    } as const;
    for (const l of [a, b, c]) l.motion.setEvents([pod], summer, 0);
    for (const t of [0, 12, 100]) {
      for (const l of [a, b, c]) {
        l.motion.setEvents([pod], summer, t);
        l.motion.update(frame(t));
      }
      const lead = (l: typeof a) => l.draw('bottlenose-dolphin').data[0]!;
      expect(Math.abs(lead(b) - lead(c))).toBeLessThan(1);
      expect(lead(b)).toBeCloseTo(24 + t);
      if (t === 12) expect(Math.abs(lead(a) - lead(b))).toBeGreaterThan(10);
      else expect(Math.abs(lead(a) - lead(b))).toBeLessThan(1);
    }
  });
  it('replays the same UTC lane from different local animation clock origins', () => {
    const a = lab('low'),
      b = lab('high');
    const pod = {
      ...event('bottlenose-dolphin', 0, 0, 1),
      startUtcSec: 1_000_000,
      endUtcSec: 1_000_300,
      track: {
        kind: 'lane',
        laneId: 'shelf',
        from: { x: 50, z: 0 },
        to: { x: 350, z: 0 },
        startM: 0,
        speedMs: 1,
        direction: 1,
      },
    } as const;
    for (const l of [a, b]) l.motion.setEvents([pod], summer, 1_000_040);
    a.motion.update(frame(5));
    b.motion.update(frame(250));
    a.motion.update(frame(8));
    b.motion.update(frame(253));
    expect(a.draw('bottlenose-dolphin').count).toBe(1);
    expect(a.draw('bottlenose-dolphin').data[0]).toBe(93);
    expect(b.draw('bottlenose-dolphin').data[0]).toBe(93);
  });
  it('reuses the exact crest six metres ahead, rafts at dusk and keeps colony calls sound-only at night', () => {
    const l = lab('medium'),
      flock = { ...event('scopolis-shearwater', 180, 150, 80), siteId: 'islet' };
    l.motion.setEvents([flock], summer, 20);
    l.motion.update(frame(20));
    const birds = l.draw('scopolis-shearwater');
    // Six from the colony and five local birds, one additional leading sample for each flight.
    expect(birds.count).toBe(11);
    expect(l.motion.samplesUsed).toBe(13);
    for (let i = 0; i < birds.count; i++) {
      const o = i * POSE_STRIDE,
        x = birds.data[o]!,
        z = birds.data[o + 2]!,
        heading = birds.data[o + 3]!;
      const crest = Math.max(l.height(x, z, 20), l.height(x + 6 * Math.sin(heading), z + 6 * Math.cos(heading), 20));
      expect(birds.data[o + 1]! - crest).toBeGreaterThan(0.79);
    }
    l.motion.setEvents([flock], { ...summer, dayPhase: 'dusk' }, 21);
    l.motion.update(frame(21));
    expect(birds.data[7]).toBe(POSE_STATES.indexOf('rest'));
    expect(birds.count).toBeGreaterThan(11);
    l.motion.setEvents([flock], { ...summer, dayPhase: 'night' }, 22);
    l.motion.update(frame(22));
    expect(birds.count).toBe(0);
  });
  it.each([
    ['goat', 24, 'graze'],
    ['grey-heron', -0.25, 'rest'],
    ['monk-seal', 1.4, 'rest'],
    ['mediterranean-shag', 2.8, 'rest'],
  ] as const)('places each grounded %s at the terrain contact under its own slot', (species, base, state) => {
    const ground = (x: number, z: number) => base + (x - 120) * 0.035 + (z - 20) * 0.018;
    const l = lab('low', 0, ground);
    const group = { ...event(species, 120, 20, 3), layer: 'site' as const, siteId: 'shore' };
    l.motion.setEvents([group], summer, 20);
    const animals = l.draw(species);
    for (const q of ['low', 'medium', 'high'] as const) {
      l.motion.setQuality(q);
      l.motion.update(frame(20));
      expect(animals.count).toBe(3);
      for (let slot = 0; slot < animals.count; slot++) {
        const k = slot * POSE_STRIDE;
        expect(animals.data[k + 7]).toBe(POSE_STATES.indexOf(state));
        expect(animals.data[k + 1]).toBeCloseTo(ground(animals.data[k]!, animals.data[k + 2]!), 5);
      }
    }
  });

  it('writes rock and water contact for resting birds and clears the support when a slot flies', () => {
    const l = lab('high', 0, (x) => (x > 0 ? 2.4 : -20));
    const shag = { ...event('mediterranean-shag', 120, 20, 1), siteId: 'rock' };
    const gull = { ...event('yellow-legged-gull', -130, 20, 1), siteId: 'reef' };
    const rock = l.draw(shag.speciesId);
    const water = l.draw(gull.speciesId);
    for (const events of [
      [gull, shag],
      [shag, gull],
    ]) {
      l.motion.setEvents(events, summer, 20);
      l.motion.update(frame(20));
      expect(rock.data[7]).toBe(POSE_STATES.indexOf('rest'));
      expect(rock.data[1]).toBeCloseTo(2.4, 6);
      expect(rock.restSurface[0]).toBe(REST_SURFACE.perched);
      expect(water.data[1]).toBeCloseTo(l.height(-130, 20, 20), 6);
      expect(water.restSurface[0]).toBe(REST_SURFACE.floating);
    }
    l.ship.pos.x = 115;
    l.motion.update(frame(21));
    expect(rock.data[7]).not.toBe(POSE_STATES.indexOf('rest'));
    expect(rock.restSurface[0]).toBe(REST_SURFACE.none);
  });

  it('crosses each dolphin’s sampled surface nose-up and nose-down in a bounded stroke', () => {
    // At 650 m a group-centre sample can lie on the opposite side of the wave.
    const l = lab('low', 0, () => -40);
    const pod = event('bottlenose-dolphin', 650, 20, 18);
    l.motion.setEvents([pod], summer, 20);
    const batch = l.draw(pod.speciesId);
    const previous = new Float64Array(13).fill(NaN);
    const entries = new Uint8Array(13),
      exits = new Uint8Array(13),
      underwater = new Uint16Array(13);
    for (let frameNumber = 0; frameNumber <= 300; frameNumber++) {
      const t = 20 + frameNumber / 60;
      l.motion.update(frame(t));
      expect(batch.count).toBe(13);
      for (let i = 0; i < batch.count; i++) {
        const k = i * POSE_STRIDE,
          d = batch.data;
        const clearance = d[k + 1]! - l.height(d[k]!, d[k + 2]!, t);
        expect(clearance).toBeGreaterThanOrEqual(-0.621);
        expect(clearance).toBeLessThanOrEqual(0.581);
        expect(Math.abs(d[k + 4]!)).toBeLessThan(1);
        if (d[k + 7] === POSE_STATES.indexOf('swim')) {
          // The top of the dorsal fin is less than 0.62 m above the level body centre.
          expect(clearance).toBeCloseTo(-0.62, 5);
          expect(d[k + 4]).toBe(0);
          underwater[i] = underwater[i]! + 1;
        }
        if (Number.isFinite(previous[i])) expect(Math.abs(clearance - previous[i]!)).toBeLessThan(0.05);
        if (previous[i]! < 0 && clearance >= 0) {
          expect(d[k + 4]).toBeGreaterThan(0.3);
          exits[i] = exits[i]! + 1;
        }
        if (previous[i]! > 0 && clearance <= 0) {
          expect(d[k + 4]).toBeLessThan(-0.3);
          entries[i] = entries[i]! + 1;
        }
        previous[i] = clearance;
      }
    }
    expect([...exits]).toEqual(Array(13).fill(1));
    expect([...entries]).toEqual(Array(13).fill(1));
    expect(Math.min(...underwater)).toBeGreaterThan(210);
  });

  it('lowers leap arcs under reduced motion and empties the ambient sky in a storm', () => {
    const l = lab('high'),
      pod = event('bottlenose-dolphin', 25, 0, 1);
    l.motion.setEvents([pod], summer, 0);
    let full = -Infinity,
      reduced = -Infinity;
    for (let i = 0; i < 60; i++)
      for (const small of [true, false]) {
        const t = i / 10;
        l.motion.update(frame(t, small));
        const height = l.draw('bottlenose-dolphin').data[1]! - l.height(25, 0, t);
        if (small) reduced = Math.max(reduced, height);
        else full = Math.max(full, height);
      }
    expect(full).toBeGreaterThan(0.5);
    expect(reduced).toBeLessThan(0.3);
    expect(l.draw('scopolis-shearwater').count).toBeGreaterThan(0);
    l.motion.setEvents([], { ...summer, seaState: 'storm' }, 10);
    l.motion.update(frame(10));
    expect(l.motion.animals).toBe(0);
  });
});
