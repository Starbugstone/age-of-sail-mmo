import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref, shallowRef, type EffectScope } from 'vue';
import { towns } from '../directory';
import { emptyLog, ranks, record, type LogState } from '../captainLog/logRules';
import type { Moment } from '../captainLog/moments';
import { passNews } from '../captainLog/serverLog';
import { readSoloLog, soloLogKey } from '../captainLog/soloLog';
import { purseIn } from '../usePurse';
import { nearestPort } from '../geography';
import { cargoCapacityKg, goodsById, landFish, soloInventory, soloMarket, soloTill, soloTradeKey } from '../markets';
import type { Reading } from '../sailing';
import { memoryStore, type SoloStore } from '../soloStore';
import { creatures } from '../captainLog/sketches';
import {
  asleep,
  emptyCompany,
  hire,
  officerById,
  officers,
  specialise,
  type Company,
  type OfficerId,
} from './companyRules';
import { ashore, closedBerths, due, growth, idle, nearestTavern, type Watch } from './duty';
import { faces } from './faces';
import { readSoloCompany, soloCompanyKey, soloDocked, soloOrder } from './soloCompany';
import { createSpeech, remark } from './speech';
import { soloCallingKey } from './traits';
import { emptyRecord } from '../calling/callingRules';
import { useCompany } from './useCompany';

const townOf = (id: string) => towns.find((t) => t.id === id)!;
const venice = townOf('gn-3164603');
const chioggia = townOf('gn-3178784');
const dubrovnik = townOf('gn-3201047');
const noon = Date.UTC(2026, 5, 21, 11);
/** Every great port called at: renown for the first two berths. */
function seasoned(store: SoloStore) {
  store.setItem(
    soloLogKey,
    JSON.stringify({
      counters: {},
      entries: towns.slice(0, 80).map((t) => ({ kind: 'port', id: t.id, at: 1, near: null })),
      hailed: [],
    }),
  );
}
const crewOf = (...ids: OfficerId[]) => ids.reduce((c, id) => hire(c, id, venice.id, 0), emptyCompany);
const watching = (more: Partial<Watch> = {}): Watch => ({
  pos: venice.approach,
  utcMs: noon,
  speed: 3,
  loadFraction: 0.4,
  refits: [],
  hands: 0,
  ...more,
});

describe('a solo voyage’s officers', () => {
  const sign = (store: SoloStore, port: typeof venice, officer: OfficerId) =>
    soloOrder(store, port, { action: 'hire', officer, fork: 0, total: 0 }, () => soloTill(store));

  it('are found by docking, signed on for silver and paid in the next port', () => {
    const store = memoryStore();
    const dock = (port: typeof venice, metres: number) =>
      soloDocked(
        store,
        port.id,
        () => metres,
        () => soloTill(store),
      );
    dock(venice, 0);
    expect(readSoloCompany(store).met).toEqual(['supercargo']);
    expect(() => sign(store, venice, 'supercargo')).toThrow(/Every berth is taken/);
    seasoned(store);
    const purse = soloInventory(store).purse;
    sign(store, venice, 'supercargo');
    expect(soloInventory(store).purse).toBe(purse - officerById.get('supercargo')!.signMinor);
    const before = soloInventory(store).purse;
    dock(venice, 0);
    expect(soloInventory(store).purse, 'no passage, no wage').toBe(before);
    dock(chioggia, 185_200);
    expect(soloInventory(store).purse).toBe(before - officerById.get('supercargo')!.wageMinor);
    dock(chioggia, 185_200);
    expect(soloInventory(store).purse).toBe(before - officerById.get('supercargo')!.wageMinor);
  });

  it('take room, bring crates and are owed their shares', () => {
    const store = memoryStore();
    seasoned(store);
    sign(store, chioggia, 'fisher');
    expect(soloInventory(store).berthKg).toBe(5000);
    landFish(store, 7);
    const company = readSoloCompany(store);
    expect(company.owed).toBe(7 * officerById.get('fisher')!.effects.crateMinor!);
    expect(company.xp.fisher).toBe(7);
    const board = soloMarket(store, chioggia, undefined, noon);
    expect(board.berthKg).toBe(5000);
    expect(board).not.toHaveProperty('haggle');
  });

  it('leave a broken save alone and start with nobody', () => {
    const store = memoryStore();
    store.setItem(soloCompanyKey, '{');
    expect(readSoloCompany(store)).toEqual(emptyCompany);
    store.setItem(soloCompanyKey, JSON.stringify({ rev: 3, crew: ['cook'], xp: { cook: 1 } }));
    expect(readSoloCompany(store)).toEqual({ ...emptyCompany, rev: 3, crew: ['cook'], xp: { cook: 1 } });
  });

  it('cannot bring their gear into a full hold, nor leave cargo without room', () => {
    const laden = (store: SoloStore, kg: number) => {
      const units = Math.floor(kg / goodsById.get('salted-fish')!.unitMassKg);
      store.setItem(soloTradeKey, JSON.stringify({ purse: 90_000, hold: { 'salted-fish': units }, markets: {} }));
    };
    const full = memoryStore();
    seasoned(full);
    laden(full, cargoCapacityKg);
    expect(() => sign(full, chioggia, 'fisher')).toThrow(/Insufficient cargo space/);
    expect(readSoloCompany(full).crew).toEqual([]);
    expect(soloInventory(full).purse).toBe(90_000);
    const stowed = memoryStore();
    seasoned(stowed);
    sign(stowed, dubrovnik, 'carpenter');
    laden(stowed, cargoCapacityKg + 1000);
    const release = { action: 'release', officer: 'carpenter', fork: 0, total: 0 } as const;
    expect(() => soloOrder(stowed, dubrovnik, release, () => soloTill(stowed))).toThrow(/Insufficient cargo space/);
    expect(readSoloCompany(stowed).crew).toEqual(['carpenter']);
  });

  it('cannot be signed on with an empty purse', () => {
    const store = memoryStore();
    seasoned(store);
    store.setItem(soloTradeKey, JSON.stringify({ purse: 10, hold: {}, markets: {} }));
    expect(() => sign(store, venice, 'supercargo')).toThrow(/silver/);
    expect(readSoloCompany(store).crew).toEqual([]);
  });
});

