import { effectScope, computed, ref, shallowRef } from 'vue';
import type { KrakenReport, MovementPlan } from '@aos/net-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyLog } from './captainLog/logRules';
import { useCompany } from './company/useCompany';
import { towns } from './directory';
import { useDuel } from './duel/useDuel';
import { neutral } from './factions';
import {
  captainLost,
  OrderRefused,
  read,
  requestMarket,
  requestSignal,
  requestTrade,
  SignInNeeded,
} from './marketRequest';
import { useKraken } from './onlineKraken/useKraken';
import { requestOutpost } from './outpostStores';
import type { Reading } from './sailing';
import { memoryStore } from './soloStore';
import { useToll } from './useToll';
import { useStories } from './story/useStories';
import type { Contact } from './traffic';
import { useFactionSignals, useFactionStanding } from './useFactionSignals';

const venice = towns.find((t) => t.name === 'Venice')!;
const refusals = [
  ['the session ended', 401, 'unauthenticated'],
  ['the pinned captain is not of this account', 409, 'captain_unknown'],
  ['the town does not know the captain', 403, 'captain_unknown'],
] as const;
const refused = (status: number, code: string) => Response.json({ error: { code, message: 'Who asks?' } }, { status });
const command = { commandId: 'c-1', epoch: 4 };

const post = vi.fn<(body: Record<string, unknown>) => Response>();
let ended = 0;
let stop = () => {};
const inScope = <T>(run: () => T) => {
  const scope = effectScope();
  stop = () => scope.stop();
  return scope.run(run)!;
};
beforeEach(() => {
  ended = 0;
  const page = new EventTarget();
  page.addEventListener('aos:unauthorized', () => ended++);
  vi.stubGlobal('window', page);
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? post(JSON.parse(init.body as string) as Record<string, unknown>) : Response.json({}),
  );
});
afterEach(() => {
  stop();
  post.mockReset();
  vi.unstubAllGlobals();
});

