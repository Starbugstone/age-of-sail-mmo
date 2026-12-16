import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type { WakeSource } from '@aos/contracts';
import { immersedWidth, wakeTexelM } from './wakeGeometry';
import { Track, WakeField } from './wake';

function brig(x = 0, z = 0) {
  const pos = { x, z };
  const pose = { pos, headingRad: 0, pitchRad: 0, rollRad: 0, heaveM: 0 };
  return {
    pose,
    lengthM: 30,
    beamM: 8,
    position: () => pos,
    headingRad: () => pose.headingRad,
    speedMs: () => 5,
  } satisfies WakeSource;
}

function contactAt(field: WakeField, x: number, z: number) {
  const i = Math.floor((x - field.bounds.x) / wakeTexelM);
  const j = Math.floor((z - field.bounds.y) / wakeTexelM);
  return (field as unknown as { pixels: Uint8Array }).pixels[4 * (j * 384 + i) + 1];
}

describe('moving waterline', () => {
  it.each([
    [30, 8, 1],
    [27, 7.1, 0.9],
    [16, 4.7, 0.6],
  ])('fits the rounded bilge, stern and fine entry on the %s m hull', (length, beam, vertical) => {
    // Measured (height, forward, half-breadth) from the shipyard skin at
    // five frames, before the three hulls are scaled by the exporter.
    const probes = [
      [-1.6, -12.233, 0.9137],
      [-1.6, -10.6396, 1.4774],
      [-1.6, 0, 2.3286],
      [-1.6, 10.6552, 1.0865],
      [-1.6, 12.0084, 0.4483],
      [0, -12.7217, 2.1498],
      [0, -10.8, 2.9389],
      [0, 0, 3.759],
      [0, 10.8354, 2.0222],
      [0, 12.4423, 0.9301],
      [1.3, -13.1187, 2.7644],
      [1.3, -10.9303, 3.4672],
      [1.3, 0, 3.9674],
      [1.3, 10.9818, 2.3116],
      [1.3, 12.7948, 1.1249],
    ] as const;
    for (const [y, z, x] of probes) {
      const width = immersedWidth(length, beam, (z * length) / 30, y * vertical);
      expect(Math.abs(width - (x * beam) / 8)).toBeLessThan(0.013 * beam);
    }
    expect(immersedWidth(length, beam, 0.45 * length, 0)).toBe(0);
    expect(immersedWidth(length, beam, 0.45 * length, vertical)).toBeGreaterThan(0);
  });

  it.each([-1, 1])('follows ground curvature through a wrapped heading, turning %s', (side) => {
    const source = brig();
    const track = new Track(source);
    source.pose.headingRad = side * (2 * Math.PI - 0.025);
    track.record(3);
    const distance = 0.675;
    source.pose.pos.z += distance;
    source.pose.headingRad = 0;
    track.record(3.1);
    expect(track.groundSpeed[1]).toBeCloseTo(distance / 0.1, 5);
    expect(track.curvature[1]).toBeCloseTo((side * 0.025) / distance, 5);
    expect(side * track.swing).toBeGreaterThan(0);
    const held = track.swing;
    track.record(3.1);
    expect(track.swing).toBe(held);
    source.pose.pos.x = 125;
    source.pose.headingRad = 1;
    track.record(3.2);
    expect(track.curvature[2]).toBe(0);
    expect(track.swing).toBe(0);
  });

  it('keeps the stopped hull in the contact mask and updates its roll without thrust', () => {
    const engine = new NullEngine();
    const field = new WakeField(new Scene(engine));
    try {
      const ship = { ...brig(), speedMs: () => 0 };
      field.add(ship);
      field.advance(0);
      field.paint(0, 0, 0);
      for (const sign of [-1, 1]) {
        ship.pose.rollRad = sign * 0.2;
        field.updateContacts(0, 0, 500, ship);
        expect(field.sizes[2]).toBe(0);
        expect(field.attitudes[1]).toBeCloseTo(Math.sin(ship.pose.rollRad));
        expect(contactAt(field, sign * immersedWidth(30, 8, 0, 0), 0)).toBe(1);
      }
    } finally {
      field.dispose();
      engine.dispose();
    }
  });

  it('updates the live attitude between paints and clears it on a reset or despawn', () => {
    const engine = new NullEngine();
    const field = new WakeField(new Scene(engine));
    try {
      const ship = brig();
      const remove = field.add(ship);
      field.advance(0);
      field.paint(0, 0, 0);
      expect(contactAt(field, 0, -22)).toBe(1);
      expect(contactAt(field, 0, -42)).toBe(0);
      ship.pose.rollRad = 0.31;
      ship.pose.pitchRad = -0.18;
      ship.pose.heaveM = -0.45;
      ship.pose.headingRad = 0.027;
      ship.pose.pos.z = 0.67;
      field.advance(0.09);
      const swing = field.updateContacts(0, 0, 500, ship);
      expect(swing).toBeCloseTo(field.attitudes[3]!, 6);
      expect(field.updateContacts(0, 0, 500, brig())).toBe(0);
      expect(field.attitudes[0]).toBeCloseTo(Math.sin(-0.18), 6);
      expect(field.attitudes[1]).toBeCloseTo(Math.sin(0.31), 6);
      expect(field.attitudes[2]).toBeCloseTo(-0.45, 6);
      expect(field.attitudes[3]).toBeGreaterThan(0);
      field.reset();
      expect(field.updateContacts(0, 0, 500, ship)).toBe(0);
      expect(field.attitudes[3]).toBe(0);
      remove();
      field.updateContacts(0, 0, 500);
      field.paint(0.09, 0, 0);
      expect(contactAt(field, 0, -22)).toBe(0);
      expect(field.attitudes.every((x) => x === 0)).toBe(true);
    } finally {
      field.dispose();
      engine.dispose();
    }
  });
});
