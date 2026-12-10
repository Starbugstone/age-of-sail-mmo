import { describe, expect, it } from 'vitest';
import { STOWED_SWEEPS } from '@aos/contracts';
import {
  MAX_ROUTE_STOPS,
  activateDestination,
  arriveAtDestination,
  advanceRoute,
  pauseRoute,
  readRouteStops,
  remainingRouteDistance,
  removeRouteStop,
  resumeRoute,
  routeWarningLegs,
  startRoute,
} from './route';

const origin = { x: 0, z: 0 };
const stops = [
  { x: 300, z: 0 },
  { x: 300, z: 400 },
  { x: 600, z: 400 },
];

describe('destination sail orders', () => {
  it('sets only furled sails when free to sail', () => {
    expect(activateDestination('furled', {})).toBe('reefed');
    expect(activateDestination('furled', { rowing: STOWED_SWEEPS })).toBe('reefed');
    expect(activateDestination('reefed', {})).toBe('reefed');
    expect(activateDestination('full', {})).toBe('full');
  });

  it('leaves sails furled while anchored or moored', () => {
    expect(activateDestination('furled', { anchor: { phase: 'weighing', point: origin, weighRemainingSec: 1 } })).toBe(
      'furled',
    );
    expect(activateDestination('furled', { mooredAt: 'velastra' })).toBe('furled');
  });

  it('leaves sails furled during an active sweep order and permits sail once shipping is ordered', () => {
    expect(activateDestination('furled', { rowing: { phase: 'running-out', deployment: 0 } })).toBe('furled');
    expect(activateDestination('furled', { rowing: { phase: 'rowing', deployment: 1 } })).toBe('furled');
    expect(activateDestination('furled', { rowing: { phase: 'shipping', deployment: 0.9 } })).toBe('reefed');
  });

  it('furls at a single or final stop and preserves the sail plan between stops', () => {
    const first = startRoute(origin, stops);
    const second = arriveAtDestination(first, 'full');
    expect(second).toEqual({ route: advanceRoute(first), sails: 'full', notice: '' });
    const third = arriveAtDestination(second.route, 'reefed');
    expect(third).toEqual({ route: advanceRoute(second.route!), sails: 'reefed', notice: '' });
    const finished = { route: null, sails: 'furled', notice: 'Arrived. Sails furled.' };
    expect(arriveAtDestination(third.route, 'reefed')).toEqual(finished);
    expect(arriveAtDestination(null, 'full')).toEqual(finished);
  });
});

describe('voyage routes', () => {
  it('advances one stop at a time and finishes at the last stop', () => {
    const first = startRoute(origin, stops);
    expect(remainingRouteDistance(first, { x: 100, z: 0 })).toBe(900);
    const second = advanceRoute(first)!;
    expect(second.currentIndex).toBe(1);
    expect(remainingRouteDistance(second, { x: 300, z: 100 })).toBe(600);
    const third = advanceRoute(second)!;
    expect(third.currentIndex).toBe(2);
    expect(advanceRoute(third)).toBeNull();
  });

  it.each(['Manual helm', 'Anchor dropped', 'Waypoint unreachable'] as const)(
    'pauses for %s and resumes the same leg',
    (reason) => {
      const current = advanceRoute(startRoute(origin, stops))!;
      const paused = pauseRoute(current, reason);
      expect(paused).toMatchObject({ currentIndex: 1, paused: true, pauseReason: reason });
      expect(resumeRoute(paused)).toEqual(current);
    },
  );

  it('keeps the active stop when you remove a completed one, or advances if you remove it', () => {
    const second = advanceRoute(startRoute(origin, stops))!;
    expect(removeRouteStop(second, 0)).toMatchObject({ stops: stops.slice(1), currentIndex: 0 });
    const third = removeRouteStop(second, 1)!;
    expect(third).toMatchObject({ stops: [stops[0], stops[2]], currentIndex: 1 });
    expect(removeRouteStop(third, 1)).toBeNull();
  });

  it('flags the sampled leg over a shoal while the endpoints remain navigable', () => {
    const water = ({ x, z }: { x: number; z: number }) => x !== 300 || z < 40 || z > 60;
    expect(routeWarningLegs(startRoute(origin, stops), 5, water)).toEqual([1]);
  });

  it('accepts at most twelve finite stops and copies them from the caller', () => {
    const max = Array.from({ length: MAX_ROUTE_STOPS }, (_, i) => ({ x: i * 100, z: 0 }));
    const parsed = readRouteStops(max)!;
    expect(parsed).toEqual(max);
    max[0]!.x = 100;
    expect(parsed[0]!.x).toBe(0);
    expect(readRouteStops(null)).toBeNull();
    expect(() => readRouteStops([...max, origin])).toThrow(RangeError);
    expect(() => readRouteStops([])).toThrow(RangeError);
    expect(() => readRouteStops([{ x: 1e9, z: 0 }])).toThrow(RangeError);
    expect(() => readRouteStops([{ x: '1', z: 0 }])).toThrow(TypeError);
    expect(() => readRouteStops([{ x: 1, z: NaN }])).toThrow(TypeError);
    expect(() => readRouteStops(Array.from({ length: 1 }))).toThrow(TypeError);
    expect(() => readRouteStops({ stops })).toThrow(TypeError);
  });
});
