import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import sea from '@shared/data/captain/callings/seaways.json';
import { emptyLog } from '../captainLog/logRules';
import { goalPursuit, workPursuit } from '../captainLog/pursuit';
import type { Moment } from '../captainLog/moments';
import { passNews } from '../captainLog/serverLog';
import { goals } from '../captainLog/logRules';
import { noteDeed, readSoloLog, soloLogKey } from '../captainLog/soloLog';
import { useCaptainLog } from '../captainLog/useCaptainLog';
import { towns } from '../directory';
import { nearestPort } from '../geography';
import { soloTill } from '../markets';
import type { Reading } from '../sailing';
import { readSoloCompany } from '../company/soloCompany';
import { soloCallingKey, traitById } from '../company/traits';
import { read } from '../marketRequest';
import { fetchTransport } from '../../multiplayer/transport';
import { journalKey, memoryStore, type SoloStore } from '../soloStore';
import { quayPoint, silver } from '../tradeDesk';
import { keepCalling, noteBusiness, readSoloCalling } from './soloCalling';
import { offersAt } from './boards';
import { legText, nextLeg, say, understood, wantedDeeds, workTitle } from './callingGuide';
import {
  callings,
  emptyRecord,
  finished,
  legsOf,
  noTask,
  payFor,
  portOf,
  start,
  turning,
  workById,
  works,
  type CallingRecord,
  type Offer,
  type Task,
  type TaskState,
} from './callingRules';
import { bring, idle, outcome } from './callingTerms';
import type { CallingOrder } from './soloOrders';
import { patronById, taleOf } from './tales';
import { useCallings } from './useCallings';

const noon = Date.parse('2026-12-24T12:00Z');
const rankOf = (id: string) => towns.find((t) => t.id === id)?.rank ?? 0;
const venice = towns.find((t) => t.name === 'Venice')!;
const board = (at = noon) => offersAt(sea, rankOf, null, venice, at);
const reading = (pos = venice.approach, more: Partial<Reading> = {}) =>
  ({ ready: true, epoch: 4, pos, nearby: nearestPort(pos), contacts: [], utcMs: noon, ...more }) as unknown as Reading;
/** Papers of a month, so that every work is seen with real names. */
const month = towns
  .filter((t) => t.rank <= 2)
  .flatMap((t) => Array.from({ length: 6 }, (_, d) => offersAt(sea, rankOf, null, t, noon + d * 86_400_000)).flat());
const task = (offer: Offer, more: Partial<Task> = {}): Task => ({ ...start(noTask, offer).now!, ...more });
const paperOf = (work: string) => month.find((o) => o.work === work)!;

describe('what a paper says', () => {
  it('names real places and goods in every work, and leaves no blank', () => {
    expect(new Set(month.map((o) => o.work)).size, 'every work was drawn').toBe(works.length);
    for (const offer of month) {
      expect(understood(offer), offer.work).toBe(true);
      const tale = taleOf(offer.work);
      const words = [
        workTitle(offer),
        ...[
          tale.ask,
          tale.brief,
          tale.before,
          tale.matters,
          tale.turn,
          ...tale.ends.flatMap((e) => [e.name, e.stake, e.done]),
        ].map((text) => say(text, offer)),
        ...legsOf(offer).map((leg) => legText(offer, leg)),
        bring(offer),
        ...([0, 1] as const).flatMap((end) => {
          const o = outcome(offer, end, emptyRecord);
          return [o.where, ...o.costs];
        }),
      ].join(' ');
      expect(words, offer.work).not.toMatch(/[{}]|undefined|NaN|gn-\d/);
    }
  });
  it('says for each end where it leads and what it costs, and leaves out what it brings', () => {
    const offer = paperOf('first-cargo');
    const [kept, sold] = ([0, 1] as const).map((end) => outcome(offer, end, emptyRecord));
    expect(kept!.where).toMatch(/^Right here in /);
    expect(kept!.costs).toEqual([]);
    expect(sold!.where).toMatch(/, .*about /);
    expect(sold!.costs).toEqual(['Oriana is let down, and pays you 10% less from then on']);
    const cross: CallingRecord = { ...emptyRecord, regard: { oriana: -1 } };
    expect(outcome(offer, 1, cross).costs).toEqual(['Oriana stays cross with you']);
    expect(outcome(paperOf('sealed-letters'), 1, emptyRecord).costs).toContain(
      'It counts as the work of a pirate, not of a friend of the merchants',
    );
  });
});

describe('the next step', () => {
  it('leads to a place for every leg but a hail, and to the last port once the end is chosen', () => {
    for (const offer of month) {
      legsOf(offer).forEach((leg, i) => {
        const step = nextLeg(task(offer, { leg: i }), reading({ x: 0, z: 0 }));
        if (leg !== 'hail') expect(step.place, offer.work + ' ' + leg).toBeDefined();
        expect(step.text).not.toMatch(/undefined|[{}]/);
      });
      const all = legsOf(offer).length;
      expect(nextLeg(task(offer, { leg: all }), reading()).place).toBeUndefined();
      const step = nextLeg(task(offer, { leg: all, end: 1 }), reading({ x: 0, z: 0 }));
      expect(step.place!.name).toBe(towns.find((t) => t.id === portOf(offer, 1))!.name);
    }
  });
  it('of a commission wins over the buyer the cargo was loaded for, which a goal of trade follows', () => {
    const offer = paperOf('first-cargo');
    const other = towns.find((t) => t.rank === 1 && ![offer.home, offer.there].includes(t.id))!;
    const plan = { good: offer.good!, port: other.id };
    const at = reading({ x: 0, z: 0 }, { laden: true });
    const silver = goals.find((g) => g.measure === 'profitMinor')!;
    expect(goalPursuit(silver, emptyLog(), false).step(at, plan).place?.name).toBe(other.name);
    const work = workPursuit(task(offer));
    expect(work.step(at, plan)).toEqual(work.step(at));
    expect(work.step(at, plan).place?.name).toBe(towns.find((t) => t.id === offer.there)!.name);
  });
  it('sets no course to the quay she lies off', () => {
    const offer = paperOf('first-cargo');
    const there = towns.find((t) => t.id === offer.there)!;
    const step = (pos: Reading['pos']) => nextLeg(task(offer), reading(pos));
    expect(step(quayPoint(there))).toEqual({ text: step({ x: 0, z: 0 }).text });
  });
  it('asks the lookout again for a place the log already has', () => {
    const sight = month.find((o) => legsOf(o)[0] === 'sight')!;
    expect(wantedDeeds(task(sight))).toContain('place:' + sight.there);
    expect(wantedDeeds(null)).toEqual([]);
    expect(wantedDeeds(task(sight, { leg: 9 }))).toEqual([]);
  });
  it('stands on the tracker with how far it has come, as a goal does', () => {
    const offer = month.find((o) => legsOf(o)[0] === 'sell')!;
    const [fresh, half] = [0, 3].map((count) => workPursuit(task(offer, { count })));
    expect(fresh!.title).toBe(workTitle(offer));
    expect(fresh!.share).toBe(0);
    expect(half!.share).toBeGreaterThan(0);
    expect(fresh!.kicker).toBe(`Commission · 1 of ${legsOf(offer).length + 1}`);
    const silver = goals.find((g) => g.measure.endsWith('Minor') && g.target > 100)!;
    expect(goalPursuit(silver, emptyLog(), false).kicker).toContain(`0 of ${silver.target / 100}`);
  });
});

