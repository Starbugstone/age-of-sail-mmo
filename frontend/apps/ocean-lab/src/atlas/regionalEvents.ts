import { scheduleHash } from '@aos/contracts';
import config from '@shared/data/economy/market-events.json';
import table from '@shared/data/economy/market-regions.json';

/**
 * Regional market events (docs/economy.md#regional-market-events): harvests, storms, blockades.
 * Mirrors App\Market\RegionalEvents tick for tick (market-events-parity.json pins both). Pure:
 * the schedule is a function of the seed and the UTC date. Solo play uses the public seed of
 * market-events.json; the server draws its own from its secret and sends prices, never its
 * schedule, so the online game never computes events itself.
 *
 * Ticks are the half-hour market ticks. "The shift at tick k" is the shift in force during the
 * half hour that starts at tick k.
 */
export type EventKind = (typeof config.kinds)[number];
export type MarketEvent = {
  readonly key: string;
  readonly region: string;
  readonly kind: string;
  readonly commodity: string;
  readonly start: number;
  readonly end: number;
  readonly targetPercent: number;
  readonly valuePercent: number;
};
export type Shift = { readonly target: number; readonly value: number };
type Region = {
  readonly made: readonly string[];
  readonly traded: readonly string[];
  readonly ports: readonly string[];
};

const TICKS_PER_DAY = 48;
const regions = table.regions as Record<string, Region>;
const regionIds = config.regions.map((r) => r.id);
const names = new Map(config.regions.map((r) => [r.id, r.name]));
const portRegion = new Map(Object.entries(regions).flatMap(([id, r]) => r.ports.map((p) => [p, id] as const)));
const windowTicks = config.windowDays * TICKS_PER_DAY;
const targetPercents = [0, ...config.kinds.map((k) => k.targetPercent)];
const calm: Shift = { target: 0, value: 0 };
// Truncate toward zero like PHP's intdiv, never returning −0.
const div = (a: number, b: number) => Math.trunc(a / b) + 0;

export const kindOf = (id: string): EventKind | undefined => config.kinds.find((k) => k.id === id);
export const regionOf = (port: string) => portRegion.get(port) ?? null;
export const regionName = (id: string) => names.get(id) ?? id;
export const regionPorts = (id: string): readonly string[] => regions[id]?.ports ?? [];
export const rampTicks = config.rampTicks;
export const quietTicks = config.quietTicks;
/** The lowest and highest target shift any kind applies, in percent (0 included). */
export const targetRange = [Math.min(...targetPercents), Math.max(...targetPercents)] as const;

export function createRegionalEvents(seed: number = config.seed, enabled = true) {
  const drawnCache = new Map<string, MarketEvent | null>();
  const phase = (region: string) => scheduleHash(`market-events/${seed}/${region}/phase`) % config.windowDays;
  const windowOf = (region: string, tick: number) => Math.floor((tick - phase(region) * TICKS_PER_DAY) / windowTicks);
  const windowStart = (region: string, w: number) => w * windowTicks + phase(region) * TICKS_PER_DAY;

  /** The event drawn for one window of a region, from the seed, the region and the window's first UTC date. */
  function drawn(region: string, w: number): MarketEvent | null {
    const memo = region + '/' + w;
    const hit = drawnCache.get(memo);
    if (hit !== undefined) return hit;
    const start = windowStart(region, w);
    const day = Math.floor(start / TICKS_PER_DAY);
    const key = `market-events/${seed}/${region}/${day}`;
    const goods = regions[region];
    let event: MarketEvent | null = null;
    if (enabled && goods && scheduleHash(key + '/chance') % 100 < config.chancePercent) {
      const choices = config.kinds
        .map((kind) => ({
          kind,
          list: goods[kind.from as 'made' | 'traded'].filter((g) => kind.goods === null || kind.goods.includes(g)),
        }))
        .filter((c) => c.list.length > 0 && c.kind.weight > 0);
      const total = choices.reduce((sum, c) => sum + c.kind.weight, 0);
      if (total > 0) {
        let roll = scheduleHash(key + '/kind') % total;
        for (const { kind, list } of choices) {
          if (roll < kind.weight) {
            const good = list[scheduleHash(key + '/good') % list.length]!;
            const from = start + (scheduleHash(key + '/start') % config.startWithinTicks);
            const length =
              config.minDurationTicks +
              (scheduleHash(key + '/length') % (config.maxDurationTicks - config.minDurationTicks + 1));
            event = {
              key: `${region}/${day}/${kind.id}/${good}/${from}-${from + length}`,
              region,
              kind: kind.id,
              commodity: good,
              start: from,
              end: from + length,
              targetPercent: kind.targetPercent,
              valuePercent: kind.valuePercent,
            };
            break;
          }
          roll -= kind.weight;
        }
      }
    }
    drawnCache.set(memo, event);
    return event;
  }

  /** Ramp strength 0..rampTicks: up a step a tick from the start, down a step a tick to 0 at the end. */
  function strength(e: MarketEvent, tick: number) {
    if (tick < e.start || tick >= e.end) return 0;
    return Math.min(config.rampTicks, tick - e.start + 1, e.end - tick);
  }

  function shift(region: string | null, good: string, tick: number): Shift {
    const e = region === null ? null : drawn(region, windowOf(region, tick));
    if (!e || e.commodity !== good) return calm;
    const s = strength(e, tick);
    return { target: div(e.targetPercent * s, config.rampTicks), value: div(e.valuePercent * s, config.rampTicks) };
  }

  /** Ticks k in (from, to) at which the shift may differ from the shift at k − 1, ascending. */
  function changes(region: string | null, good: string, from: number, to: number): number[] {
    if (region === null || to - from < 2) return [];
    const r = config.rampTicks;
    const ticks: number[] = [];
    for (let w = windowOf(region, from), last = windowOf(region, to); w <= last; w++) {
      const e = drawn(region, w);
      if (!e || e.commodity !== good) continue;
      for (const [lo, hi] of [
        [e.start, e.start + r - 1],
        [e.end - r + 1, e.end],
      ] as const)
        for (let k = Math.max(lo, from + 1); k <= Math.min(hi, to - 1); k++) ticks.push(k);
    }
    return ticks;
  }

  /** The latest tick q ≤ to ending a quiet run of quietTicks inside [from, q), or null. */
  function settled(region: string | null, from: number, to: number): number | null {
    if (region === null) return null;
    const q = windowStart(region, windowOf(region, to));
    return q - config.quietTicks >= from ? q : null;
  }

  /** Every event in force at some tick of [from, to), all regions, by start then region. */
  function between(from: number, to: number): MarketEvent[] {
    const events: MarketEvent[] = [];
    for (const region of regionIds)
      for (let w = windowOf(region, from), last = windowOf(region, to); w <= last; w++) {
        const e = drawn(region, w);
        if (e && e.start < to && e.end > from) events.push(e);
      }
    return events.sort((a, b) => a.start - b.start || (a.region < b.region ? -1 : a.region > b.region ? 1 : 0));
  }

  return { drawn, strength, shift, changes, settled, between };
}
export type RegionalEvents = ReturnType<typeof createRegionalEvents>;

/**
 * The public schedule solo play runs on. Unit tests run calm, like the server's test env
 * (MARKET_EVENTS=0), so fixed solo prices stay fixed whatever the date; event tests pass their own.
 */
export const soloEvents = createRegionalEvents(config.seed, import.meta.env.MODE !== 'test');
