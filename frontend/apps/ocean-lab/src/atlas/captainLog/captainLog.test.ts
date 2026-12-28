import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref, shallowRef } from 'vue';
import { pointsOfInterest } from '../pointsOfInterest';
import { nearestPort, ports } from '../geography';
import { landFish, soloMarket } from '../markets';
import { memoryStore } from '../soloStore';
import type { Reading } from '../sailing';
import { landmarks } from '../town';
import { nextStep, trackedGoal } from './logGuide';
import { creaturePages, regionPages, tallies } from './logPages';
import { deedKey, lookout } from './lookout';
import { emptyLog, goals, has, isGreatPort, record, speciesIds } from './logRules';
import { rewardKey } from '../quest/rewards';
import { entryLine, moments, type Moment } from './moments';
import { applyNews, cachedLog, cacheLog, passNews, readWhole, unread, type LogNews } from './serverLog';
import { creatures, sketches } from './sketches';
import { sketchOf } from './sketchOf';
import { readSoloLog } from './soloLog';
import { useCaptainLog } from './useCaptainLog';
import { useCargoPlan } from '../cargoPlan';
import { quayPoint } from '../tradeDesk';
import { carries, createPurse } from '../usePurse';

const venice = ports.find((p) => p.town.name === 'Venice')!;
const noon = Date.parse('2026-06-21T12:00Z');
const at = (x: number, z: number, more: Partial<Reading> = {}): Reading =>
  ({
    ready: true,
    pos: { x, z },
    speed: 0,
    range: Math.hypot(nearestPort({ x, z }).x - x, nearestPort({ x, z }).z - z),
    nearby: nearestPort({ x, z }),
    phase: 'Daylight',
    utcMs: noon,
    sightings: [],
    contacts: [],
    laden: false,
    sails: 'furled',
    headingRad: 0,
    windFromRad: Math.PI / 2,
    noGoHalfAngleRad: 0.8,
    ...more,
  }) as unknown as Reading;
const offVenice = at(venice.x + 20000, venice.z - 20000);

describe('the lookout', () => {
  it('reports only what the log lacks', () => {
    const log = emptyLog();
    const near = { ...at(venice.x, venice.z), speed: 4 };
    const seen = lookout(near, null, log);
    expect(seen.map(deedKey)).toContain('sail');
    expect(seen.map(deedKey)).toContain('landmark:' + venice.town.id);
    for (const deed of seen) record(log, deed, noon, venice.town.id);
    expect(lookout(near, null, log)).toEqual([]);
    expect(lookout(near, venice.town.id, log).map(deedKey)).toEqual(['port:' + venice.town.id]);
  });
  it('offers a creature while it is near, not one seen on an earlier voyage', () => {
    const met = (ago: number) =>
      lookout(
        at(0, 0, { sightings: [{ speciesId: 'fin-whale', name: '', sea: '', count: 1, lastSeenMs: noon - ago }] }),
        null,
        emptyLog(),
      ).map(deedKey);
    expect(met(5000)).toContain('species:fin-whale');
    expect(met(3_600_000)).not.toContain('species:fin-whale');
  });
  it('counts a night once, and only clear of a port', () => {
    const night = { ...offVenice, phase: 'Night' as Reading['phase'] };
    const log = emptyLog();
    expect(lookout(night, null, log)).toEqual([{ type: 'night' }]);
    record(log, { type: 'night' }, noon, null);
    expect(lookout(night, null, log)).toEqual([]);
    expect(lookout({ ...night, range: 100 }, null, emptyLog()).map(deedKey)).not.toContain('night');
  });
});

const grain = { commandId: 'a', epoch: 1, commodity: 'grain', units: 10 };
describe('the solo log', () => {
  it('writes trade and fishing in the save that holds them', () => {
    const store = memoryStore();
    soloMarket(store, venice.town, { ...grain, side: 'buy', maxTotal: 1e6 }, noon);
    expect(readSoloLog(store).entries.size).toBe(0);
    soloMarket(store, venice.town, { ...grain, side: 'sell', minTotal: 1 }, noon);
    expect(has(readSoloLog(store), 'good', 'grain')).toBe(true);
    expect(readSoloLog(store).counters.profitable).toBeUndefined();
    landFish(store, 3);
    expect(readSoloLog(store).counters).toMatchObject({ catches: 1, fishUnits: 3 });
    expect(has(readSoloLog(store), 'goal', 'first-catch')).toBe(true);
  });
  it('starts again from a save it cannot read', () => {
    const store = memoryStore();
    store.setItem('maestrale.captain.log.v1', '{');
    expect(readSoloLog(store)).toEqual(emptyLog());
  });
});

