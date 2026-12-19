import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '@shared/data/economy/market-events.json';
import parity from '@shared/data/economy/market-events-parity.json';
import { towns } from './directory';
import { advance, lineAt, posted, profile, quote, recover, rest, soloMarket, soloOffers, type Line } from './markets';
import { merchantUnits, portStreams, soloMerchant } from './merchantSupply';
import { memoryStore } from './soloStore';
import { createRegionalEvents, regionOf, regionPorts, soloEvents as calmInTests } from './regionalEvents';

/** 2026-12-15 00:00 UTC in half-hour ticks. */
const DAY = 998_496;
const byId = new Map(towns.map((t) => [t.id, t]));
/** The public schedule solo play runs on outside tests. */
const soloEvents = createRegionalEvents();

/** One tick at a time, at the line in force during each half hour: what advance() must equal. */
function stepwise(
  town: (typeof towns)[number],
  id: string,
  units: number,
  from: number,
  to: number,
  policy = (l: Line) => l,
) {
  for (let k = from; k < to; k++) units = recover(policy(lineAt(town, id, k, soloEvents)), units, 1);
  return units;
}

/** The first port of the event's region that lists its good. */
function portFor(region: string, good: string) {
  return regionPorts(region)
    .map((id) => byId.get(id)!)
    .find((t) => profile(t).goods.includes(good))!;
}

const clamp = (line: { target: number }, units: number) => Math.max(0, Math.min(2 * line.target, units));

