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
  const ship = { pos: { x: 0, z: 0 }, headingRad: 0, speedMs: speed, hull: { lengthM: 27, beamM: 7.1 } };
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
      // Twelve boils at once: more fish and birds than any preset draws.
      const shoals = Array.from({ length: 12 }, (_, i) => event('bluefin-tuna', 800 + 90 * i, 100, 80));
      l.motion.setEvents(shoals, summer, 21);
      l.motion.update(frame(21));
      // Each boil shows only the fish that are breaking, so the count comes up to the cap or close under it.
      expect(l.motion.animals).toBeLessThanOrEqual(animalCap);
      expect(l.motion.animals).toBeGreaterThan(0.8 * animalCap);
      expect(l.motion.samplesUsed).toBeLessThanOrEqual(limit);
      expect(l.motion.batches.every((b, i) => b.data === buffers[i])).toBe(true);
      const posed = () => {
        const b = l.draw('bluefin-tuna');
        return [...b.data.subarray(0, b.count * POSE_STRIDE)];
      };
      const sample = posed();
      l.motion.setEvents([...shoals].reverse(), summer, 21);
      l.motion.update(frame(21));
      expect(posed()).toEqual(sample);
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
  it('keeps a full pod off both bows with an individual surface for every rider', () => {
    const l = lab('medium', knotsToMs(6), () => -50);
    const pod = event('striped-dolphin', 35, 0, 25);
    l.motion.setEvents([pod], summer, 0);
    l.motion.update(frame(0));
    for (const t of [9, 11, 13, 15]) {
      l.ship.headingRad = t / 12;
      l.ship.pos.z = 3 * t;
      l.motion.update(frame(t));
      const { count, data, waterline } = l.draw(pod.speciesId);
      expect(count).toBe(25);
      const sx = Math.sin(l.ship.headingRad),
        sz = Math.cos(l.ship.headingRad);
      for (let i = 0; i < count; i++) {
        const k = i * POSE_STRIDE;
        const x = data[k]!,
          z = data[k + 2]!;
        const forward = x * sx + (z - l.ship.pos.z) * sz;
        const starboard = x * sz - (z - l.ship.pos.z) * sx;
        expect(waterline[i]).toBeCloseTo(l.height(x, z, t), 5);
        expect(starboard * (i % 2 ? -1 : 1)).toBeGreaterThan(1.4);
        if (forward < l.ship.hull.lengthM / 2 + 1.4) expect(Math.abs(starboard)).toBeGreaterThan(l.ship.hull.beamM / 2);
      }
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
    // Six from the colony in a flight line (one leading sample more) and the ship's own five, a sample each.
    expect(birds.count).toBe(11);
    expect(l.motion.samplesUsed).toBe(12);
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

  it('ducks under the stern before surfacing again clear of the hull', () => {
    const l = lab('high', 0, () => -50);
    const whale = event('sperm-whale', -11, 3, 1);
    l.ship.headingRad = Math.PI / 2;
    l.motion.setEvents([whale], summer, 0);
    l.motion.update(frame(0));
    const data = l.draw(whale.speciesId).data;
    expect(data[7]).toBe(POSE_STATES.indexOf('dive'));
    expect(data[1]!).toBeLessThan(l.height(-11, 3, 0) - 5);
    l.ship.pos.x = 50;
    l.motion.update(frame(1));
    expect(data[7]).toBe(POSE_STATES.indexOf('swim'));
    expect(data[0]).toBe(-11);
    expect(data[1]).toBeCloseTo(l.height(-11, 3, 1) - 0.12, 5);
  });

  it('holds a group of whales clear of one another while turning', () => {
    const l = lab('medium', 0, () => -300);
    const pod: WildlifeEvent = {
      ...event('sperm-whale', 0, 0, 3),
      track: { kind: 'loiter', centre: { x: 0, z: 0 }, radiusM: 180, periodSec: 180 },
    };
    l.motion.setEvents([pod], summer, 0);
    for (const t of [0, 30, 65, 123]) {
      l.motion.update(frame(t));
      const batch = l.draw(pod.speciesId);
      expect(batch.count).toBe(3);
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < i; j++) {
          const a = i * POSE_STRIDE,
            b = j * POSE_STRIDE;
          expect(Math.hypot(batch.data[a]! - batch.data[b]!, batch.data[a + 2]! - batch.data[b + 2]!)).toBeGreaterThan(
            20.4,
          );
        }
    }
  });

  it('follows wave slope at the shark’s dorsal fin and ducks under a passing hull', () => {
    const l = lab('low', 0, () => -30);
    const shark = event('blue-shark', 42, 10, 1);
    l.motion.setEvents([shark], summer, 0);
    const batch = l.draw(shark.speciesId);
    let pitch = 0,
      shallow = Infinity,
      deep = -Infinity;
    for (let i = 0; i < 80; i++) {
      const t = i * 0.25;
      l.motion.update(frame(t));
      expect(batch.count).toBe(1);
      const depth = l.height(42, 10, t) - batch.data[1]!;
      shallow = Math.min(shallow, depth);
      deep = Math.max(deep, depth);
      expect(batch.waterline[0]).toBeCloseTo(l.height(42, 10, t), 5);
      // Even the smallest adult shows a fin, but the shoulders
      // penetrate the surface only some of the time.
      expect(depth).toBeGreaterThan(0.12);
      expect(depth).toBeLessThan(0.28);
      pitch = Math.max(pitch, Math.abs(batch.data[4]!));
    }
    expect(pitch).toBeGreaterThan(0);
    expect(shallow).toBeLessThan(0.17);
    expect(deep).toBeGreaterThan(0.24);
    l.ship.pos.x = 27;
    l.motion.update(frame(19.9));
    expect(l.height(42, 10, 19.9) - batch.data[1]!).toBeLessThan(0.28);
    l.ship.pos.x = 40;
    l.motion.update(frame(20));
    expect(l.height(42, 10, 20) - batch.data[1]!).toBeGreaterThan(1.25);
  });

  it.each(['striped-dolphin', 'bottlenose-dolphin'])(
    'crosses each %s sampled surface nose-up and nose-down in a bounded stroke',
    (id) => {
      // At 650 m a group-centre sample can lie on the opposite side of the wave.
      const l = lab('low', 0, () => -40);
      const pod = event(id, 650, 20, 18);
      l.motion.setEvents([pod], summer, 20);
      const batch = l.draw(pod.speciesId);
      const previous = new Float64Array(13).fill(NaN);
      const entries = new Uint8Array(13),
        exits = new Uint8Array(13),
        underwater = new Uint16Array(13);
      // Twelve seconds cover two or three of each individual's 4.4–5.6 s
      // cycles, even if the recording starts mid-leap.
      const lastExit = new Float64Array(13).fill(NaN);
      for (let frameNumber = 0; frameNumber <= 720; frameNumber++) {
        const t = 20 + frameNumber / 60;
        l.motion.update(frame(t));
        expect(batch.count).toBe(13);
        for (let i = 0; i < batch.count; i++) {
          const k = i * POSE_STRIDE,
            d = batch.data;
          const clearance = d[k + 1]! - l.height(d[k]!, d[k + 2]!, t);
          expect(clearance).toBeGreaterThanOrEqual(-0.621);
          expect(clearance).toBeLessThanOrEqual(0.931);
          expect(batch.waterline[i]).toBeCloseTo(l.height(d[k]!, d[k + 2]!, t), 5);
          expect(Math.abs(d[k + 4]!)).toBeLessThan(1);
          if (d[k + 7] === POSE_STATES.indexOf('swim')) {
            // The top of the dorsal fin is less than 0.62 m above the level body centre.
            expect(clearance).toBeCloseTo(-0.62, 5);
            expect(d[k + 4]).toBe(0);
            underwater[i] = underwater[i]! + 1;
          }
          if (Number.isFinite(previous[i])) expect(Math.abs(clearance - previous[i]!)).toBeLessThan(0.054);
          if (previous[i]! < 0 && clearance >= 0) {
            expect(d[k + 4]).toBeGreaterThan(0.3);
            if (Number.isFinite(lastExit[i])) {
              const interval = t - lastExit[i]!;
              expect(interval).toBeGreaterThan(4.3);
              expect(interval).toBeLessThan(5.7);
            }
            lastExit[i] = t;
            exits[i] = exits[i]! + 1;
          }
          if (previous[i]! > 0 && clearance <= 0) {
            expect(d[k + 4]).toBeLessThan(-0.3);
            entries[i] = entries[i]! + 1;
          }
          previous[i] = clearance;
        }
      }
      for (const counts of [exits, entries]) {
        expect(Math.min(...counts)).toBe(2);
        expect(Math.max(...counts)).toBe(3);
      }
      expect(Math.min(...underwater)).toBeGreaterThan(440);
    },
  );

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

describe("the ship's own gulls, as their calls hear them", () => {
  const view = (t: number, x: number, z: number, reducedMotion = false) =>
    ({ timeSec: t, dtSec: 1 / 60, reducedMotion, camera: { globalPosition: { x, y: 12, z } } }) as FrameContext;
  /** Land 500 m to the east: inside the gulls' kilometre, outside the ring the surf is heard in. */
  const coast = (x: number) => (x > 480 ? 3 : -40);

  it('counts the drawn gulls within hearing of the camera and gives the nearest', () => {
    const l = lab('high', 0, coast);
    l.motion.setEvents([], summer, 0);
    l.motion.update(view(0, 0, -40));
    const gulls = l.motion.companyGulls!;
    const drawn = l.draw('yellow-legged-gull');
    expect(drawn.count).toBe(6);
    expect(gulls.count).toBe(6);
    let nearest = Infinity;
    for (let i = 0; i < drawn.count; i++) {
      const o = i * POSE_STRIDE;
      nearest = Math.min(nearest, Math.hypot(drawn.data[o]!, drawn.data[o + 1]! - 12, drawn.data[o + 2]! + 40));
    }
    expect(gulls.nearestM).toBeCloseTo(nearest, 3);
    expect(Math.hypot(gulls.x, gulls.y - 12, gulls.z + 40)).toBeCloseTo(nearest, 3);
    // The same object every frame; a camera out of hearing counts none, though the birds are drawn.
    l.motion.update(view(0.1, 0, -900));
    expect(l.motion.companyGulls).toBe(gulls);
    expect(l.draw('yellow-legged-gull').count).toBe(6);
    expect(gulls.count).toBe(0);
    expect(gulls.nearestM).toBe(Infinity);
    // Reduced motion draws half the company, and half is counted.
    l.motion.update(view(0.2, 0, -40, true));
    expect(gulls.count).toBe(l.draw('yellow-legged-gull').count);
    expect(gulls.count).toBeGreaterThan(0);
    expect(gulls.count).toBeLessThanOrEqual(3);
  });

  it('counts none where no gull is drawn: far from land, at night, in a storm', () => {
    const open = lab('high');
    open.motion.setEvents([], summer, 0);
    open.motion.update(view(0, 0, -40));
    expect(open.draw('scopolis-shearwater').count).toBeGreaterThan(0);
    expect(open.motion.companyGulls).toMatchObject({ count: 0, nearestM: Infinity });
    for (const conditions of [
      { ...summer, dayPhase: 'night' as const },
      { ...summer, seaState: 'storm' as const },
    ]) {
      const l = lab('high', 0, coast);
      l.motion.setEvents([], conditions, 0);
      l.motion.update(view(0, 0, -40));
      expect(l.draw('yellow-legged-gull').count).toBe(0);
      expect(l.motion.companyGulls).toMatchObject({ count: 0, nearestM: Infinity });
    }
  });
});

describe('tuna boil motion', () => {
  const LEAP = POSE_STATES.indexOf('leap'),
    SURFACE = POSE_STATES.indexOf('surface'),
    SWIM = POSE_STATES.indexOf('swim'),
    PLUNGE = POSE_STATES.indexOf('plunge'),
    REST = POSE_STATES.indexOf('rest');
  const bout: WildlifeEvent = { ...event('bluefin-tuna', 300, 200, 60), startUtcSec: 100, endUtcSec: 400 };
  const birdIds = ['scopolis-shearwater', 'yellow-legged-gull'] as const;
  /** Poses of `id` within `reachM` of the boil: the ship's own flock is 300 m away. */
  function near(l: ReturnType<typeof lab>, id: string, reachM = 80): number[] {
    const b = l.draw(id);
    const offsets: number[] = [];
    for (let j = 0; j < b.count; j++) {
      const o = j * POSE_STRIDE;
      if (Math.hypot(b.data[o]! - 300, b.data[o + 2]! - 200) < reachM + 40) offsets.push(o);
    }
    return offsets;
  }
  const active = (l: ReturnType<typeof lab>) => l.motion.boils!.filter((b) => b.strength > 0);

  it('shows the boil only during the bout: no fish, no birds and no churned water outside it', () => {
    const l = lab('high');
    for (const t of [0, 50, 99.9, 400, 400.5, 900]) {
      l.motion.setEvents([bout], summer, t);
      l.motion.update(frame(t));
      expect(l.draw('bluefin-tuna').count, `fish at ${t}`).toBe(0);
      for (const id of birdIds) expect(near(l, id), `${id} at ${t}`).toEqual([]);
      expect(active(l), `churn at ${t}`).toEqual([]);
    }
    let fish = 0;
    for (let t = 100; t < 400; t += 0.5) {
      l.motion.setEvents([bout], summer, t);
      l.motion.update(frame(t));
      expect(active(l), `churn at ${t}`).toHaveLength(t === 100 ? 0 : 1);
      if (t > 100) expect(near(l, birdIds[0]).length + near(l, birdIds[1]).length).toBeGreaterThan(0);
      fish = Math.max(fish, l.draw('bluefin-tuna').count);
    }
    expect(fish).toBeGreaterThan(3);
    // With no event at all, nothing of a boil is ever posed.
    l.motion.setEvents([], summer, 250);
    l.motion.update(frame(250));
    expect(l.draw('bluefin-tuna').count).toBe(0);
    expect(active(l)).toEqual([]);
  });

  it('reports the drawn fish that last fell back in, and none under reduced motion or with no fish drawn', () => {
    const l = lab('medium');
    const falls = new Set<number>();
    let slashes = 0,
      leaps = 0;
    for (let t = 150; t < 210; t += 0.05) {
      l.motion.setEvents([bout], summer, t);
      l.motion.update(frame(t));
      const [boil] = active(l);
      const tuna = l.draw('bluefin-tuna');
      // A fish in the last part of its break is going under; with none there is no fall to hear.
      let goingUnder = 0;
      for (let j = 0; j < tuna.count; j++) if (tuna.data[j * POSE_STRIDE + 6]! >= 0.75) goingUnder++;
      if (goingUnder === 0) expect(boil!.entryAgeSec).toBe(Infinity);
      else {
        expect(boil!.entryAgeSec).toBeGreaterThanOrEqual(0);
        expect(boil!.entryAgeSec).toBeLessThan(0.33);
        if (!falls.has(boil!.entryId)) {
          if (boil!.entrySlash) slashes++;
          else leaps++;
          falls.add(boil!.entryId);
        }
      }
    }
    // Fifteen fish breaking every 2.4 to 4.8 s for a minute, leaps and slashes both.
    expect(falls.size).toBeGreaterThan(60);
    expect(leaps).toBeGreaterThan(10);
    expect(slashes).toBeGreaterThan(10);
    const still = lab('medium');
    for (let t = 150; t < 170; t += 0.1) {
      still.motion.setEvents([bout], summer, t);
      still.motion.update(frame(t, true));
      expect(active(still)[0]!.entryAgeSec).toBe(Infinity);
    }
  });

  it.each(['low', 'medium', 'high'] as const)(
    'keeps %s fish at the surface, birds clear of it or on it, and all of them inside the budgets',
    (q) => {
      const l = lab(q);
      const budget = { low: [13, 40], medium: [40, 120], high: [80, 240] }[q];
      const states = new Set<number>();
      let most = 0;
      for (let t = 150; t < 210; t += 0.1) {
        l.motion.setEvents([bout], summer, t);
        l.motion.update(frame(t));
        expect(l.motion.samplesUsed).toBeLessThanOrEqual(budget[0]!);
        expect(l.motion.animals).toBeLessThanOrEqual(budget[1]!);
        const [boil] = active(l);
        expect(boil).toMatchObject({ strength: 1, radiusM: 19 });
        // The patch has wandered from the event's place, and stays near it.
        expect(Math.hypot(boil!.x - 300, boil!.z - 200)).toBeLessThanOrEqual(35);
        const tuna = l.draw('bluefin-tuna');
        expect(boil!.fish).toBe(tuna.count);
        most = Math.max(most, tuna.count);
        for (let j = 0; j < tuna.count; j++) {
          const o = j * POSE_STRIDE;
          const x = tuna.data[o]!,
            z = tuna.data[o + 2]!;
          expect([LEAP, SURFACE]).toContain(tuna.data[o + 7]);
          expect(Math.hypot(x - boil!.x, z - boil!.z)).toBeLessThanOrEqual(19 * 0.85 + 2.01);
          // Each fish in the air is measured from the sea under it, or from the patch's own height
          // once the allowance is spent (the test sea stands at most 1 m either side of that).
          const above = tuna.data[o + 1]! - l.height(x, z, t);
          expect(above).toBeLessThanOrEqual(0.95 + (q === 'high' ? 1e-5 : 2));
          expect(above).toBeGreaterThan(-0.8 - (q === 'high' ? 1e-5 : 2));
          expect(Math.abs(tuna.data[o + 4]!)).toBeLessThan(1.3);
        }
        let birds = 0,
          wet = 0;
        for (const id of birdIds) {
          const b = l.draw(id);
          for (const o of near(l, id)) {
            birds++;
            const state = b.data[o + 7]!;
            states.add(state);
            const x = b.data[o]!,
              z = b.data[o + 2]!;
            expect(Math.hypot(x - boil!.x, z - boil!.z)).toBeLessThanOrEqual(1.1 * 19 + 3.01);
            const overPatch = b.data[o + 1]! - l.height(boil!.x, boil!.z, t);
            expect(overPatch).toBeLessThanOrEqual(32.5 + 1);
            if (state === REST || (state === PLUNGE && b.data[o + 6]! >= 0.75)) wet++;
            if (state === REST) expect(b.restSurface[o / POSE_STRIDE]).toBe(REST_SURFACE.floating);
            else expect(b.restSurface[o / POSE_STRIDE]).toBe(REST_SURFACE.none);
            // A bird wheeling is well clear of the test sea's 1 m waves.
            if (state !== REST && state !== PLUNGE && overPatch > 3)
              expect(b.data[o + 1]! - l.height(x, z, t)).toBeGreaterThan(0.3);
          }
        }
        expect(boil!.birds).toBe(birds);
        expect(boil!.plunging).toBe(wet);
        expect(birds).toBe(q === 'low' ? 10 : 17);
      }
      expect(most).toBeLessThanOrEqual(q === 'low' ? 8 : 15);
      expect(states.has(PLUNGE)).toBe(true);
      expect(states.has(REST)).toBe(true);
    },
    20_000,
  );

  it('rests a bird on the water it sits on and drops a fish back under at the end of its break', () => {
    const l = lab('high');
    let sat = 0;
    for (let t = 150; t < 200; t += 0.1) {
      l.motion.setEvents([bout], summer, t);
      l.motion.update(frame(t));
      for (const id of birdIds) {
        const b = l.draw(id);
        for (const o of near(l, id))
          if (b.data[o + 7] === REST) {
            sat++;
            expect(b.data[o + 1]).toBeCloseTo(l.height(b.data[o]!, b.data[o + 2]!, t), 5);
          }
      }
    }
    expect(sat).toBeGreaterThan(10);
  });

  it('is the same boil in every tab and at every preset, and does not depend on the frames before', () => {
    const a = lab('high'),
      b = lab('high'),
      low = lab('low');
    for (let t = 150; t < 170; t += 0.25) {
      a.motion.setEvents([bout], summer, t);
      a.motion.update(frame(t));
    }
    for (const l of [a, b, low]) {
      l.motion.setEvents([bout], summer, 180);
      l.motion.update(frame(180));
    }
    const posed = (l: typeof a) => {
      const batch = l.draw('bluefin-tuna');
      return [...batch.data.subarray(0, batch.count * POSE_STRIDE)];
    };
    expect(posed(a)).toEqual(posed(b));
    expect(active(a)).toEqual(active(b));
    // Low draws fewer of them, in the same place.
    expect(active(low)[0]).toMatchObject({ x: active(a)[0]!.x, z: active(a)[0]!.z, radiusM: 19 });
    expect(low.draw('bluefin-tuna').count).toBeLessThanOrEqual(a.draw('bluefin-tuna').count);
  });

  it('under reduced motion: no leap, no slash, no plunge, and half the birds', () => {
    const l = lab('high');
    let rolled = 0;
    for (let t = 150; t < 210; t += 0.2) {
      l.motion.setEvents([bout], summer, t);
      l.motion.update(frame(t, true));
      const tuna = l.draw('bluefin-tuna');
      for (let j = 0; j < tuna.count; j++) {
        const o = j * POSE_STRIDE;
        rolled++;
        expect(tuna.data[o + 7]).toBe(SWIM);
        expect(tuna.data[o + 4]).toBe(0);
        expect(tuna.data[o + 1]! - l.height(tuna.data[o]!, tuna.data[o + 2]!, t)).toBeLessThan(0);
      }
      let birds = 0;
      for (const id of birdIds) {
        const b = l.draw(id);
        for (const o of near(l, id)) {
          birds++;
          expect([PLUNGE, REST]).not.toContain(b.data[o + 7]);
          expect(b.data[o + 5]).toBe(0);
        }
      }
      expect(birds).toBe(9);
      expect(active(l)).toHaveLength(1);
    }
    expect(rolled).toBeGreaterThan(0);
  });

  it('leaves with the weather: the boil is gone when the event ends early', () => {
    const l = lab('medium');
    const leaving = { ...bout, leavesAtUtcSec: 200, endUtcSec: 220 };
    l.motion.setEvents([leaving], summer, 219);
    l.motion.update(frame(219));
    expect(active(l)[0]!.strength).toBeLessThan(0.1);
    l.motion.setEvents([leaving], summer, 220);
    l.motion.update(frame(220));
    expect(active(l)).toEqual([]);
    expect(l.draw('bluefin-tuna').count).toBe(0);
  });
});
