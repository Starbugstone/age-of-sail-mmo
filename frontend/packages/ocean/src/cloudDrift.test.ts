import { describe, expect, it } from 'vitest';
import sky from '@shared/data/ocean/sky.json';
import { cloudField, cloudTrack, deckPoint, onTile } from './cloudDrift';
import { skyGLSL } from './skyShader';

const H = sky.deck.heightM;
const utc = Date.UTC(2026, 5, 21, 14) / 1000;

describe('the wind aloft', () => {
  it('carries the clouds downwind at the speed of the band', () => {
    const track = cloudTrack(0, 6);
    const a = cloudField(track, utc, 0, 0),
      b = cloudField(track, utc + 60, 0, 0);
    // Wind from the north: the clouds move south, so the ship meets clouds from further north.
    expect(b.z).toBeGreaterThan(a.z);
    expect(Math.hypot(b.x - a.x, b.z - a.z) * H).toBeCloseTo(60 * sky.drift.speeds[0]!.aloftMs, 3);
  });

  it('shows two captains the same clouds from the clock alone, and shifts them by their distance', () => {
    const early = cloudTrack(1, 7);
    const late = cloudTrack(1 + 0.02, 7.3);
    expect(cloudField(late, utc, 5000, -2000)).toEqual(cloudField(early, utc, 5000, -2000));
    const apart = cloudField(early, utc, 6500, -2000).x - cloudField(early, utc, 5000, -2000).x;
    expect(apart).toBeCloseTo(1, 5);
  });

  it('keeps its track while the wind wavers on a boundary, and turns when it has really shifted', () => {
    const step = (2 * Math.PI) / sky.drift.headings;
    let track = cloudTrack(0, 7.9);
    const first = track;
    for (const [from, speed] of [
      [0.3 * step, 8.1],
      [-0.3 * step, 7.8],
      [0.1 * step, 8.2],
    ] as const)
      track = cloudTrack(from, speed, track);
    expect(track).toBe(first);
    expect(cloudTrack(3 * step, 7.9, track).heading).not.toBe(first.heading);
    expect(cloudTrack(0, 12, track).band).toBe(1);
    expect(cloudTrack(0, 45).band).toBe(sky.drift.speeds.length - 1);
  });

  it('wraps onto one tile of noise', () => {
    const p = onTile({ x: -1.5, z: 3 * sky.deck.tile + 2 });
    expect(p.x).toBeCloseTo(sky.deck.tile - 1.5, 9);
    expect(p.z).toBeCloseTo(2, 9);
  });
});

it('meets the curved deck overhead at one deck height and drops it to the horizon', () => {
  expect(skyGLSL).toContain(`const float deckCurve=${sky.deck.curve};`);
  expect(deckPoint({ x: 0, y: 1, z: 0 })).toEqual({ x: 0, z: 0 });
  let last = 0;
  for (let e = 80; e >= 0; e -= 5) {
    const a = (e * Math.PI) / 180;
    const p = deckPoint({ x: Math.cos(a), y: Math.sin(a), z: 0 });
    expect(p.x).toBeGreaterThan(last);
    last = p.x;
  }
  expect(last).toBeCloseTo(1 / Math.sqrt(sky.deck.curve), 6);
});
