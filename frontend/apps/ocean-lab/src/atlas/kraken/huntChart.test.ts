import { describe, expect, it } from 'vitest';
import type { KrakenWindow } from '@aos/net-sync';
import { atHuntStation, huntMark, huntNotice, insideHunt, routeEntersHunt } from './huntChart';

const start = Date.UTC(2026, 11, 21, 0);
const hour = 3600000;
const ground: KrakenWindow = {
  name: 'Northern Adriatic',
  x: -177600,
  z: 788800,
  radiusM: 720,
  announcedMs: start - 6 * hour,
  startsMs: start,
  endsMs: start + hour,
  maxParticipants: 8,
  rewardSilver: 120,
  rewardPerExtraSilver: 30,
};
const at = (x: number, z = 0) => ({ x: ground.x + x, z: ground.z + z });

describe('shared hunting ground on the chart', () => {
  it('uses the announced UTC window across midnight and removes a resolved or expired hunt', () => {
    expect(huntNotice(ground, ground.announcedMs - 1)).toBeNull();
    expect(huntNotice(ground, ground.announcedMs)).toMatchObject({
      active: false,
      countdown: 'in 6 h',
      hours: '00:00–01:00 UTC',
    });
    expect(huntNotice(ground, start - 63 * 60000)?.countdown).toBe('in 1 h 3 min');
    expect(huntNotice(ground, start)).toMatchObject({ active: true, countdown: '1 h left' });
    expect(huntNotice(ground, ground.endsMs - 1)?.countdown).toBe('1 min left');
    expect(huntNotice(null, start)).toBeNull();
    expect(huntNotice(ground, ground.endsMs)).toBeNull();
  });

  it('catches crossings between distant waypoints and respects the same open boundary as the server', () => {
    expect(routeEntersHunt(ground, at(-5000, 900), [at(-5000), at(5000)])).toBe(true);
    expect(routeEntersHunt(ground, at(-5000, 720), [at(5000, 720)])).toBe(false);
    expect(routeEntersHunt(ground, at(-5000), [at(-5000), at(-720)])).toBe(false);
    expect(routeEntersHunt(ground, at(0), [at(5000)])).toBe(true);
    expect(insideHunt(ground, at(0, -720))).toBe(false);
    expect(insideHunt(ground, at(0, -719))).toBe(true);
  });

  it('does not send a drifting ship back to itself or stop a course to a different position', () => {
    expect(atHuntStation(ground, at(3), at(3))).toBe(true);
    expect(atHuntStation(ground, at(310), at(307))).toBe(true);
    expect(atHuntStation(ground, at(40), at(0))).toBe(true);
    expect(atHuntStation(ground, at(40), at(54))).toBe(false);
    expect(atHuntStation(ground, at(140), at(0))).toBe(false);
    expect(atHuntStation(ground, at(721), at(719))).toBe(false);
    expect(atHuntStation(ground, at(719), at(721))).toBe(false);
  });

  it('keeps the boundary fixed when moving its touch target to clear a port name', () => {
    const mark = huntMark({ x: 200, y: 300 }, 36, 400, 600, [])!;
    expect(mark).toMatchObject({ x: 200, y: 300, radius: 36 });
    const nearPort = huntMark({ x: 200, y: 300 }, 36, 400, 600, [{ l: 220, r: 310, t: 225, b: 261 }])!;
    expect(nearPort).toMatchObject({ x: mark.x, y: mark.y, radius: mark.radius });
    expect(nearPort.top).not.toBe(mark.top);
    expect(Math.hypot(nearPort.rimX - mark.x, nearPort.rimY - mark.y)).toBeCloseTo(mark.radius);
  });

  it('preserves the visible edge of a cropped hazard without leaving a stray icon after panning away', () => {
    const partial = huntMark({ x: -4, y: 77 }, 28.8, 320, 154, [])!;
    expect(partial.x).toBeLessThan(0);
    expect(partial.left).toBeGreaterThanOrEqual(22);
    expect(partial.top + 22).toBeLessThan(154 - 44);
    expect(huntMark({ x: -32, y: 77 }, 28.8, 320, 154, [])).toBeNull();
    expect(huntMark({ x: 0, y: 0 }, 0, 0, 0, [])).toBeNull();
  });
});