describe('the guide', () => {
  it('leads through the chapter, then to the goal nearest its end, unless the captain chose', () => {
    const log = emptyLog();
    expect(trackedGoal(log, false, null)?.id).toBe('first-sail');
    expect(trackedGoal(log, false, 'five-harbours')?.id).toBe('five-harbours');
    for (const g of goals.filter((g) => g.path === 'chapter'))
      log.entries.set('goal:' + g.id, { kind: 'goal', id: g.id, at: noon, near: null });
    for (const { town } of ports.slice(0, 4)) record(log, { type: 'port', id: town.id }, noon, null);
    expect(trackedGoal(log, false, null)?.id).toBe('five-harbours');
    for (const g of goals) log.entries.set('goal:' + g.id, { kind: 'goal', id: g.id, at: noon, near: null });
    expect(trackedGoal(log, true, 'first-sail')).toBeUndefined();
  });
  it('has words for every goal, and a place to go for the first port', () => {
    for (const goal of goals) expect(nextStep(goal, emptyLog(), offVenice).text, goal.id).toMatch(/\.$/);
    const dock = nextStep(
      goals.find((g) => g.id === 'first-dock')!,
      emptyLog(),
      offVenice,
    );
    expect(dock.place?.name).toBe(offVenice.nearby.town.name);
    expect(dock.place?.range).toBeCloseTo(offVenice.range);
  });
  it('tells a captain stuck in irons to turn, not to raise the sails that are up', () => {
    const sail = goals.find((g) => g.id === 'first-sail')!;
    const hint = (more: Partial<Reading>) => nextStep(sail, emptyLog(), { ...offVenice, ...more }).text;
    expect(hint({})).toContain('Raise sail');
    expect(hint({ sails: 'full', windFromRad: 0.3 })).toContain('dead ahead');
    expect(hint({ sails: 'full' })).toContain('drawing');
  });
  it('sends a laden ship to the buyer she was loaded for', () => {
    const profit = goals.find((g) => g.id === 'first-profit')!;
    const chioggia = ports.find((p) => p.town.name === 'Chioggia')!.town;
    const plan = { good: 'salt', port: chioggia.id };
    const laden = { ...offVenice, laden: true };
    expect(nextStep(profit, emptyLog(), offVenice, plan).text).toContain('Buy');
    expect(nextStep(profit, emptyLog(), laden).place).toBeUndefined();
    const step = nextStep(profit, emptyLog(), laden, plan);
    expect(step.text).toBe('Sell the salt at Chioggia.');
    expect(step.place).toMatchObject({ name: 'Chioggia', at: chioggia.approach });
    const there = nextStep(profit, emptyLog(), { ...laden, pos: chioggia.approach }, plan);
    expect(there).toEqual({ text: 'Sell the salt here, in the market.' });
    // "Here" is where the market itself opens: 475 m from the quay, not from the approach.
    const { x, z } = quayPoint(chioggia);
    const from = (m: number) => nextStep(profit, emptyLog(), { ...laden, pos: { x, z: z + m } }, plan).text;
    const out = Math.sign(z - chioggia.approach.z) || 1;
    expect([from(470 * out), from(480 * out), from(-470 * out), from(-480 * out)]).toEqual([
      'Sell the salt here, in the market.',
      'Sell the salt at Chioggia.',
      'Sell the salt here, in the market.',
      'Sell the salt at Chioggia.',
    ]);
  });
  it('names the buyer to a captain who traded before ever sailing', () => {
    const first = trackedGoal(emptyLog(), false, null)!;
    expect(first.id).toBe('first-sail');
    const chioggia = ports.find((p) => p.town.name === 'Chioggia')!.town;
    const atQuay = { ...offVenice, pos: venice.town.approach, laden: true };
    const step = nextStep(first, emptyLog(), atQuay, { good: 'salt', port: chioggia.id });
    expect(step.text).toBe('Sell the salt at Chioggia.');
    expect(step.place).toMatchObject({ name: 'Chioggia', at: chioggia.approach });
    expect(nextStep(first, emptyLog(), atQuay).text).toBe('Raise sail, or choose a port on the chart.');
  });
  it('follows the real hold through trade, the entrepot and the nets, for every goal of trade', ({
    onTestFinished,
  }) => {
    vi.stubGlobal('window', new EventTarget());
    onTestFinished(() => void vi.unstubAllGlobals());
    const purse = createPurse(false, memoryStore());
    void purse.check();
    const chioggia = ports.find((p) => p.town.name === 'Chioggia')!.town;
    const { plan, load } = useCargoPlan(purse.store, purse.hold);
    const order = (side: 'buy' | 'sell' | 'store' | 'withdraw', commodity: string, units: number) =>
      soloMarket(
        purse.store,
        venice.town,
        { commandId: side, epoch: 1, commodity, units, side, maxTotal: 1e6, minTotal: 1 },
        noon,
      );
    const says = () => {
      const ship = { ...offVenice, laden: carries(purse.hold.value) };
      const texts = (['profitable', 'profitMinor', 'bestProfitMinor', 'goods'] as const).map(
        (measure) =>
          nextStep(
            goals.find((g) => g.measure === measure)!,
            emptyLog(),
            ship,
            plan.value,
          ).text,
      );
      expect(new Set(texts).size).toBe(1);
      return texts[0];
    };
    const deliver = 'Sell the salt at Chioggia.';
    expect(says()).toContain('Buy a cargo');
    // One sack is a cargo.
    order('buy', 'salt', 1);
    load('salt', chioggia.id);
    expect(says()).toBe(deliver);
    landFish(purse.store, 3);
    expect(says()).toBe(deliver);
    order('store', 'salt', 1);
    expect(says()).toContain('Cargo aboard.');
    order('withdraw', 'salt', 1);
    expect(says()).toBe(deliver);
    order('sell', 'salt', 1);
    expect(says()).toContain('Cargo aboard.');
  });
  it('says nothing of a cargo before the hold is known', () => {
    const profit = goals.find((g) => g.id === 'first-profit')!;
    expect(nextStep(profit, emptyLog(), { ...offVenice, laden: undefined })).toEqual({
      text: 'The market names the best buyer for each good.',
    });
  });
  it('sets no course to the port the ship lies in', () => {
    const profit = goals.find((g) => g.id === 'first-profit')!;
    expect(nextStep(profit, emptyLog(), { ...offVenice, range: 350 }).place).toBeUndefined();
    expect(nextStep(profit, emptyLog(), { ...offVenice, range: 9000 }).place?.range).toBe(9000);
  });
});

