import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref, shallowRef } from 'vue';
import { emptyRecord, legsOf, needed, payFor, workById, type Task } from './calling/callingRules';
import { readSoloCalling } from './calling/soloCalling';
import { soloCallingOrder } from './calling/soloOrders';
import { useCallings } from './calling/useCallings';
import { noteDeed, readSoloLog, soloLogKey } from './captainLog/soloLog';
import { emptyCompany, hire, officerById, type Company } from './company/companyRules';
import { readSoloCompany, soloCompanyKey, soloDocked, soloOrder } from './company/soloCompany';
import { soloCallingKey } from './company/traits';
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
import { useCaptainLog } from './captainLog/useCaptainLog';
import { useCompany } from './company/useCompany';
import { createPurse } from './usePurse';

const now = Date.UTC(2026, 11, 13, 12);
const venice = findTowns('Venice')[0]!;
const chioggia = findTowns('Chioggia')[0]!;

/** The browser's storage: `room` is how many more writes it takes, and `shots` what each one left behind. */
function storage(items: Record<string, string>) {
  const kept = new Map(Object.entries(items));
  const shots: Record<string, string>[] = [];
  const disk = {
    room: Infinity,
    /** Characters it holds in all. */
    quota: Infinity,
    /** Runs once, after this many more writes: another tab, in the middle of this one's deed. */
    after: 1,
    meanwhile: undefined as (() => void) | undefined,
    shots,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      const next = new Map(kept).set(key, value);
      const size = [...next].reduce((sum, [k, v]) => sum + k.length + v.length, 0);
      if (disk.room-- <= 0 || size > disk.quota) throw new DOMException('Full', 'QuotaExceededError');
      kept.set(key, value);
      shots.push(Object.fromEntries(kept));
      if (!disk.meanwhile || --disk.after) return;
      const { meanwhile } = disk;
      disk.meanwhile = undefined;
      meanwhile();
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
  const calling = readSoloCalling(store);
  return { purse, hold, counters, entries: [...entries.keys()], company: readSoloCompany(store), state, calling };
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
const offer = { key: 'a-paper', span: 'hop', km: 20, nearKm: 30, until: now + 9e6 } as const;
const ports = { home: venice.id, there: chioggia.id, near: chioggia.id };
const errand: Task = { ...offer, ...ports, work: 'rope-samples', good: null, leg: 0, count: 0, crews: [], end: null };
/** All done, and the end that is paid in Venice is chosen. */
const home = workById.get('rope-samples')!.ends.findIndex((e) => e.to === 'home') as 0 | 1;
const over: Task = { ...errand, leg: legsOf(errand).length, end: home };
/** Five crates of grain short of the end. */
const cargo: Task = { ...errand, work: 'first-cargo', there: venice.id, good: 'grain' };
const waiting: Task = { ...cargo, count: needed(cargo, 'sell') - 5 };
const holding = (now: Task) => ({ [soloCallingKey]: JSON.stringify({ record: emptyRecord, task: { rev: 4, now } }) });
const handOver = (s: SoloStore) =>
  soloCallingOrder(
    s,
    venice.id,
    [],
    { action: 'finish', offer: over.key, end: home },
    readSoloCalling(s).task.rev,
    till(s),
    now,
  );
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
  ['a sale that a patron waits for', { ...saves(5000, { grain: 9 }, crew('supercargo')), ...holding(waiting) }, sale],
  [
    'a docking that a patron waits for',
    { ...saves(5000, {}), ...holding(errand), [soloLogKey]: '{"counters":{},"entries":[],"hailed":[]}' },
    (s) => noteDeed(s, { type: 'port', id: chioggia.id }, now, chioggia.id),
  ],
  ['a commission handed over', { ...saves(5000, {}), ...holding(over) }, handOver],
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
    const whole = open(items);
    act(whole.store);
    const writes = whole.disk.shots.length;
    const done = progress(whole.store);
    for (let room = 0; room <= writes; room++) {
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
      expect(left, `room for ${room} writes`).toEqual(refused ? before : done);
      expect(refused, 'the first write decides').toBe(room === 0);
      const full = open(disk.items());
      full.disk.room = 0;
      expect(progress(full.store), 'the same after a reload, still full').toEqual(left);
      const again = open(disk.items());
      again.store.setItem('elsewhere', 'x');
      expect(progress(open(again.disk.items()).store), 'and once there is room').toEqual(left);
    }
  });

  it('leaves nothing that the next start takes for damage', () => {
    const { disk, store } = open(items);
    act(store);
    expect(mendSaves(open(disk.items()).store).told).toBe('');
  });
});