describe('the wardroom', () => {
  it('says why somebody does nothing', () => {
    const why = (id: OfficerId, more: Partial<Watch> = {}, guest = false, c = crewOf(id, 'gunner')) =>
      idle(c, id, watching(more), guest);
    expect(why('pilot')).toBe('');
    expect(why('pilot', { hands: 1 | asleep })).toMatch(/bunk/);
    expect(why('pilot', {}, true)).toMatch(/guest/);
    expect(why('boatswain', { hands: 1 << 3 })).toBe('');
    expect(why('boatswain', { hands: 0 })).toMatch(/past 85%/);
    expect(why('gunner', {}, false, crewOf('gunner'))).toMatch(/No guns/);
    expect(why('chaplain', { refits: ['gun-pair-1'] as unknown as Watch['refits'] })).toBe('');
    expect(why('naturalist', { speed: 7 })).toMatch(/6 kn/);
    expect(why('cartographer')).toBe('');
    expect(why('cartographer', { utcMs: Date.UTC(2026, 5, 21, 23) })).toMatch(/daylight/);
    expect(why('cook', {}, false, crewOf('cook'))).toMatch(/Nobody else/);
    expect(why('cook', {}, false, { ...crewOf('cook', 'pilot'), unpaid: true })).toMatch(/Unpaid/);
  });

  it('tells what the next payday comes to, and never adds to a debt', () => {
    const c = { ...crewOf('supercargo'), owed: 40 };
    expect(due(c, venice.pos)).toBe(40);
    expect(due(c, { x: venice.pos.x + 185_200, z: venice.pos.z })).toBe(40 + officerById.get('supercargo')!.wageMinor);
    expect(due({ ...c, unpaid: true }, { x: 0, z: 0 })).toBe(40);
    expect(due(c, { x: 1e9, z: 0 }), 'long voyages are capped').toBe(40 + 6 * officerById.get('supercargo')!.wageMinor);
  });

  it('sorts everyone else into here, known, heard of and unheard', () => {
    const log = emptyLog();
    const start = ashore(emptyCompany, log, undefined);
    expect([start.here, start.known, start.rumours]).toEqual([[], [], []]);
    expect(start.unheard).toBe(12);
    record(log, { type: 'port', id: venice.id }, noon, venice.id);
    const met: Company = { ...crewOf('fisher'), met: ['fisher', 'supercargo', 'cook'] };
    const all = ashore(met, log, venice.id);
    expect(all.here.map((o) => o.id)).toEqual(['supercargo']);
    expect(all.known.map((o) => o.id)).toEqual(['cook']);
    expect(all.rumours.length + all.unheard).toBe(9);
    expect(nearestTavern(officerById.get('supercargo')!, venice.pos)).toMatchObject({ name: 'Venice', range: 0 });
  });

  it('counts down to berths and levels', () => {
    expect(closedBerths(0)).toHaveLength(4);
    expect(closedBerths(ranks.at(-1)!.renown)).toEqual([]);
    const [novice, master] = officerById.get('fisher')!.levels;
    expect(growth({ ...crewOf('fisher'), xp: { fisher: 30 } }, 'fisher')).toMatchObject({ next: novice, share: 0.5 });
    expect(growth({ ...crewOf('fisher'), xp: { fisher: master! } }, 'fisher').next).toBeUndefined();
  });

  it('has a portrait for everyone and shares no drawing with the creatures', () => {
    expect(Object.keys(faces).sort()).toEqual(officers.map((o) => o.id).sort());
    for (const id of Object.keys(faces)) expect(Object.keys(creatures)).not.toContain(id);
  });
});

