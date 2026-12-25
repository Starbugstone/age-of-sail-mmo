import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { onLostAnswer } from '../../apiRequest';
import type { Moment } from '../captainLog/moments';
import { readNews } from '../captainLog/serverLog';
import type { Town } from '../chart';
import { towns } from '../directory';
import { soloTill } from '../markets';
import { newCommandId, OrderRefused, read } from '../marketRequest';
import type { Outpost } from '../outposts';
import type { Reading } from '../sailing';
import { twice } from '../later';
import { savedElsewhere, type SoloStore } from '../soloStore';
import { soloCallingKey } from '../company/traits';
import { silver } from '../tradeDesk';
import { understood, wantedDeeds, workTitle } from './callingGuide';
import {
  badgeOf,
  boardRank,
  emptyRecord,
  noTask,
  payFor,
  portOf,
  readBadge,
  turning,
  unchosen,
  workById,
  type CallingRecord,
  type Offer,
  type Task,
  type TaskState,
} from './callingRules';
import { onCalling, readSoloCalling } from './soloCalling';
import type { CallingOrder } from './soloOrders';

/** `calling` in the answer to an action, or `GET /api/v1/captain/calling` (docs/api.md#commissions). */
export interface CallingNews {
  readonly record?: CallingRecord;
  readonly task?: TaskState;
}
/** What draws a board on this page. Online the server does. */
export const loadBoards = () => Promise.all([import('./boards'), import('@shared/data/captain/callings/seaways.json')]);
const RETRY_MS = 20_000;
/** An order whose answer was lost is over on the server by then, whatever became of it. */
const SETTLED_MS = 5_000;
/** The paper this browser took off the tracker, so that a goal can stand there. */
const asideKey = 'maestrale.captain.calling.aside.v1';
const ranks = new Map(towns.map((t) => [t.id, t.rank]));

/**
 * Commissions and callings on this page (docs/commissions.md). Solo and as a guest the same rules
 * keep them beside the purse. Online the server decides: this reads once, reads again when a board
 * is opened, and follows the answers that change something. It never reports progress.
 */
