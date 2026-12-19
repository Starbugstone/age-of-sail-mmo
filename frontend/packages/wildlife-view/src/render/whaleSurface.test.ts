import { describe, expect, it } from 'vitest';
import { wildlifePosition, type WildlifeEvent } from '@aos/contracts';
import { ADULT_LENGTH_M } from '../pelagic';
import { SampleBudget } from './budget';
import { BURST_WASH, type SprayPool } from './spray';
import { buildCatalogue } from './visuals';
import { WhaleSurface } from './whaleSurface';

const whale = buildCatalogue().species.find((s) => s.id === 'sperm-whale')!;
const blow = whale.blow!;
const length = ADULT_LENGTH_M[whale.id]!;
const scale = length / whale.lengthM;

describe('sounding', () => {
  it('holds a head-down pitch until the flukes have cleared the surface on descent', () => {
    const body = new WhaleSurface({ add() {} });
    let tail = -Infinity,
      highest = -Infinity,
      crossings = 0,
      pitched = false;
    for (let frame = 0; frame <= 510; frame++) {
      const turn = frame / 300;
      body.pose(blow, turn, 1, -0.12, 0, scale, length, false);
      const tip = body.height - 0.47 * length * Math.sin(body.tilt);
      if (turn > 0.65 && tip > 1) {
        expect(body.height + 0.4 * length * Math.sin(body.tilt)).toBeLessThan(0);
        pitched = true;
      }
      if (tail > 0 && tip <= 0) {
        expect(body.tilt).toBeLessThan(-0.9);
        crossings++;
      }
      if (frame) expect(Math.abs(tip - tail)).toBeLessThan(0.35);
      if (turn >= 1) expect(tip).toBeLessThan(-1);
      highest = Math.max(highest, tip);
      tail = tip;
    }
    expect(pitched).toBe(true);
    expect(highest).toBeGreaterThan(2);
    expect(crossings).toBe(1);
    expect(body.tilt).toBeCloseTo(0);
  });

  it.each([
    { kind: 'loiter', centre: { x: -4400, z: 5602 }, radiusM: 87, periodSec: 161 },
    {
      kind: 'lane',
      laneId: 'shelf',
      from: { x: -4800, z: 5102 },
      to: { x: -4400, z: 5602 },
      speedMs: 2.4,
      direction: -1,
      startM: 450,
    },
  ] as const)('leaves the wash on the water on a %s track, even for an off-axis whale', (track) => {
    const event: WildlifeEvent = {
      key: 'sounding',
      speciesId: whale.id,
      layer: 'zone',
      count: 3,
      startUtcSec: 0,
      endUtcSec: 600,
      track,
    };
    const calls: Parameters<SprayPool['add']>[] = [];
    const body = new WhaleSurface({
      add(...args) {
        calls.push(args);
      },
    });
    const pos = { x: 0, z: 0, headingRad: 0 };
    const samples = new SampleBudget(1);
    const foamAt = (seconds: number, limit = 1) => {
      calls.length = 0;
      samples.begin(limit);
      wildlifePosition(event, seconds, pos);
      const h = pos.headingRad;
      body.pose(blow, seconds / blow.surfaceSec, 1, -0.12, 0, scale, length, false);
      body.wash(
        pos.x + 22 * Math.sin(h + 2.2),
        pos.z + 22 * Math.cos(h + 2.2),
        Math.sin(h),
        Math.cos(h),
        length,
        0,
        seconds,
        track,
        samples,
        () => seconds / 10,
      );
      expect(samples.used).toBeLessThanOrEqual(limit);
      return calls[0];
    };
    const first = foamAt(10.03)!;
    const next = foamAt(11.45)!;
    expect(next[6]).toBe(BURST_WASH);
    for (const index of [0, 2, 8, 9] as const) expect(next[index]).toBeCloseTo(first[index]!, 6);
    expect(next[1]).toBeCloseTo(1.145);
    expect(next[3]).toBeLessThan(first[3]);
    expect(foamAt(11, 0)).toBeUndefined();
    expect(foamAt(12)).toBeUndefined();
    expect(foamAt(10.03)).toEqual(first);
  });
});
