import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bestUpwindAngle } from '../../autopilot';
import { ranks } from '../captainLog/logRules';
import { towns } from '../directory';
import { cargoGoods, lineAt, quote, trade } from '../markets';
import { fittedBrig } from '../shipyard';
import {
  aboard,
  asleep,
  berthRenown,
  berths,
  creaturesPercent,
  emptyCompany,
  haggleAt,
  haggled,
  haggleOffshore,
  handsOf,
  haul,
  hire,
  hireProblem,
  letters,
  level,
  makeSail,
  mayChoose,
  officers,
  payday,
  placesPercent,
  release,
  settle,
  signFee,
  spaceKg,
  specialise,
  terms,
  wages,
  worked,
  workedHull,
  type Company,
  type Deed,
  type OfficerId,
} from './companyRules';

const venice = 'gn-3164603';
const chioggia = 'gn-3178784';
const palermo = 'gn-2523920';
const valletta = 'gn-2562305';
const townOf = (id: string) => towns.find((t) => t.id === id)!;
const crew = (...ids: OfficerId[]) => ids.reduce((c, id) => hire(c, id, townOf(venice).id, 0), emptyCompany);

describe('the officers', () => {
  it('are twelve, each found in real taverns, with a voice short enough for a slip of paper', () => {
    expect(officers).toHaveLength(12);
    for (const o of officers) {
      expect(o.taverns.length, o.id).toBeGreaterThanOrEqual(5);
      expect(o.taverns, o.id).toContain(o.home);
      for (const port of o.taverns) expect(townOf(port), o.id + ' ' + port).toBeDefined();
      expect(townOf(o.home).rank, o.id).toBeLessThanOrEqual(3);
      for (const line of Object.values(o.lines)) expect(line.length, line).toBeLessThanOrEqual(110);
      for (const text of [o.strength, o.price]) expect(text.length, text).toBeLessThanOrEqual(100);
      expect(Object.keys(o.lines), o.id).toEqual(expect.arrayContaining(['found', 'hired', 'home', 'unpaid', 'grown']));
      expect(JSON.stringify(o), o.id).not.toMatch(/\b1[67]\d\d\b|century/);
    }
  });

  it('all ask a wage and something else besides', () => {
    for (const o of officers) {
      expect(o.wageMinor, o.id).toBeGreaterThan(0);
      expect(o.signMinor, o.id).toBeGreaterThan(0);
      const price = Object.keys(o.effects).filter((k) =>
        [
          'daylight',
          'maxLoad',
          'cut',
          'crateMinor',
          'spaceKg',
          'minPairs',
          'maxPairs',
          'maxKn',
          'food',
          'customs',
          'byDay',
        ].includes(k),
      );
      if (o.id !== 'carpenter') expect(price, o.id).not.toHaveLength(0);
    }
    const dearest = Math.max(...officers.map((o) => o.wageMinor));
    expect(officers.filter((o) => o.wageMinor === dearest).map((o) => o.id)).toEqual(['carpenter']);
  });

  it('get their berths from the log’s own ranks, the first within the first session', () => {
    expect(terms.berthRanks.every((title) => ranks.some((r) => r.title === title))).toBe(true);
    expect(berthRenown).toEqual([...berthRenown].sort((a, b) => a - b));
    expect(berths(0)).toBe(0);
    expect(berths(berthRenown[0]!)).toBe(1);
    expect(berths(berthRenown.at(-1)!)).toBe(4);
  });
});