describe('news from the log', () => {
  it('tells of the goal, then the title, then what was seen', () => {
    const log = emptyLog();
    const fresh = [
      ...record(log, { type: 'sail' }, noon, null),
      ...record(log, { type: 'sale', good: 'grain', profit: 500 }, noon, null),
      ...record(log, { type: 'port', id: venice.town.id }, noon, null),
    ];
    const news = moments(log, fresh);
    expect(news.map((m) => m.kind)).toEqual(['goal', 'goal', 'goal', 'title', 'found']);
    expect(news[0]!.reward!.gains[0]!.what, 'a reached goal says what it brought').toMatch(/^\+\d+ renown$/);
    expect(news.at(-1)).toMatchObject({ title: 'Venice', renown: 5, sketch: 'port' });
    expect(fresh.map(entryLine)).toContain('Called at Venice');
    expect(moments(log, [])).toEqual([]);
  });
});

describe('the discoveries', () => {
  it('give every sight a coast and a drawing', () => {
    const regions = regionPages(emptyLog());
    expect(regions.flatMap((r) => r.sights)).toHaveLength(32 + pointsOfInterest.length);
    for (const s of regions.flatMap((r) => r.sights)) expect(sketches, s.name).toHaveProperty(s.sketch);
    for (const { town } of ports.filter((p) => isGreatPort(p.town.id)))
      expect(sketchOf(landmarks[town.id]!.mesh), town.name).not.toBe('port');
    expect(Object.keys(creatures).sort()).toEqual([...speciesIds].sort());
  });
  it('count by coast and in all', () => {
    const log = emptyLog();
    record(log, { type: 'port', id: venice.town.id }, noon, venice.town.id);
    record(log, { type: 'landmark', id: venice.town.id }, noon, venice.town.id);
    record(log, { type: 'species', id: 'fin-whale' }, noon, null);
    const coast = regionPages(log).find((r) => r.seen)!;
    expect(coast).toMatchObject({ seen: 1, calls: [{ name: 'Venice' }] });
    expect(tallies(log).map((t) => t.seen)).toEqual([1, 1, 0, 1]);
    expect(
      creaturePages(log)
        .filter((c) => c.entry)
        .map((c) => c.name),
    ).toEqual(['Fin whale']);
  });
});

