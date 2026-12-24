import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSoloLog, soloLogKey } from './captainLog/soloLog';
import { emptyCompany, hire, officerById, type Company } from './company/companyRules';
import { readSoloCompany, soloCompanyKey, soloDocked, soloOrder } from './company/soloCompany';
import { findTowns, towns } from './directory';
import { localStanding, soloSignal } from './factions';
import { landFish, quote, soloInventory, soloMarket, soloTill, soloTradeKey, type Order, type Saved } from './markets';
import { outposts } from './outposts';
import { soloOutpost } from './outpostStores';
import { savedRefits } from './shipyard';
import { mendSaves } from './soloMend';
import { browserStore, type SoloStore } from './soloStore';
import { readSoloStory, saveSoloStory, soloChoose } from './story/soloStory';
import { emptyStory } from './story/storyRules';
import { trafficSample, type Contact } from './traffic';

const now = Date.UTC(2026, 11, 13, 12);
const venice = findTowns('Venice')[0]!;
const chioggia = findTowns('Chioggia')[0]!;

/** The browser's storage: `room` is how many more writes it takes, and `shots` what each one left behind. */
function storage(items: Record<string, string>) {
  const kept = new Map(Object.entries(items));
  const shots: Record<string, string>[] = [];
  const disk = {
    room: Infinity,
    shots,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      if (disk.room-- <= 0) throw new DOMException('Full', 'QuotaExceededError');
      kept.set(key, value);
      shots.push(Object.fromEntries(kept));
    },
    items: () => Object.fromEntries(kept),
  };
  return disk;
}
/** Opens the game on these saves, as a page load does. */
function open(items: Record<string, string>) {
  const disk = storage(items);
  vi.stubGlobal('window', { localStorage: disk });
  return { disk, store: browserStore() };
}
function progress(store: SoloStore) {
  const { purse, hold } = soloInventory(store);
  const { counters, entries } = readSoloLog(store);
  const { state } = readSoloStory(store);
  return { purse, hold, counters, entries: [...entries.keys()], company: readSoloCompany(store), state };
}
const saves = (purse: number, hold: Record<string, number>, company: Company = emptyCompany) => ({
  [soloTradeKey]: JSON.stringify({ purse, hold, markets: {}, cost: { hold, entrepot: {} } }),
  [soloCompanyKey]: JSON.stringify(company),
  [soloLogKey]: JSON.stringify({
    counters: {},
    entries: towns.slice(0, 80).map((t) => ({ kind: 'port', id: t.id, at: 1, near: null })),
    hailed: [],
  }),
});
const tale = {
  'maestrale.captain.story.v1': JSON.stringify({
    seed: 5,
    state: {
      ...emptyStory(),
      threads: [{ id: 'lamps-court', port: venice.id, place: null, from: 0, until: null, missed: null }],
    },
    dress: '',
  }),
};
const quay = { ...venice.approach, headingRad: 0, docked: venice.id, night: false, now };
const crew = (id: Parameters<typeof hire>[1]) => hire(emptyCompany, id, venice.id, 0);
const till = (store: SoloStore) => () => soloTill(store);

function sale(store: SoloStore) {
  const board = soloMarket(store, venice, undefined, now);
  const total = quote({ ...board.lines!.grain!, haggle: board.haggle }, board.stock.grain!, 'sell', 5)!;
  const order: Order = { commandId: 'sale', epoch: 0, commodity: 'grain', side: 'sell', units: 5, minTotal: total };
  soloMarket(store, venice, order, now);
}
function provisions(store: SoloStore) {
  const fort = outposts.find((o) => !o.closed && soloOutpost(store, o, undefined, now).lines!.grain)!;
  soloOutpost(store, fort, { commodity: 'grain', units: 2, minTotal: 0 }, now);
}
function signal(store: SoloStore) {
  const vessel = trafficSample({ route: 229, slot: 22, startMs: 0 }, { x: 0, z: 0 }, now);
  const contact: Contact = { ...vessel, kind: 'NPC', id: vessel.actorId, range: 1500, speed: 3, hailing: false };
  const terms = { action: 'report', epoch: 1, sequence: localStanding(store).sequence } as const;
  soloSignal(store, { commandId: 'report-raider-001', targetId: contact.id, ...terms }, [contact], now);
}

