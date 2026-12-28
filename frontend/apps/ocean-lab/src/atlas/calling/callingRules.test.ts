import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import sea from '@shared/data/captain/callings/seaways.json';
import { works as told } from '@shared/data/captain/callings/tales.json';
import { goalById, sight, type Deed } from '../captainLog/logRules';
import { emptyCompany, haggleAt, handsOf, placesPercent } from '../company/companyRules';
import { traitById, traits } from '../company/traits';
import { towns } from '../directory';
import { distance } from '../geography';
import { lineAt, quote, trade } from '../markets';
import { pointsOfInterest } from '../pointsOfInterest';
import { landmarks } from '../town';
import { goodsFor, offersAt, type Seaways } from './boards';
import {
  advance,
  badgeOf,
  boardRank,
  callings,
  carry,
  emptyRecord,
  finished,
  legsOf,
  lengthKm,
  levelOf,
  levels,
  mayCarry,
  mostCarried,
  needed,
  noTask,
  openPairs,
  payFor,
  portOf,
  rates,
  readBadge,
  spanOf,
  spans,
  start,
  turning,
  unchosen,
  workById,
  works,
  type CallingId,
  type CallingRecord,
  type Offer,
  type TaskState,
} from './callingRules';
import { patronById, patrons, taleOf } from './tales';

const T0 = Date.UTC(2026, 11, 24, 9);
const WINDOW = 12 * 3_600_000;
const seaways: Seaways = sea;
const byId = new Map(towns.map((t) => [t.id, t]));
const rankOf = (id: string) => byId.get(id)?.rank ?? 0;
const boards = towns.filter((t) => t.rank <= boardRank);
const board = (port: { id: string; rank: number }, at = T0, seed: number | null = null) =>
  offersAt(seaways, rankOf, seed, port, at);
const placeOf = (id: string) => byId.get(id)?.approach ?? pointsOfInterest.find((p) => p.id === id)!.approach;
/** A week of papers on every board. */
const week = boards.flatMap((t) => Array.from({ length: 14 }, (_, w) => board(t, T0 + w * WINDOW)));
const papers = week.flat();
const xpFor = (level: number) => levels[level - 1] ?? 0;
const master = (...ids: CallingId[]): CallingRecord => ({
  ...emptyRecord,
  xp: Object.fromEntries(ids.map((id) => [id, xpFor(3)])),
});
const everything = master(...callings.map((c) => c.id));