it('sends a captain to a ship they have not hailed yet', () => {
  const hail = task(
    month.find((o) => legsOf(o)[0] === 'hail')!,
    { count: 1, crews: [7] },
  );
  const crew = (id: number, name: string, range: number) => ({ id, name, range }) as Reading['contacts'][number];
  const [met, other] = [crew(7, 'Red Egret', 300), crew(8, 'Sant Elm', 900)];
  const step = (contacts: Reading['contacts']) => nextLeg(hail, reading(venice.approach, { contacts })).text;
  expect(step([met, other])).toContain('Sant Elm');
  expect(step([met])).toContain('No other ship in sight');
});
it('says where a trait does nothing: a guest has a lookout, and the server sails the hull', () => {
  const guest = { solo: false, sharedGuest: true };
  expect(['far-sight', 'whale-lore', 'night-eyes'].map((id) => idle(traitById.get(id)!, guest))).toEqual(['', '', '']);
  for (const id of ['wind-reader', 'light-canvas', 'cut-and-run'])
    expect(idle(traitById.get(id)!, guest)).toMatch(/^No help to a guest/);
});

describe('a solo save', () => {
  const saved = (value: unknown) => {
    const store = memoryStore();
    store.setItem(soloCallingKey, typeof value === 'string' ? value : JSON.stringify(value));
    return store;
  };
  it('opens whatever is broken in it, and keeps the rest', () => {
    const now = task(paperOf('rope-samples'));
    const record = { rev: 4, xp: { trader: 9 }, traits: ['tight-stowage'], regard: { kostas: 1 }, taken: { a: 5 } };
    const good = { record, task: { rev: 3, now }, business: venice.id };
    expect(readSoloCalling(saved(good))).toEqual(good);
    for (const traits of [{}, 'tight-stowage', 7, null, [null, 3, 'atlantis']]) {
      const store = saved({ ...good, record: { ...record, traits } });
      expect(readSoloCalling(store)).toEqual({ ...good, record: { ...record, traits: [] } });
      expect(readSoloCompany(store).traits).toEqual([]);
    }
    const broken = { rev: 'x', xp: { trader: 9, atlantis: 3, fisher: -1 }, traits: 1, regard: [2], taken: { a: 'b' } };
    expect(readSoloCalling(saved({ ...good, record: broken }))).toEqual({
      ...good,
      record: { ...emptyRecord, xp: { trader: 9 } },
    });
    for (const bad of [{ crews: 3 }, { leg: '1' }, { end: 2 }, { there: null }, { span: 'moon' }, { km: null }])
      expect(
        readSoloCalling(saved({ ...good, task: { rev: 3, now: { ...now, ...bad } } })),
        JSON.stringify(bad),
      ).toEqual({ ...good, task: { rev: 3, now: null } });
    for (const all of ['{', '[]', '3', 'null', '{"record":3,"task":[]}'])
      expect(readSoloCalling(saved(all))).toEqual({ record: emptyRecord, task: noTask });
  });
  it.each([
    ['both of a pair', ['keen-buyer', 'fair-measure'], ['keen-buyer']],
    ['one not earned', ['far-sight', 'tight-stowage'], ['tight-stowage']],
    ['one twice', ['tight-stowage', 'tight-stowage'], ['tight-stowage']],
    ['two that go together', ['tight-stowage', 'fair-measure'], ['tight-stowage', 'fair-measure']],
  ])('gives the market and the page the same traits: %s', (_, traits, left) => {
    const store = saved({ record: { rev: 1, xp: { trader: 24 }, traits } });
    const carried = readSoloCalling(store).record.traits;
    expect(carried).toEqual(left);
    expect(readSoloCompany(store).traits).toEqual(carried);
  });
});