it('pays for a commission once, whenever the page closes', () => {
  const { disk, store } = open({ ...saves(5000, {}), ...holding(over) });
  const pay = handOver(store);
  expect(pay).toBe(payFor(over, home, emptyRecord));
  expect(disk.shots.length).toBeGreaterThan(3);
  for (const shot of disk.shots) {
    const back = open(shot);
    expect(() => handOver(back.store)).toThrow('No commission in hand.');
    const { purse, calling, entries } = progress(open(back.disk.items()).store);
    expect(purse).toBe(5000 + pay);
    expect([calling.task.now, Object.keys(calling.record.taken)]).toEqual([null, [over.key]]);
    expect(entries).toContain('patron:' + workById.get(over.work)!.patron);
  }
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
  expect(mendSaves(store).told).toBe('');
  const { purse, hold, entrepot, cost } = saved<Saved>(soloTradeKey);
  expect(soloMarket(store, venice, undefined, now)).toMatchObject({ purse, hold, entrepot, cost });
  expect(savedRefits(store)).toEqual(['sweeps']);
  expect(readSoloCompany(store)).toEqual({ ...saved<Company>(soloCompanyKey), traits: [] });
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

const journal = 'maestrale.solo.journal.v1';
const place = 'maestrale.mediterranean.solo.v1';

it('saves the place and later deeds while storage is too full to finish a journal', () => {
  const items = { ...saves(5000, {}, crew('fisher')), [place]: 'A' };
  const { disk, store } = open(items);
  disk.room = 1;
  landFish(store, 7);
  expect(disk.items()[journal], 'only the journal fitted').toBeTruthy();
  disk.room = Infinity;
  // No room for one character more.
  disk.quota = Object.entries(disk.items()).reduce((sum, [k, v]) => sum + k.length + v.length, 0);
  const next = browserStore();
  next.setItem(place, 'B');
  expect(next.getItem(place)).toBe('B');
  const trade = next.getItem(soloTradeKey)!;
  next.setItem(soloTradeKey, trade.replace('5000', '4000'));
  const back = progress(open(disk.items()).store);
  expect([back.purse, back.hold['fresh-fish'], back.counters.fishUnits]).toEqual([4000, 7, 7]);
});

it.each([
  ['its journal', 1],
  ['the first of its records', 2],
  ['the second', 3],
])('writes nothing older over what another tab saved after %s', (_, after) => {
  const { disk, store } = open(saves(5000, {}, crew('fisher')));
  const other = browserStore();
  disk.after = after;
  disk.meanwhile = () => landFish(other, 2);
  landFish(store, 7);
  const { hold, counters } = progress(browserStore());
  expect([hold['fresh-fish'], counters.fishUnits]).toEqual([9, 9]);
});

it.each(['null', '7', '[]', '{"a":1}', '{"a":'])('opens with a journal that holds %s, and keeps a copy', (torn) => {
  const items = { ...saves(5000, { grain: 9 }), [journal]: torn, setting: 'on' };
  const { disk, store } = open(items);
  expect(store.getItem('setting')).toBe('on');
  store.setItem('setting', 'off');
  expect(disk.items().setting).toBe('off');
  expect(mendSaves(store).told).toContain('your last deed');
  expect(disk.items()[journal + '.damaged-1']).toBe(torn);
  expect(progress(store)).toMatchObject({ purse: 5000, hold: { grain: 9 } });
  expect(mendSaves(browserStore()).told).toBe('');
});

it('shows the silver of a deed whose journal fitted and whose own record did not', () => {
  const { disk, store } = open(saves(5000, { grain: 9 }));
  const purse = createPurse(false, store);
  disk.room = 1;
  sale(purse.store);
  expect(soloInventory(store).purse).toBeGreaterThan(5000);
  expect(purse.minor.value).toBe(soloInventory(store).purse);
});

it.each(['{}', '[]'])('leaves damaged saves alone when there is no room to repair them, with a hold of %s', (hold) => {
  const items = {
    [soloTradeKey]: `{"purse":5000,"hold":${hold},"markets":{}}`,
    [soloLogKey]: '{"counters":{},"entries":[7],"hailed":[]}',
    [soloCompanyKey]: '{"crew":["cook","missing"]}',
    'maestrale.captain.story.v1': '{"seed":"x"}',
  };
  const { disk, store } = open(items);
  disk.room = 0;
  const mended = mendSaves(store);
  disk.room = Infinity;
  landFish(mended.store, 4);
  mended.store.setItem(place, 'here');
  saveSoloStory(mended.store, readSoloStory(mended.store));
  expect(progress(mended.store)).toMatchObject({ purse: 5000, hold: { 'fresh-fish': 4 }, company: { crew: ['cook'] } });
  expect(soloTill(mended.store).purse).toBe(5000);
  expect(disk.items()).toEqual(items);
  expect(mended.told).toContain('nothing you do now is saved');
});

it('shows a deed of another tab whose journal is not finished', () => {
  const { disk, store } = open({ ...saves(5000, { grain: 9 }, crew('supercargo')), ...holding(waiting) });
  const page = Object.assign(new EventTarget(), { localStorage: disk });
  vi.stubGlobal('window', page);
  const scope = effectScope();
  const { log, company, task } = scope.run(() => {
    const at = { online: false, live: ref(false), store, ship: shallowRef(), docked: shallowRef() };
    const { log } = useCaptainLog({ ...at, captain: null, settings: store, story: () => -1, wanted: () => [] });
    const tell = () => undefined;
    const { task, traits } = useCallings({ ...at, settings: store, tell, firstWork: () => 0 });
    return { log, task, company: useCompany({ ...at, log, logLoaded: ref(true), traits, tell }).company };
  })!;
  const before = company.value.owed;
  disk.room = 1;
  sale(browserStore());
  expect(company.value.owed, 'not told yet').toBe(before);
  const newValue = disk.items()[journal];
  page.dispatchEvent(Object.assign(new Event('storage'), { key: journal, newValue }));
  expect(log.value.counters.profitable).toBe(1);
  expect(task.value.now?.leg).toBe(1);
  expect(company.value).toEqual(readSoloCompany(store));
  expect(company.value.owed).toBeGreaterThan(before);
  scope.stop();
});

it('puts a broken journal back when there is no room for the rest of the repair', () => {
  const items = {
    [soloTradeKey]: JSON.stringify({ purse: 5000, hold: { wine: -1 }, markets: {} }),
    [journal]: '{"a":',
  };
  const { disk, store } = open(items);
  // Its copy and its removal fit, and then nothing until it goes back.
  let writes = 0;
  const write = disk.setItem;
  disk.setItem = (key, value) => {
    if (++writes === 3) throw new DOMException('Full', 'QuotaExceededError');
    write(key, value);
  };
  expect(mendSaves(store).told).toContain('stays as it was');
  expect(disk.items()).toMatchObject(items);
});
