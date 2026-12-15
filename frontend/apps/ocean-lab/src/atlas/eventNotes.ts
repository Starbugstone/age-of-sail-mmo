import rules from '@shared/data/economy/coastal-markets.json';
import {
  kindOf,
  regionName,
  regionOf,
  rampTicks,
  soloEvents,
  type MarketEvent,
  type RegionalEvents,
} from './regionalEvents';

/**
 * A regional market event as the server describes it (`GET /api/v1/markets/events`, a board's
 * `events`, docs/api.md#regional-market-events) or as solo play draws it. Words only: the price
 * itself is already in the line.
 */
export type EventInfo = {
  readonly key: string;
  readonly kind: string;
  readonly label: string;
  readonly region: string;
  readonly regionName: string;
  readonly commodity: string;
  readonly startMs: number;
  readonly fullMs: number;
  readonly easeMs: number;
  readonly endMs: number;
  readonly valuePercent: number;
  readonly targetPercent: number;
  readonly active: boolean;
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** One server event, or null when it does not match the documented shape. */
export function parseEvent(v: unknown): EventInfo | null {
  if (!isObject(v)) return null;
  const { key, kind, label, region, regionName: name, commodity, active } = v;
  const ints = [v.startMs, v.fullMs, v.easeMs, v.endMs, v.valuePercent, v.targetPercent];
  if (![key, kind, label, region, name, commodity].every(isText) || !ints.every(isInt) || typeof active !== 'boolean')
    return null;
  const [startMs, fullMs, easeMs, endMs, valuePercent, targetPercent] = ints as number[];
  return {
    key: key as string,
    kind: kind as string,
    label: label as string,
    region: region as string,
    regionName: name as string,
    commodity: commodity as string,
    startMs: startMs!,
    fullMs: fullMs!,
    easeMs: easeMs!,
    endMs: endMs!,
    valuePercent: valuePercent!,
    targetPercent: targetPercent!,
    active,
  };
}

export const parseEvents = (v: unknown): EventInfo[] =>
  Array.isArray(v) ? v.map(parseEvent).filter((e): e is EventInfo => e !== null) : [];

const tickMs = rules.tickSeconds * 1000;
/** What solo play shows for an event it drew, in the server's words. */
export function eventInfo(e: MarketEvent, nowMs: number): EventInfo {
  return {
    key: e.key,
    kind: e.kind,
    label: kindOf(e.kind)?.label ?? e.kind,
    region: e.region,
    regionName: regionName(e.region),
    commodity: e.commodity,
    startMs: e.start * tickMs,
    fullMs: (e.start + rampTicks) * tickMs,
    easeMs: (e.end - rampTicks) * tickMs,
    endMs: e.end * tickMs,
    valuePercent: e.valuePercent,
    targetPercent: e.targetPercent,
    active: nowMs < e.end * tickMs,
  };
}

/** Events in force at this town now, in solo play: like the server board's `events`. */
export function soloTownEvents(townId: string, nowMs: number, events: RegionalEvents = soloEvents): EventInfo[] {
  const region = regionOf(townId);
  const tick = Math.floor(nowMs / tickMs);
  return events
    .between(tick, tick + 1)
    .filter((e) => e.region === region)
    .map((e) => eventInfo(e, nowMs));
}

/** "about 2 days", "about 30 h". */
export function span(ms: number) {
  const hours = Math.max(1, Math.round(ms / 3_600_000));
  return 'about ' + (hours < 36 ? hours + ' h' : Math.round(hours / 24) + ' days');
}

const signed = (pct: number) => (pct < 0 ? '−' : '+') + Math.abs(pct) + '%';

/**
 * The board's note on a good an event moves: "Harvest failure · Sicily and Malta: prices +30%,
 * supply −40% at full strength, easing in about 20 h". Text says the direction, never colour alone.
 */
export function eventNote(e: EventInfo, nowMs: number) {
  const phase =
    nowMs < e.fullMs
      ? 'building up for ' + span(e.fullMs - nowMs)
      : nowMs < e.easeMs
        ? 'easing in ' + span(e.easeMs - nowMs)
        : 'over in ' + span(e.endMs - nowMs);
  return (
    e.label +
    ' · ' +
    e.regionName +
    ': prices ' +
    signed(e.valuePercent) +
    ', supply ' +
    signed(e.targetPercent) +
    ' at full strength, ' +
    phase
  );
}
