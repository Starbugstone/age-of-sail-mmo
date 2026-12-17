import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import rules from '@shared/data/economy/coastal-markets.json';
import parity from '@shared/data/economy/merchant-parity.json';
import data from '@shared/data/world/mediterranean/shipping.json';
import { towns } from './directory';
import { profile, quote, soloListing, soloMarket } from './markets';
import { merchantLot, merchantUnits, merchantWindowMs, portStreams, soloMerchant } from './merchantSupply';
import { memoryStore } from './soloStore';

const TICK_MS = rules.tickSeconds * 1000;
const NOON = Date.UTC(2026, 11, 15, 12, 0, 0);
const byId = new Map(towns.map((t) => [t.id, t]));
/** Every listed line that a lane serves, with its streams. */
const laneLines = towns.flatMap((town) => {
  const market = profile(town);
  const streams = portStreams(town.id);
  return market.goods
    .filter((id) => streams[id])
    .map((id) => ({ town, port: town.id, id, line: market.line(id), streams: streams[id]! }));
});
// A busy major port, a regional port, a small town, villages and a port with an export lane.
const PARITY_PORTS = [
  'gn-361058',
  'gn-745044',
  'gn-2470656',
  'gn-3164603',
  'gn-3181402',
  'gn-2509954',
  'gn-3185728',
  'gn-363243',
  'gn-3183719',
];

function vectors() {
  const out: [string, string, number, number, number][] = [];
  for (const port of PARITY_PORTS) {
    const market = profile(byId.get(port)!);
    for (const id of Object.keys(portStreams(port)).sort()) {
      if (!market.goods.includes(id)) continue;
      const target = market.line(id).target;
      for (let i = 0; i < 8; i++) {
        // Spread over two days, off the half-hour and on it.
        const now = NOON + i * 6 * 3600 * 1000 + (i % 2 ? 0 : 7 * 60 * 1000 + 13);
        out.push([port, id, target, now, soloMerchant(port, id, target, now)]);
      }
    }
  }
  return out;
}

