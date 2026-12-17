import goods from '@shared/data/economy/port-goods.json';
import { timetable, phaseMs } from './fleet';
import rules from '@shared/data/economy/coastal-markets.json';
import data from '@shared/data/world/mediterranean/shipping.json';
import { fnv1a32 } from './fishing';

/**
 * Scheduled freight gradually draws down the origin and supplies the next stop.
 * Other calls contribute short-lived lots less their expected value.
 * Mirror of App\Market\MerchantSupply.
 * Solo play and guests count the built-in timetable only (no admin fleet changes), like arrivals.ts.
 */
/** ship, kind (0 home departure, 1 home arrival, 2 far departure, 3 far arrival), offset, cycle (ms), sign, from, to, route */
export type Stream = [number, number, number, number, number, number, number, number];

const manifest: Record<number, Record<number, number>> = goods.freight;
const peak = rules.freight.peakHours * 3600000;
const duration = rules.freight.durationHours * 3600000;
const noiseWindow = rules.merchants.windowSeconds * 1000;
export const merchantWindowMs = Math.max(duration, noiseWindow);

const FOREVER = Number.MAX_SAFE_INTEGER;

/** The most a call carries: lotPercent of the line's target, rounded, at least one unit. */
export function merchantLot(target: number) {
  return Math.max(1, Math.floor((target * rules.merchants.lotPercent + 50) / 100));
}

/** Merchant units on one line at `nowMs`, from the trading-call streams of its good at its port. */
export function merchantUnits(streams: readonly Stream[], target: number, nowMs: number) {
  const lot = merchantLot(target);
  let freight = 0;
  let sum = 0;
  const expected = new Map<number, [number, number]>();
  for (const [ship, kind, offset, cycle, sign, fromMs, toMs, route] of streams) {
    const units = manifest[route]?.[kind];
    const from = Math.max(nowMs - (units ? duration : noiseWindow), fromMs),
      to = Math.min(nowMs, toMs);
    if (to <= from) continue;
    for (let k = Math.floor((from + offset) / cycle) + 1, last = Math.floor((to + offset) / cycle); k <= last; k++) {
      if (units) {
        const age = nowMs + offset - k * cycle;
        const [n, d] = age < peak ? [age, peak] : [duration - age, duration - peak];
        freight += sign * Math.floor((units * n + d / 2) / d);
        continue;
      }
      sum += sign * (fnv1a32(`${ship}/${kind}/${k}`) % (lot + 1));
    }
    if (units) continue;
    expected.set(route, [(expected.get(route)?.[0] ?? 0) + sign * (to - from) * lot, cycle]);
  }
  let mean = 0;
  // A call is worth lot / 2 on average and each stream calls once per cycle: num / (2 × cycle), rounded half away from zero.
  for (const [num, cycle] of expected.values())
    mean += Math.sign(num) * Math.floor((2 * Math.abs(num) + 2 * cycle) / (4 * cycle));
  const cap = Math.floor((target * rules.freight.capPercent) / 100);
  return sum - mean + Math.max(-cap, Math.min(cap, freight));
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
    const cycle = 2 * lane.trip,
      stops = timetable(lane);
    for (let slot = 0; slot < lane.count; slot += 4) {
      // Same id and phase as MerchantFleet::generated and arrivals.ts.
      const ship = route * 128 + slot + 1,
        phase = phaseMs(route, slot, lane);
      for (const [i, stop] of stops.entries()) {
        if (stop.port !== port) continue;
        const offset = phase - stop.departMs;
        const previous = stops.at(i - 1)!;
        (streams[stop.goods] ??= []).push([ship, 2 * i, offset, cycle, -1, 0, FOREVER, route]);
        (streams[previous.goods] ??= []).push([ship, 2 * i + 1, offset + stop.dwellMs, cycle, 1, 0, FOREVER, route]);
      }
    }
  }
  byPort.set(port, streams);
  return streams;
}

/** Merchant units on one listed line of the built-in timetable at `nowMs`. */
export function soloMerchant(port: string, good: string, target: number, nowMs: number) {
  return merchantUnits(portStreams(port)[good] ?? [], target, nowMs);
}