describe('the page', () => {
  let scope: EffectScope;
  const requests: { url: string; body?: Record<string, unknown> }[] = [];
  let answer: (body?: Record<string, unknown>) => unknown;
  beforeEach(() => {
    scope = effectScope();
    requests.length = 0;
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      requests.push({ url, body });
      const reply = answer(body);
      if (reply instanceof Error) throw reply;
      if (reply instanceof Response) return reply;
      const status = reply instanceof Object && 'code' in reply ? 409 : 200;
      return new Response(JSON.stringify(reply), { status, headers: { 'Content-Type': 'application/json' } });
    });
  });
  afterEach(() => {
    scope.stop();
    vi.unstubAllGlobals();
  });
  const patrons =
    (store: SoloStore) =>
    (patron: string): number =>
      readSoloLog(store).entries.has('patron:' + patron) ? 0 : 5;
  function open(online: boolean, store = memoryStore(), firstWork = patrons(store), captain: number | null = null) {
    const told: Moment[] = [];
    const ship = shallowRef<Reading | undefined>(reading());
    const docked = shallowRef<typeof venice | undefined>(venice);
    const live = shallowRef(online);
    const page = scope.run(() =>
      useCallings({
        ...{ online, live, captain, store, settings: store, ship, docked },
        tell: (news) => told.push(...news),
        firstWork,
      }),
    )!;
    return { ...page, told, ship, docked, live, store };
  }

  it('solo, carries one commission from the board to the silver, and survives a reload on the way', async () => {
    const store = memoryStore();
    let page = open(false, store);
    expect(page.quayAtHelm.value?.kind).toBe('board');
    expect(page.giver.value).toMatchObject({ mark: 'offer', id: 'board' });
    await page.fetchCallings();
    const offer = page.board.value!.offers[0]!;
    expect(await page.order({ action: 'take', offer: offer.key })).toBe(true);
    expect(page.task.value.now?.key).toBe(offer.key);
    expect(page.giver.value).toBeUndefined();
    expect(page.tracked.value?.key).toBe(offer.key);
    expect(await page.order({ action: 'choose', offer: offer.key, end: 0 }), 'before the errand is done').toBe(false);
    expect(page.failure.value).not.toBe('');

    page = open(false, store);
    for (const leg of legsOf(offer)) {
      const deeds = {
        sell: { type: 'sale', units: 99, good: offer.good! } as never,
        call: { type: 'port', id: offer.there } as const,
        near: { type: 'port', id: offer.near! } as const,
        sight: { type: 'place', id: offer.there } as const,
        catch: { type: 'catch', units: 99 } as never,
        hail: { type: 'hail', ship: 1 } as never,
      };
      noteDeed(store, deeds[leg], noon, offer.there);
      if (leg === 'hail') noteDeed(store, { type: 'hail', ship: 2 } as never, noon, offer.there);
    }
    expect(turning(page.task.value.now!)).toBe(true);
    await vi.waitFor(() => expect(page.told.at(-1)).toMatchObject({ kind: 'leg', detail: 'Next: choose how it ends' }));
    expect(page.quay.value?.kind).toBe('decide');
    const id = workById.get(offer.work)!.patron;
    await vi.waitFor(() =>
      expect(page.giver.value).toMatchObject({ mark: 'return', id, who: patronById.get(id)!.name }),
    );
    const key = page.giver.value!.key;
    expect(page.note.value).toBe('A decision to make');

    page = open(false, store);
    await page.order({ action: 'choose', offer: offer.key, end: 0 });
    const finish = { action: 'finish', offer: offer.key, end: 0 } as const;
    const last = towns.find((t) => t.id === portOf(offer, 0))!;
    page.docked.value = towns.find((t) => t !== last && t.rank <= 3)!;
    expect(await page.order(finish), 'in another port').toBe(false);
    page.docked.value = last;
    expect(page.quay.value).toMatchObject({ kind: 'over', line: 'Your pay is ready', act: 'Hand it over' });
    expect(page.giver.value).toMatchObject({ key, mark: 'return', id });
    const before = soloTill(store).purse;
    expect(await page.order(finish)).toBe(true);
    expect(await page.order(finish), 'once').toBe(false);
    expect(soloTill(store).purse - before).toBe(payFor(offer, 0, emptyRecord));
    await vi.waitFor(() => expect(page.told.at(-1)).toMatchObject({ kind: 'paid', keep: true }));
    expect(page.told.filter((m) => m.kind === 'paid')).toHaveLength(1);
    const { reward } = page.told.at(-1)!;
    expect(reward!.gains[0]!.what).toBe(`+${silver(payFor(offer, 0, emptyRecord)).replace('.00', '')} silver`);
    expect(reward!.gains.map((g) => g.what)).toContain('+5 renown');
    expect(page.task.value.now).toBeNull();
    expect(page.quayAtHelm.value, 'the board calls loudly only once').toBeUndefined();
    page.docked.value = venice;
    await page.fetchCallings();
    await page.order({ action: 'take', offer: offer.key });
    expect(page.failure.value, 'a paper that was paid').toBe('That paper is no longer on the board.');
  });

  it.each(works.map((w) => [w.id]))(
    'solo, opens on any damage to a paper of %s, and lets it be given up',
    async (work) => {
      const whole = task(paperOf(work));
      const last = legsOf(whole).length;
      const wrong = [undefined, null, true, -1, 1.5, 7, '', 'atlantis', venice.id, 'grain', [], [null], {}];
      for (const field of Object.keys(whole))
        for (const value of wrong)
          for (const now of [
            whole,
            { ...whole, leg: last },
            { ...whole, leg: last, end: 0 },
            { ...whole, leg: last, end: 1 },
          ]) {
            const store = memoryStore();
            store.setItem(soloCallingKey, JSON.stringify({ task: { rev: 3, now: { ...now, [field]: value } } }));
            const page = open(false, store);
            const hand = page.task.value.now;
            const say = () => {
              void [page.quay.value, page.note.value, page.wanted()];
              if (!hand) return;
              void [workTitle(hand), bring(hand), nextLeg(hand, reading())];
              void [
                outcome(hand, 0, emptyRecord),
                outcome(hand, 1, emptyRecord),
                legsOf(hand).map((l) => legText(hand, l)),
              ];
            };
            const what = `${field}: ${JSON.stringify(value)}, leg ${now.leg}, end ${now.end}`;
            expect(say, what).not.toThrow();
            const held = hand ?? page.stranger.value;
            if (held) expect(await page.order({ action: 'drop', offer: held.key }), what).toBe(true);
            expect(readSoloCalling(store).task.now, what).toBeNull();
            scope.stop();
            scope = effectScope();
          }
    },
  );

  it('solo, counts the port she already lies in when a last hail leads to it', async () => {
    const paper = paperOf('shoal-talk');
    const there = towns.find((t) => t.id === paper.there)!;
    const store = memoryStore();
    noteDeed(store, { type: 'port', id: there.id }, noon, there.id);
    keepCalling(store, { record: emptyRecord, task: { rev: 1, now: task(paper) } });
    const page = open(false, store);
    page.docked.value = there;
    const { ship, docked, live, wanted } = page;
    scope.run(() =>
      useCaptainLog({
        online: false,
        live,
        captain: null,
        store,
        settings: store,
        ship,
        docked,
        story: () => -1,
        wanted,
      }),
    );
    for (let crew = 1; page.task.value.now!.leg === 0; crew++)
      noteDeed(store, { type: 'hail', ship: crew }, noon, there.id);
    expect(page.wanted()).toEqual(['port:' + there.id]);
    ship.value = reading(quayPoint(there), { utcMs: noon + 2000, sightings: [], speed: 0 });
    await nextTick();
    expect(page.task.value.now!.leg).toBe(2);
  });

  it('lets a goal take the tracker until the next commission', async () => {
    const page = open(false);
    await page.fetchCallings();
    await page.order({ action: 'take', offer: page.board.value!.offers[0]!.key });
    page.track(false);
    expect(page.tracked.value).toBeNull();
    await page.order({ action: 'drop', offer: page.board.value!.offers[0]!.key });
    await page.order({ action: 'take', offer: page.board.value!.offers[1]!.key });
    expect(page.tracked.value).not.toBeNull();
  });

  it('remembers what each captain put aside, and goes on when the browser is full', async () => {
    const paper = board()[0]!;
    answer = () => ({ calling: { record: emptyRecord, task: start(noTask, paper), board: [] } });
    const store = memoryStore();
    const as = async (captain: number) => {
      const page = open(true, store, () => 0, captain);
      await page.fetchCallings();
      return page;
    };
    (await as(12)).track(false);
    expect((await as(12)).tracked.value).toBeNull();
    const other = await as(13);
    expect(other.tracked.value?.key, 'the same paper in the hand of another captain').toBe(paper.key);
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    other.track(false);
    expect(other.tracked.value).toBeNull();
  });

  it('solo, names the paper: an old tab cannot touch the next one', async () => {
    const page = open(false);
    await page.fetchCallings();
    const [first, second] = page.board.value!.offers;
    await page.order({ action: 'take', offer: second!.key });
    expect(await page.order({ action: 'drop', offer: first!.key })).toBe(false);
    expect(page.failure.value).toBe('The commission in hand has changed. Look again.');
    const all = legsOf(second!).length;
    keepCalling(page.store, { record: emptyRecord, task: { rev: 9, now: task(second!, { leg: all, end: 0 }) } });
    page.docked.value = towns.find((t) => t.id === portOf(second!, 0))!;
    expect(await page.order({ action: 'finish', offer: second!.key, end: 1 })).toBe(false);
    expect(page.task.value.now?.key).toBe(second!.key);
    expect(await page.order({ action: 'drop', offer: second!.key })).toBe(true);
  });

  it.each<[CallingOrder['action'], (offer: Offer) => CallingOrder, Partial<Record<'record' | 'task', number>>, string]>(
    [
      ['drop', (offer) => ({ action: 'drop', offer: offer.key }), { task: 4 }, 'The commission in hand has'],
      ['carry', () => ({ action: 'carry', traits: ['tight-stowage'] }), { record: 2 }, 'Your traits have'],
    ],
  )('solo, a %s undoes nothing that another tab saved while its rules were loading', async (_, order, revs, what) => {
    const page = open(false);
    const offer = board()[0]!;
    const record = { ...emptyRecord, rev: 1, xp: { trader: 24 } };
    keepCalling(page.store, { record, task: { rev: 1, now: task(offer) } });
    const ordered = page.order(order(offer));
    // Given up there, taken again and sailed on: the same paper.
    const theirs = JSON.stringify({
      record: { ...record, rev: revs.record ?? 1 },
      task: { rev: revs.task ?? 1, now: task(offer, { leg: 1 }) },
    });
    page.store.setItem(soloCallingKey, theirs);
    expect(await ordered).toBe(false);
    expect(page.failure.value).toBe(what + ' changed. Look again.');
    expect(page.store.getItem(soloCallingKey)).toBe(theirs);
    // The page never heard of it from the browser. It shows it now, and the next press is about that.
    expect({ record: page.record.value, task: page.task.value }).toEqual(JSON.parse(theirs));
    expect(await page.order(order(offer))).toBe(true);
  });

  it('forgets why an order was refused in another port, and when the page opens again', async () => {
    const page = open(false);
    for (const leave of [
      async () => void (page.docked.value = towns.find((t) => t.rank === 1 && t !== venice)!),
      () => page.look(),
    ]) {
      expect(await page.order({ action: 'drop', offer: 'a' })).toBe(false);
      expect(page.failure.value).toBe('No commission in hand.');
      await page.fetchCallings();
      expect(page.failure.value, 'a read is no other look').toBe('No commission in hand.');
      await leave();
      await nextTick();
      expect(page.failure.value).toBe('');
    }
  });

  it('solo, lets no trait be put aside where the captain has done business', async () => {
    const page = open(false);
    const record = {
      ...emptyRecord,
      rev: 1,
      xp: { trader: 24, explorer: 24 },
      traits: ['tight-stowage', 'keen-buyer'],
    };
    keepCalling(page.store, { record, task: noTask });
    const carry = (...traits: string[]) => page.order({ action: 'carry', traits });
    expect(await carry('tight-stowage', 'fair-measure')).toBe(true);
    noteBusiness(page.store, venice.id);
    expect(await carry('tight-stowage', 'keen-buyer')).toBe(false);
    expect(page.failure.value).toContain('You have done business here.');
    expect(await carry('tight-stowage', 'fair-measure', 'wind-reader'), 'one more').toBe(true);
    page.docked.value = towns.find((t) => t.rank === 1 && t !== venice)!;
    expect(await carry('tight-stowage', 'keen-buyer', 'wind-reader'), 'in another port').toBe(true);
  });

  describe('online, when an answer is lost', () => {
    const offers = board();
    const hand = task(offers[0]!, { leg: legsOf(offers[0]!).length });
    beforeEach(() => vi.useFakeTimers({ now: noon }));
    afterEach(() => vi.useRealTimers());
    /** The ship reports herself again after this long. */
    const sail = async (page: ReturnType<typeof open>, ms: number, more: Partial<Reading> = {}) => {
      await vi.advanceTimersByTimeAsync(ms);
      page.ship.value = reading(venice.approach, more);
      await vi.advanceTimersByTimeAsync(0);
    };
    const reads = () => requests.filter((r) => !r.body).length;
    async function joined() {
      answer = () => ({ calling: { record: emptyRecord, task: start(noTask, offers[0]!), board: offers } });
      const page = open(true);
      await sail(page, 1000);
      expect(page.loaded.value).toBe(true);
      await sail(page, 60_000);
      expect(reads(), 'nothing is polled').toBe(1);
      return page;
    }
    const deeds: [string, () => Promise<unknown>][] = [
      ['a sale', () => read('markets/' + venice.id, { commandId: 'a', epoch: 4, amountMinor: 1 })],
      ['a poll', () => fetchTransport().post('/api/v1/movement/sync', {})],
    ];
    it.each(deeds)('of %s, reads again until it knows what became of the commission', async (_, deed) => {
      const page = await joined();
      answer = () => new TypeError('offline');
      await expect(deed()).rejects.toThrow('offline');
      await sail(page, 1000);
      expect(reads(), 'the server may still be at work').toBe(1);
      await sail(page, 6000);
      expect(reads()).toBe(2);
      answer = () => ({ calling: { record: emptyRecord, task: { rev: 2, now: hand }, board: offers } });
      await sail(page, 6000);
      expect(reads(), 'a read that failed waits longer').toBe(2);
      await sail(page, 15_000);
      expect(page.quay.value?.kind).toBe('decide');
      await vi.waitFor(() =>
        expect(page.told.at(-1)).toMatchObject({ kind: 'leg', detail: 'Next: choose how it ends' }),
      );
      await sail(page, 60_000);
      expect(reads()).toBe(3);
    });
    it('asks nothing while the shared sea is away, then once', async () => {
      const page = await joined();
      answer = () => new TypeError('offline');
      const [order, poll] = deeds;
      await expect(order![1]()).rejects.toThrow();
      page.live.value = false;
      for (let s = 0; s < 60; s++) {
        if (s % 8 === 0) await expect(poll![1]()).rejects.toThrow();
        await sail(page, 1000);
      }
      expect(reads()).toBe(1);
      page.live.value = true;
      answer = () => ({ calling: { record: emptyRecord, task: { rev: 2, now: hand }, board: offers } });
      await sail(page, 200);
      for (let s = 0; s < 60; s++) await sail(page, 1000);
      expect(reads()).toBe(2);
      expect(page.quay.value?.kind).toBe('decide');
    });
    it('does not ask for the first time while the shared sea is away', async () => {
      const page = open(true);
      page.live.value = false;
      for (let s = 0; s < 60; s++) await sail(page, 1000);
      expect(reads()).toBe(0);
      answer = () => ({ calling: null });
      page.live.value = true;
      for (let s = 0; s < 60; s++) await sail(page, 1000);
      expect(reads()).toBe(1);
    });
    it('reads again after a reconnect', async () => {
      const page = await joined();
      await sail(page, 1000, { epoch: 5 });
      await sail(page, 6000, { epoch: 5 });
      expect(reads()).toBe(2);
      await sail(page, 60_000, { epoch: 5 });
      expect(reads()).toBe(2);
    });
  });

  describe('online, when the answer to a hand-over is lost', () => {
    const offer = paperOf('rope-samples');
    const legs = legsOf(offer).length;
    const work = workById.get(offer.work)!;
    const before: TaskState = { rev: 5, now: task(offer, { leg: legs, end: 0 }) };
    const after = finished(emptyRecord, before.now!, 0, noon);
    const key = 'maestrale.captain.calling.sent.v1.12';
    const page = (task: TaskState, record = emptyRecord) => ({ calling: { record, task, board: [] } });
    beforeEach(() => vi.useFakeTimers({ now: noon }));
    afterEach(() => vi.useRealTimers());
    const sail = async (at: ReturnType<typeof open>, ms: number) => {
      for (let t = 0; t < ms; t += 1000) {
        await vi.advanceTimersByTimeAsync(1000);
        at.ship.value = reading();
        await nextTick();
      }
    };
    const orders = () => requests.filter((r) => r.body);
    /** The order went out, and nothing came back before the page was closed. */
    async function closed(store: SoloStore) {
      answer = (body) => (body ? new TypeError('offline') : page(before));
      const at = open(true, store, () => 5, 12);
      await sail(at, 25_000);
      expect(await at.order({ action: 'finish', offer: offer.key, end: 0 })).toBe(false);
      scope.stop();
      scope = effectScope();
      return orders()[0]!.body;
    }

    it('asks again after a reload, ever more seldom, and tells the settled figures once', async () => {
      const store = memoryStore();
      const sent = await closed(store);
      requests.length = 0;
      answer = (body) => (body ? new TypeError('offline') : page({ rev: 6, now: null }, after));
      const at = open(true, store, () => 0, 12);
      await sail(at, 600_000);
      expect(orders().length).toBeGreaterThanOrEqual(4);
      expect(orders().length, 'not every few seconds').toBeLessThanOrEqual(6);
      for (const { body } of orders()) expect(body).toEqual(sent);
      expect(at.told).toEqual([]);
      expect(store.getItem(key)).not.toBe('');

      answer = (body) => (body ? { receipt: { total: 490, purseMinor: 1 } } : page({ rev: 6, now: null }, after));
      await sail(at, 300_000);
      await vi.waitFor(() => expect(at.told).toHaveLength(1));
      const gains = at.told[0]!.reward!.gains.map((g) => g.what);
      expect(gains.slice(0, 2)).toEqual(['+4.90 silver', expect.stringMatching(/^\+\d+ experience as /)]);
      expect(gains).toContain('+5 renown');
      expect(store.getItem(key)).toBe('');
      const count = orders().length;
      await sail(at, 300_000);
      expect(orders()).toHaveLength(count);
    });

    it('tells all it brought although the record has moved on since', async () => {
      const store = memoryStore();
      await closed(store);
      const later = { ...after, rev: 9, xp: { ...after.xp, explorer: 40 } };
      answer = (body) => (body ? { receipt: { total: 490 } } : page({ rev: 9, now: null }, later));
      const at = open(true, store, () => 0, 12);
      await sail(at, 25_000);
      await vi.waitFor(() => expect(at.told).toHaveLength(1));
      const { friend, calling = work.calling } = work.ends[0]!;
      const kinds = at.told[0]!.reward!.gains.map((g) => g.kind);
      expect(kinds).toContain('skill');
      expect(kinds.includes('friend')).toBe(!!friend);
      expect(at.told[0]!.reward!.gains.filter((g) => g.kind === 'skill')).toHaveLength(1);
      expect(at.told[0]!.reward!.gains[1]!.what).toContain(callings.find((c) => c.id === calling)!.id.slice(0, 5));
    });

    it('keeps asking for one hand-over after the next was paid', async () => {
      const store = memoryStore();
      const sent = await closed(store);
      const next = paperOf('rope-samples');
      const hand: TaskState = { rev: 8, now: { ...before.now!, ...next, key: 'the-next-paper' } };
      answer = (body) => (body ? new TypeError('offline') : page(hand, after));
      const at = open(true, store, () => 0, 12);
      await sail(at, 25_000);
      const paid = { ...after, rev: after.rev + 1 };
      answer = (body) =>
        (body as { offer?: string } | undefined)?.offer === 'the-next-paper'
          ? { receipt: { total: 200 }, calling: { record: paid, task: { rev: 9, now: null } } }
          : body
            ? new TypeError('offline')
            : page({ rev: 9, now: null }, paid);
      expect(await at.order({ action: 'finish', offer: 'the-next-paper', end: 0 })).toBe(true);
      await vi.waitFor(() => expect(at.told).toHaveLength(1));
      answer = (body) => (body ? { receipt: { total: 490 } } : page({ rev: 9, now: null }, paid));
      await sail(at, 300_000);
      await vi.waitFor(() => expect(at.told).toHaveLength(2));
      expect(at.told.map((m) => m.reward!.gains[0]!.what)).toEqual(['+2 silver', '+4.90 silver']);
      expect(orders().at(-1)!.body).toEqual(sent);
      expect(store.getItem(key)).toBe('');
    });

    it('sends nothing from a note it cannot read', async () => {
      const order = { action: 'finish', offer: offer.key, end: 0 };
      for (const last of [undefined, null, {}, { task: before }, { record: { xp: 3 }, task: before }, { record: {} }]) {
        const store = memoryStore();
        store.setItem(key, JSON.stringify([{ commandId: 'a', epoch: 4, order, last, renown: 0 }]));
        requests.length = 0;
        answer = () => page({ rev: 6, now: null }, after);
        const at = open(true, store, () => 0, 12);
        await sail(at, 30_000);
        expect(orders(), JSON.stringify(last)).toEqual([]);
        expect(at.loaded.value).toBe(true);
      }
    });
  });

  it('online, does not call an errand paid that another tab gave up', async () => {
    const offer = board()[0]!;
    const over: TaskState = { rev: 5, now: task(offer, { leg: legsOf(offer).length, end: 0 }) };
    answer = (body) =>
      body
        ? { code: 'calling_refused', message: 'No commission in hand.' }
        : { calling: { record: emptyRecord, task: requests.length < 2 ? over : { rev: 6, now: null }, board: [] } };
    const page = open(true);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.task.value.now?.key).toBe(offer.key));
    expect(await page.order({ action: 'finish', offer: offer.key, end: 0 })).toBe(false);
    expect(page.task.value.now).toBeNull();
    expect(page.failure.value).not.toBe('');
    expect(page.told).toEqual([]);
  });

  it('tells of the payment of the paper that was finished, not of one given up for another', async () => {
    const offer = board()[0]!;
    const calling = workById.get(offer.work)!.ends[0]!.calling ?? workById.get(offer.work)!.calling;
    const over: TaskState = { rev: 5, now: task(offer, { leg: legsOf(offer).length, end: 0 }) };
    const record = { ...emptyRecord, rev: 1, xp: { [calling]: 2 } };
    for (const [rev, paid] of [
      [6, true],
      // Given up, then the next one taken, sailed, decided and handed over from another tab.
      [10, false],
    ] as const) {
      answer = () => ({ calling: { record: emptyRecord, task: over, board: [] } });
      const page = open(true);
      page.ship.value = reading();
      await vi.waitFor(() => expect(page.task.value.now?.key).toBe(offer.key));
      passNews({ calling: { record, task: { rev, now: null } } });
      await vi.waitFor(() => expect(page.told.map((m) => m.kind)).toEqual([paid ? 'paid' : 'title']));
    }
  });

  it('online, keeps the news that comes before the first read', async () => {
    const offer = board()[0]!;
    const [taken, given] = [start(noTask, offer), { rev: 2, now: null }];
    answer = () => ({ calling: { record: emptyRecord, task: taken, board: [] } });
    const page = open(true);
    passNews({ calling: { task: given } });
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    expect(page.task.value).toEqual(given);
  });

  it('online, offers no paper it cannot read, and lets the one in hand be given up', async () => {
    const offers = board();
    const later = { ...offers[0]!, key: 'later', work: 'from-a-later-release' };
    answer = (body) =>
      body
        ? { receipt: {}, calling: { task: { rev: 6, now: null } } }
        : { calling: { record: emptyRecord, task: { rev: 5, now: task(later) }, board: [later, ...offers] } };
    const page = open(true);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    expect(page.board.value!.offers).toEqual(offers);
    expect([page.task.value.now, page.stranger.value?.key, page.quay.value]).toEqual([null, 'later', undefined]);
    expect(await page.order({ action: 'drop', offer: 'later' })).toBe(true);
    expect([page.stranger.value, page.quay.value?.kind]).toEqual([null, 'board']);
  });

  it.each<[string, number, CallingOrder]>([
    ['unauthenticated', 401, { action: 'take', offer: 'a' }],
    ['captain_unknown', 409, { action: 'finish', offer: 'a', end: 1 }],
    ['unauthenticated', 401, { action: 'drop', offer: 'a' }],
    ['captain_unknown', 409, { action: 'choose', offer: 'a', end: 0 }],
    ['unauthenticated', 401, { action: 'carry', traits: ['good-master'] }],
  ])('online, keeps the number of a lost order over %s (%i)', async (code, status, request) => {
    answer = () => ({ calling: { record: emptyRecord, task: noTask, board: [] } });
    const page = open(true);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    const answers = [new TypeError('offline'), Response.json({ error: { code } }, { status }), { receipt: {} }];
    answer = (body) => (body ? answers.shift() : { calling: null });
    for (const done of [false, false, true]) expect(await page.order(request)).toBe(done);
    const sent = requests.flatMap((r) => r.body ?? []);
    expect(sent).toEqual([sent[0], sent[0], sent[0]]);
    expect(sent).toHaveLength(3);
  });

  /** Answers the reads by hand, in the order they were asked. */
  function slowReads(order: () => unknown) {
    const waiting: { url: string; answer: (reply: unknown) => void }[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.body) return Promise.resolve(order());
      return new Promise((resolve) => waiting.push({ url, answer: (reply) => resolve(Response.json(reply)) }));
    });
    return waiting;
  }
  const none = { calling: { record: emptyRecord, task: noTask, board: [] } };

  it('online, reads the board of the port she docks at while an older read is under way', async () => {
    const offers = board();
    const reads = slowReads(() => new TypeError('offline'));
    const page = open(true);
    page.docked.value = undefined;
    page.ship.value = reading(venice.approach, { utcMs: noon + 1000 });
    await vi.waitFor(() => expect(reads.map((r) => r.url)).toEqual([expect.not.stringContaining('port=')]));
    page.docked.value = venice;
    const opened = page.fetchCallings();
    reads[0]!.answer(none);
    await vi.waitFor(() => expect(reads).toHaveLength(2));
    expect(reads[1]!.url).toContain('port=' + venice.id);
    reads[1]!.answer({ calling: { ...none.calling, board: offers } });
    await opened;
    expect(page.board.value).toEqual({ port: venice.id, offers });
  });

  it.each([
    [
      'refused',
      () => Response.json({ error: { code: 'calling_refused', message: 'Not here.' } }, { status: 409 }),
      'Not here.',
    ],
    ['lost', () => Promise.reject(new TypeError('offline')), 'offline'],
  ])('online, keeps the reason of an order that was %s over an older read', async (_, reply, why) => {
    const reads = slowReads(reply);
    const page = open(true);
    page.ship.value = reading(venice.approach, { utcMs: noon + 1000 });
    await vi.waitFor(() => expect(reads).toHaveLength(1));
    const order = page.order({ action: 'drop', offer: 'a' });
    // The older read ends after the refusal.
    await new Promise((resolve) => setTimeout(resolve, 20));
    reads[0]!.answer(none);
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    reads[1]?.answer(none);
    expect(await order).toBe(false);
    expect(page.failure.value).toContain(why);
  });

  it('online, gives the same paper taken a second time another number', async () => {
    const offer = board()[0]!;
    answer = () => ({ calling: { record: emptyRecord, task: { rev: 1, now: task(offer) }, board: [] } });
    const page = open(true);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    answer = () => new TypeError('offline');
    const drop = { action: 'drop', offer: offer.key } as const;
    await page.order(drop);
    // It was given up all the same, and another tab took it again.
    passNews({ calling: { task: { rev: 3, now: task(offer) } } });
    answer = () => ({ receipt: {}, calling: { task: { rev: 4, now: null } } });
    expect(await page.order(drop)).toBe(true);
    const [lost, next] = requests.filter((r) => r.body).map((r) => r.body!.commandId);
    expect(next).toBeDefined();
    expect(next).not.toBe(lost);
  });

  it('online, gives the same traits asked for after another change another number', async () => {
    const record = { ...emptyRecord, rev: 1, xp: { trader: 24 } };
    answer = () => ({ calling: { record, task: noTask, board: [] } });
    const page = open(true);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    answer = () => new TypeError('offline');
    const carry = { action: 'carry', traits: ['tight-stowage'] } as const;
    await page.order(carry);
    await page.order(carry);
    // It was carried all the same, and another tab put it aside.
    passNews({ calling: { record: { ...record, rev: 3 } } });
    await page.order(carry);
    const [lost, again, next] = requests.filter((r) => r.body).map((r) => r.body!.commandId);
    expect(again).toBe(lost);
    expect(next).not.toBe(lost);
  });

  it.each<[string, number, unknown[], number[]]>([
    ['keeps it when the answer was lost and the log has it by then', 5, [new TypeError('offline')], [5, 0]],
    ['works it out again after a refusal', 0, [{ code: 'calling_refused', message: 'Not here.' }], [5, 0]],
    ['asks a log that loads after the order', 5, [], [0, 5]],
  ])('online, the renown of a first commission: %s', async (_, renown, before, promised) => {
    const offer = board()[0]!;
    const hand = task(offer, { leg: legsOf(offer).length, end: 0 });
    const own = { record: emptyRecord, task: { rev: 1, now: hand } };
    answer = () => ({ calling: { ...own, board: [] } });
    const page = open(true, memoryStore(), () => (promised.length > 1 ? promised.shift()! : promised[0]!));
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    const paid = { record: { ...emptyRecord, rev: 1, xp: { trader: 1 } }, task: { rev: 2, now: null } };
    const replies = [...before, { receipt: { total: 9700 }, calling: paid }];
    answer = (body) => (body ? replies.shift() : { calling: { ...own, board: [] } });
    const finish = { action: 'finish', offer: offer.key, end: 0 } as const;
    for (const _ of before) expect(await page.order(finish)).toBe(false);
    expect(await page.order(finish)).toBe(true);
    await vi.waitFor(() => expect(page.told).toHaveLength(1));
    const gains = page.told[0]!.reward!.gains.map((g) => g.what);
    expect(gains[0], 'the figure of the receipt').toBe('+97 silver');
    expect(gains.includes('+5 renown')).toBe(!!renown);
  });

  /** Hands a paper over, and loses the answer. Then the page is closed. */
  async function lost(store: SoloStore) {
    const offer = board()[0]!;
    const hand = task(offer, { leg: legsOf(offer).length, end: 0 });
    answer = (body) =>
      body ? new TypeError('offline') : { calling: { record: emptyRecord, task: { rev: 1, now: hand }, board: [] } };
    const page = open(true, store, () => 5, 12);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    expect(await page.order({ action: 'finish', offer: offer.key, end: 0 })).toBe(false);
    expect(page.told).toEqual([]);
    scope.stop();
    scope = effectScope();
    return requests.at(-1)!.body!;
  }
  it('online, tells after a reload what a hand-over brought whose answer was lost, and asks for it once', async () => {
    const store = memoryStore();
    const sent = await lost(store);
    const paid = { record: { ...emptyRecord, rev: 1, xp: { trader: 1 } }, task: { rev: 2, now: null }, board: [] };
    answer = (body) => (body ? { receipt: { total: 9700 } } : { calling: paid });
    const page = open(true, store, () => 0, 12);
    page.ship.value = reading(venice.approach, { epoch: 9 });
    await vi.waitFor(() => expect(page.told).toHaveLength(1));
    expect(page.told[0]!.reward!.gains.map((g) => g.what)).toEqual([
      '+97 silver',
      '+1 experience as trader',
      '+5 renown',
    ]);
    expect(requests.at(-1)!.body, 'the same order, word for word').toEqual(sent);
    await page.fetchCallings();
    expect(requests.filter((r) => r.body)).toHaveLength(2);
  });
  it('online, tells nothing of a hand-over that never arrived', async () => {
    const store = memoryStore();
    await lost(store);
    answer = (body) =>
      body
        ? { code: 'conflict', message: 'That paper is gone.' }
        : { calling: { record: emptyRecord, task: { rev: 2, now: null }, board: [] } };
    const page = open(true, store, () => 0, 12);
    page.ship.value = reading();
    await vi.waitFor(() => expect(requests.at(-1)!.body).toBeDefined());
    await page.fetchCallings();
    expect(page.told).toEqual([]);
    expect(requests.filter((r) => r.body)).toHaveLength(2);
  });
  it('online, names no figure for a hand-over that another device of this captain made', async () => {
    const offer = board()[0]!;
    const hand = task(offer, { leg: legsOf(offer).length, end: 0 });
    answer = () => ({ calling: { record: emptyRecord, task: { rev: 1, now: hand }, board: [] } });
    const page = open(true, memoryStore(), () => 0, 12);
    page.ship.value = reading();
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    passNews({ calling: { record: { ...emptyRecord, rev: 1, xp: { trader: 1 } }, task: { rev: 2, now: null } } });
    await vi.waitFor(() => expect(page.told).toHaveLength(1));
    expect(page.told[0]!.reward!.gains[0]).toMatchObject({ kind: 'silver', what: 'The pay' });
  });

  it('online, sends a lost order again under the same number, and shows the truth after a refusal', async () => {
    const offers = board();
    const empty = { record: emptyRecord, task: noTask };
    answer = () => ({ calling: { ...empty, board: offers } });
    const page = open(true);
    page.ship.value = reading(venice.approach, { utcMs: noon + 1000 });
    await vi.waitFor(() => expect(page.loaded.value).toBe(true));
    expect(page.board.value?.offers).toEqual(offers);

    const taken: TaskState = start(noTask, offers[0]!);
    const request: CallingOrder = { action: 'take', offer: offers[0]!.key };
    answer = () => new TypeError('offline');
    expect(await page.order(request)).toBe(false);
    answer = () => ({ receipt: { purseMinor: 5 }, calling: { task: taken } });
    expect(await page.order(request)).toBe(true);
    const [lost, again] = requests.filter((r) => r.body);
    expect(again!.body).toEqual(lost!.body);
    expect(again!.body).toMatchObject({ epoch: 4, action: 'take', offer: offers[0]!.key });
    await vi.waitFor(() => expect(page.task.value.now?.key).toBe(offers[0]!.key));

    // Another tab gave it up meanwhile.
    answer = (body) =>
      body
        ? { code: 'conflict', message: 'There is nothing to decide now.' }
        : { calling: { record: emptyRecord, task: { rev: 2, now: null }, board: offers } };
    expect(await page.order({ action: 'choose', offer: offers[0]!.key, end: 1 })).toBe(false);
    expect(page.task.value).toEqual({ rev: 2, now: null });
    expect(page.failure.value).not.toBe('');
    passNews({ calling: { task: taken } });
    expect(page.task.value.now, 'an older answer that arrives late').toBeNull();
  });
});