describe('an officer’s work', () => {
  it('stops with the pay', () => {
    const c: Company = { ...crew('pilot', 'boatswain', 'fisher', 'surgeon'), unpaid: true, owed: 5 };
    expect(aboard(c, 'fisher')).toBe(false);
    expect(handsOf(c, 0)).toBe(0);
    expect(haul(c, 9)).toBe(9);
    expect(haggleOffshore(c, 0)).toBeUndefined();
    expect(worked(c, 'fishing', { side: 'haul', units: 9 }, 0)).toBe(c);
    expect(spaceKg(c), 'the nets are still in the hold').toBe(5000);
    expect(hireProblem(c, 'supercargo', venice, 1, 9999)).toMatch(/Pay your officers/);
    expect(aboard(settle(c), 'fisher')).toBe(true);
  });

  it('never lets a haggled crate be sold back where it was bought for more', () => {
    let c = crew('smuggler', 'chaplain');
    for (const id of c.crew) c = specialise({ ...c, xp: { ...c.xp, [id]: 999 } }, id, 0);
    const small = towns.find((t) => t.rank === 3)!;
    const haggle = haggleAt(c, 0, small.rank);
    expect(haggle).toEqual({ buy: 4, sell: 4 });
    const { staples, makes, wants } = trade(small.id);
    for (const { id } of cargoGoods.filter((g) => [...staples, ...makes, ...wants].includes(g.id))) {
      const line = lineAt(small, id, 0);
      for (const units of [1, 2, 5]) {
        const bought = quote({ ...line, haggle }, line.target, 'buy', units);
        const sold = quote({ ...line, haggle }, line.target - units, 'sell', units);
        if (bought && sold) expect(sold, id + ' ' + units).toBeLessThanOrEqual(bought);
      }
    }
  });

  it('adds at most a few percent to a passage', () => {
    let c = crew('pilot', 'boatswain');
    for (const id of c.crew) c = specialise({ ...c, xp: { ...c.xp, [id]: 9999 } }, id, 0);
    const plain = fittedBrig([]);
    const hull = workedHull(plain, handsOf(c, 500));
    const angle = bestUpwindAngle(plain);
    const at = (h: typeof plain, rad: number) => {
      const deg = (rad * 180) / Math.PI;
      const i = h.polar.twaDeg.findIndex((d) => d >= deg);
      const [a, b] = [h.polar.twaDeg[i - 1]!, h.polar.twaDeg[i]!];
      const t = (deg - a) / (b - a);
      return h.polar.speedFactor[i - 1]! * (1 - t) + h.polar.speedFactor[i]! * t;
    };
    expect(at(hull, angle) / at(plain, angle)).toBeLessThanOrEqual(1.0801);
    expect(Math.max(...hull.polar.speedFactor), 'no new top speed').toBe(Math.max(...plain.polar.speedFactor));
    expect(workedHull(plain, makeSail(handsOf(crew('pilot'), 500), true))).toBe(plain);
  });
});

