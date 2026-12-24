import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '@shared/data/economy/crises.json';
import parity from '@shared/data/economy/crisis-parity.json';
import { towns } from '../directory';
import {
  limitTotal,
  profile,
  quote,
  soloMarket,
  soloOffers,
  soloPart,
  soloStocks,
  soloTradeKey,
  trade,
} from '../markets';
import type { Line } from '../markets';
import { soloEvents } from '../regionalEvents';
import { memoryStore } from '../soloStore';
import { thanked } from '../story/soloStory';
import { emptyStory, ornamentsOf } from '../story/storyRules';
import {
  createCrises,
  dress,
  helped,
  isOlder,
  soloCrises,
  soloPage,
  stageEnd,
  stageOf,
  thanksUnits,
  tickMs,
  type SoloPart,
  type Stage,
} from './crisisRules';

/** 2026-12-22 00:00 UTC in half-hour ticks. */
const DAY = 998_832;
const crises = createCrises();
const first = (() => {
  for (let tick = DAY; ; tick++) {
    const c = crises.at(tick);
    if (c && c.starts >= DAY) return c;
  }
})();
const town = towns.find((t) => t.id === first.port)!;
const at = (tick: number) => tick * tickMs + 60_000;
const line: Line = { target: 40, value: 1000, flow: 3, swing: 20 };
const vectors = () => ({
  schedule: [null, 7].map((seed) => {
    const drawn = createCrises(seed);
    const rows = Array.from({ length: 24 }, (_, i) => drawn.at(DAY + i * 120));
    return { seed, rows: rows.map((c) => c && [c.cycle, c.kind, c.port, c.starts, c.peak, c.after, c.ends]) };
  }),
  lines: (['warning', 'peak', 'better', 'worse'] as Stage[]).flatMap((stage) =>
    (
      [
        ['grain', false],
        ['wine', true],
        ['wine', false],
      ] as const
    ).map(([good, own]) => {
      const { value, residentReserve = 0, cause = null } = dress('fever', stage, good, line, own);
      return [stage, good, own, value, residentReserve, cause];
    }),
  ),
});