describe.each(refusals)('when %s (%i %s)', (_when, status, code) => {
  /** Every order of the game that keeps its command id, by the request its caller makes. */
  it.each<[string, () => Promise<unknown>]>([
    ['market', () => requestTrade('gn-1', { ...command, commodity: 'grain', units: 1, side: 'buy', maxTotal: 200 })],
    ['outpost', () => requestOutpost('fort', { ...command, commodity: 'grain', units: 1, minTotal: 200 })],
    ['shipyard', () => requestTrade('gn-1', { ...command, commodity: 'sweeps', units: 1, side: 'refit', total: 9 })],
    ['story', () => read('captain/story/choice', { ...command, encounter: 'swimmer', choice: 'haul' })],
    ['company', () => read('captain/company', { ...command, action: 'hire', officer: 'cook', fork: 0, total: 9 })],
    ['market note', () => read('market-notes', { ...command, seller: 2, offerId: 'o-1' })],
    ['signal', () => requestSignal({ ...command, sequence: 0, targetId: -1, action: 'warn' })],
    ['Kraken', () => read('movement/kraken', { ...command, id: 1, revision: 1, order: 'fire' })],
    ['duel', () => read('movement/duel', { ...command, order: 'invite', targetId: 30 })],
  ])('a %s order is not refused for good', async (_order, send) => {
    post.mockReturnValue(refused(status, code));
    const failure = await send().then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(failure).toBeInstanceOf(SignInNeeded);
    expect(failure).not.toBeInstanceOf(OrderRefused);
    expect((failure as Error).message).toBe(
      status === 401 ? 'Your session has ended. Sign in again, then repeat the same order.' : captainLost,
    );
    expect(ended).toBe(status === 401 ? 1 : 0);
  });

  /** The callers that work without a component: the player gives the same order each time. */
  const callers: Record<string, () => { order: () => Promise<unknown>; told: () => string; rejoin?: () => void }> = {
    duel() {
      const duel = useDuel(() => {});
      duel.plan({ epoch: 4, rev: 1, actorId: 29 } as MovementPlan);
      return { order: async () => duel.invite(30), told: () => duel.failure.value };
    },
    Kraken() {
      const kraken = useKraken(() => {});
      const report = { window: { startsMs: 1 }, battle: { id: 1, revision: 1, cursor: 1, status: 'fighting' } };
      kraken.sync(report as KrakenReport, 1000, { epoch: 4, rev: 1 } as MovementPlan);
      return { order: () => kraken.order('fire'), told: () => kraken.failure.value };
    },
    signal() {
      const ship = { epoch: 4, utcMs: 1e12, contacts: [] } as unknown as Reading;
      const reputation = useFactionStanding(true, memoryStore());
      reputation.update(neutral);
      const crew = { id: -1, kind: 'NPC', passage: { faction: 'Merchants' } } as unknown as Contact;
      const props = { ship, online: true, store: memoryStore(), reputation };
      const signals = inScope(() =>
        useFactionSignals(
          props,
          computed(() => crew),
          () => {},
        ),
      );
      signals.review.value = signals.offers.value[0]!.action;
      return { order: signals.send, told: () => signals.notice.value, rejoin: () => void (ship.epoch = 5) };
    },
    company() {
      const ship = shallowRef({ ready: true, epoch: 4 } as Reading);
      const company = inScope(() =>
        useCompany({
          online: true,
          live: ref(true),
          store: memoryStore(),
          ship,
          docked: shallowRef(venice),
          log: shallowRef(emptyLog()),
          logLoaded: ref(true),
          tell: () => {},
          traits: ref([]),
        }),
      );
      const hire = { action: 'hire', officer: 'supercargo', fork: 0, total: 2500 } as const;
      const rejoin = () => void (ship.value = { ...ship.value, epoch: 5 });
      return { order: () => company.order(hire), told: () => company.failure.value, rejoin };
    },
    story() {
      const ship = shallowRef({ epoch: 4 } as Reading);
      const stories = inScope(() =>
        useStories({
          online: true,
          store: memoryStore(),
          captain: null,
          settings: memoryStore(),
          reading: () => undefined,
          tell: () => {},
          ship,
          docked: shallowRef(),
          busy: () => false,
          water: () => true,
          refetch: async () => true,
          cargo: () => {},
          standing: () => {},
          fleet: () => 0,
        }),
      );
      let told = '';
      const order = () => stories.choose('swimmer', 'haul').catch((e: Error) => (told = e.message));
      return { order, told: () => told, rejoin: () => void (ship.value = { ...ship.value, epoch: 5 }) };
    },
    toll() {
      const toll = useToll();
      toll.sync({ status: 'open', targetId: -1, name: 'Gull', issuedMs: 1, deadlineMs: 9, amountMinor: 5 });
      let epoch = 4;
      return { order: () => toll.answer('pay', epoch), told: () => toll.failure.value, rejoin: () => void (epoch = 5) };
    },
  };
  it.each(Object.keys(callers))('%s: the same order goes out after the captain is back', async (name) => {
    const lost = () => {
      throw new TypeError('offline');
    };
    post.mockImplementationOnce(lost).mockReturnValueOnce(refused(status, code)).mockImplementation(lost);
    const { order, told, rejoin } = callers[name]!();
    await order();
    await order();
    expect(told()).toContain(status === 401 ? 'Sign in again' : 'Reload the game');
    expect(post, 'nothing is sent without the player').toHaveBeenCalledTimes(2);
    // The ship is back under a new lease. The server knows the order by its number and its old epoch together.
    rejoin?.();
    await order();
    const [first, ...repeats] = post.mock.calls.map(([body]) => body);
    expect(first!.commandId).toBeTypeOf('string');
    expect(repeats).toEqual([first, first]);
  });
});

it('a read says what the server said, and a real refusal still ends an order', async () => {
  vi.stubGlobal('fetch', async () => refused(401, 'unauthenticated'));
  await expect(requestMarket('gn-1')).rejects.toBeInstanceOf(OrderRefused);
  vi.stubGlobal('fetch', async () => refused(409, 'helm_required'));
  await expect(read('movement/duel', { ...command, order: 'invite', targetId: 30 })).rejects.toBeInstanceOf(
    OrderRefused,
  );
});