const deeds: [string, Record<string, string>, (store: SoloStore) => unknown][] = [
  [
    'a story that pays',
    { ...saves(5000, {}), ...tale },
    (s) => soloChoose(s, readSoloStory(s), quay, 'lamps-court', 'speak'),
  ],
  ['a haul', saves(5000, {}, crew('fisher')), (s) => landFish(s, 7)],
  ['a sale', saves(5000, { grain: 9 }, crew('supercargo')), sale],
  ['provisions', saves(5000, { grain: 9 }, crew('surgeon')), provisions],
  ['a signal', saves(5000, {}, crew('gunner')), signal],
  [
    'signing an officer on',
    saves(5000, {}),
    (s) => soloOrder(s, venice, { action: 'hire', officer: 'supercargo', fork: 0, total: 0 }, till(s)),
  ],
  ['payday', saves(5000, {}, crew('supercargo')), (s) => soloDocked(s, chioggia.id, () => 185_200, till(s))],
  [
    'a debt',
    saves(5000, {}, { ...crew('supercargo'), owed: 700, unpaid: true }),
    (s) => soloOrder(s, venice, { action: 'pay', officer: '', fork: 0, total: 700 }, till(s)),
  ],
];

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each(deeds)('%s', (_, items, act) => {
  it('is saved whole or not at all, whenever the page closes', () => {
    const { disk, store } = open(items);
    const before = progress(store);
    act(store);
    const after = progress(store);
    expect(after).not.toEqual(before);
    expect(disk.shots.length).toBeGreaterThan(0);
    for (const [i, shot] of disk.shots.entries()) {
      expect(progress(open(shot).store), 'closed after write ' + (i + 1)).toEqual(after);
    }
  });

  it('is refused or done when storage is full, never half done', () => {
    for (let room = 0; room < 9; room++) {
      const { disk, store } = open(items);
      const before = progress(store);
      disk.room = room;
      let refused = false;
      try {
        act(store);
      } catch {
        refused = true;
      }
      const left = progress(store);
      disk.room = Infinity;
      const { store: reloaded } = open(disk.items());
      expect(progress(reloaded), 'the same after a reload').toEqual(left);
      if (refused) {
        expect(left, `room for ${room} writes`).toEqual(before);
        continue;
      }
      act(open(items).store);
      expect(left).toEqual(progress(browserStore()));
      return;
    }
    expect.unreachable('it is never done');
  });
});

it('lets the next order through after a page closed in the middle of a haul', () => {
  const { disk, store } = open(saves(5000, {}, crew('fisher')));
  landFish(store, 7);
  for (const shot of disk.shots) {
    const next = open(shot);
    landFish(next.store, 2);
    const { hold, counters } = progress(open(next.disk.items()).store);
    expect([hold['fresh-fish'], counters.fishUnits]).toEqual([9, 9]);
  }
});

it('opens a voyage that the release before the journal played and saved, and changes nothing', () => {
  // Trades, storage, a haul, a refit, an officer, a payday and a story, written by the rules of a857a407.
  const file = new URL('./soloVoyage.fixture.json', import.meta.url);
  const items = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  const saved = <T>(key: string) => JSON.parse(items[key]!) as T;
  const { disk, store } = open(items);
  expect(mendSaves(store)).toBe('');
  const { purse, hold, entrepot, cost } = saved<Saved>(soloTradeKey);
  expect(soloMarket(store, venice, undefined, now)).toMatchObject({ purse, hold, entrepot, cost });
  expect(savedRefits(store)).toEqual(['sweeps']);
  expect(readSoloCompany(store)).toEqual(saved(soloCompanyKey));
  expect([...readSoloLog(store).entries.values()]).toEqual(saved<{ entries: unknown[] }>(soloLogKey).entries);
  expect(readSoloStory(store)).toEqual(saved('maestrale.captain.story.v1'));
  expect(disk.items()).toEqual(items);
  landFish(store, 2);
  expect(progress(open(disk.items()).store).hold['fresh-fish']).toBe(hold['fresh-fish']! + 2);
});

it('stores cargo after a story that was chosen before any order', () => {
  const { store } = open(tale);
  soloChoose(store, readSoloStory(store), quay, 'lamps-court', 'speak');
  landFish(store, 4);
  const order = { commandId: 'store', epoch: 0, commodity: 'fresh-fish', units: 3 };
  expect(soloMarket(store, venice, { ...order, side: 'store' }, now).entrepot).toEqual({ 'fresh-fish': 3 });
  // What the previous release left behind.
  const cost = { hold: { 'fresh-fish': 0 } };
  const old = { purse: 100, hold: { 'fresh-fish': 4 }, markets: {}, cost };
  const back = open({ [soloTradeKey]: JSON.stringify(old) });
  const moved = soloMarket(back.store, venice, { ...order, side: 'store' }, now);
  expect(moved).toMatchObject({ entrepot: { 'fresh-fish': 3 }, hold: { 'fresh-fish': 1 }, purse: 100 });
});

it('never trades on a damaged save, and leaves it as it was', () => {
  const buy = { commandId: 'buy', epoch: 0, commodity: 'grain', side: 'buy', units: 1, maxTotal: 9999 } as const;
  for (const bad of [
    { purse: 5000, hold: [], markets: {} },
    { hold: { wine: 3 }, markets: {} },
    { purse: '5000', hold: {}, markets: {} },
    { purse: 5000, hold: { wine: -3 }, markets: {} },
    { purse: 5000, hold: {}, markets: [] },
  ]) {
    const text = JSON.stringify(bad);
    const { disk, store } = open({ [soloTradeKey]: text });
    expect(() => soloMarket(store, venice, buy, now), text).toThrow(/could not be read/);
    expect(() => landFish(store, 2), text).toThrow(/could not be read/);
    expect(disk.items()).toEqual({ [soloTradeKey]: text });
  }
});

it('signs nobody on for less than the fee', () => {
  const { store } = open(saves(officerById.get('supercargo')!.signMinor - 1, {}));
  const order = { action: 'hire', officer: 'supercargo', fork: 0, total: 0 } as const;
  expect(() => soloOrder(store, venice, order, till(store))).toThrow(/silver/);
  expect(readSoloCompany(store).crew).toEqual([]);
});