describe('what officers say', () => {
  it('is seldom, never twice running, and only from those aboard and paid', () => {
    const speech = createSpeech(() => 0);
    const c = crewOf('pilot', 'cook');
    expect(speech.say(emptyCompany, 'storm', 0)).toEqual([]);
    expect(speech.say({ ...c, unpaid: true }, 'storm', 0)).toEqual([]);
    const first = speech.say(c, 'storm', 0);
    expect(first).toHaveLength(1);
    expect(speech.say(c, 'storm', 60_000), 'somebody just spoke').toEqual([]);
    const second = speech.say(c, 'storm', 9 * 60_000);
    expect(second[0]?.face).not.toBe(first[0]!.face);
    expect(speech.say(c, 'storm', 18 * 60_000)).toEqual([]);
    expect(speech.say(c, 'storm', 60 * 60_000)[0]?.face).toBe(first[0]!.face);
    expect(remark('pilot', 'found')[0]).toMatchObject({ kind: 'officer', face: 'pilot' });
  });
});

describe('the page', () => {
  let scope: EffectScope;
  const requests: { url: string; body?: Record<string, unknown> }[] = [];
  let answer: (url: string, body?: Record<string, unknown>) => unknown;
  beforeEach(() => {
    scope = effectScope();
    requests.length = 0;
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      requests.push({ url, body });
      const reply = answer(url, body);
      if (reply instanceof Error) throw reply;
      if (reply instanceof Response) return reply;
      return new Response(JSON.stringify(reply), { headers: { 'Content-Type': 'application/json' } });
    });
  });
  afterEach(() => {
    scope.stop();
    vi.unstubAllGlobals();
  });
  const reading = (more: Partial<Reading> = {}) =>
    ({
      ready: true,
      epoch: 4,
      speed: 5,
      range: 9e5,
      seaState: 'breeze',
      phase: 'Daylight',
      utcMs: noon,
      pos: venice.approach,
      nearby: nearestPort(venice.approach),
      ...more,
    }) as unknown as Reading;
  function open(online: boolean, store = memoryStore()) {
    const told: Moment[] = [];
    const ship = shallowRef<Reading | undefined>(reading());
    const docked = shallowRef<typeof venice | undefined>(venice);
    const log = shallowRef<LogState>(readSoloLog(store));
    const page = scope.run(() =>
      useCompany({
        online,
        live: ref(online),
        store,
        ship,
        docked,
        log,
        logLoaded: ref(true),
        tell: (news) => told.push(...news),
        traits: ref([]),
      }),
    )!;
    return { ...page, told, ship, docked, log, store };
  }

  it('solo, introduces whoever waits and takes the order', async () => {
    const store = memoryStore();
    seasoned(store);
    const { arrived, order, company, told, failure } = open(false, store);
    arrived(venice, noon);
    expect(told.map((m) => m.face)).toEqual(['supercargo']);
    await order({ action: 'hire', officer: 'supercargo', fork: 0, total: 0 });
    expect(failure.value).toBe('');
    expect(company.value.crew).toEqual(['supercargo']);
    arrived(chioggia, noon);
    expect(told.map((m) => m.kind)).toEqual(['officer', 'officer', 'officer', 'wages']);
    expect(requests).toEqual([]);
  });

  it('solo, tells of no wages where only letters wait', async () => {
    const store = memoryStore();
    store.setItem(
      soloCallingKey,
      JSON.stringify({ record: { ...emptyRecord, xp: { trader: 9 }, traits: ['penfriends'] } }),
    );
    store.setItem(soloCompanyKey, JSON.stringify({ ...emptyCompany, rev: 3, port: venice.id, paid: 4000 }));
    const { arrived, company, told } = open(false, store);
    arrived(chioggia, noon);
    expect(company.value.port).toBe(chioggia.id);
    expect(told.filter((m) => m.kind === 'wages')).toEqual([]);
  });

  it('online, reads once, asks with the same order number until answered, and follows the news', async () => {
    const saved: Company = { ...crewOf('cook'), rev: 5, met: ['cook', 'supercargo'] };
    answer = () => ({ company: saved });
    const { ship, company, loaded, order, told, failure } = open(true);
    ship.value = reading({ utcMs: noon + 5000 });
    await vi.waitFor(() => expect(loaded.value).toBe(true));
    expect(company.value.crew).toEqual(['cook']);
    expect(told, 'what happened before is no news').toEqual([]);

    answer = () => new TypeError('offline');
    const request = { action: 'hire', officer: 'supercargo', fork: 0, total: 2500 } as const;
    await order(request);
    expect(failure.value).not.toBe('');
    // The first order went through and only its answer was lost: the server repeats the receipt alone.
    answer = (_url, body) =>
      body ? { receipt: { purseMinor: 7 } } : { company: { ...hire(saved, 'supercargo', venice.id, 0) } };
    await order(request);
    const [lost, again] = requests.filter((r) => r.body);
    expect(again!.body).toEqual(lost!.body);
    expect(again!.body).toMatchObject({ epoch: 4, action: 'hire', officer: 'supercargo', total: 2500 });
    expect(company.value.crew).toEqual(['cook', 'supercargo']);
    expect(told.map((m) => m.face)).toEqual(['supercargo']);

    passNews({ company: saved });
    expect(company.value.crew, 'an older answer that arrives late').toHaveLength(2);
    passNews({ company: { ...company.value, rev: 9, unpaid: true, owed: 10 } });
    await nextTick();
    expect(company.value.unpaid).toBe(true);
    expect(requests.filter((r) => !r.body)).toHaveLength(2);
  });

  it('online, asks for the crew again when a repeated order leaves it unknown', async () => {
    const saved: Company = { ...crewOf('cook'), rev: 5, met: ['cook', 'supercargo'] };
    answer = () => ({ company: saved });
    const { ship, company, loaded, order, failure } = open(true);
    ship.value = reading({ utcMs: noon + 5000 });
    await vi.waitFor(() => expect(loaded.value).toBe(true));
    const request = { action: 'hire', officer: 'supercargo', fork: 0, total: 2500 } as const;
    const aboard = { company: hire(saved, 'supercargo', venice.id, 0) };

    answer = () => new TypeError('offline');
    await order(request);
    answer = (_url, body) => (body ? { receipt: { purseMinor: 7 } } : new TypeError('offline'));
    await order(request);
    expect(failure.value).not.toBe('');
    expect(loaded.value, 'the page reads the crew again by itself').toBe(false);

    // After a new voyage began the same order is refused, although the first try went through.
    answer = () => new TypeError('offline');
    await order(request);
    const used = { error: { code: 'idempotency_conflict', message: 'Used.' } };
    answer = (_url, body) => (body ? new Response(JSON.stringify(used), { status: 409 }) : aboard);
    await order(request);
    expect(company.value.crew).toEqual(['cook', 'supercargo']);
    expect(failure.value).toBe('Used.');

    // The same, and the crew cannot be read either.
    answer = () => new TypeError('offline');
    await order(request);
    answer = (_url, body) => (body ? new Response(JSON.stringify(used), { status: 409 }) : new TypeError('offline'));
    await order(request);
    expect(loaded.value, 'after a refusal too').toBe(false);
  });

  it('reads the purse in the wardroom’s own answer', () => {
    expect(purseIn('captain/company', { receipt: { purseMinor: 77 } })).toBe(77);
    expect(purseIn('captain/company', { company: null })).toBeUndefined();
  });

  it('greets a home port once', async () => {
    const store = memoryStore();
    store.setItem(soloCompanyKey, JSON.stringify(crewOf('supercargo')));
    const { ship, docked, told } = open(false, store);
    docked.value = undefined;
    const near = (utcMs: number) => reading({ range: 1500, utcMs });
    ship.value = near(noon + 10_000);
    await nextTick();
    expect(told.map((m) => m.title)).toEqual([officerById.get('supercargo')!.lines.home]);
    ship.value = near(noon + 3_600_000);
    await nextTick();
    expect(told).toHaveLength(1);
  });

  it('keeps a chosen speciality', () => {
    const c = specialise(crewOf('pilot'), 'pilot', 1);
    expect(c.forks).toEqual({ pilot: 1 });
  });
});