describe('the papers', () => {
  const sentences = (text: string) => text.split(/(?<=[.!?:])\s+/);
  const longest = (text: string) =>
    text.replaceAll(/\{(there|near|home)\}/g, 'Thessaloniki').replaceAll('{good}', 'raw cotton');
  it('say who asks what in few plain words, and leave every figure to the rules', () => {
    expect(new Set(works.map((w) => w.id)).size).toBe(works.length);
    expect(Object.keys(told), 'each work has its words').toEqual(works.map((w) => w.id));
    for (const w of works) {
      const tale = taleOf(w.id);
      expect(tale.ends, w.id).toHaveLength(w.ends.length);
      const limits: [string, number][] = [
        [w.title, 48],
        [tale.ask, 120],
        [tale.brief, 150],
        // Read before the paper is taken, on a phone: three or four short sentences.
        [tale.before, 320],
        [tale.matters, 140],
        [tale.turn, 150],
        ...tale.ends.flatMap((e): [string, number][] => [
          [e.name, 48],
          [e.stake, 90],
          [e.done, 120],
        ]),
      ];
      for (const [text, most] of limits) {
        expect(longest(text).length, w.id + ': ' + text).toBeLessThanOrEqual(most);
        for (const s of sentences(text)) expect(s.split(/\s+/).length, s).toBeLessThanOrEqual(19);
        expect(text, w.id).not.toMatch(/\d/);
        expect(text.match(/\{(?!there|near|home|good)/), text).toBeNull();
      }
    }
    for (const p of patrons)
      for (const line of [p.friend, p.crossed]) expect(line.length, line).toBeLessThanOrEqual(90);
  });

  it('ask two or three things, then leave one real choice', () => {
    for (const w of works) {
      expect(patronById.has(w.patron), w.id).toBe(true);
      expect(w.legs.length, w.id).toBeGreaterThanOrEqual(1);
      expect(w.legs.length, w.id).toBeLessThanOrEqual(2);
      expect(w.ends, w.id).toHaveLength(2);
      const [a, b] = w.ends as [(typeof w.ends)[0], (typeof w.ends)[0]];
      // An end with more silver and more friends lies further off.
      const [more, less] = a.pay >= b.pay ? [a, b] : [b, a];
      const gains = (e: typeof a) => (e.friend ? 1 : 0) - (e.crosses ? 1 : 0);
      expect(more.pay > less.pay || gains(a) !== gains(b), w.id).toBe(true);
      const way = { there: 0, near: 1, home: 2 };
      // Silver never stands against a friend alone: the other end lies elsewhere or teaches another calling.
      expect(a.to !== b.to || a.calling !== b.calling, w.id).toBe(true);
      expect(gains(more) <= gains(less) || way[more.to] > way[less.to], w.id).toBe(true);
      for (const e of w.ends) {
        expect(e.pay, w.id).toBeGreaterThanOrEqual(70);
        expect(e.pay, w.id).toBeLessThanOrEqual(130);
        for (const id of [e.friend, e.crosses]) if (id) expect(patronById.has(id), w.id + ' ' + id).toBe(true);
      }
      // From the last leg nobody is sent past the port they came from: that way was never measured.
      if (w.legs.includes('near'))
        expect(
          w.ends.map((e) => e.to),
          w.id,
        ).not.toContain('home');
      if (w.there === 'sight')
        expect(
          w.ends.map((e) => e.to),
          w.id,
        ).not.toContain('there');
    }
    expect(patrons.every((p) => works.some((w) => w.patron === p.id))).toBe(true);
    for (const c of callings) expect(works.filter((w) => w.calling === c.id).length, c.id).toBeGreaterThanOrEqual(4);
  });
});

describe('a board', () => {
  it('never asks for a place that the sharpest lookout sees from the quay it hangs on', () => {
    const looks = [0, 1].flatMap((fork) =>
      [false, true].map((dark) => {
        const crew = { crew: ['cartographer'] as const, forks: { cartographer: fork } as const };
        return placesPercent(handsOf({ ...emptyCompany, ...crew, traits: ['far-sight', 'night-eyes'] }, 0), dark);
      }),
    );
    expect(Math.max(...looks)).toBe(220);
    const farthest = (sight.placeM * Math.max(...looks)) / 100 + 475;
    for (const port of boards) {
      const quay = {
        x: (port.landing.x + port.approach.x) / 2,
        z: (port.landing.z + port.approach.z) / 2,
      };
      for (const span of spans)
        for (const [node] of seaways.from[port.id]?.[span.id] ?? []) {
          const place = pointsOfInterest.find((p) => p.id === seaways.nodes[node!]);
          if (place) expect(distance(place.pos, quay), port.name + ' ' + place.name).toBeGreaterThan(farthest);
        }
    }
  });

  it('hangs three papers for three callings and three ways out in every port that has one', () => {
    let full = 0;
    for (const row of week) {
      expect(row.length).toBeGreaterThanOrEqual(2);
      if (row.length === 3) full++;
      expect(new Set(row.map((o) => workById.get(o.work)!.calling)).size).toBe(row.length);
      expect(new Set(row.map((o) => o.there)).size).toBe(row.length);
    }
    expect(full / week.length).toBeGreaterThan(0.97);
    const inOrder = week.filter((row) => row.map((o) => o.span).join() === 'hop,crossing,voyage');
    expect(inOrder.length / week.length).toBeGreaterThan(0.85);
    expect(new Set(papers.map((o) => o.work)).size, 'every work is offered somewhere').toBe(works.length);
  });

  it('sends a ship only where the pilot found a way, for goods that are made here and wanted there', () => {
    for (const o of papers) {
      const [least, most] = spanOf(o.span).km as [number, number];
      expect(o.km).toBeGreaterThanOrEqual(least);
      expect(o.km).toBeLessThanOrEqual(most);
      expect(1.5 * distance(placeOf(o.home), placeOf(o.there))).toBeGreaterThan(1000 * (o.km - 1));
      if (o.near) {
        expect(byId.has(o.near)).toBe(true);
        expect([o.home, o.there]).not.toContain(o.near);
      }
      const work = workById.get(o.work)!;
      if (work.there === 'sight') expect(byId.has(o.there) ? landmarks[o.there] : true, o.there).toBeTruthy();
      else expect(byId.has(o.there)).toBe(true);
      if (o.good) expect(goodsFor(o.home, o.there)).toContain(o.good);
      for (const end of [0, 1] as const) expect(byId.has(portOf(o, end)), o.work).toBe(true);
    }
  });

  it('always has one errand close by for a captain on the first day in Venice', () => {
    const venice = byId.get('gn-3164603')!;
    for (let w = 0; w < 60; w++) {
      const first = board(venice, T0 + w * WINDOW, 7)[0]!;
      expect(first.span).toBe('hop');
      expect(legsOf(first)).toHaveLength(1);
      expect(first.km).toBeLessThan(30);
    }
    for (const o of papers.filter((p) => p.key.endsWith('/hop'))) expect(legsOf(o), o.key).toHaveLength(1);
  });

  it('is the same however often it is read, and changes every twelve hours', () => {
    const venice = byId.get('gn-3164603')!;
    const [now, ...others] = [0, 60_000, 25 * 60_000].map((later) => board(venice, T0 + later));
    const { until } = now![0]!;
    expect(until - T0).toBeLessThanOrEqual(WINDOW);
    for (const again of others.filter((row) => row[0]!.until === until)) expect(again).toEqual(now);
    expect(board(venice, until - 1)).toEqual(now);
    expect(board(venice, until).map((o) => o.key)).not.toEqual(now!.map((o) => o.key));
    expect(board(venice, T0, 42)).not.toEqual(now);
    expect(board({ id: venice.id, rank: 4 })).toEqual([]);
  });
});

const offer = (work: string, span = 'crossing') => {
  const found = papers.find((o) => o.work === work && o.span === span);
  if (!found) throw Error('No paper for ' + work);
  return found;
};
const play = (o: Offer, ...deeds: [Deed, string | null][]) =>
  deeds.reduce<TaskState>((s, [deed, port]) => advance(s, deed, port), start(noTask, o));

describe('a commission in hand', () => {
  it('counts only the right good in the right town', () => {
    const o = offer('first-cargo');
    const sale = (good: string, units: number): Deed => ({ type: 'sale', good, profit: 1, units });
    const wrong = play(
      o,
      [sale(o.good!, 99), o.home],
      [sale('silk', 99), o.there],
      [{ type: 'port', id: o.there }, null],
    );
    expect(wrong.now).toMatchObject({ leg: 0, count: 0 });
    const some = advance(wrong, sale(o.good!, 4), o.there);
    expect(some.now).toMatchObject({ leg: 0, count: 4 });
    const all = advance(some, sale(o.good!, needed(o, 'sell')), o.there);
    expect(turning(all.now!)).toBe(true);
    expect(advance(all, sale(o.good!, 9), o.there), 'nothing more to count').toBe(all);
  });

  it('counts each crew once, and one leg after the other', () => {
    const o = offer('shoal-talk');
    const hail = (ship: number): Deed => ({ type: 'hail', ship });
    const early = play(o, [{ type: 'port', id: o.there }, null], [hail(-4), null], [hail(-4), null]);
    expect(early.now).toMatchObject({ leg: 0, count: 1, crews: [-4] });
    const heard = [-5, -6].reduce((s, ship) => advance(s, hail(ship), null), early);
    expect(heard.now).toMatchObject({ leg: 1, count: 0, crews: [] });
    expect(turning(advance(heard, { type: 'port', id: o.there }, null).now!)).toBe(true);
  });

  it('knows a place of note from a landmark by what the lookout reports', () => {
    const o = offer('coast-drawing');
    const type = byId.has(o.there) ? 'landmark' : 'place';
    expect(turning(play(o, [{ type, id: o.there }, null]).now!)).toBe(true);
    expect(turning(play(o, [{ type: 'port', id: o.there }, null]).now!)).toBe(false);
  });

  it('leaves its mark on the record: experience, regard and a paper that does not come back', () => {
    const o = offer('sealed-letters');
    const task = { ...start(noTask, o).now!, leg: 1 };
    const kept = finished(emptyRecord, { ...task, end: 0 }, 0, T0);
    expect(kept).toMatchObject({ xp: { merchants: 2 }, regard: { vidal: 1 }, taken: { [o.key]: o.until } });
    const sold = finished(kept, { ...task, end: 1 }, 1, o.until + 1);
    expect(sold).toMatchObject({ xp: { merchants: 2, pirate: 2 }, regard: { vidal: -1 }, taken: {} });
    expect(payFor(o, 0, kept)).toBeGreaterThan(payFor(o, 0, emptyRecord));
    expect(payFor(o, 0, sold)).toBeLessThan(payFor(o, 0, emptyRecord));
  });
});

describe('the pay', () => {
  /** As fast as a ship sails on a good day (docs/commissions.md#the-silver), along straight lines. */
  const kmPerHour = 55;
  const stopHours = 3 / 60;
  /** Silver an hour of the trader in tools/economy/company-balance.mjs. */
  const tradingPerHour = 40.8;
  const friend: CallingRecord = { ...emptyRecord, regard: Object.fromEntries(patrons.map((p) => [p.id, 1])) };

  it('stays below half of what trading earns, for a friend, straight there and back', () => {
    let best = 0;
    for (const o of papers)
      for (const end of [0, 1] as const) {
        const pay = payFor(o, end, friend);
        expect(pay).toBeGreaterThan(0);
        expect(pay).toBeLessThanOrEqual(rates.capMinor);
        expect(pay % 10).toBe(0);
        const at = { home: placeOf(o.home), there: placeOf(o.there), near: o.near ? placeOf(o.near) : null };
        const visits = legsOf(o).flatMap((leg) =>
          leg === 'catch' || leg === 'hail' ? [] : [leg === 'near' ? at.near! : at.there],
        );
        const way = [at.home, ...visits, at[workById.get(o.work)!.ends[end]!.to]!];
        const km = way.slice(1).reduce((sum, p, i) => sum + distance(way[i]!, p) / 1000, 0);
        const hours = km / kmPerHour + stopHours * (legsOf(o).length + 1);
        best = Math.max(best, pay / 100 / hours);
      }
    console.info('best commission', best.toFixed(1), 'silver an hour');
    expect(best).toBeLessThan(tradingPerHour / 2);
    const mean = papers.reduce(
      (sum, o) => sum + payFor(o, 0, emptyRecord) / 100 / (lengthKm(o, 0) / kmPerHour + 0.1),
      0,
    );
    console.info('mean commission', (mean / papers.length).toFixed(1), 'silver an hour');
    expect(mean / papers.length).toBeLessThan(tradingPerHour / 3);
  });
});

describe('traits', () => {
  it('come in pairs for two levels of each calling, and each says what it does', () => {
    const paired = callings.flatMap((c) => c.traits.flat());
    expect([...paired].sort()).toEqual(traits.map((t) => t.id).sort());
    expect(callings.every((c) => c.traits.length === 2 && c.traits.every((pair) => pair.length === 2))).toBe(true);
    expect(callings.every((c) => c.titles.length === levels.length)).toBe(true);
    const bits = traits.flatMap((t) => t.bit ?? []);
    expect(new Set(bits).size).toBe(bits.length);
    for (const t of traits) {
      expect(t.text.length, t.id).toBeLessThanOrEqual(70);
      for (const value of Object.values(t.effects) as number[])
        if (Math.abs(value) > 1) expect(t.text.replaceAll(',', ''), t.id).toContain(String(Math.abs(value)));
      expect(
        Object.keys(t.effects).some((k) => ['places', 'nightPlaces', 'creatures', 'gather', 'closeHauled'].includes(k)),
        t.id,
      ).toBe(t.bit !== undefined);
    }
    // On a voyage alone, every pair still holds something that works.
    for (const c of callings)
      for (const pair of c.traits) expect(pair.some((id) => !traitById.get(id)!.shared)).toBe(true);
  });

  it('are three of all a captain has earned, one of each pair', () => {
    expect(openPairs(emptyRecord)).toEqual([]);
    const trader: CallingRecord = { ...emptyRecord, xp: { trader: xpFor(1) } };
    expect(unchosen(trader).map((o) => o.pair)).toEqual([['tight-stowage', 'penfriends']]);
    expect(mayCarry(trader, ['tight-stowage'])).toBe(true);
    expect(mayCarry(trader, ['tight-stowage', 'penfriends'])).toBe(false);
    expect(mayCarry(trader, ['keen-buyer'])).toBe(false);
    expect(mayCarry(everything, ['tight-stowage', 'tight-stowage'])).toBe(false);
    const three = ['tight-stowage', 'keen-buyer', 'wind-reader'];
    expect(mayCarry(everything, three)).toBe(true);
    expect(mayCarry(everything, [...three, 'full-nets'])).toBe(false);
    expect(mayCarry(everything, ['atlantis'])).toBe(false);
    expect(unchosen(carry(everything, three))).toEqual([]);
    expect(three).toHaveLength(mostCarried);
  });

  it('never let a crate be sold back where it was bought for more, with the whole company behind them', () => {
    const company = {
      ...emptyCompany,
      crew: ['smuggler', 'chaplain'] as const,
      forks: { smuggler: 0, chaplain: 0 },
      xp: { smuggler: 999, chaplain: 999 },
    };
    for (const trait of ['keen-buyer', 'fair-measure'])
      for (const town of towns.filter((t) => t.rank >= 3).slice(0, 60)) {
        const haggle = haggleAt({ ...company, traits: [trait] }, 0, town.rank)!;
        expect(haggle.buy! + haggle.sell!).toBe(9);
        const { staples, makes, wants } = trade(town.id);
        for (const id of [...staples, ...makes, ...wants]) {
          const line = lineAt(town, id, 0);
          for (const units of [1, 2, 5]) {
            const bought = quote({ ...line, haggle }, line.target, 'buy', units);
            const sold = quote({ ...line, haggle }, line.target - units, 'sell', units);
            if (bought && sold) expect(sold, town.name + ' ' + id + ' ' + units).toBeLessThanOrEqual(bought);
          }
        }
      }
    expect(mayCarry(everything, ['keen-buyer', 'fair-measure'])).toBe(false);
  });

  it('show others the calling a captain has gone furthest in', () => {
    expect(badgeOf(emptyRecord)).toBe('');
    expect(badgeOf({ ...emptyRecord, xp: { trader: 1 } })).toBe('');
    const badge = badgeOf({ ...emptyRecord, xp: { trader: 2, fisher: 8 } });
    expect(readBadge(badge)).toEqual({ calling: 'fisher', level: 2, title: 'Shoal Master' });
    expect(readBadge('9.9')).toBeUndefined();
    expect(readBadge(undefined)).toBeUndefined();
    expect(levelOf(everything, 'pirate')).toBe(3);
    const known = new Set([...goalById.values()].map((g) => g.title));
    for (const c of callings) for (const title of c.titles) expect(known.has(title), title).toBe(false);
  });
});

// UPDATE_PARITY=1 npx vitest run callingRules rewrites the fixture that CallingParityTest.php reads.
it('PHP parity: the same boards, progress, pay and marks', () => {
  const file = resolve(import.meta.dirname, '../../../../../../shared/data/captain/callings/parity.json');
  const sample = boards.filter((_, i) => i % 9 === 0);
  const drawn = [null, 987_654_321].flatMap((seed) =>
    sample.map((t, i) => {
      const at = T0 + i * 7 * 3_600_000;
      return { seed, port: t.id, at, offers: board(t, at, seed) };
    }),
  );
  let record = emptyRecord;
  const played = works.map((work, i) => {
    const o = papers.find((p) => p.work === work.id)!;
    let task = start(noTask, o);
    const deeds: { deed: Deed; port: string | null; task: TaskState }[] = [];
    const does = (deed: Deed, port: string | null) => {
      task = advance(task, deed, port);
      deeds.push({ deed, port, task });
    };
    for (const leg of work.legs)
      for (let n = 0; n < (leg === 'hail' ? needed(o, leg) : 1); n++) {
        does({ type: 'port', id: o.home }, o.home);
        if (leg === 'sell') {
          does({ type: 'sale', good: o.good!, profit: null, units: 3 }, o.home);
          does({ type: 'sale', good: o.good!, profit: 5, units: 3 }, o.there);
          does({ type: 'sale', good: o.good!, profit: 5, units: 40 }, o.there);
        } else if (leg === 'catch') {
          does({ type: 'catch', units: 5, ground: 'reef' }, null);
          does({ type: 'catch', units: 11, ground: 'reef' }, null);
        } else if (leg === 'hail') {
          does({ type: 'hail', ship: -1 - n }, null);
          does({ type: 'hail', ship: -1 - n }, null);
        } else if (leg === 'sight') does({ type: byId.has(o.there) ? 'landmark' : 'place', id: o.there }, null);
        else does({ type: 'port', id: leg === 'near' ? o.near! : o.there }, null);
      }
    const end = (i % 2) as 0 | 1;
    const pays = [payFor(o, 0, record), payFor(o, 1, record)];
    record = finished(record, { ...task.now!, end }, end, T0 + i * WINDOW);
    return { offer: o, deeds, end, at: T0 + i * WINDOW, pays, port: portOf(o, end), record, badge: badgeOf(record) };
  });
  const carried = [
    [],
    ['tight-stowage'],
    ['tight-stowage', 'penfriends'],
    ['cut-and-run', 'known-face'],
    ['tight-stowage', 'far-sight', 'full-nets'],
    ['tight-stowage', 'far-sight', 'full-nets', 'good-master'],
    ['far-sight', 'far-sight'],
    ['atlantis'],
  ].map((set) => ({ set, allowed: [mayCarry(record, set), mayCarry(everything, set)] }));
  const fixture = {
    note: 'Written by frontend/apps/ocean-lab/src/atlas/calling/callingRules.test.ts with UPDATE_PARITY=1; read by backend/tests/Unit/Calling/CallingParityTest.php.',
    drawn,
    played,
    everything,
    carried,
  };
  expect(played.every((p) => turning(p.deeds.at(-1)!.task.now!))).toBe(true);
  if (process.env.UPDATE_PARITY) writeFileSync(file, JSON.stringify(fixture) + '\n');
  expect(JSON.parse(JSON.stringify(fixture))).toEqual(JSON.parse(readFileSync(file, 'utf8')));
  expect(spans).toHaveLength(3);
});
