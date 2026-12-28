import { effectScope, nextTick, shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Town } from '../chart';
import type { Moment } from '../captainLog/moments';
import { passNews } from '../captainLog/serverLog';
import { nearestPort, ports } from '../geography';
import { soloInventory, soloTradeKey } from '../markets';
import { pointsOfInterest } from '../pointsOfInterest';
import type { Reading } from '../sailing';
import { memoryStore } from '../soloStore';
import { dressCode, dressOf, ornaments } from './dress';
import { shipDress } from './shipDress';
import { applyStory, type StoryNews } from './serverStory';
import { readSoloStory, saveSoloStory } from './soloStory';
import { scenes } from './storyArt';
import { encounterById, encounters } from './storyData';
import { emptyStory, type StoryState } from './storyRules';
import { useStories } from './useStories';
import { emptyCompany } from '../company/companyRules';
import { soloCompanyKey } from '../company/soloCompany';
import { hand, price, whither } from './words';

const noon = Date.UTC(2027, 5, 12, 12);
const barcelona = ports.find((p) => p.town.name === 'Barcelona')!;
const reading = (pos: { x: number; z: number }, more: Partial<Reading> = {}) =>
  ({
    ready: true,
    pos,
    utcMs: noon,
    phase: 'Daylight',
    headingRad: 0,
    speed: 0,
    range: 9000,
    epoch: 7,
    nearby: nearestPort(pos),
    anchored: false,
    ...more,
  }) as Reading;
const row = (id: string, choice: string) => [id, choice, 0, noon, barcelona.town.id] as const;

describe('the ship’s ornaments', () => {
  it('travel as one code for each slot', () => {
    const dress = dressOf('2.4.1.0.3.12');
    expect(dress).toEqual({
      figurehead: 'figurehead-dolphin',
      emblem: 'emblem-moon',
      lantern: 'lantern-green',
      pennant: 'pennant-black',
      name: 'name-ninth-october',
    });
    expect(dressCode(dress)).toBe('2.4.1.0.3.12');
    expect(dressCode({})).toBe('');
    expect(dressOf('99.0.x')).toEqual({});
    expect(shipDress('2.4.1.0.3.12')).toMatchObject({ carving: { name: 'dolphin|NINTH OF OCTOBER' } });
    expect(new Set(ornaments.map((o) => o.slot + o.code)).size).toBe(ornaments.length);
  });
});

describe('the stories in words and pictures', () => {
  it('have an engraving for every encounter', () => {
    for (const e of encounters) expect(Object.keys(scenes), e.id).toContain(e.art);
  });
  it('say what a choice costs and how long a promise holds', () => {
    const paying = encounters.flatMap((e) => e.choices).find((c) => c.pays?.silverMinor && !c.pays.goods)!;
    expect(price(paying)[0]).toBe(paying.pays!.silverMinor! / 100 + ' silver');
    const thread = {
      id: 'x',
      port: barcelona.town.id,
      place: null,
      from: noon,
      until: noon + 3 * 86_400_000,
      missed: null,
    };
    expect(whither(thread, noon)).toBe('At Barcelona · 3 real days left');
    expect(whither({ ...thread, until: noon - 1 }, noon)).toBe('At Barcelona · too late');
  });
  it('name the officer who can do it, or say why nobody can', () => {
    const operate = encounterById.get('fever-quay')!.choices.find((c) => c.needs?.officer === 'surgeon')!;
    const crew = ['surgeon'] as const;
    expect(hand(operate, emptyCompany)).toBe('You have no surgeon aboard.');
    expect(hand(operate, { ...emptyCompany, crew })).toBe('Samuel Attias can do this');
    expect(hand(operate, { ...emptyCompany, crew, unpaid: true })).toBe('Your surgeon is waiting to be paid.');
  });
});