describe('merchant supply', () => {
  it('matches the server for the built-in timetable', () => {
    // UPDATE_PARITY=1 npx vitest run merchantSupply rewrites the fixture MerchantSupplyTest.php reads.
    const fixture = {
      note: 'Pinned by frontend/apps/ocean-lab/src/atlas/merchantSupply.test.ts and backend/tests/Functional/MerchantStockTest.php. Each row: [port, good, line target, UTC ms, merchant units]. Regenerate with UPDATE_PARITY=1 npx vitest run merchantSupply after an intended rule or timetable change.',
      windowMs: merchantWindowMs,
      vectors: vectors(),
    };
    if (process.env.UPDATE_PARITY) {
      const path = new URL('../../../../../shared/data/economy/merchant-parity.json', import.meta.url);
      const text = JSON.stringify(fixture, null, 2).replace(
        /\[\s*\n((?:\s*(?:-?\d+|"[^"]*"),?\n)+)\s*\]/g,
        (_, items: string) =>
          '[' +
          items
            .split(',')
            .map((v) => v.trim())
            .join(', ') +
          ']',
      );
      writeFileSync(path, text + '\n');
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(fixture);
    }
    expect(fixture).toEqual(parity);
    expect(fixture.vectors.some((v) => v[4] > 0) && fixture.vectors.some((v) => v[4] < 0)).toBe(true);
  });

  it('counts only trading slots and the right cargo at each end of a lane', () => {
    const lane = data.routes[0]!;
    const home = portStreams(lane.a),
      far = portStreams(lane.b);
    const traders = Math.ceil(lane.count / 4);
    // The home port loses the outbound cargo and gains the inbound one; the far end the reverse.
    expect(home[lane.outbound]!.filter((s) => s[7] === 0 && s[4] === -1)).toHaveLength(traders);
    expect(home[lane.inbound]!.filter((s) => s[7] === 0 && s[4] === 1)).toHaveLength(traders);
    expect(far[lane.outbound]!.filter((s) => s[7] === 0 && s[4] === 1)).toHaveLength(traders);
    expect(far[lane.inbound]!.filter((s) => s[7] === 0 && s[4] === -1)).toHaveLength(traders);
    for (const s of home[lane.outbound]!.filter((s) => s[7] === 0)) expect((s[0] - 1) % 4).toBe(0);
  });

  it('moves a price only when a call lands or leaves the window, never all at once at :00 or :30', () => {
    let boundaries = 0,
      moved = 0;
    for (const { line, streams } of laneLines.slice(0, 400)) {
      const lot = merchantLot(line.target);
      for (let tick = 0; tick < 48; tick++) {
        const at = NOON + tick * TICK_MS;
        const step = merchantUnits(streams, line.target, at) - merchantUnits(streams, line.target, at - 1);
        boundaries++;
        if (step !== 0) moved++;
        // One millisecond can hold one call landing and one leaving the window, nothing more.
        expect(Math.abs(step)).toBeLessThanOrEqual(2 * lot);
      }
    }
    expect(moved / boundaries).toBeLessThan(0.01);
  });

  it('bounds short-term noise and lasting freight on every served line', () => {
    let clamped = 0,
      samples = 0;
    for (const { line, streams } of laneLines) {
      const lot = merchantLot(line.target);
      // Calls in the window: at most one per stream per cycle, plus one at the window's edge.
      const bound = streams.reduce(
        (n, s) => n + lot * (Math.floor((rules.merchants.windowSeconds * 1000) / s[3]) + 1),
        Math.floor((line.target * rules.freight.capPercent) / 100),
      );
      let sum = 0;
      const n = 24;
      for (let i = 0; i < n; i++) {
        const m = merchantUnits(streams, line.target, NOON + i * 7 * 3600 * 1000 + i * 977);
        expect(Math.abs(m)).toBeLessThanOrEqual(bound);
        sum += m;
        samples++;
        if (line.target + m < 0 || line.target + m > 2 * line.target) clamped++;
      }
      // Only freight can sustain a directional shift.
      expect(Math.abs(sum / n)).toBeLessThan(Math.max(4 * lot, 0.25 * line.target));
    }
    expect(clamped / samples).toBeLessThan(0.001);
  });

  it('projects the same stock whether or not a reader wrote it down in between', () => {
    for (const { town, id, line } of laneLines.slice(0, 200)) {
      const start = { units: line.target - Math.floor(line.target / 3), tick: Math.floor(NOON / TICK_MS), merchant: 0 };
      for (const [t1, t2] of [
        [NOON + 600000, NOON + 4 * TICK_MS + 1234],
        [NOON + TICK_MS - 1, NOON + TICK_MS],
        [NOON + 3 * TICK_MS + 5, NOON + 20 * TICK_MS],
      ] as const) {
        const mid = soloListing(town, id, start, t1);
        const direct = soloListing(town, id, start, t2);
        const again = soloListing(town, id, { units: mid.stock, tick: mid.tick, merchant: mid.merchant }, t2);
        // Writing the projection changes nothing unless it clamped at the stalls' capacity.
        const unclamped = mid.stock > 0 && mid.stock < 2 * line.target;
        if (unclamped) expect(again.stock).toBe(direct.stock);
      }
    }
  });

  it('prices a solo order on the merchant stock of its moment and keeps it after the order', () => {
    const store = memoryStore();
    const venice = byId.get('gn-3164603')!;
    const now = NOON + 1234567;
    const board = soloMarket(store, venice, undefined, now);
    const line = board.lines!.grain!;
    const merchant = soloMerchant(venice.id, 'grain', line.target, now);
    expect(merchant).not.toBe(0);
    expect(board.stock.grain).toBe(line.target + merchant);
    const total = quote(line, board.stock.grain!, 'buy', 10)!;
    const after = soloMarket(
      store,
      venice,
      { commodity: 'grain', units: 10, side: 'buy', commandId: 'a', epoch: 0, maxTotal: total },
      now,
    );
    expect(after.stock.grain).toBe(line.target + merchant - 10);
    // Later the purchase stays bought; only recovery and the merchant units of that moment move it.
    const later = now + 2 * TICK_MS;
    const next = soloMarket(store, venice, undefined, later);
    const expected =
      Math.min(line.target, line.target - 10 + 2 * line.flow) + soloMerchant(venice.id, 'grain', line.target, later);
    expect(next.stock.grain).toBe(Math.max(0, Math.min(2 * line.target, expected)));
  });
});

it('unloads the preceding cargo and loads the next one at every circuit stop, including home', () => {
  for (const [route, lane] of data.routes.entries()) {
    if (!lane.stops) continue;
    const id = route * 128 + 1;
    for (const [i, stop] of lane.stops.entries()) {
      const calls = portStreams(stop.port);
      const offset = route * 7919 - stop.departMs;
      const incoming = lane.stops.at(i - 1)!.goods;
      const arrival = calls[incoming]?.find(([ship, , , , sign]) => ship === id && sign === 1);
      const departure = calls[stop.goods]?.find(([ship, , , , sign]) => ship === id && sign === -1);
      expect(arrival?.slice(2, 4)).toEqual([offset + stop.dwellMs, 2 * lane.trip]);
      expect(departure?.slice(2, 4)).toEqual([offset, 2 * lane.trip]);
    }
  }
});

it('ramps the same grain shipment out of Alexandria and into Istanbul over three days', () => {
  const route = data.routes.findIndex((lane) => lane.stops && lane.a === 'gn-361058');
  for (const [port, sign] of [
    ['gn-361058', -1],
    ['gn-745044', 1],
  ] as const) {
    const call = portStreams(port).grain!.find((s) => s[7] === route && s[4] === sign)!;
    const at = 100 * call[3] - call[2];
    const target = profile(byId.get(port)!).line('grain').target;
    expect([0, 12, 24, 48, 72].map((h) => sign * merchantUnits([call], target, at + h * 3600000) || 0)).toEqual([
      0, 24, 48, 24, 0,
    ]);
  }
});
