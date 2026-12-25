import { beforeAll, expect, it, vi } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { distance, ports } from './geography';
import type { CoastTile, TerrainRequest } from './terrain.worker';
import { bed } from './waterImages';

vi.mock('./coastalDem', async (load) => ({
  ...(await load<object>()),
  coastalDem: async (center: Vec2) => (await import('./testLand')).survey(center),
}));
vi.mock('./geography', async (load) => ({
  ...(await load<object>()),
  loadCoast: async () => (await import('./testLand')).coast,
}));
vi.mock('./relief', async (load) => ({
  ...(await load<object>()),
  loadGrid: async () => (await import('./testLand')).grid,
}));

// Painted after the tile is sent, and not looked at here.
vi.mock('./coastalForm', () => ({ landForm: () => () => new Uint8Array(1) }));

const worker = { postMessage: vi.fn(), onmessage: async (_: { data: TerrainRequest }) => {} };
vi.stubGlobal('self', worker);
const port = ports.find((p) => p.town.name === 'Amalfi')!;
const snap = (n: number) => Math.round(n / 512) * 512;
/** The land around a captain some way north of the port. */
async function tile(north: number) {
  worker.postMessage.mockClear();
  await worker.onmessage({ data: { center: { x: snap(port.x), z: snap(port.z) + north }, base: '' } });
  return worker.postMessage.mock.calls[0]![0] as CoastTile;
}
let fromSouth: CoastTile, fromNorth: CoastTile, nearer: CoastTile;
beforeAll(async () => {
  await import('./terrain.worker');
  fromSouth = await tile(-1536);
  fromNorth = await tile(1536);
  nearer = await tile(-1024);
}, 60_000);

/** Colour and number of each strip on the quay, by its cell on the chart. */
function strips({ center, images: { feet, shapes, tones } }: CoastTile) {
  const found = new Map<string, number[]>();
  for (let i = 0; i < tones.length / 16; i++) {
    const at = { x: feet[12 * i]! + center.x, z: feet[12 * i + 2]! + center.z };
    if (tones[16 * i + 3] || distance(at, port) > 260) continue;
    const key = `${Math.floor(at.x / 9)},${Math.floor(at.z / 9)}`;
    found.set(key, [...tones.slice(16 * i, 16 * i + 3), shapes[16 * i + 3]!]);
  }
  return found;
}

it('reflects a port 1,500 m to the north and one 1,500 m to the south', () => {
  const [north, south] = [strips(fromSouth).size, strips(fromNorth).size];
  expect(north).toBeGreaterThan(15);
  expect(south).toBeGreaterThan(15);
});

it('lays the same strips on the chart when the tile moves', () => {
  const before = strips(fromSouth),
    after = strips(nearer);
  const kept = [...before.keys()].filter((key) => after.has(key));
  // A nearer tile sounds the shore more finely, so a few cells at its edge may change.
  expect(kept.length).toBeGreaterThan(0.75 * before.size);
  for (const key of kept)
    for (const [i, value] of before.get(key)!.entries())
      expect(Math.abs(value - after.get(key)![i]!)).toBeLessThan(i < 3 ? 6 : 1e-6);
});

it('tells the quay from the water in front of it, near and far', () => {
  for (const { center, images } of [fromSouth, fromNorth, nearer]) {
    /** The sounding a way inland of the quay's edge, or out from it. */
    const sounding = (inland: number) => {
      const dx = port.x + inland * Math.sin(port.headingRad) - center.x,
        dz = port.z + inland * Math.cos(port.headingRad) - center.z;
      const far = Math.max(Math.abs(dx), Math.abs(dz)) >= bed.nearM;
      const post = (d: number) => Math.round((d / (far ? bed.farM : bed.nearM) / 2 + 0.5) * (bed.side - 1));
      return images.posts[2 * (post(dz) * bed.side + post(dx)) + Number(far)]!;
    };
    expect(sounding(60)).toBeLessThan(128);
    expect(sounding(100)).toBeLessThan(128);
    expect(sounding(-60)).toBeGreaterThan(200);
    expect(sounding(-200)).toBe(255);
  }
});