describe('the rules the server keeps too', () => {
  const file = resolve(import.meta.dirname, '../../../../../../shared/data/captain/company-parity.json');

  type Step =
    | { do: 'hire'; id: OfficerId; port: string; renown: number }
    | { do: 'release' | 'fork'; id: OfficerId; fork?: number }
    | { do: 'pay' }
    | { do: 'carry'; traits: string[] }
    | { do: 'dock'; port: string; metres: number; finds: number; food: boolean; purse: number }
    | ({ do: 'worked'; command: string; rank: number } & Deed);
  const dock = (port: string, metres: number, more: Partial<Extract<Step, { do: 'dock' }>> = {}): Step => ({
    do: 'dock',
    port,
    metres,
    finds: 5,
    food: true,
    purse: 100_000,
    ...more,
  });
  const work = (command: string, rank: number, deed: Deed): Step => ({ do: 'worked', command, rank, ...deed });
  const sale = { side: 'sell', total: 40_000, profit: 7_777 };
  const steps: Step[] = [
    dock(venice, 0),
    { do: 'carry', traits: ['penfriends', 'full-nets', 'far-sight'] },
    { do: 'hire', id: 'supercargo', port: venice, renown: 0 },
    { do: 'hire', id: 'supercargo', port: venice, renown: 40 },
    { do: 'hire', id: 'supercargo', port: venice, renown: 900 },
    { do: 'hire', id: 'fisher', port: venice, renown: 900 },
    work('market', 1, sale),
    work('market', 1, { side: 'buy', total: 40_000 }),
    work('market', 1, { side: 'sell', total: 40_000, profit: null }),
    work('market', 1, { side: 'sell', total: 900, profit: 300 }),
    dock(chioggia, 24_500.9),
    { do: 'hire', id: 'fisher', port: chioggia, renown: 900 },
    { do: 'hire', id: 'fisher', port: chioggia, renown: 900 },
    work('fishing', 0, { side: 'cast' }),
    ...Array.from({ length: 8 }, () => work('fishing', 0, { side: 'haul', units: 9 })),
    dock(palermo, 912_345.6, { finds: 12 }),
    { do: 'hire', id: 'cook', port: palermo, renown: 900 },
    dock(valletta, 260_000, { food: false }),
    { do: 'hire', id: 'chaplain', port: valletta, renown: 220 },
    { do: 'hire', id: 'chaplain', port: valletta, renown: 900 },
    { do: 'hire', id: 'gunner', port: 'gn-2522013', renown: 5000 },
    ...Array.from({ length: 6 }, () => work('market', 3, { side: 'buy', total: 5_000 })),
    ...Array.from({ length: 6 }, () => work('market', 4, sale)),
    { do: 'carry', traits: ['keen-buyer', 'ships-table', 'tight-stowage'] },
    work('outpost', 0, { total: 6_000, profit: 2_500 }),
    dock(venice, 5_000_000, { purse: 700 }),
    work('market', 1, sale),
    dock(chioggia, 24_500, { purse: 20 }),
    { do: 'pay' },
    { do: 'fork', id: 'chaplain', fork: 1 },
    { do: 'fork', id: 'chaplain', fork: 0 },
    ...Array.from({ length: 39 }, () => work('market', 3, sale)),
    { do: 'fork', id: 'chaplain', fork: 1 },
    { do: 'fork', id: 'supercargo', fork: 0 },
    { do: 'release', id: 'fisher' },
    { do: 'release', id: 'fisher' },
    { do: 'hire', id: 'gunner', port: 'gn-2522013', renown: 5000 },
    work('toll', 0, { total: 900 }),
    work('signal', 0, { total: 0 }),
    { do: 'release', id: 'chaplain' },
    dock('gn-259973', 1_000_000),
    { do: 'hire', id: 'pilot', port: 'gn-259973', renown: 5000 },
    ...Array.from({ length: 5 }, (_, i) => dock(i % 2 ? venice : 'gn-311046', 1_100_000, { finds: 12 + i })),
    { do: 'fork', id: 'pilot', fork: 0 },
    { do: 'carry', traits: ['garrisons-friend', 'wind-reader', 'night-eyes'] },
    { do: 'release', id: 'cook' },
    { do: 'hire', id: 'chaplain', port: venice, renown: 5000 },
    { do: 'release', id: 'chaplain' },
    { do: 'hire', id: 'boatswain', port: 'gn-311046', renown: 5000 },
    { do: 'release', id: 'gunner' },
    { do: 'hire', id: 'smuggler', port: 'gn-2411585', renown: 5000 },
    work('market', 1, sale),
    { do: 'release', id: 'smuggler' },
    { do: 'hire', id: 'surgeon', port: 'gn-2470656', renown: 5000 },
    { do: 'release', id: 'surgeon' },
    { do: 'carry', traits: ['fair-measure', 'good-master', 'cut-and-run'] },
    { do: 'hire', id: 'naturalist', port: 'gn-2995469', renown: 5000 },
    { do: 'release', id: 'supercargo' },
    { do: 'hire', id: 'cartographer', port: 'gn-361058', renown: 5000 },
    { do: 'release', id: 'cartographer' },
    { do: 'hire', id: 'carpenter', port: 'gn-3201047', renown: 5000 },
  ];

  /** One step, with the reason when it is refused and the silver when it is paid. */
  function play(c: Company, s: Step): { next: Company; refused?: string; paid?: number } {
    switch (s.do) {
      case 'hire': {
        const refused = hireProblem(c, s.id, s.port, townOf(s.port).rank, s.renown);
        return refused ? { next: c, refused } : { next: hire(c, s.id, s.port, 7) };
      }
      case 'release':
        return c.crew.includes(s.id) ? { next: release(c, s.id) } : { next: c, refused: 'That officer is not aboard.' };
      case 'fork':
        return mayChoose(c, s.id)
          ? { next: specialise(c, s.id, s.fork!) }
          : { next: c, refused: 'There is nothing to choose now.' };
      case 'pay':
        return { next: settle(c) };
      case 'carry':
        return { next: { ...c, traits: s.traits } };
      case 'dock': {
        const { company, paid } = payday(c, s.port, s.metres, s.finds, s.food, s.purse);
        return { next: company, paid };
      }
      case 'worked':
        return { next: worked(c, s.command, s, s.rank) };
    }
  }
  const NOW = Date.UTC(2026, 11, 23, 9, 30);
  const reads = (c: Company) => ({
    hands: [0, 850, 851].map((load) => handsOf(c, load)),
    spaceKg: spaceKg(c),
    levels: c.crew.map((id) => level(c, id)),
    haggle: [
      [0, 1],
      [0, 3],
      [1, 4],
      [3, 3],
    ].map(([guns, rank]) => haggleAt(c, guns!, rank!) ?? null),
    offshore: [0, 2, 3].map((guns) => haggleOffshore(c, guns)?.sell ?? 0),
    haul: [2, 5, 6, 9, 24].map((units) => haul(c, units)),
    wages: [true, false].map((food) => wages(c, 185_200, food)),
    letters: letters(c, townOf(venice), c.port, towns, NOW),
    fees: officers.slice(0, 3).map((o) => signFee(c, o.id)),
  });

  it('reach the same state by the same steps', () => {
    let company = emptyCompany;
    const played = steps.map((step) => {
      const { next, refused, paid } = play(company, step);
      company = next;
      return {
        step,
        ...(refused && { refused }),
        ...(paid !== undefined && { paid }),
        // The captain's own traits are kept with the callings, not with the officers.
        state: { ...next, traits: undefined },
        reads: reads(next),
      };
    });
    // The four who work at sea, plain and with either speciality, awake and asleep.
    const works = [0, 1, 3, 5, 1 << 3, 3 << 3, 5 << 3, 0o11, asleep | 0o11, asleep | 0o55, 0o1100, 0o3300, 0o5500];
    // The captain's own six, alone and with the best company there is.
    const own = [0, 1, 2, 3, 4, 5].map((bit) => 1 << (13 + bit));
    works.push(
      ...own,
      own.reduce((all, bit) => all | bit, 0o3333),
    );
    const hulls = works.map((hands) => {
      const { accelTimeSec, maxYawRateRadS, polar } = workedHull(fittedBrig([]), hands);
      return {
        hands,
        hull: [accelTimeSec, maxYawRateRadS, ...polar.speedFactor],
        places: [placesPercent(hands, false), placesPercent(hands, true)],
        creatures: [creaturesPercent(hands, 6), creaturesPercent(hands, 6.1)],
      };
    });
    const totals = [1, 33, 99, 1234, 987_654].map((total) => [
      total,
      haggled(total, 'buy', { buy: 3 }),
      haggled(total, 'sell', { sell: 4 }),
    ]);
    const fixture = {
      note: 'Written by frontend/apps/ocean-lab/src/atlas/company/companyRules.test.ts with UPDATE_PARITY=1; read by backend/tests/Unit/Company/CompanyParityTest.php.',
      now: NOW,
      played,
      hulls,
      totals,
    };
    if (process.env.UPDATE_PARITY) writeFileSync(file, JSON.stringify(fixture) + '\n');
    expect(JSON.parse(JSON.stringify(fixture))).toEqual(JSON.parse(readFileSync(file, 'utf8')));
    expect(new Set(played.map((p) => p.refused).filter(Boolean)).size, 'refusals pinned').toBeGreaterThanOrEqual(5);
    expect(played.some((p) => p.state.unpaid)).toBe(true);
  });
});
