import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRenderer, effectScope, ref, shallowRef } from 'vue';
import { emptyRecord, noTask, start } from './calling/callingRules';
import { offersAt } from './calling/boards';
import { useCallings } from './calling/useCallings';
import { goals, renown } from './captainLog/logRules';
import { useCaptainLog } from './captainLog/useCaptainLog';
import { emptyCompany } from './company/companyRules';
import { useCompany } from './company/useCompany';
import { towns } from './directory';
import { read } from './marketRequest';
import { reading } from './readingFixture';
import type { Reading } from './sailing';
import { memoryStore } from './soloStore';
import { usePurse } from './usePurse';
import sea from '@shared/data/captain/callings/seaways.json';

const noon = Date.parse('2026-12-24T12:00Z');
const venice = towns.find((t) => t.name === 'Venice')!;
const order = { commandId: 'a', epoch: 4, amountMinor: 1 };

/** One server for every part of the page, and how it answers an order: not at all, once it has done it. */
const server = {
  up: true,
  log: { version: 1, entries: [] as unknown[], counters: {} },
  company: emptyCompany,
  task: noTask,
  purse: 500,
};
const asked: string[] = [];
const count = (path: string) => asked.filter((p) => p.startsWith(path)).length;
const ship = shallowRef<Reading>();
const live = ref(true);
/** The ship reports herself every second, as the game does. */
async function sail(seconds: number, more: Partial<Reading> = {}) {
  for (let s = 0; s < seconds; s++) {
    await vi.advanceTimersByTimeAsync(1000);
    ship.value = { ...reading(), ready: true, epoch: 4, utcMs: Date.now(), ...more };
    await vi.advanceTimersByTimeAsync(0);
  }
}
let close = () => {};
beforeEach(() => {
  vi.useFakeTimers({ now: noon });
  vi.stubGlobal('window', new EventTarget());
  Object.assign(server, { up: true, company: { ...emptyCompany, rev: 1 }, task: noTask, purse: 500 });
  asked.length = 0;
  live.value = true;
  ship.value = undefined;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') throw new TypeError('offline');
    const path = url.replace('/api/v1/', '');
    asked.push(path);
    if (!server.up) throw new TypeError('offline');
    const { log, company, task, purse } = server;
    if (path.startsWith('captain/log')) return Response.json(log);
    if (path.startsWith('captain/company')) return Response.json({ company });
    if (path.startsWith('captain/calling')) return Response.json({ calling: { record: emptyRecord, task, board: [] } });
    return Response.json({ purse, hold: {} });
  });
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('after an answer that was lost', () => {
  const offer = offersAt(sea, (id) => towns.find((t) => t.id === id)?.rank ?? 0, null, venice, noon)[0]!;
  const reads = () => ['captain/log', 'captain/calling', 'captain/company'].map(count);
  async function open() {
    const known = goals.find((g) => g.renown === 35)!;
    server.log = { version: 1, entries: [['goal', known.id, noon, null]], counters: {} };
    server.task = start(noTask, offer);
    server.company = { ...emptyCompany, rev: 1, crew: ['cook'], met: ['cook'], port: 'elsewhere' };
    const scope = effectScope();
    close = () => scope.stop();
    const page = scope.run(() => {
      const store = memoryStore();
      const at = { online: true, live, captain: 12, store, ship, docked: shallowRef(venice) };
      const book = useCaptainLog({ ...at, settings: store, story: () => 3, wanted: () => [] });
      const { tell, firstWork, log, loaded: logLoaded } = book;
      const callings = useCallings({ ...at, settings: store, tell, firstWork });
      return { log, callings, crew: useCompany({ ...at, log, logLoaded, tell, traits: callings.traits }) };
    })!;
    return page;
  }
  async function joined() {
    const page = await open();
    await sail(60);
    expect(reads(), 'each is read once, and nothing is polled').toEqual([1, 1, 1]);
    return page;
  }

  it('opens the berth that a hand-over earned', async () => {
    const { log, callings, crew } = await joined();
    expect([renown(log.value), crew.berths.value]).toEqual([35, 0]);
    server.log = { ...server.log, version: 2, entries: [...server.log.entries, ['patron', 'merchant', noon, null]] };
    server.task = { rev: 9, now: null };
    await expect(read('captain/calling', order)).rejects.toThrow();
    await sail(4);
    expect(reads(), 'the server may still be at work').toEqual([1, 1, 1]);
    await sail(60);
    expect(callings.task.value.now).toBeNull();
    expect([renown(log.value), crew.berths.value]).toEqual([40, 1]);
    expect(reads()).toEqual([2, 2, 2]);
  });
  it('shows the officers as a docking left them', async () => {
    const { crew } = await joined();
    server.company = { ...server.company, rev: 2, port: venice.id, owed: 1200, unpaid: true };
    await expect(read('movement/dock', order)).rejects.toThrow();
    await sail(10);
    expect(crew.company.value).toMatchObject({ port: venice.id, owed: 1200, unpaid: true });
  });
  it('asks nothing while the shared sea is away, then each of them once', async () => {
    await joined();
    await expect(read('movement/dock', order)).rejects.toThrow();
    live.value = server.up = false;
    await sail(120);
    expect(reads()).toEqual([1, 1, 1]);
    live.value = server.up = true;
    await sail(120, { epoch: 5 });
    expect(reads()).toEqual([2, 2, 2]);
  });
  it('does not hold up a first read, and reads once more for the doubt', async () => {
    server.up = false;
    await open();
    await sail(19);
    expect(reads()).toEqual([1, 1, 1]);
    await expect(read('movement/dock', order)).rejects.toThrow();
    server.up = true;
    await sail(3);
    expect(reads(), 'twenty seconds after the first').toEqual([2, 2, 2]);
    await sail(60);
    expect(reads()).toEqual([3, 3, 3]);
  });
  it('waits after a read that failed', async () => {
    await joined();
    await expect(read('movement/dock', order)).rejects.toThrow();
    server.up = false;
    await sail(24);
    expect(reads()).toEqual([2, 2, 2]);
    server.up = true;
    await sail(60);
    expect(reads()).toEqual([3, 3, 3]);
  });
});