describe('the server’s stories', () => {
  const page = (version: number, more: Partial<StoryNews> = {}): StoryNews => ({
    version,
    done: [row('lamps-1', 'copy')],
    finds: {},
    dress: '',
    ...more,
  });
  it('take each change once and in order', () => {
    const known = applyStory(undefined, page(4))!;
    const next = applyStory(known, page(5, { base: 4, done: [row('swimmer', 'haul')], finds: { delos: noon } }))!;
    expect(next.state.done).toHaveLength(2);
    expect(next.state.finds).toEqual({ delos: noon });
    expect(applyStory(next, page(5, { base: 4 }))).toBe(next);
    expect(applyStory(next, { version: 5 })).toBe(next);
  });
  it('keep what the other captains did until an answer says it anew', () => {
    const known = applyStory(undefined, page(4, { others: [[noon, 6]] }))!;
    expect(applyStory(known, page(5, { base: 4 }))!.others).toEqual([[noon, 6]]);
    expect(applyStory(known, { version: 4, others: [[noon, 14]] })).toEqual({ ...known, others: [[noon, 14]] });
  });
  it('are read again when one went missing', () => {
    const known = applyStory(undefined, page(4))!;
    expect(applyStory(known, page(7, { base: 6 }))).toBeNull();
    expect(applyStory(undefined, page(7, { base: 6 }))).toBeNull();
    expect(applyStory(known, { version: 9 })).toBeNull();
    expect(applyStory(known, page(9))!.version).toBe(9);
  });
  it('stay as they are when an answer from before the last choice comes late', () => {
    const known = applyStory(undefined, page(4, { others: [[noon, 6]] }))!;
    expect(applyStory(known, { version: 3, others: [] }), 'nothing new').toBe(known);
    expect(applyStory(known, page(3)), 'the whole story').toBe(known);
    expect(applyStory(known, page(3, { base: 2 })), 'one change').toBe(known);
  });
  it('take what the other captains did from an answer that is late for this one', () => {
    const known = applyStory(undefined, page(5, { others: [[noon, 6]] }))!;
    const more = [
      [noon, 6],
      [noon + 1, 8],
    ] as const;
    expect(applyStory(known, page(4, { others: more }))).toEqual({ ...known, others: more });
    for (const version of [4, 5, 6])
      expect(
        applyStory({ ...known, others: more }, page(version, { others: [[noon + 1, 8]] }))!.others,
        'older, at version ' + version,
      ).toBe(more);
  });
});

