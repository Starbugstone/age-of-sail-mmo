import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { it, expect } from 'vitest';
import config from '@shared/data/pve/gunnery.json';
import { Coast } from '../geography';
import { fittingProblem } from '../armament';
import {
  advance,
  battery,
  changeTarget,
  degrees,
  fire,
  lay,
  readDrill,
  readiness,
  result,
  startDrill,
  targets,
} from './drill';

it('issues a legal battery and keeps the entire range in deep open water', () => {
  const b = gunzipSync(
    readFileSync(new URL('../../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url)),
  );
  const coast = new Coast(new Int32Array(b.buffer, b.byteOffset, b.byteLength / 4));
  const { x, z } = config.position;
  expect(coast.signedDistance(x, z)).toBeLessThan(-Math.max(...targets.map((t) => t.distanceM)) - 30);
  expect(battery.length).toBe(3);
  const fitted: string[] = [];
  for (const pair of battery) {
    expect(fittingProblem(fitted, 100, pair.id)).toBe('');
    fitted.push(pair.id);
  }
  expect(targets.every((t) => battery.some((p) => p.gun.rangeM >= t.distanceM))).toBe(true);
});

it('limits the traverse on both beams including a heading crossing north', () => {
  const m = targets[0]!;
  expect(lay(0, m)).toMatchObject({ side: 'starboard', bears: true });
  expect(lay(Math.PI, m)).toMatchObject({ side: 'port', bears: true });
  expect(lay(2 * Math.PI - 5 / degrees, m).error).toBeCloseTo(5);
  expect(lay(-8 / degrees, m).bears).toBe(false);
  expect(lay(10 / degrees, m).error).toBeCloseTo(-10);
});

it('spends one charge and one ball per gun at the order, then applies damage once at each arrival', () => {
  const d = startDrill();
  expect(fire(d, 'port', 0, 0, 0)).toBe(false);
  expect(fire(d, 'starboard', 0, 0, 0)).toBe(true);
  expect(fire(d, 'starboard', 0, 0, 0)).toBe(false);
  expect(d).toMatchObject({ shot: 15, charges: 15, hits: 0, fired: 3 });
  changeTarget(d, 1);
  expect(d.selected).toBe(0);
  const first = d.salvo[0]!;
  advance(d, first.arrives - 0.001);
  expect(d.hits).toBe(0);
  advance(d, first.arrives);
  advance(d, first.arrives);
  expect(d.hits).toBe(1);
  expect(d.damage[0]!.hull).toBe(4);
  advance(d, 5);
  expect(d.hits).toBe(3);
  expect(readDrill(d, 5, 0)).toMatchObject({ broken: true, hull: 0, sail: 8, down: 1 });
  expect(fire(d, 'starboard', 40, 0, 0)).toBe(false);
  changeTarget(d, -1);
  expect(d.selected).toBe(3);
});

it('misses cost ammunition, with independent sides, stations, calibres and ripple times', () => {
  const d = startDrill();
  fire(d, 'starboard', 0, 0.6, 0);
  advance(d, 2);
  expect(d.hits).toBe(0);
  expect(readiness(d, 'port', 2).ready).toBe(3);
  expect(readiness(d, 'starboard', 21.999).ready).toBe(0);
  expect(readiness(d, 'starboard', 22).ready).toBe(1);
  expect(readiness(d, 'starboard', 23).ready).toBe(2);
  expect(readiness(d, 'starboard', 30).ready).toBe(2);
  expect(readiness(d, 'starboard', 31).ready).toBe(3);
  fire(d, 'starboard', 23, 0, 0);
  expect(d.salvo.map((r) => r.station)).toEqual([1, 3]);
  advance(d, 26);
  expect(d.damage[0]).toMatchObject({ hull: 8, sail: 0, brokenAt: null });
  expect(readiness(d, 'starboard', 31).ready).toBe(1);
});

it('keeps short guns loaded at distance and can bring down the target sail without a hull hit', () => {
  const d = startDrill();
  changeTarget(d, -1);
  d.aim = 'sail';
  expect(fire(d, 'port', 0, -39 / degrees, 0)).toBe(true);
  expect(d.salvo.map((r) => r.station)).toEqual([2]);
  expect(d).toMatchObject({ shot: 17, charges: 17 });
  advance(d, 4);
  expect(d.hits).toBe(0);
  advance(d, 5);
  expect(readDrill(d, 5, 0)).toMatchObject({ broken: true, hull: 6, sail: 0 });
  changeTarget(d, 1);
  expect(readiness(d, 'port', 5).ready).toBe(2);
});

it.each(['shot', 'charges'] as const)(
  'never overdraws %s and settles the last round before declaring the magazine empty',
  (k) => {
    const d = startDrill();
    d[k] = 1;
    expect(fire(d, 'starboard', 1, 0, 0)).toBe(true);
    expect(result(d)).toBe('firing');
    advance(d, 3);
    expect(result(d)).toBe('empty');
    expect(d[k]).toBe(0);
    expect(d.fired).toBe(1);
    expect(fire(d, 'port', 31, Math.PI, 0)).toBe(false);
    expect(d[k]).toBe(0);
  },
);

it('can clear the course with the issued load, independently of frame subdivision', () => {
  function run(stepped: boolean) {
    const d = startDrill();
    targets.forEach((m, i) => {
      const side = m.bearing < 0 ? 'port' : 'starboard';
      const heading = m.bearing + ((side === 'port' ? 1 : -1) * Math.PI) / 2;
      expect(d.selected).toBe(i);
      expect(fire(d, side, 18 * i, heading, 0)).toBe(true);
      if (stepped) for (let frame = 0; frame < 300; frame++) advance(d, 18 * i + frame / 60);
      advance(d, 18 * i + 5);
      changeTarget(d, 1);
    });
    expect(result(d)).toBe('cleared');
    expect(d.fired).toBe(10);
    expect(d.hits).toBe(10);
    return d;
  }
  expect(run(true)).toEqual(run(false));
});