describe('the purse on the plate', () => {
  async function plate() {
    vi.stubGlobal('document', new EventTarget());
    let purse!: ReturnType<typeof usePurse>;
    const page = () => {
      purse = usePurse(true, memoryStore(), ship, live);
      return () => null;
    };
    // What it draws does not matter here: only that it is on the page.
    const nodes = createRenderer<object, object>({
      createComment: () => ({}),
      insert: () => {},
      remove: () => {},
    } as never);
    const app = nodes.createApp({ setup: page });
    app.mount({});
    close = () => app.unmount();
    await purse.check();
    await sail(30);
    expect([purse.minor.value, reads()]).toEqual([500, 1]);
    return purse;
  }
  const reads = () => count('captain/inventory');

  it('is read again when its read failed, and never while the shared sea is away', async () => {
    const purse = await plate();
    // The answer to a hand-over is lost, and the one read that follows it too.
    server.up = false;
    server.purse = 900;
    await expect(read('captain/calling', order)).rejects.toThrow();
    await sail(3);
    expect([purse.minor.value, purse.failed.value, reads()]).toEqual([500, true, 2]);
    live.value = false;
    await sail(60);
    expect(reads()).toBe(2);
    live.value = server.up = true;
    await sail(60);
    expect([purse.minor.value, purse.failed.value, reads()]).toEqual([900, false, 3]);
  });
  it('is read once after a docking that paid wages and lost its answer', async () => {
    const purse = await plate();
    server.purse = 380;
    await expect(read('movement/dock', order)).rejects.toThrow();
    await sail(60);
    expect([purse.minor.value, reads()]).toEqual([380, 2]);
  });
});
