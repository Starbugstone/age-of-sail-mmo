import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, type VoyageReport } from '@aos/net-sync';
import { awayNote, keptCourse, sailingTime, voyageRefusal, voyageStops } from './voyage';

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
  describe('the course on the chart after a join', () => {
    const [a, b, c] = [
      { x: 1, z: 2 },
      { x: 300, z: 4 },
      { x: 5, z: 600 },
    ];
    const under = report({ waypoints: [a, b], currentIndex: 1 });
    const arrived = report({ status: 'arrived', waypoints: [a, b], currentIndex: 2 });
    const stopped = report({ ...under, status: 'stopped' });
    const given = { known: false, inHand: false };
    const byHand = { known: false, inHand: true };

    it('gives way to the voyage when that is the same course', () => {
      expect(keptCourse([a, b], under, given)).toEqual([]);
      expect(keptCourse([b], under, given), 'resumed after a mark').toEqual([]);
      expect(keptCourse([a, b], arrived, given)).toEqual([]);
      expect(keptCourse([a, b], stopped, given), 'held until the captain has checked it').toEqual([]);
      const twice = report({ waypoints: [a, b, a, c], currentIndex: 2 });
      expect(keptCourse([a, c], twice, given), 'a mark that she passes twice').toEqual([]);
      expect(keptCourse([], under, byHand), 'the captain has cleared it').toEqual([]);
    });

    it('stays, without the marks she has passed, when the server does not have it', () => {
      expect(keptCourse([a, b, c], under, given), 'a stop was added').toEqual([b, c]);
      expect(keptCourse([a, b, a], under, given), 'back to where she came by').toEqual([b, a]);
      expect(keptCourse([c], arrived, given), 'an older voyage').toEqual([c]);
      expect(keptCourse([a, b], null, given)).toEqual([a, b]);
      for (const state of [given, byHand]) expect(keptCourse([a, b, c], arrived, state)).toEqual([c]);
    });

    it('ends with an ordinary arrival, also when the server had shortened the voyage', () => {
      const shortened = report({ status: 'arrived', waypoints: [b, c], currentIndex: 2 });
      expect(keptCourse([a, b, c], shortened, { known: true, inHand: false })).toEqual([]);
      expect(keptCourse([a, b], arrived, byHand)).toEqual([]);
    });

    it('stays under the hand of a captain whose order waits', () => {
      expect(keptCourse([a, b], under, byHand), 'she still sails').toEqual([b]);
      expect(keptCourse([a, b], stopped, byHand), 'she stopped short').toEqual([b]);
      expect(keptCourse([a, c], report({ waypoints: [a, b, a, c], currentIndex: 2 }), byHand)).toEqual([a, c]);
    });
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
