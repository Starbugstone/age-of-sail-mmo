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
const port = ports.find((p) => p.town.name === 'Genoa')!;
const snap = (n: number) => Math.round(n / 512) * 512;
/** The land around a captain some way north of the port. */
async function tile(north: number) {
  worker.postMessage.mockClear();
  await worker.onmessage({ data: { center: { x: snap(port.x), z: snap(port.z) + north }, base: '' } });
  return worker.postMessage.mock.calls[0]![0] as CoastTile;
}
let fromSouth: CoastTile, fromNorth: CoastTile, nearer: CoastTile, farther: CoastTile;
beforeAll(async () => {
  await import('./terrain.worker');
  fromSouth = await tile(-1536);
  fromNorth = await tile(1536);
  nearer = await tile(-1024);
  farther = await tile(-3072);
}, 60_000);

/** The strength of each lamp near the port, by its place on the chart. */
function paths({ center, images: { feet, shapes } }: CoastTile) {
  const found = new Map<string, number>();
  for (let i = 0; i < feet.length / 12; i++) {
    const at = { x: feet[12 * i]! + center.x, z: feet[12 * i + 2]! + center.z };
    if (distance(at, port) < 260) found.set(`${at.x.toFixed(1)},${at.z.toFixed(1)}`, shapes[8 * i + 1]!);
  }
  return found;
}

it('lays the light of a lighthouse on the water 1,500 m to the north and 1,500 m to the south', () => {
  const [lantern] = paths(fromNorth).keys();
  expect(lantern).toBeDefined();
  expect(paths(fromSouth).has(lantern!)).toBe(true);
});

it('keeps that light where it was, and as strong, when the tile moves', () => {
  for (const [place, strength] of paths(fromNorth)) expect(paths(nearer).get(place)).toBeCloseTo(strength, 5);
  // Also from a tile whose own middle is far from any harbour.
  const [lantern, strength] = [...paths(farther)][0]!;
  expect(paths(nearer).get(lantern)).toBeCloseTo(strength, 5);
  // The lamps of the quay join it once the port is near.
  expect(paths(nearer).size).toBeGreaterThan(8);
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