describe('the town crisis', () => {
  it('matches the server vectors (crisis-parity.json)', () => {
    const now = JSON.parse(JSON.stringify({ note: parity.note, from: DAY, step: 120, line, ...vectors() })) as unknown;
    if (process.env.UPDATE_PARITY)
      writeFileSync(
        new URL('../../../../../../shared/data/economy/crisis-parity.json', import.meta.url),
        JSON.stringify(now, null, 2) + '\n',
      );
    else expect(now).toEqual(parity);
  });

  it('strikes every town that can take the help, never the same one twice running, and leaves quiet hours', () => {
    const met = new Set<string>();
    let last = '';
    for (let cycle = 0; cycle < 200; cycle++) {
      const c = crises.at(first.starts + cycle * config.cycleTicks)!;
      expect(c.port).not.toBe(last);
      last = c.port;
      met.add(c.port);
      expect(crises.at(c.ends)).toBeUndefined();
    }
    expect([...met].sort()).toEqual([...config.towns].sort());
    for (const id of config.towns) {
      const place = towns.find((t) => t.id === id)!;
      const { export: out, makes } = trade(id);
      expect(place.rank, id).toBe(2);
      for (const need of config.kinds[0]!.needs) {
        expect(profile(place).goods, id).toContain(need);
        expect([out, ...makes], id).not.toContain(need);
      }
    }
  });

  it('turns from warning to fever to one of two aftermaths, and relief waits for the next half hour', () => {
    const { peak, after, ends } = first;
    expect(stageOf(first, undefined, peak - 1)).toBe('warning');
    expect(stageOf(first, undefined, peak)).toBe('peak');
    expect(stageOf(first, undefined, after)).toBe('worse');
    expect([stageOf(first, peak + 3, peak + 3), stageOf(first, peak + 3, peak + 4)]).toEqual(['peak', 'better']);
    const ending = (['warning', 'peak', 'better', 'worse'] as const).map((s) => stageEnd(first, s, undefined));
    expect(ending).toEqual([peak, after, ends, ends]);
    expect(stageEnd(first, 'peak', peak + 3)).toBe(peak + 4);
  });

  it('knows news from before the page it holds', () => {
    const page = soloPage(crises, { cycle: first.cycle, units: 20 }, at(first.peak))!;
    expect(isOlder(page, undefined)).toBe(false);
    expect(isOlder({ v: 'calm' }, page)).toBe(false);
    expect(isOlder({ ...page, got: 30 }, page)).toBe(false);
    expect(isOlder({ ...page, got: 19 }, page)).toBe(true);
    expect(isOlder({ ...page, got: 30, yours: 0 }, page)).toBe(true);
    expect(isOlder({ ...page, stage: 'warning' }, page)).toBe(true);
    expect(isOlder({ ...page, id: page.id - 1 }, page)).toBe(true);
    expect(isOlder({ ...page, id: page.id + 1, got: 0, yours: 0, stage: 'warning' }, page)).toBe(false);
  });

  it('counts only needed food, in that town, during the fever', () => {
    const sale = (port: string, good: string, tick: number) => helped(crises, undefined, port, good, 5, at(tick));
    expect(sale(town.id, 'grain', first.peak)).toEqual({ cycle: first.cycle, units: 5 });
    expect(sale(town.id, 'grain', first.peak - 1)).toBeUndefined();
    expect(sale(town.id, 'grain', first.after)).toBeUndefined();
    expect(sale(town.id, 'wine', first.peak)).toBeUndefined();
    expect(sale('gn-3164603', 'grain', first.peak)).toBeUndefined();
  });

  it('keeps the first thanks through later crises and hands the pennant over once', () => {
    let part: SoloPart | undefined = helped(crises, undefined, town.id, 'grain', thanksUnits - 1, at(first.peak));
    expect(part!.thanked).toBeUndefined();
    part = helped(crises, part, town.id, 'salted-fish', 1, at(first.peak + 1))!;
    expect(part.thanked).toEqual([at(first.peak + 1), town.id]);
    const next = crises.at(first.starts + config.cycleTicks)!;
    const later = helped(crises, part, next.port, 'grain', 1, at(next.peak))!;
    expect(later).toEqual({ cycle: next.cycle, units: 1, thanked: part.thanked });
    const story = thanked(emptyStory(), part.thanked);
    expect(ornamentsOf(story)).toContain('pennant-saffron');
    expect(thanked(story, later.thanked)).toBe(story);
    expect(thanked(emptyStory(), undefined).done).toEqual([]);
  });

  it('moves the solo market, counts the sale with the money and shows the same page after a reload', () => {
    const store = memoryStore();
    const board = (tick: number) => soloMarket(store, town, undefined, at(tick), soloEvents, crises);
    const calm = board(first.starts - 1).lines!.grain!;
    expect(board(first.starts).lines!.grain!.residentReserve).toBe(2 * calm.target);
    const fever = board(first.peak);
    expect(fever.lines!.grain!.value).toBe(Math.floor((calm.value * 125) / 100));
    expect(soloOffers(store, [town], 'grain', at(first.peak), soloEvents, crises)[0]).toMatchObject({
      residentsOnly: true,
    });
    store.setItem(soloTradeKey, JSON.stringify({ purse: 0, hold: { grain: 400 }, markets: {} }));
    const units = 10;
    const total = quote(fever.lines!.grain!, fever.stock.grain!, 'sell', units)!;
    const order = { commodity: 'grain', side: 'sell', units, epoch: 0, commandId: 'x' } as const;
    // A refused sale counts for nothing.
    expect(() =>
      soloMarket(store, town, { ...order, minTotal: total + 1 }, at(first.peak), soloEvents, crises),
    ).toThrow('limit');
    expect(soloPart(store)).toBeUndefined();
    const sold = soloMarket(
      store,
      town,
      { ...order, minTotal: limitTotal(total, 'sell') },
      at(first.peak),
      soloEvents,
      crises,
    );
    expect(sold.purse).toBe(total);
    expect(soloPart(store)).toMatchObject({ cycle: first.cycle, units });
    expect(soloPage(crises, soloPart(store), at(first.peak))).toMatchObject({
      port: town.id,
      stage: 'peak',
      goal: config.goal.solo,
      got: units,
      yours: units,
      untilMs: first.after * tickMs,
    });
    expect(Object.keys(soloStocks(store)).length).toBeGreaterThan(0);
    // The town keeps what it bought.
    expect(() =>
      soloMarket(store, town, { ...order, side: 'buy', units: 1, maxTotal: 1e6 }, at(first.peak), soloEvents, crises),
    ).toThrow('stock');
  });

  it('ends better or worse for prices a captain can meet', () => {
    const own = trade(town.id).export;
    const value = (part: SoloPart | undefined, tick: number) => {
      const store = memoryStore();
      store.setItem(soloTradeKey, JSON.stringify({ purse: 0, hold: {}, markets: {}, crisis: part }));
      const { lines } = soloMarket(store, town, undefined, at(tick), soloEvents, crises);
      return [lines![own]!.value, lines!.grain!.residentReserve ?? 0];
    };
    const base = profile(town).line(own).value;
    const met = { cycle: first.cycle, units: 120, met: first.peak + 5 };
    expect(value(met, first.after)).toEqual([Math.floor((base * 90) / 100), 0]);
    expect(value(undefined, first.after)).toEqual([
      Math.floor((base * 110) / 100),
      2 * profile(town).line('grain').target,
    ]);
    // The outcome of an older crisis says nothing about this one.
    expect(value({ ...met, cycle: first.cycle - 1 }, first.after)[0]).toBe(Math.floor((base * 110) / 100));
    expect(value(undefined, first.ends)).toEqual([base, 0]);
  });

  it('keeps unit tests calm', () => {
    expect(soloCrises.at(first.peak)).toBeUndefined();
  });
});