const whole: LogNews = {
  version: 4,
  entries: [['port', venice.town.id, noon, venice.town.id]],
  counters: { hails: 1 },
};
describe('the server’s log', () => {
  it('takes each change once and in order', () => {
    const { known } = readWhole(unread, whole);
    const next = applyNews(known, {
      version: 5,
      entries: [['goal', 'first-hail', noon, null]],
      counters: { hails: 2 },
    })!;
    expect(next.fresh).toEqual([{ kind: 'goal', id: 'first-hail', at: noon, near: null }]);
    expect(next.known.log.counters).toEqual({ hails: 2 });
    expect(next.known.log.entries.size).toBe(2);
    expect(applyNews(next.known, { version: 5, entries: [], counters: { hails: 9 } })).toEqual({
      known: next.known,
      fresh: [],
    });
    expect(applyNews(next.known, { version: 7 })).toBeNull();
  });
  it('keeps a copy for each captain', () => {
    const store = memoryStore();
    const { known } = readWhole(unread, whole);
    cacheLog(store, 12, known);
    expect(cachedLog(store, 12)).toEqual(known);
    expect(cachedLog(store, 13)).toBe(unread);
    expect(readWhole(known, { version: 4 })).toEqual({ known, fresh: [] });
  });
});

describe('useCaptainLog', () => {
  const ship = shallowRef<Reading>();
  let unmount = () => {};
  const mount = (online: boolean, store = memoryStore(), story = () => 3) => {
    const scope = effectScope();
    unmount = () => scope.stop();
    return scope.run(() =>
      useCaptainLog({
        online,
        live: ref(online),
        captain: 12,
        store,
        settings: store,
        ship,
        docked: shallowRef(),
        story,
        wanted: () => [],
      }),
    )!;
  };
  const answers: LogNews[] = [];
  const fetched = vi.fn(() => Promise.resolve(Response.json(answers.shift() ?? whole)));
  beforeEach(() => {
    vi.stubGlobal('fetch', fetched);
    vi.stubGlobal('window', new EventTarget());
    fetched.mockClear();
    answers.length = 0;
    ship.value = undefined;
  });
  afterEach(() => {
    unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const settled = async () => {
    await nextTick();
    await new Promise((r) => setTimeout(r));
  };

  it('writes solo sights as they come and tells of them', async () => {
    const book = mount(false);
    ship.value = { ...offVenice, speed: 4 };
    await settled();
    expect(book.news.value.map((m) => m.title)).toEqual(['Slip the Moorings']);
    book.told();
    expect(book.news.value).toEqual([]);
    book.hailed(7);
    expect(book.log.value.counters.hails).toBe(1);
    expect(fetched).not.toHaveBeenCalled();
  });
  it('reads the server’s log once and then lives on the answers of other orders', async () => {
    const store = memoryStore();
    const book = mount(true, store);
    ship.value = offVenice;
    await settled();
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(book.loaded.value).toBe(true);
    expect(book.news.value).toEqual([]);
    passNews({ ok: true, log: { version: 5, entries: [['goal', 'first-hail', noon, null]], counters: { hails: 1 } } });
    expect(book.news.value.map((m) => m.title)).toEqual(['Speak Her']);
    passNews({ ok: true });
    ship.value = { ...offVenice, utcMs: noon + 5000 };
    await settled();
    expect(fetched).toHaveBeenCalledTimes(1);

    // The next voyage names the version it has.
    unmount();
    answers.push({ version: 5 });
    const again = mount(true, store);
    expect(has(again.log.value, 'goal', 'first-hail')).toBe(true);
    ship.value = { ...offVenice, utcMs: noon + 10000 };
    await settled();
    expect(fetched).toHaveBeenLastCalledWith('/api/v1/captain/log?version=5&story=3', expect.anything());
  });
  it('goes on without its copy when the browser is full', async () => {
    const store = memoryStore();
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const book = mount(true, store);
    ship.value = offVenice;
    await settled();
    expect([book.loaded.value, book.failure.value]).toEqual([true, '']);
    passNews({ log: { version: 5, entries: [['goal', 'first-hail', noon, null]], counters: { hails: 1 } } });
    expect(book.news.value.map((m) => m.title)).toEqual(['Speak Her']);
  });
  const prize = (key: string): Moment => ({
    ...{ kind: 'paid', title: 'Done.', detail: 'Rope for Toulon', renown: 0, keep: true },
    reward: { key, gains: [{ kind: 'silver', what: '+97 silver', where: 'In your purse.' }], next: '' },
  });
  it('keeps a reward until it has been on the screen: through a fight, a berth and a reload', async () => {
    const store = memoryStore();
    const page = mount(true, store);
    page.tell([prize('a'), prize('b')]);
    expect(page.news.value).toHaveLength(2);
    page.shown();
    page.told();
    unmount();
    const next = mount(true, store);
    expect(
      next.news.value.map((m) => m.reward!.key),
      'the first was seen, the second was not',
    ).toEqual(['b']);
    next.tell([prize('a'), prize('b')]);
    expect(next.news.value, 'told again by a late answer').toHaveLength(1);
    expect(next.kept.value.map(([, m]) => m.reward!.key)).toEqual(['b', 'a']);
  });
  it('does not bring back a reward that was put away at once', () => {
    const store = memoryStore();
    const page = mount(true, store);
    page.tell([prize('a')]);
    page.told();
    unmount();
    expect(mount(true, store).news.value).toEqual([]);
  });
  it('shows a reward in one tab only', async () => {
    const store = memoryStore();
    const [here, there] = [mount(true, store), mount(true, store)];
    here.tell([prize('a')]);
    there.tell([prize('a')]);
    there.tell([{ kind: 'leg', title: 'Call at Toulon', detail: 'Next', renown: 0 }]);
    here.shown();
    const key = rewardKey(12);
    window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: store.getItem(key) }));
    expect(there.news.value.map((m) => m.kind)).toEqual(['leg']);
    expect(
      here.news.value.map((m) => m.kind),
      'it stays where it is being read',
    ).toEqual(['paid']);
  });
  it('keeps a sheet on the screen when a story page has shown its own reward', () => {
    const store = memoryStore();
    const [here, there] = [mount(true, store), mount(true, store)];
    here.tell([prize('a')]);
    here.shown();
    here.shown('story:b');
    there.shown('c');
    const key = rewardKey(12);
    window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: store.getItem(key) }));
    expect(here.news.value.map((m) => m.reward!.key)).toEqual(['a']);
    expect(here.wasShown('story:b')).toBe(true);
  });
  it('asks for a look at a new sight and never writes it itself', async () => {
    const book = mount(true);
    ship.value = offVenice;
    await settled();
    expect(book.look()).toBe(false);
    const passing = { ...offVenice, speed: 4 };
    ship.value = { ...passing, utcMs: noon + 2000 };
    await settled();
    expect(book.look()).toBe(true);
    expect(book.look()).toBe(false);
    expect(book.log.value.counters.sailed).toBeUndefined();
    ship.value = { ...passing, utcMs: noon + 4000 };
    await settled();
    expect(book.look()).toBe(false);
    ship.value = { ...passing, utcMs: noon + 70000 };
    await settled();
    expect(book.look()).toBe(true);
  });
  it('reads again when a change went missing', async () => {
    const book = mount(true);
    ship.value = offVenice;
    await settled();
    answers.push({
      version: 9,
      entries: [...whole.entries!, ['goal', 'kraken-toll', noon, null]],
      counters: { kraken: 1 },
    });
    passNews({ log: { version: 9, entries: [], counters: { hails: 5 } } });
    await settled();
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(book.news.value.map((m) => m.title)).toContain('It Had Too Many Arms');
  });
  it('reads again when an action wrote more than the read under way brings', async () => {
    const goals = (...ids: string[]) => ids.map((id) => ['goal', id, noon, null] as const);
    // First while the log is read for the first time, then while a gap is read.
    answers.push({ ...whole, version: 5 }, { version: 6, entries: goals('first-hail'), counters: {} });
    const book = mount(true);
    ship.value = { ...offVenice, utcMs: noon };
    passNews({ log: { version: 6, entries: goals('first-hail'), counters: {} } });
    await settled();
    expect(has(book.log.value, 'goal', 'first-hail')).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(2);

    answers.push(
      { version: 7, entries: goals('first-hail'), counters: {} },
      { version: 9, entries: goals('first-hail', 'first-sail'), counters: {} },
    );
    passNews({ log: { version: 8, entries: [], counters: {} } });
    passNews({ log: { version: 9, entries: goals('first-sail'), counters: {} } });
    await settled();
    expect(has(book.log.value, 'goal', 'first-sail')).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(4);
  });
  it('reads once more when asked during a read, and says when the server was out of reach', async () => {
    const book = mount(true);
    const first = book.fetchLog();
    const second = book.fetchLog();
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(fetched, 'the first answer may be older than the question').toHaveBeenCalledTimes(2);
    expect(await book.fetchLog()).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(3);
    fetched.mockRejectedValueOnce(new Error('offline'));
    expect(await book.fetchLog()).toBe(false);
  });
  it('does not call the last read it allows itself current when asked again during it', async () => {
    const book = mount(true);
    let last: Promise<boolean> | undefined;
    // Each of the three reads is asked for again while it is under way.
    for (let i = 0; i < 3; i++)
      fetched.mockImplementationOnce(() => {
        queueMicrotask(() => void (last = book.fetchLog()));
        return Promise.resolve(Response.json(whole));
      });
    expect(await book.fetchLog()).toBe(false);
    expect(await last).toBe(false);
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(await book.fetchLog(), 'a later read is current again').toBe(true);
  });
  it('reads again while the stories are behind, and does not call them current before', async () => {
    let story = -1;
    const book = mount(true, memoryStore(), () => story);
    expect(await book.fetchLog(), 'behind after every read').toBe(false);
    expect(fetched).toHaveBeenCalledTimes(3);
    fetched.mockImplementationOnce(() => Promise.resolve(Response.json(whole)));
    fetched.mockImplementationOnce(() => {
      story = 5;
      return Promise.resolve(Response.json(whole));
    });
    expect(await book.fetchLog()).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(5);
  });
  it('tries again later when the stories went missing and the read failed', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: noon });
    let story = 3;
    const book = mount(true, memoryStore(), () => story);
    ship.value = offVenice;
    await settled();
    expect(book.loaded.value).toBe(true);
    story = -1;
    fetched.mockRejectedValueOnce(new Error('offline'));
    expect(await book.fetchLog()).toBe(false);
    const calls = fetched.mock.calls.length;
    ship.value = { ...offVenice, utcMs: noon + 5000 };
    await settled();
    expect(fetched).toHaveBeenCalledTimes(calls);
    vi.setSystemTime(noon + 25_000);
    fetched.mockImplementationOnce(() => {
      story = 4;
      return Promise.resolve(Response.json(whole));
    });
    ship.value = { ...offVenice, utcMs: noon + 25_000 };
    await settled();
    expect(fetched).toHaveBeenCalledTimes(calls + 1);
  });
  it('does not read for ever when the server stays behind', async () => {
    answers.push(...Array.from({ length: 9 }, () => ({ ...whole, version: 5 })));
    mount(true);
    ship.value = { ...offVenice, utcMs: noon };
    passNews({ log: { version: 6, entries: [], counters: {} } });
    await settled();
    await settled();
    expect(fetched.mock.calls.length).toBeLessThanOrEqual(3);
  });
  it('takes the log of a server that began it anew as current', async () => {
    const store = memoryStore();
    answers.push({ ...whole, version: 40 });
    expect(await mount(true, store).fetchLog()).toBe(true);
    unmount();
    fetched.mockClear();
    // An action writes version 3 while the first read still brings version 2.
    answers.push({ ...whole, version: 2 }, { ...whole, version: 3 });
    const read = mount(true, store).fetchLog();
    passNews({ log: { version: 3, entries: [], counters: {} } });
    expect(await read).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(cachedLog(store, 12).version).toBe(3);
  });
  it('keeps one chosen goal for each captain, and starts from the choice made before that', () => {
    const settings = memoryStore();
    settings.setItem('maestrale.captain.log.goal.v1', 'first-hail');
    const as = (online: boolean, captain: number | null) =>
      effectScope().run(() =>
        useCaptainLog({
          online,
          live: ref(online),
          captain,
          store: memoryStore(),
          settings,
          ship,
          docked: shallowRef(),
          story: () => -1,
          wanted: () => [],
        }),
      )!;
    expect(as(true, 12).goal.value?.id).toBe('first-hail');
    as(true, 12).choose('first-sail');
    expect(as(true, 12).goal.value?.id).toBe('first-sail');
    expect(as(true, 13).goal.value?.id).toBe('first-hail');
    expect(as(false, null).goal.value?.id).toBe('first-hail');
    settings.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const full = as(true, 13);
    full.choose('first-sail');
    expect(full.goal.value?.id).toBe('first-sail');
  });
});