describe('useStories', () => {
  const ship = shallowRef<Reading>();
  const docked = shallowRef<Town>();
  const refetch = vi.fn<() => Promise<boolean>>();
  const standing = vi.fn();
  let stop = () => {};
  const told: Moment[] = [];
  /** The story that is open on the screen. */
  let open: string | undefined;
  /** On neither side, unless a test says otherwise. */
  let fleet = 0;
  afterEach(() => void (fleet = 0));
  const mount = (online: boolean, store = memoryStore()) => {
    const scope = effectScope();
    stop = () => scope.stop();
    return scope.run(() =>
      useStories({
        online,
        captain: 12,
        store,
        settings: store,
        reading: () => open,
        tell: (news) => told.push(...news),
        ship,
        docked,
        busy: () => false,
        water: () => true,
        refetch,
        cargo: vi.fn(),
        standing,
        fleet: () => fleet,
      }),
    )!;
  };
  const settle = (book: ReturnType<typeof mount>) => vi.waitFor(() => expect(book.state.value).toBeDefined());
  const at = async (now: Reading) => {
    ship.value = now;
    await nextTick();
  };
  const fetched = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('fetch', fetched);
    fetched.mockReset();
    refetch.mockReset().mockResolvedValue(true);
    ship.value = docked.value = undefined;
    told.length = 0;
    open = undefined;
  });
  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
  });
  const saved = (state: Partial<StoryState>, seed = 5) => {
    const store = memoryStore();
    saveSoloStory(store, { seed, state: { ...emptyStory(), ...state }, dress: '' });
    return store;
  };

  it('opens an arc on its own quay and settles it beside the solo purse', async () => {
    const store = saved({});
    const book = mount(false, store);
    docked.value = barcelona.town;
    await at(reading(barcelona.town.approach, { range: 100 }));
    await settle(book);
    await at(reading(barcelona.town.approach, { range: 100, utcMs: noon + 2000 }));
    expect(book.call.value).toMatchObject({ kind: 'meet', id: 'lamps-1' });
    const told = await book.choose('lamps-1', 'copy');
    expect(told).toMatchObject({ end: 0, silverMinor: 0 });
    expect(readSoloStory(store).state.done).toHaveLength(1);
    expect(JSON.parse(store.getItem(soloTradeKey)!)).toMatchObject({ purse: soloInventory(memoryStore()).purse });
    await expect(book.choose('lamps-1', 'copy')).rejects.toThrow('That moment has passed.');
  });

  it('lets an officer do what only they can, while they are paid', async () => {
    const thread = { id: 'fever-quay', port: barcelona.town.id, place: null, from: 0, until: null, missed: null };
    const store = saved({ threads: [thread] });
    const book = mount(false, store);
    docked.value = barcelona.town;
    await at(reading(barcelona.town.approach, { range: 100 }));
    await settle(book);
    const sign = (unpaid: boolean) =>
      store.setItem(soloCompanyKey, JSON.stringify({ ...emptyCompany, crew: ['surgeon'], unpaid }));
    store.setItem(soloTradeKey, JSON.stringify({ purse: 0, markets: {}, hold: { grain: 45 } }));
    await expect(book.choose('fever-quay', 'surgeon')).rejects.toThrow('Nobody aboard can do that.');
    sign(true);
    await expect(book.choose('fever-quay', 'surgeon')).rejects.toThrow('Nobody aboard can do that.');
    sign(false);
    expect(await book.choose('fever-quay', 'surgeon')).toMatchObject({ end: 0 });
  });

  it('shows the stories it knows when one before them has a name it does not', async () => {
    const lost = { id: 'fever-quay', port: null, place: null, from: 0, until: noon - 1, missed: 'no-such-story' };
    const book = mount(false, saved({ threads: [lost] }));
    docked.value = barcelona.town;
    await at(reading(barcelona.town.approach, { range: 100 }));
    await settle(book);
    await at(reading(barcelona.town.approach, { range: 100, utcMs: noon + 2000 }));
    expect(book.call.value).toMatchObject({ kind: 'meet', id: 'lamps-1' });
  });

  it('marks what drifts ahead and lets her hail it when she is close', async () => {
    const pos = { x: barcelona.x + 9000, z: barcelona.z - 9000 };
    const open = {
      id: 'drifting-boat',
      at: 'sea',
      port: barcelona.town.id,
      x: pos.x,
      z: pos.z + 900,
      until: noon + 1e6,
    } as const;
    const store = saved({ count: 1, open, seaAt: noon + 1e6 });
    const book = mount(false, store);
    await at(reading(pos));
    await settle(book);
    await at(reading(pos, { utcMs: noon + 2000 }));
    expect(book.call.value).toMatchObject({ kind: 'sail', rangeM: 900, at: { x: open.x, z: open.z - 95 } });
    expect(book.tale.value).toMatchObject({ id: open.id, at: { x: open.x, z: open.z } });
    await at(reading({ x: pos.x, z: pos.z + 750 }, { utcMs: noon + 4000 }));
    expect(book.call.value).toMatchObject({ kind: 'meet', id: 'drifting-boat' });
    expect(book.scene.value).toMatchObject({ id: open.id });
    // In the same moment, not with the next look at the ship: the sign must not ask again what was answered.
    await book.choose('drifting-boat', 'signal');
    expect(book.tale.value).toBeUndefined();
    expect(book.pins.value.map((p) => p.key)).not.toContain('drifting-boat');
    expect(book.scene.value).toMatchObject({ id: open.id, choice: 'signal' });
  });

  it('leads to a promise far off only when nothing nearer wants the captain', async () => {
    const planier = pointsOfInterest.find((p) => p.id === 'planier')!;
    const thread = { id: 'lamps-vigil', port: null, place: 'planier', from: 0, until: null, missed: null };
    const book = mount(false, saved({ threads: [thread], seaAt: noon + 1e9 }));
    const off = (m: number) => ({ x: planier.approach.x, z: planier.approach.z + m });
    await at(reading(off(6000)));
    await settle(book);
    await at(reading(off(6000), { utcMs: noon + 2000 }));
    expect(book.call.value).toMatchObject({ kind: 'sail', id: 'lamps-vigil', far: true });
    await at(reading(off(1500), { utcMs: noon + 4000 }));
    expect(book.call.value).toMatchObject({ id: 'lamps-vigil', far: false });
  });

  it('keeps one fate through a reload', async () => {
    const store = memoryStore();
    const book = mount(false, store);
    await at(reading({ x: barcelona.x + 9000, z: barcelona.z - 9000 }));
    await settle(book);
    await at(reading({ x: barcelona.x + 9000, z: barcelona.z - 9000 }, { utcMs: noon + 2000 }));
    const before = readSoloStory(store);
    expect(before.state.count).toBe(1);
    stop();
    expect(readSoloStory(store)).toEqual(before);
    expect(readSoloStory(store).seed).toBe(before.seed);
  });

  it('asks the server at sea, seldom, and sends one order number until it is answered', async () => {
    const book = mount(true);
    const pos = { x: barcelona.x + 9000, z: barcelona.z - 9000 };
    await at(reading(pos));
    passNews({ story: { version: 1, done: [], finds: {} } });
    await vi.waitFor(async () => {
      await at(reading(pos, { utcMs: ship.value!.utcMs + 2000 }));
      expect(book.asks()).toBe(true);
    });
    await at(reading(pos, { utcMs: ship.value!.utcMs + 2000 }));
    expect(book.asks()).toBe(false);

    fetched.mockRejectedValueOnce(new Error('offline'));
    await expect(book.choose('swimmer', 'haul')).rejects.toThrow();
    expect(book.version(), 'it may be settled, so the log asks for the stories again').toBe(-1);
    fetched.mockResolvedValueOnce(
      Response.json({
        receipt: { encounter: 'swimmer', choice: 'haul', end: 0, silverMinor: -50, change: 1, 'good:grain': -2 },
        story: { version: 2, base: 1, done: [row('swimmer', 'haul')], finds: {} },
      }),
    );
    expect(await book.choose('swimmer', 'haul')).toMatchObject({ silverMinor: -50, standing: 1, goods: { grain: -2 } });
    const [first, second] = fetched.mock.calls.map(
      ([, init]) => JSON.parse((init as RequestInit).body as string) as { commandId: string },
    );
    expect(first!.commandId).toBe(second!.commandId);
    expect(book.state.value!.done).toHaveLength(1);
    expect(book.version()).toBe(2);
    passNews({ story: { version: 9, base: 8, done: [], finds: {} } });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(book.version()).toBe(-1);
    expect(await book.renew()).toBe(true);
    expect(refetch, 'a story opened reads what the other captains chose').toHaveBeenCalledTimes(2);
    refetch.mockResolvedValueOnce(false);
    expect(await book.renew(), 'the preview is not up to date').toBe(false);
  });

  it('repeats an order as it was after a rejoin, and gives it anew only when it never arrived', async () => {
    const book = mount(true);
    await at(reading(barcelona));
    const receipt = { encounter: 'swimmer', choice: 'haul', end: 0, silverMinor: 0, change: 1 };
    const gone = () => Response.json({ error: { code: 'superseded', message: 'Another tab.' } }, { status: 409 });
    fetched.mockRejectedValueOnce(new Error('offline'));
    await expect(book.choose('swimmer', 'haul')).rejects.toThrow();
    expect(book.unanswered('swimmer')).toBe('haul');
    await at(reading(barcelona, { epoch: 8 }));
    fetched.mockResolvedValueOnce(gone()).mockResolvedValueOnce(Response.json({ receipt }));
    expect(await book.choose('swimmer', 'haul')).toMatchObject({ standing: 1 });
    const sent = fetched.mock.calls.map(
      ([, init]) => JSON.parse((init as RequestInit).body as string) as { commandId: string; epoch: number },
    );
    expect(book.unanswered('swimmer'), 'until the captain has seen what it brought').toBe('haul');
    book.acknowledge('swimmer');
    expect(book.unanswered('swimmer')).toBeUndefined();
    expect(sent.map((o) => o.epoch)).toEqual([7, 7, 8]);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[2]!.commandId).not.toBe(sent[0]!.commandId);

    // Another tab holds the ship: that is said, not tried again.
    fetched.mockReset().mockResolvedValueOnce(gone());
    await expect(book.choose('swimmer', 'haul')).rejects.toThrow('Another tab.');
    expect(fetched).toHaveBeenCalledTimes(1);
  });
  it('tells after a reload what a choice brought whose answer was lost', async () => {
    const store = memoryStore();
    const first = mount(true, store);
    await at(reading(barcelona));
    passNews({ story: { version: 1, done: [], finds: {} } });
    await settle(first);
    fetched.mockRejectedValueOnce(new Error('offline'));
    await expect(first.choose('swimmer', 'point')).rejects.toThrow();
    stop();
    ship.value = undefined;

    const book = mount(true, store);
    const receipt = { encounter: 'swimmer', choice: 'point', end: 0, silverMinor: 40000, change: 3 };
    fetched.mockImplementation(() => Promise.resolve(Response.json({ receipt })));
    passNews({ story: { version: 2, done: [row('swimmer', 'point')], finds: {} } });
    open = 'swimmer';
    let now = noon;
    const later = () => at(reading(barcelona, { epoch: 8, utcMs: (now += 30_000) }));
    await later();
    await settle(book);
    await later();
    expect(fetched, 'the open page asks for itself').toHaveBeenCalledTimes(1);
    open = undefined;
    await vi.waitFor(async () => {
      await later();
      expect(told).toHaveLength(1);
    }, 5000);
    expect(told[0]).toMatchObject({ kind: 'thanks', detail: encounterById.get('swimmer')!.title });
    expect(told[0]!.reward!.gains.map((g) => g.what)).toEqual(['+400 silver', expect.stringContaining('+3')]);
    const orders = fetched.mock.calls.map(([, init]) => (init as RequestInit).body as string);
    expect(orders, 'the same order').toEqual([orders[0], orders[0]]);
    await later();
    expect(book.unanswered('swimmer')).toBeUndefined();
    expect(told).toHaveLength(1);
  });
  const orderOf = (i: number) =>
    JSON.parse((fetched.mock.calls[i]![1] as RequestInit).body as string) as Record<string, unknown>;
  it('keeps the unanswered choice of one story while another is chosen', async () => {
    const store = memoryStore();
    const book = mount(true, store);
    await at(reading(barcelona));
    fetched.mockRejectedValue(new Error('offline'));
    await expect(book.choose('swimmer', 'point')).rejects.toThrow();
    await expect(book.choose('lamps-1', 'copy')).rejects.toThrow();
    stop();
    const again = mount(true, store);
    expect([again.unanswered('swimmer'), again.unanswered('lamps-1')]).toEqual(['point', 'copy']);
    await expect(again.choose('swimmer', 'point')).rejects.toThrow();
    expect(orderOf(2), 'the same order, after a reload').toEqual(orderOf(0));
  });
  it('keeps what another tab still waits for', async () => {
    const store = memoryStore();
    const [first, second] = [mount(true, store), mount(true, store)];
    await at(reading(barcelona));
    fetched.mockRejectedValueOnce(new Error('offline'));
    await expect(first.choose('swimmer', 'point')).rejects.toThrow();
    const receipt = { encounter: 'lamps-1', choice: 'copy', end: 0, silverMinor: 0, change: 0 };
    fetched.mockResolvedValueOnce(Response.json({ receipt }));
    await second.choose('lamps-1', 'copy');
    second.acknowledge('lamps-1');
    const later = mount(true, store);
    expect([later.unanswered('swimmer'), later.unanswered('lamps-1')]).toEqual(['point', undefined]);
  });
  it('asks again after a reload for a reward that was answered and never told', async () => {
    const store = memoryStore();
    const receipt = { encounter: 'swimmer', choice: 'point', end: 0, silverMinor: 40000, change: 3 };
    fetched.mockImplementation(() => Promise.resolve(Response.json({ receipt })));
    const first = mount(true, store);
    await at(reading(barcelona));
    passNews({ story: { version: 1, done: [], finds: {} } });
    fleet = -15;
    await first.choose('swimmer', 'point');
    // As it looks after a reload until the standing has loaded.
    fleet = 0;
    stop();
    ship.value = undefined;
    const book = mount(true, store);
    passNews({ story: { version: 2, done: [row('swimmer', 'point')], finds: {} } });
    let now = noon;
    await at(reading(barcelona));
    await settle(book);
    await vi.waitFor(async () => {
      await at(reading(barcelona, { utcMs: (now += 30_000) }));
      expect(told).toHaveLength(1);
    }, 5000);
    expect(orderOf(1)).toEqual(orderOf(0));
    expect(told[0]!.reward!.gains.find((g) => g.kind === 'standing')).toMatchObject({ loss: true });
    expect(book.unanswered('swimmer')).toBeUndefined();
  });
  it('asks ever more seldom while no answer comes', async () => {
    const store = memoryStore();
    const book = mount(true, store);
    await at(reading(barcelona));
    fetched.mockRejectedValue(new Error('offline'));
    await expect(book.choose('swimmer', 'point')).rejects.toThrow();
    passNews({ story: { version: 2, done: [row('swimmer', 'point')], finds: {} } });
    await settle(book);
    let now = noon;
    const later = async () => {
      await at(reading(barcelona, { utcMs: (now += 5000) }));
      await new Promise((r) => setTimeout(r));
    };
    // Until the rules have loaded and the first try has gone out.
    await vi.waitFor(async () => {
      await later();
      expect(fetched).toHaveBeenCalledTimes(2);
    }, 5000);
    for (const end = now + 600_000; now < end;) await later();
    expect(fetched.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(fetched.mock.calls.length, 'in ten minutes').toBeLessThanOrEqual(7);
  });
  it('frees the other choices once a read shows that the order never arrived, and not while it still can', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(noon);
    const book = mount(true);
    await at(reading(barcelona));
    passNews({ story: { version: 1, done: [], finds: {} } });
    fetched.mockRejectedValueOnce(new Error('offline'));
    await expect(book.choose('swimmer', 'point')).rejects.toThrow();
    clock.mockReturnValue(noon + 14_000);
    await book.renew();
    expect(book.unanswered('swimmer'), 'it may still be on its way').toBe('point');
    clock.mockReturnValue(noon + 60_000);
    refetch.mockResolvedValueOnce(false);
    await book.renew();
    expect(book.unanswered('swimmer'), 'nothing was read').toBe('point');
    await book.renew();
    expect(book.unanswered('swimmer')).toBeUndefined();
    clock.mockRestore();
  });
  it('tells of the thanks of a town once they are news, not of old ones', async () => {
    const thanks = (atMs: number) => [['town-crisis', 'helped', 0, atMs, barcelona.town.id]] as StoryState['done'];
    for (const [atMs, news] of [
      [noon - 3_600_000, ['The town council thanks you']],
      [noon - 5 * 86_400_000, []],
    ] as const) {
      told.length = 0;
      ship.value = undefined;
      const book = mount(false, saved({ done: thanks(atMs) }));
      await at(reading(barcelona));
      await settle(book);
      // The words are loaded by now: the first round has waited for them.
      if (news.length) await vi.waitFor(() => expect(told).toHaveLength(1), 5000);
      else await new Promise((r) => setTimeout(r, 50));
      expect(told.length).toBe(news.length);
      if (news.length) expect(told[0]!.reward!.gains.map((g) => g.kind)).toEqual(['ornament']);
      stop();
    }
  });
  it('still misses the newest change when one in between comes late', () => {
    const book = mount(true);
    const news = (version: number, base?: number) =>
      passNews({ story: { version, ...(base !== undefined && { base }), done: [], finds: {} } });
    news(1);
    news(3, 2);
    expect(book.version()).toBe(-1);
    news(2, 1);
    expect(book.version(), 'version 3 is still missing').toBe(-1);
    news(3);
    expect(book.version()).toBe(3);
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
