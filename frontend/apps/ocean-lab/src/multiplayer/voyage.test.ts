import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, type VoyageReport } from '@aos/net-sync';
import { awayNote, ownCourse, sailingTime, voyageRefusal, voyageStops } from './voyage';

const report = (patch: Partial<VoyageReport>): VoyageReport => ({
  status: 'sailing',
  rev: 1,
  waypoints: [{ x: 1, z: 2 }],
  currentIndex: 0,
  remainingSeconds: 1800,
  progress: 0.8,
  distanceSailedM: 136_407,
  ...patch,
});

describe('voyage words', () => {
  it('keeps the marks of a course that the server does not have, except those she has passed', () => {
    const [a, b, c] = [
      { x: 1, z: 2 },
      { x: 300, z: 4 },
      { x: 5, z: 600 },
    ];
    const under = report({ waypoints: [a, b], currentIndex: 1 });
    const arrived = report({ status: 'arrived', waypoints: [a, b], currentIndex: 2 });
    // The same course: the voyage says what is left of it.
    expect(ownCourse([a, b], under)).toEqual([]);
    expect(ownCourse([b], under), 'paused after a mark').toEqual([]);
    expect(ownCourse([a, b], arrived), 'an ordinary arrival').toEqual([]);
    const twice = report({ waypoints: [a, b, a, c], currentIndex: 2 });
    expect(ownCourse([a, c], twice), 'a mark that she passes twice').toEqual([]);
    // Another course.
    expect(ownCourse([a, b, c], under), 'a stop was added').toEqual([b, c]);
    expect(ownCourse([a, b, a], under), 'back to where she came by').toEqual([b, a]);
    expect(ownCourse([a, b, c], arrived)).toEqual([c]);
    expect(ownCourse([c], arrived), 'an older voyage').toEqual([c]);
    expect(ownCourse([a, b], null)).toEqual([a, b]);
  });

  it('says how long is left', () => {
    expect(sailingTime(20)).toBe('under a minute');
    expect(sailingTime(1780)).toBe('30 min');
    expect(sailingTime(3 * 3600 + 5 * 60)).toBe('3 h 05 min');
  });

  it('writes the note of a return, once the ship has sailed', () => {
    expect(awayNote(report({}))).toBe('While you were away your ship sailed 73.7 nm. 30 min to the waypoint.');
    expect(
      awayNote(report({ status: 'arrived', remainingSeconds: 0, arrivedAtMs: Date.UTC(2026, 11, 13, 14, 59) })),
    ).toBe('While you were away your ship sailed 73.7 nm and reached its waypoint at 14:59 UTC.');
    expect(awayNote(report({ status: 'stopped', remainingSeconds: null }))).toBe(
      'While you were away your ship sailed 73.7 nm and stopped short of its waypoint.',
    );
    const route = {
      waypoints: [
        { x: 1, z: 2 },
        { x: 3, z: 4 },
      ],
    };
    expect(awayNote(report(route))).toBe('While you were away your ship sailed 73.7 nm. 30 min to the last waypoint.');
    expect(awayNote(report({ ...route, status: 'stopped', remainingSeconds: null }))).toBe(
      'While you were away your ship sailed 73.7 nm and stopped short of its last waypoint.',
    );
    expect(awayNote(report({ distanceSailedM: 0 }))).toBeNull();
    expect(awayNote(null)).toBeNull();
  });

  it('explains a refused route', () => {
    expect(voyageRefusal({ request: 'voyage', status: 422, code: 'route_blocked', message: 'x', leg: 0 })).toMatch(
      /Land lies/,
    );
    expect(voyageRefusal({ request: 'voyage', status: 403, code: 'other', message: 'Nope' })).toMatch(/Nope/);
  });

  it('sends every plotted turn within the server request limit', () => {
    const stops = Array.from({ length: 160 }, (_, i) => ({ x: -1929000.123456 + i, z: -1001000.123456 }));
    const waypoints = voyageStops(stops);
    expect(waypoints).toHaveLength(stops.length);
    expect(waypoints.length).toBeLessThanOrEqual(DEFAULT_TUNING.voyageMaxWaypoints);
    expect(waypoints.at(-1)).toEqual({ x: -1928841.123, z: -1001000.123 });
    expect(
      JSON.stringify({ epoch: 2000000000, commandId: 'a'.repeat(64), waypoints, sails: 'reefed' }).length,
    ).toBeLessThan(8192);
  });
});
