import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BoardingParty } from '@aos/contracts';
import { writeCrewPose } from './crew';
import { createCrew } from './crewView';
import { rushStation, writeRushPose } from './rushCrew';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';

function rush(age: number, bearingRad: number, defenders = false): BoardingParty {
  return { age, side: Math.sign(bearingRad) || 1, defenders, beam: trader.beamM, rush: { bearingRad } };
}

describe('the Kestrel rush', () => {
  it('uses the same watch for the rush, ordinary boarding and release', () => {
    const engine = new NullEngine();
    try {
      const scene = new Scene(engine);
      const material = new PBRMaterial('cloth', scene);
      const meshes = ['DeckhandNear', 'DeckhandDistant', 'SkipperNear', 'SkipperDistant'].map((name) => {
        const mesh = CreateBox(name, {}, scene);
        mesh.material = material;
        return mesh;
      });
      const watch = createCrew(
        meshes,
        trader.crewStations,
        trader.anchors.capstan.z,
        trader.capstanDeck,
        trader.id,
        'red-kestrel',
        new Map(),
      );
      function update(boarding?: BoardingParty) {
        watch.update(
          'full',
          3,
          {
            boarding,
            sails: 'furled',
            lightsOn: false,
            apparentWindRelRad: 0,
            apparentWindSpeedMs: 0,
            sailFill: 0,
            speedMs: 0,
          },
          false,
          0,
          0,
          0,
        );
        expect(watch.inspect().count).toBe(trader.crewStations.length);
        return watch.inspect().activities.filter((a) => a === 'boarding').length;
      }
      expect(update(rush(2.5, 0))).toBe(3);
      expect(update({ age: 3, side: 1, defenders: true, beam: trader.beamM })).toBe(4);
      expect(update()).toBe(0);
      const hands = trader.crewStations.filter((p) => p.job !== 'captain');
      for (const [i, matrix] of meshes[0]!.thinInstanceGetWorldMatrices().entries()) {
        expect(matrix.m[12]).toBeCloseTo(hands[i]!.x);
        expect(matrix.m[14]).toBeCloseTo(hands[i]!.z);
      }
    } finally {
      engine.dispose();
    }
  });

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
      expect(p.stride).toBe(0);
      expect(p.lift).toBe(0);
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
        expect(station).toMatchObject({ x: p.x, y: p.y, z: p.z, stride: 0, lift: 0 });
        expect(Math.sign(p.x)).toBe(side);
        expect(Math.sin((station.yaw * Math.PI) / 180) * side).toBeGreaterThan(0.95);
        expect(rushStation(p, { ...party, rush: undefined }, false)).toBeUndefined();
      }
    }
  });

  it('turns the captain without turning the wheel, signals and hauls on separate beats', () => {
    const sample = (job: string, t: number, still = false, bearingRad = 1.3) => {
      const pose = new Float32Array(4);
      writeCrewPose(pose, 0, job === 'captain' ? 'helm' : 'boarding', t, 0, 0.5, still);
      writeRushPose(pose, 0, job, { bearingRad, latchedSec: t }, t, 0, still);
      return pose;
    };
    expect(sample('captain', 0)[3]).toBeCloseTo(-0.37);
    expect(sample('captain', 0)[0]).toBeLessThan(-0.7);
    expect(sample('captain', 0, false, -1.3)[0]).toBeGreaterThan(0.7);
    expect(sample('lookout', 0.33)[1]).toBeGreaterThan(0.5);
    expect(sample('capstan', 0.33)[0]! - sample('capstan', 1)[0]!).toBeGreaterThan(0.35);
    for (const job of ['captain', 'lookout', 'capstan', 'rail']) {
      expect(sample(job, 0.33)).not.toEqual(sample(job, 1));
      expect(sample(job, 0.33, true)).toEqual(sample(job, 1, true));
    }
  });
});