export function useCallings(o: {
  online: boolean;
  /** Whether the shared sea answers. While it does not, nothing is read. */
  live: Readonly<Ref<boolean>>;
  store: SoloStore;
  /** This browser's own storage, for what the tracker shows. */
  settings: SoloStore;
  ship: Ref<Reading | undefined>;
  docked: Ref<Town | Outpost | undefined>;
  tell: (news: readonly Moment[]) => void;
  /** The renown for a first commission of this patron, 0 when the log has them already. */
  firstWork: (patron: string) => number;
}) {
  const own = o.online ? { record: emptyRecord, task: noTask } : readSoloCalling(o.store);
  const record = shallowRef(own.record);
  const task = shallowRef(noTask);
  /** The paper in hand when this page is too old to know its work. It can only be given up here. */
  const stranger = shallowRef<Task | null>(null);
  const hold = (next: TaskState) => {
    stranger.value = next.now && !understood(next.now) ? next.now : null;
    task.value = stranger.value ? { ...next, now: null } : next;
  };
  hold(own.task);
  const loaded = ref(!o.online);
  /** Why the last order was not done, until the next one, another port or another look at the page. */
  const refusal = ref('');
  const unread = ref('');
  const sending = ref(false);
  const aside = ref(o.settings.getItem(asideKey));
  /** The papers of one port, and until when they hang there. */
  const board = shallowRef<{ readonly port: string; readonly offers: readonly Offer[] }>();
  let retry: { key: string; id: string } | undefined;
  let reading: Promise<void> | undefined;
  /** Asked for while a read was under way: she may lie in another port by now. */
  let again = false;
  let readAt = 0;
  /** Since when something may have changed that this page never heard of. */
  let doubt = 0;
  let epoch: number | undefined;
  /** What the log will add when this paper is handed over: afterwards it has the patron. */
  let bonus = { offer: '', renown: 0 };

  const port = computed(() => (o.docked.value && !('crew' in o.docked.value) ? o.docked.value : undefined));
  const now = () => o.ship.value?.utcMs ?? Date.now();
  const forget = () => (refusal.value = '');
  watch(() => port.value?.id, forget);

  function follow(next: CallingNews) {
    const last = { record: record.value, task: task.value };
    // A slow answer must not undo what a later one said.
    if (next.record && next.record.rev > last.record.rev) record.value = next.record;
    if (next.task && next.task.rev > last.task.rev) hold(next.task);
    const now = { record: record.value, task: task.value };
    if (now.record === last.record && now.task === last.task) return;
    forget();
    if (!loaded.value) return;
    const hand = last.task.now;
    // The log may have loaded only after the order was given.
    const renown = hand && bonus.offer === hand.key ? bonus.renown || firstWork(hand) : 0;
    // The words of the slip come after the helm. The deed itself is saved already.
    twice(() => import('./callingMoments')).then(
      ({ callingMoments }) => o.tell(callingMoments(last, now, renown)),
      () => undefined,
    );
  }
  const firstWork = (offer: Offer) => o.firstWork(workById.get(offer.work)!.patron);
  async function solve(at: Town): Promise<readonly Offer[]> {
    const [{ offersAt }, { default: sea }] = await loadBoards();
    return offersAt(sea, (id) => ranks.get(id) ?? 0, null, at, now());
  }
  /** What the server or the solo save has now, with the papers of the port she lies in when it ends. */
  function fetchCallings(): Promise<void> {
    again = !!reading;
    return (reading ??= readAll());
  }
  async function readAll() {
    do {
      again = false;
      await readOnce();
    } while (again);
    reading = undefined;
  }
  async function readOnce() {
    readAt = Date.now();
    const at = port.value;
    try {
      if (o.online) {
        const { calling } = await read<{ calling: (Required<CallingNews> & { board: Offer[] }) | null }>(
          'captain/calling' + (at ? '?port=' + encodeURIComponent(at.id) : ''),
        );
        follow(calling ?? { record: emptyRecord, task: noTask });
        loaded.value = true;
        if (readAt - doubt >= SETTLED_MS) doubt = 0;
        if (at) board.value = { port: at.id, offers: (calling?.board ?? []).filter(understood) };
      } else if (at) board.value = { port: at.id, offers: await solve(at) };
      unread.value = '';
    } catch (e) {
      unread.value = e instanceof Error ? e.message : 'The board is out of reach.';
    }
  }
  /** Answers whether it was done. */
  async function order(request: CallingOrder): Promise<boolean> {
    if (sending.value) return false;
    forget();
    sending.value = true;
    const { now: hand } = task.value;
    /** What the order is about: the traits, or the commission. */
    const revOf = (at: { record: CallingRecord; task: TaskState }) =>
      (request.action === 'carry' ? at.record : at.task).rev;
    const rev = revOf({ record: record.value, task: task.value });
    // The same order after a lost answer is the same command: it is carried out once. After any change of
    // what it is about it is a new one: the same paper may have been taken again.
    const key = JSON.stringify([request, rev]);
    // The log may have the patron from the order that lost its answer.
    if (request.action === 'finish' && hand && !(retry?.key === key && bonus.renown))
      bonus = { offer: hand.key, renown: firstWork(hand) };
    try {
      if (o.online) {
        if (retry?.key !== key) retry = { key, id: newCommandId() };
        const epoch = o.ship.value?.epoch;
        if (!epoch) throw Error('Waiting for the shared sea.');
        await read('captain/calling', { ...request, commandId: retry.id, epoch });
      } else {
        const { soloCallingOrder } = await twice(() => import('./soloOrders')).catch(() => {
          throw Error('That could not be loaded. Check your connection and try again.');
        });
        // Another tab may have moved it on while that loaded.
        if (revOf(readSoloCalling(o.store)) !== rev) throw Error('The commission in hand has changed. Look again.');
        const papers = board.value?.port === port.value?.id ? board.value?.offers : undefined;
        soloCallingOrder(o.store, port.value?.id, papers ?? [], request, () => soloTill(o.store), now());
      }
      retry = undefined;
      return true;
    } catch (e) {
      const refused = e instanceof OrderRefused;
      if (refused) retry = undefined;
      // Another tab may have moved the commission on: show what is true now, and why this was refused.
      if (refused) await fetchCallings();
      refusal.value = e instanceof Error ? e.message : 'No answer. Try again.';
      return false;
    } finally {
      sending.value = false;
    }
  }

  /** What there is to do on this quay, most pressing first. */
  const quay = computed(() => {
    const at = port.value;
    const { now: hand } = task.value;
    if (!at || !loaded.value) return;
    if (hand && turning(hand)) {
      if (hand.end === null)
        return { kind: 'decide', title: 'Choose how it ends', line: workTitle(hand), act: 'Decide' } as const;
      const pay = silver(payFor(hand, hand.end, record.value)) + ' silver';
      if (portOf(hand, hand.end) === at.id)
        return {
          kind: 'over',
          title: workTitle(hand),
          line: pay + ' waits here',
          act: 'Hand it over',
          order: { action: 'finish', offer: hand.key, end: hand.end },
        } as const;
    }
    if (unchosen(record.value).length)
      return {
        kind: 'trait',
        title: 'A trait to choose',
        line: 'Your calling has taught you something',
        act: 'Choose',
      } as const;
    if (hand || stranger.value || at.rank > boardRank) return;
    return { kind: 'board', title: 'Work on the board', line: 'Captains wanted, silver paid', act: 'Read it' } as const;
  });

  watch(o.ship, (ship) => {
    if (!o.online || !o.live.value || !ship?.ready || reading) return;
    // A reconnect: the answers of the old connection may never have arrived.
    if (epoch && ship.epoch && ship.epoch !== epoch) doubt = Date.now();
    epoch = ship.epoch ?? epoch;
    if (loaded.value && !doubt) return;
    const due = Math.max(doubt && doubt + SETTLED_MS, !loaded.value || unread.value ? readAt + RETRY_MS : 0);
    if (Date.now() > due) void fetchCallings();
  });
  const stopDoubts = onLostAnswer(() => (doubt = Date.now()));
  const stop = onCalling((store, saved) => {
    if (!o.online && store === o.store) follow(saved);
  });
  // The same solo voyage in another tab.
  const saved = (e: StorageEvent) => {
    if (!savedElsewhere(e, soloCallingKey)) return;
    const now = readSoloCalling(o.store);
    record.value = now.record;
    hold(now.task);
  };
  if (o.online) readNews('calling', follow);
  else window.addEventListener('storage', saved);
  onScopeDispose(() => {
    stop();
    stopDoubts();
    if (o.online) readNews('calling', undefined);
    else window.removeEventListener('storage', saved);
  });

  return {
    record,
    task,
    stranger,
    board,
    loaded,
    failure: computed(() => refusal.value || unread.value),
    sending,
    fetchCallings,
    /** The page opens: an old reason may no longer be true. */
    look() {
      forget();
      return fetchCallings();
    },
    order,
    firstWork,
    traits: computed(() => record.value.traits),
    /** What wants the captain on the commissions page, in a few words. */
    note: computed(() => {
      const { now: hand } = task.value;
      if (hand && turning(hand) && hand.end === null) return 'A decision to make';
      return unchosen(record.value).length ? 'A trait to choose' : '';
    }),
    quay,
    /** At the helm the board calls only to a captain who has never taken a paper. */
    quayAtHelm: computed(() =>
      quay.value?.kind === 'board' && Object.keys(record.value.xp).length ? undefined : quay.value,
    ),
    /** What others call this captain, once a calling has given a title. */
    title: computed(() => readBadge(badgeOf(record.value))?.title),
    wanted: () => wantedDeeds(task.value.now),
    /** The commission on the tracker and the chart. A captain may put it aside for a goal. */
    tracked: computed(() => (task.value.now?.key === aside.value ? null : task.value.now)),
    track(shown: boolean) {
      aside.value = shown ? null : (task.value.now?.key ?? null);
      o.settings.setItem(asideKey, aside.value ?? '');
    },
  };
}
export type Callings = ReturnType<typeof useCallings>;