describe('before the words are there', () => {
  let online = false;
  let tries = 0;
  const words = async <T>(whole: () => Promise<T>) => {
    if (online) return whole();
    throw Error('offline ' + ++tries);
  };
  /** The modules of the start as a page that cannot load the rest has them: one that needs the words fails here. */
  let game: Awaited<ReturnType<typeof load>>;
  async function load() {
    vi.resetModules();
    vi.doMock('./tales', (whole) => words(whole));
    vi.doMock('./callingMoments', (whole) => words(whole));
    return {
      ...(await import('../soloMend')),
      ...(await import('./useCallings')),
      ...(await import('../captainLog/pursuit')),
      ...(await import('../captainLog/soloLog')),
      ...(await import('./soloCalling')),
    };
  }
  beforeAll(async () => void (game = await load()));
  afterAll(() => {
    vi.doUnmock('./tales');
    vi.doUnmock('./callingMoments');
    vi.resetModules();
  });
  let scope: EffectScope;
  beforeEach(() => {
    scope = effectScope();
    vi.stubGlobal('window', new EventTarget());
  });
  afterEach(() => {
    scope.stop();
    vi.unstubAllGlobals();
  });
  /** A page that opens with this paper in hand, and every write to its saves. */
  function reload(offer: Offer) {
    const disk = memoryStore();
    disk.setItem(soloCallingKey, JSON.stringify({ record: emptyRecord, task: { rev: 1, now: task(offer) } }));
    const writes: [string, string][] = [];
    const store = { ...disk, setItem: (...row: [string, string]) => (writes.push(row), disk.setItem(...row)) };
    expect(game.mendSaves(store)).toEqual({ store, told: '' });
    expect(writes, 'nothing to repair').toEqual([]);
    const told: Moment[] = [];
    const at = { online: false, live: shallowRef(false), captain: null, store, docked: shallowRef(venice) };
    const page = scope.run(() =>
      game.useCallings({
        ...{ ...at, settings: memoryStore(), ship: shallowRef(reading()), firstWork: () => 0 },
        tell: (news) => told.push(...news),
      }),
    )!;
    return { store, page, told, writes };
  }
  const deedsFor = (offer: Offer) =>
    ({
      sell: [{ type: 'sale', units: 99, good: offer.good! }],
      call: [{ type: 'port', id: offer.there }],
      near: [{ type: 'port', id: offer.near! }],
      sight: [{ type: 'place', id: offer.there }],
      catch: [{ type: 'catch', units: 99 }],
      hail: [1, 2, 3].map((ship) => ({ type: 'hail', ship })),
    })[legsOf(offer)[0]!] as never[];

  it('the tracker leads on at once, and a deed moves every work on in one save', () => {
    for (const { id } of works) {
      const offer = paperOf(id);
      const { store, page, writes } = reload(offer);
      const goal = game.workPursuit(page.tracked.value!);
      expect([page.stranger.value, goal.title]).toEqual([null, workTitle(offer)]);
      expect(goal.step(reading({ x: 0, z: 0 })).text, id).not.toMatch(/undefined|[{}]/);
      for (const deed of deedsFor(offer)) {
        writes.length = 0;
        game.noteDeed(store, deed, noon, offer.there);
        // One record is one write. Of two, the journal holds both before either stands in its own place.
        const [[key, value], ...after] = writes as [[string, string], ...[string, string][]];
        expect(
          writes.map(([k]) => k),
          id,
        ).toContain(soloCallingKey);
        if (key === journalKey)
          expect(Object.keys(JSON.parse(value) as object), id).toEqual(
            expect.arrayContaining([soloLogKey, soloCallingKey]),
          );
        else expect(after, id).toEqual([]);
        if (page.task.value.now!.leg) break;
      }
      expect(readSoloCalling(store).task.now, id).toMatchObject({ key: offer.key, leg: 1 });
      expect(page.tracked.value, id).toMatchObject({ key: offer.key, leg: 1 });
      if (legsOf(offer).length === 1)
        expect(page.giver.value, id).toMatchObject({ mark: 'return', who: 'Commission agent' });
      scope.stop();
      scope = effectScope();
    }
  });

  it('a slip is asked for twice, and the next one is told once the words can be had', async () => {
    const offer = month.find((o) => legsOf(o).length === 2)!;
    const { store, page, told } = reload(offer);
    await new Promise((resolve) => setTimeout(resolve, 600));
    tries = 0;
    for (const deed of deedsFor(offer)) game.noteDeed(store, deed, noon, offer.there);
    expect(page.task.value.now!.leg).toBe(1);
    await vi.waitFor(() => expect(tries).toBeGreaterThanOrEqual(2), 5000);
    expect(told).toEqual([]);
    online = true;
    const saved = game.readSoloCalling(store);
    game.keepCalling(store, { ...saved, record: { ...emptyRecord, rev: 1, xp: { trader: 2 } } });
    await vi.waitFor(() => expect(told.map((m) => m.title)).toEqual(['Carrier']), 5000);
  });
});