describe('regional market events', () => {
  it('caps overlapping freight against the event reserve', () => {
    const town = byId.get('gn-3164603')!;
    const event = soloEvents
      .between(DAY, DAY + 48 * 365)
      .find((e) => e.region === regionOf(town.id) && e.commodity === 'grain' && e.targetPercent < 0)!;
    const line = lineAt(town, 'grain', event.start + 20, soloEvents);
    expect(line.target).toBeLessThan(profile(town).line('grain').target);
    const call = portStreams(town.id).grain!.find((s) => s[4] === 1 && s[3] > 72 * 3600000)!;
    const peak = 100 * call[3] - call[2] + 24 * 3600000;
    expect(
      merchantUnits(
        Array.from({ length: 50 }, () => call),
        line.target,
        peak,
      ),
    ).toBe(Math.floor(line.target / 5));
  });

  it('keeps unit tests calm and moves solo boards when events run', () => {
    expect(calmInTests.between(DAY, DAY + 48 * 60)).toEqual([]);
    const e = soloEvents.between(DAY, DAY + 48 * 10).find((x) => x.valuePercent > 0)!;
    const town = portFor(e.region, e.commodity);
    const store = memoryStore();
    const at = (tick: number) => tick * 1800 * 1000 + 1;
    const before = soloMarket(store, town, undefined, at(e.start - 1), soloEvents);
    expect(before.lines![e.commodity]).toEqual(profile(town).line(e.commodity));
    const during = soloMarket(store, town, undefined, at(e.start + 20), soloEvents);
    const line = during.lines![e.commodity]!;
    expect(posted(during, e.commodity)?.cause).toBe(config.kinds.find((kind) => kind.id === e.kind)!.cause);
    expect(posted(before, e.commodity)?.cause).toBeUndefined();
    expect(line.value).toBeGreaterThan(before.lines![e.commodity]!.value);
    expect(line.target).toBeLessThan(before.lines![e.commodity]!.target);
    // The untouched line's balance plus the merchant units of the moment, sized from the event line.
    const merchant = soloMerchant(town.id, e.commodity, line.target, at(e.start + 20));
    expect(during.stock[e.commodity]).toBe(clamp(line, rest(town, e.commodity, e.start + 20, soloEvents) + merchant));
    const offer = soloOffers(store, [town], e.commodity, at(e.start + 20), soloEvents)[0]!;
    expect(offer.buy).toBe(posted(during, e.commodity)!.buy);
    // Calm for other goods of the same board.
    for (const id of Object.keys(during.lines!))
      if (id !== e.commodity) expect(during.lines![id]).toMatchObject(profile(town).line(id));

    // A purchase mid-event keeps the merchant units of its moment; after the event the balance
    // crosses the ramp down exactly and the calm line's merchant units of the new moment are added.
    const units = 3;
    const total = quote(line, during.stock[e.commodity]!, 'buy', units)!;
    const order = {
      commodity: e.commodity,
      units,
      side: 'buy' as const,
      commandId: 'event',
      epoch: 0,
      maxTotal: total,
    };
    soloMarket(store, town, order, at(e.start + 20), soloEvents);
    const later = e.end + 7;
    const after = soloMarket(store, town, undefined, at(later), soloEvents);
    const calmLine = profile(town).line(e.commodity);
    expect(after.lines![e.commodity]).toEqual(calmLine);
    const balance = advance(
      town,
      e.commodity,
      during.stock[e.commodity]! - units - merchant,
      e.start + 20,
      later,
      undefined,
      soloEvents,
    );
    expect(after.stock[e.commodity]).toBe(
      clamp(calmLine, balance + soloMerchant(town.id, e.commodity, calmLine.target, at(later))),
    );
  });

  it('draws the same events from the same date and seed, whatever the order of the questions', () => {
    const events = soloEvents.between(DAY, DAY + 48 * 60);
    expect(events.length).toBeGreaterThan(40);
    const fresh = createRegionalEvents();
    for (let d = 59; d >= 0; d--) fresh.between(DAY + 48 * d, DAY + 48 * (d + 1));
    expect(fresh.between(DAY, DAY + 48 * 60)).toEqual(events);
    expect(createRegionalEvents(7).between(DAY, DAY + 48 * 60)).not.toEqual(events);
    expect(createRegionalEvents(config.seed, false).between(DAY, DAY + 48 * 60)).toEqual([]);
  });

  it('ramps every shift a bounded step a tick and leaves a quiet run between events', () => {
    const byRegion: Record<string, number> = {};
    for (const e of soloEvents.between(DAY, DAY + 48 * 120)) {
      const kind = config.kinds.find((k) => k.id === e.kind)!;
      let previous = soloEvents.shift(e.region, e.commodity, e.start - 1);
      expect(previous).toEqual({ target: 0, value: 0 });
      for (let k = e.start; k <= e.end; k++) {
        const now = soloEvents.shift(e.region, e.commodity, k);
        for (const f of ['target', 'value'] as const) {
          const full = kind[`${f}Percent`];
          expect(Math.abs(now[f] - previous[f])).toBeLessThanOrEqual(Math.ceil(Math.abs(full) / config.rampTicks));
          expect(Math.abs(now[f])).toBeLessThanOrEqual(Math.abs(full));
        }
        previous = now;
      }
      expect(previous).toEqual({ target: 0, value: 0 });
      if (byRegion[e.region] !== undefined)
        expect(e.start - byRegion[e.region]!).toBeGreaterThanOrEqual(config.quietTicks);
      byRegion[e.region] = e.end;
    }
  });

  it('projects across an event boundary exactly as one tick at a time', () => {
    let checked = 0;
    for (const e of soloEvents.between(DAY, DAY + 48 * 20)) {
      const town = portFor(e.region, e.commodity);
      if (!town) continue;
      const target = profile(town).line(e.commodity).target;
      const policies = [(l: Line) => l, (l: Line) => ({ ...l, target: 50, flow: 3 }), (l: Line) => ({ ...l, flow: 1 })];
      for (const units of [0, target, 2 * target])
        for (const [from, to] of [
          [e.start - 30, e.start + 5],
          [e.start + 3, e.end + 4],
          [e.start - 100, e.end + 60],
        ] as const)
          for (const policy of policies) {
            expect(advance(town, e.commodity, units, from, to, policy, soloEvents)).toBe(
              stepwise(town, e.commodity, units, from, to, policy),
            );
            checked++;
          }
    }
    expect(checked).toBeGreaterThan(100);
    const palermo = byId.get('gn-2523920')!;
    for (let to = DAY; to < DAY + 48 * 20; to += 97)
      expect(rest(palermo, 'grain', to, soloEvents)).toBe(stepwise(palermo, 'grain', 0, to - 1440, to));
  });

  it('matches the server vectors (market-events-parity.json)', () => {
    const events = soloEvents.between(DAY, DAY + 48 * 30);
    const lines: (string | number)[][] = [];
    const advances: (string | number)[][] = [];
    for (const e of events) {
      const town = portFor(e.region, e.commodity);
      if (!town) continue;
      for (const tick of [e.start - 1, e.start, e.start + 5, e.start + 30, e.end - 1, e.end]) {
        const l = lineAt(town, e.commodity, tick, soloEvents);
        lines.push([town.id, town.rank, e.commodity, tick, l.target, l.value, l.flow, l.swing]);
      }
      const target = profile(town).line(e.commodity).target;
      for (const [units, from, to] of [
        [0, e.start - 20, e.start + 8],
        [2 * target, e.start + 2, e.end + 3],
        [Math.floor(target / 3), 0, e.start + 15],
        [target, e.end - 5, e.end + 50],
      ] as const)
        advances.push([
          town.id,
          town.rank,
          e.commodity,
          units,
          from,
          to,
          advance(town, e.commodity, units, from, to, undefined, soloEvents),
        ]);
    }
    const fixture = {
      note: 'Pinned by frontend/apps/ocean-lab/src/atlas/regionalEvents.test.ts and backend/tests/Unit/Market/RegionalEventsParityTest.php, public seed. Regenerate with UPDATE_PARITY=1 npx vitest run regionalEvents after an intended rule or tuning change.',
      seed: config.seed,
      from: DAY,
      to: DAY + 48 * 30,
      regions: Object.fromEntries(
        [
          'gn-3164603',
          'gn-2523920',
          'gn-3176219',
          'gn-255274',
          'gn-745044',
          'gn-361058',
          'gn-3128760',
          'gn-2470656',
        ].map((p) => [p, regionOf(p)]),
      ),
      events: events.map((e) => [e.key, e.start, e.end, e.targetPercent, e.valuePercent]),
      lines,
      advances,
    };
    if (process.env.UPDATE_PARITY) {
      const path = new URL('../../../../../shared/data/economy/market-events-parity.json', import.meta.url);
      const text = JSON.stringify(fixture, null, 2).replace(
        /\[\s*\n((?:\s*(?:-?\d+|"[^"\n]*"),?\n)+)\s*\]/g,
        (_, items: string) =>
          '[' +
          items
            .split(/,\n/)
            .map((v) => v.trim())
            .join(', ') +
          ']',
      );
      writeFileSync(path, text + '\n');
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(fixture);
    }
    expect(fixture).toEqual(parity);
  });
});
