import { describe, expect, it } from 'vitest';
import type { BoardingParty } from '@aos/contracts';
import { rushStation } from './rushCrew';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';

function rush(age: number, bearingRad: number, defenders = false): BoardingParty {
  return { age, side: Math.sign(bearingRad) || 1, defenders, beam: trader.beamM, rush: { bearingRad } };
}

describe('the Kestrel rush', () => {
  it('sends three hands past the handspike to clear foredeck spots before the earliest latch', () => {
    const hands = trader.crewStations.filter((p) => p.job === 'lookout' || p.job === 'capstan');
    const stations = (age: number, bearing: number, still = false) =>
      hands.map((p) => rushStation(p, rush(age, bearing), still)!);
    for (let frame = 0; frame <= 75; frame++) {
      const trio = stations(frame / 30, 0);
      for (const [i, p] of trio.entries()) {
        for (const other of trio.slice(i + 1)) expect(Math.hypot(p.x - other.x, p.z - other.z)).toBeGreaterThan(1);
        expect(Math.hypot(Math.max(0, Math.abs(p.x) - 1.06), p.z - trader.anchors.capstan.z)).toBeGreaterThan(0.38);
      }
    }
    const arrived = stations(2.5, 0);
    expect(arrived).toHaveLength(3);
    expect(arrived).toEqual(stations(0, 0, true));
    for (const [i, p] of arrived.entries()) {
      expect(p.z).toBeGreaterThan(7.56);
      expect(p.z).toBeLessThan(trader.anchors.cathead.z - 1.8);
      expect(Math.abs(p.x)).toBeLessThan(1.8);
      expect(Math.abs(p.yaw)).toBeLessThan(30);
      const left = stations(3, -0.01)[i]!,
        right = stations(3, 0.01)[i]!;
      expect(left.x).toBe(right.x);
      expect(left.z).toBe(right.z);
      expect(right.yaw - left.yaw).toBeCloseTo((0.02 * 180) / Math.PI);
    }
  });

  it.each([brig, coaster, trader])('calls the facing watch on $id without moving them across deck', (ship) => {
    for (const side of [-1, 1]) {
      const party = rush(1, side * 1.4, true);
      const hands = ship.crewStations.filter((p) => rushStation(p, party, false));
      expect(hands.length).toBeGreaterThan(0);
      for (const p of hands) {
        const station = rushStation(p, party, false)!;
        expect(station).toMatchObject({ x: p.x, y: p.y, z: p.z });
        expect(Math.sign(p.x)).toBe(side);
        expect(Math.sin((station.yaw * Math.PI) / 180) * side).toBeGreaterThan(0.95);
        expect(rushStation(p, { ...party, rush: undefined }, false)).toBeUndefined();
      }
    }
  });
});
