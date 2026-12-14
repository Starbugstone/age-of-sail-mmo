import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, type VoyageReport } from '@aos/net-sync';
import { awayNote, sailingTime, voyageRefusal, voyageStops } from './voyage';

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
    expect(voyageRefusal({ request: 'voyage', status: 422, code: 'voyage_too_long', message: 'x' })).toMatch(/Too far/);
    expect(voyageRefusal({ request: 'voyage', status: 403, code: 'other', message: 'Nope' })).toMatch(/Nope/);
  });

  it('sends at most one voyage worth of stops and keeps the rest in order', () => {
    const stops = Array.from({ length: 30 }, (_, i) => ({ x: i, z: -i }));
    const { now, later } = voyageStops(stops);
    expect(now).toEqual(stops.slice(0, DEFAULT_TUNING.voyageMaxWaypoints));
    expect(later).toEqual(stops.slice(DEFAULT_TUNING.voyageMaxWaypoints));
    expect(voyageStops(stops.slice(0, 3))).toEqual({ now: stops.slice(0, 3), later: [] });
    expect(voyageStops(stops, 25).later).toHaveLength(5);
    expect(() => voyageStops(stops, 0)).toThrow(RangeError);
  });
});
