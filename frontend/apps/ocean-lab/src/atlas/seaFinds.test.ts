import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { expect, it, vi } from 'vitest';
import type { SeaAudio } from '@aos/audio';
import { gullsOverNets, wildlifeConditions } from './medWildlife';
import { dawnMist, mistCells } from './fogBanks';
import { seaSparkle } from './nightWake';
import { createSeaSound } from './seaSound';
import { nearestWreckage } from './wreckage';

it('lays mist only at first light, in light airs and dry weather', () => {
  expect(dawnMist(6.2, 2, 0)).toBe(1);
  for (const [hour, wind, rain] of [
    [12, 2, 0],
    [0, 2, 0],
    [6.2, 12, 0],
    [6.2, 2, 1],
  ] as const)
    expect(dawnMist(hour, wind, rain)).toBe(0);
  const a = new Float64Array(28),
    b = new Float64Array(28);
  const n = mistCells({ x: 1000, z: 1000 }, 86400 * 20000, a);
  expect(n).toBeGreaterThan(0);
  mistCells({ x: 1100, z: 1000 }, 86400 * 20000 + 3600, b);
  // A captain a cable away sees the same nearest bank.
  expect([...b].filter((v) => [...a].includes(v)).length).toBeGreaterThan(4);
});

it('lights the wake on some dark warm nights and never by day or in winter', () => {
  let lit = 0;
  for (let day = 0; day < 60; day++) {
    const evening = Date.UTC(2026, 6, 1 + day, 22);
    if (seaSparkle(evening, 23, 0) > 0) lit++;
    expect(seaSparkle(evening, 12, 0)).toBe(0);
    // The same night on either side of midnight.
    expect(seaSparkle(evening, 23, 0) > 0).toBe(seaSparkle(evening + 3 * 3600000, 2, 0) > 0);
    expect(seaSparkle(Date.UTC(2026, 11, 1 + (day % 28), 22), 23, 0)).toBe(0);
  }
  expect(lit).toBeGreaterThan(10);
  expect(lit).toBeLessThan(35);
});

it('finds the same wreckage from any side, and never near land', () => {
  const starts = Array.from({ length: 134 }, (_, i) => nearestWreckage({ x: 300 * i, z: 0 }, 1e9, () => -5000));
  const found = starts.find((w) => w !== null);
  if (!found) throw new Error('no wreckage in 40 km');
  expect(nearestWreckage({ x: found.x + 5, z: found.z - 5 }, 1e9, () => -5000)).toEqual(found);
  expect(nearestWreckage(found, 1e9, () => -50)).toBeNull();
});

it('puts gulls over a boat only while her nets are down', () => {
  const cast = Date.UTC(2026, 6, 1, 10);
  const boat = { trip: { cast, landing: cast + 720_000, leg: 600_000 }, actorId: -900001, path: [{ x: 5, z: 6 }] };
  const day = wildlifeConditions(cast, 'breeze', 11);
  const at = (sec: number, cond = day) => gullsOverNets([boat], { x: 1, z: 1 }, cast / 1000 + sec, cond);
  expect(at(60)).toMatchObject([{ flock: 'boat', track: { centre: { x: 4, z: 5 } } }]);
  expect(at(-1)).toEqual([]);
  expect(at(121)).toEqual([]);
  expect(at(60, wildlifeConditions(cast, 'storm', 11))).toEqual([]);
  expect(at(60, wildlifeConditions(cast, 'breeze', 23))).toEqual([]);
});

it('follows each flash with one clap', () => {
  const thunder = vi.fn();
  const quiet = { count: 0, nearestM: Infinity, x: 0, y: 0, z: 0 };
  const breath = { kind: 'whale', distanceM: Infinity, x: 0, z: 0, id: 0 } as const;
  const sound = createSeaSound({ thunder } as unknown as SeaAudio, { boils: [], companyGulls: quiet, breath });
  const north = { getViewMatrix: () => Matrix.Identity() } as unknown as Camera;
  const strike = { glow: 0.5, distanceM: 4000, bearing: Math.PI / 2, seed: 7 };
  sound.lightning({ ...strike, glow: 0 }, north);
  sound.lightning(strike, north);
  sound.lightning(strike, north);
  expect(thunder.mock.calls).toEqual([[4000, 1]]);
  sound.lightning({ ...strike, seed: 8 }, north);
  expect(thunder).toHaveBeenCalledTimes(2);
});
