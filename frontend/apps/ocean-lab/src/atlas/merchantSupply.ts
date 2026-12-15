import rules from '@shared/data/economy/coastal-markets.json';
import data from '@shared/data/world/mediterranean/shipping.json';
import { fnv1a32 } from './fishing';

/**
 * NPC merchant calls as real stock, the browser's copy of App\Market\MerchantSupply
 * (docs/economy.md#merchant-supply; merchant-parity.json pins both). Each trading call delivers or
 * takes 0..lot units, drawn from a hash of the ship, the kind of call and its number. A lot stays
 * in the stock for the window after its call, less the calls' expected value over that window, so
 * a line averages its target and never jumps at :00 or :30.
 *
 * Solo play and guests count the built-in timetable only (no admin fleet changes), like arrivals.ts.
 */
/** ship, kind (0 home departure, 1 home arrival, 2 far departure, 3 far arrival), offset, cycle (ms), sign, from, to, route */
export type Stream = [number, number, number, number, number, number, number, number];

export const merchantWindowMs = rules.merchants.windowSeconds * 1000;
const TURNAROUND_MS = 25000;
const FOREVER = Number.MAX_SAFE_INTEGER;

/** The most a call carries: lotPercent of the line's target, rounded, at least one unit. */
export function merchantLot(target: number) {
  return Math.max(1, Math.floor((target * rules.merchants.lotPercent + 50) / 100));
}

/** Merchant units on one line at `nowMs`, from the trading-call streams of its good at its port. */
export function merchantUnits(streams: readonly Stream[], lot: number, nowMs: number, windowMs = merchantWindowMs) {
  let sum = 0;
  const expected = new Map<number, [number, number]>();
  for (const [ship, kind, offset, cycle, sign, fromMs, toMs, route] of streams) {
    const from = Math.max(nowMs - windowMs, fromMs),
      to = Math.min(nowMs, toMs);
    if (to <= from) continue;
    for (let k = Math.floor((from + offset) / cycle) + 1, last = Math.floor((to + offset) / cycle); k <= last; k++)
      sum += sign * (fnv1a32(`${ship}/${kind}/${k}`) % (lot + 1));
    expected.set(route, [(expected.get(route)?.[0] ?? 0) + sign * (to - from) * lot, cycle]);
  }
  let mean = 0;
  // A call is worth lot / 2 on average and each stream calls once per cycle: num / (2 × cycle), rounded half away from zero.
  for (const [num, cycle] of expected.values())
    mean += Math.sign(num) * Math.floor((2 * Math.abs(num) + 2 * cycle) / (4 * cycle));
  return sum - mean;
}

const byPort = new Map<string, Record<string, Stream[]>>();
/** The built-in timetable's trading calls at one port, by good: one generated slot in four trades. */
export function portStreams(port: string): Record<string, Stream[]> {
  let streams = byPort.get(port);
  if (streams) return streams;
  streams = {};
  const calls = (data.calls as Record<string, number[]>)[port] ?? [];
  for (const route of calls) {
    const lane = data.routes[route]!;
    const cycle = 2 * lane.trip;
    for (let slot = 0; slot < lane.count; slot += 4) {
      // Same id and phase as MerchantFleet::generated and arrivals.ts.
      const ship = route * 128 + slot + 1,
        phase = Math.floor((2 * lane.trip * slot) / lane.count) + route * 7919;
      for (const [at, good, kind, offset, sign] of [
        [lane.a, lane.outbound, 0, phase, -1],
        [lane.a, lane.inbound, 1, phase + TURNAROUND_MS, 1],
        [lane.b, lane.inbound, 2, phase - lane.trip, -1],
        [lane.b, lane.outbound, 3, phase - lane.trip + TURNAROUND_MS, 1],
      ] as const)
        if (at === port) (streams[good] ??= []).push([ship, kind, offset, cycle, sign, 0, FOREVER, route]);
    }
  }
  byPort.set(port, streams);
  return streams;
}

/** Merchant units on one listed line of the built-in timetable at `nowMs`. */
export function soloMerchant(port: string, good: string, target: number, nowMs: number) {
  return merchantUnits(portStreams(port)[good] ?? [], merchantLot(target), nowMs);
}
