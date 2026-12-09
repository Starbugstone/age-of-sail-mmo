import { describe, expect, it } from 'vitest';
import type { WaveSampler } from '@aos/contracts';
import { catchFishCount, netPose, placeCork } from './nets';

describe('a floating cork line', () => {
  it('samples the rotated world footprint and stays on the sea throughout payout and soaking', () => {
    const height = (x: number, z: number, t: number) => 1.18 * Math.sin(x * 0.41 + t) + 0.87 * Math.cos(z * 0.18 - t);
    const waves: WaveSampler = { sample: (x, z, t) => ({ height: height(x, z, t), normal: { x: 0, y: 1, z: 0 } }) };
    const ship = { x: 1060, z: -220 },
      p = { x: 0, y: 0, z: 0, waterY: 0 };
    for (const heading of [0, 1.3, 3.8])
      for (const side of [-1, 1])
        for (const time of [0, 2, 4, 36, 122]) {
          const pose = netPose({
            kind: 'out',
            id: 1,
            elapsedSec: time,
            readyInSec: 60 - time,
            fullInSec: Math.max(0, 120 - time),
            bout: false,
          });
          for (let i = 0; i < 32; i++) {
            placeCork(p, i / 32, pose, 8, side, { x: side * 3.92, y: 3.71, z: 3 }, ship, heading, waves, time);
            expect(p.y - height(p.x, p.z, time)).toBeCloseTo(0.075, 9);
            expect(Math.hypot(p.x - ship.x, p.z - ship.z)).toBeLessThan(32);
            expect(side * ((p.x - ship.x) * Math.cos(heading) - (p.z - ship.z) * Math.sin(heading))).toBeGreaterThan(
              3.9,
            );
          }
        }
  });
  it('scales the representative fish school monotonically, including an empty hold receipt', () => {
    const counts = Array.from({ length: 150 }, (_, i) => catchFishCount(i));
    expect(counts[0]).toBe(0);
    expect(counts[12]).toBeLessThan(counts[28]!);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts.at(-1)).toBe(20);
  });
});
