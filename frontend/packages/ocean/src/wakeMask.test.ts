import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, onTestFinished, vi } from 'vitest';
import voyage from '@shared/data/sailing/voyage.json';
import { WakeField } from './wake';
import { wakeTexelM, waterline } from './wakeGeometry';

// Put the brig at a texel centre so each probe samples a known world position.
function ship(lengthM: number, beamM: number, x: number) {
  const pos = { x: x + wakeTexelM / 2, z: wakeTexelM / 2 };
  return { lengthM, beamM, pos, position: () => pos, headingRad: () => 0, speedMs: () => 5 };
}

function setup() {
  const engine = new NullEngine();
  const field = new WakeField(new Scene(engine));
  onTestFinished(() => {
    field.dispose();
    engine.dispose();
  });
  const pixels = (field as unknown as { pixels: Uint8Array }).pixels;
  const cell = (col: number, row: number) => pixels[4 * ((192 + row) * 384 + 192 + col) + 1]!;
  return { field, pixels, cell };
}

it('leaves a bubble-rich lane with little foam between the two fresh trails', () => {
  const { field, pixels } = setup();
  // A broad stern keeps the two rail stamps clear of the centre texel.
  const vessel = ship(36, 10, 0);
  vessel.pos.z -= vessel.lengthM * waterline.trailStation;
  field.add(vessel);
  field.advance(0);
  field.paint(0, 0, 0);

  const centre = 4 * (192 * 384 + 192);
  const foam = pixels[centre]!;
  const bubbles = pixels[centre + 2]!;
  expect(foam).toBeGreaterThan(0);
  expect(bubbles).toBeGreaterThan(200);
  for (const rail of [centre - 4, centre + 4]) {
    expect(foam).toBeLessThan(pixels[rail]! / 4);
    expect(bubbles).toBeGreaterThan(pixels[rail + 2]!);
  }
});

it.each([true, false])('keeps both waterlines through a close pass (brig first: %s)', (brigFirst) => {
  const { field, cell } = setup();
  const brig = ship(30, 8, 0);
  const coaster = ship(16, 4.7, 7);
  const ships = brigFirst ? [brig, coaster] : [coaster, brig];
  const remove = ships.map((source) => field.add(source));
  const owner = (col: number, row: number) => ships[(cell(col, row) & 15) - 1];

  for (const row of [-2, 0, 2]) {
    coaster.pos.z = brig.pos.z + row * wakeTexelM;
    field.paint(row + 2, 0, 0);
    // At 3.75 m the coaster's centre is closer, but the brig's rail is nearer.
    expect(owner(1, row)).toBe(brig);
    expect(owner(2, row)).toBe(coaster);
    expect(ships[(cell(1, row) >> 4) - 1]).toBe(coaster);
    expect(ships[(cell(2, row) >> 4) - 1]).toBe(brig);
  }

  // The coaster crosses the bow. Its centre is closer to the stem than the brig's centre.
  coaster.pos.x = brig.pos.x + 11.5;
  coaster.pos.z = brig.pos.z + 4 * wakeTexelM;
  coaster.headingRad = () => Math.PI / 2;
  field.reset();
  field.paint(4, 0, 0);
  expect(owner(2, 0)).toBe(brig);
  expect(owner(0, 4)).toBe(brig);
  expect(owner(1, 4)).toBe(coaster);
  expect(owner(2, 3)).toBe(coaster);
  remove[ships.indexOf(coaster)]!();
  field.paint(4, 0, 0);
  expect(owner(2, 3)).toBe(brig);
  expect(cell(2, 3) >> 4).toBe(0);
});

it.each([
  [30, 8],
  [16, 4.7],
  [27, 7.1],
])('retains the %s m hull 8 cm off its rail in a cell centred nearer the passing coaster', (length, beam) => {
  const { field, cell } = setup();
  const left = ship(length, beam, 0);
  left.pos.x = wakeTexelM + 0.01 - waterline.halfBeam * beam;
  const right = ship(16, 4.7, 0);
  right.pos.x = left.pos.x + (beam + right.beamM) / 2 + 2;
  field.add(left);
  field.add(right);
  field.paint(0, 0, 0);

  // Both probes are in the same texel. Its centre alone would give both to slot 2.
  const leftProbe = left.pos.x + waterline.halfBeam * beam + 0.08;
  const rightProbe = right.pos.x - waterline.halfBeam * right.beamM - 0.08;
  expect(Math.floor(leftProbe / wakeTexelM)).toBe(1);
  expect(Math.floor(rightProbe / wakeTexelM)).toBe(1);
  expect(cell(1, 0)).toBe(0x12);
});

it('keeps the nearest two of eight slots and repaints when a retired track shifts them', () => {
  const { field, cell } = setup();
  const remove = [12, 9, 6, 8, 11, 5, 1, 3, 0].map((x) => field.add(ship(30, 8, x)));
  field.paint(0, 0, 0);
  expect(cell(0, 0)).toBe(0x87);
  remove[6]!();
  field.paint(0, 0, 0);
  expect(cell(0, 0)).toBe(0x68);
  // No recorded trail, so the former ninth track can enter slot eight immediately.
  field.advance(0);
  field.paint(0, 0, 0);
  expect(cell(0, 0)).toBe(0x78);
});

it('repaints on every accumulated tenth of a second and skips earlier frames', () => {
  const { field } = setup();
  const update = vi.spyOn(field.texture, 'update');
  let t = 10;
  for (let i = 0; i < 20; i++) {
    field.paint(t, 0, 0);
    expect(update).toHaveBeenCalledTimes(i + 1);
    field.paint(t + 0.099, 0, 0);
    expect(update).toHaveBeenCalledTimes(i + 1);
    t += 0.1;
  }
});

it('replays identical pressure stamps after resetting an odd number of records', () => {
  const { field, pixels } = setup();
  const brig = ship(30, 8, 0);
  field.add(brig);
  function replay() {
    field.reset();
    for (let i = 0; i < 7; i++) {
      brig.pos.z = 2 * i;
      field.advance(i / 10);
    }
    field.paint(1, 0, 0);
  }
  replay();
  const first = pixels.slice();
  expect(first.some((value, i) => i % 4 === 3 && value > 0)).toBe(true);
  replay();
  expect(pixels.every((value, i) => value === first[i])).toBe(true);
});

it('breaks white along the arms of the V, clear of the churned lane', () => {
  const { field, pixels } = setup();
  const vessel = ship(30, 8, 0);
  field.add(vessel);
  for (let t = 0; t <= 8; t += 0.125) {
    vessel.pos.z = 5 * voyage.groundScale * t;
    field.advance(t);
  }
  field.paint(8, 0, vessel.pos.z);
  // White water summed over the hundred metres astern, by distance from the track.
  const across = Array.from({ length: 40 }, (_, col) => {
    let sum = 0;
    for (let row = 0; row * wakeTexelM < 100; row++) sum += pixels[4 * ((192 - row) * 384 + 192 + col)]!;
    return sum;
  });
  const lane = Math.ceil(10 / wakeTexelM);
  expect(Math.max(...across.slice(lane))).toBeGreaterThan(200);
  const arm = across.indexOf(Math.max(...across.slice(lane)));
  expect(arm * wakeTexelM).toBeLessThan(40);
});
