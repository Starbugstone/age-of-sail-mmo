import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import type { Moment } from '../captainLog/moments';
import { readNews } from '../captainLog/serverLog';
import type { Town } from '../chart';
import { towns } from '../directory';
import { soloTill } from '../markets';
import { growingWait } from '../growingWait';
import { newCommandId, OrderRefused, read, readAgain } from '../marketRequest';
import type { Outpost } from '../outposts';
import type { Reading } from '../sailing';
import { twice } from '../later';
import { keepNote, memoryStore, savedElsewhere, type SoloStore } from '../soloStore';
import { soloCallingKey } from '../company/traits';
import { unansweredOrders } from '../unanswered';
import { useRereads } from '../useRereads';
import { understood, wantedDeeds, workTitle } from './callingGuide';
import {
  badgeOf,
  boardRank,
  emptyRecord,
  finished,
  noTask,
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
import { inspectCalling, onCalling, readSoloCalling } from './soloCalling';
import { quayWork } from './quayWork';
import type { CallingOrder } from './soloOrders';

/** `calling` in the answer to an action, or `GET /api/v1/captain/calling` (docs/api.md#commissions). */
export interface CallingNews {
  readonly record?: CallingRecord;
  readonly task?: TaskState;
}
/** A hand-over on its way to the server, with what this page knew before it. Kept until its answer has been read. */
interface HandOver {
  readonly commandId: string;
  readonly epoch: number;
  readonly order: Extract<CallingOrder, { end: 0 | 1 }>;
  readonly last: { readonly record: CallingRecord; readonly task: TaskState };
  readonly renown: number;
}
/** What draws a board on this page. Online the server does. */
export const loadBoards = () => Promise.all([import('./boards'), import('@shared/data/captain/callings/seaways.json')]);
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
  /** The online captain this tab sails, when it is known. */
  captain: number | null;
  store: SoloStore;
  /** Where this browser keeps what the tracker shows. A guest's ends with the page. */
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
  /** The paper this captain took off the tracker, so that a goal can stand there. */
  const asideKey = 'maestrale.captain.calling.aside.v1.' + (o.captain ?? 'solo');
  const aside = ref(o.settings.getItem(asideKey));
  /** The papers of one port, and until when they hang there. */
  const board = shallowRef<{ readonly port: string; readonly offers: readonly Offer[] }>();
  let retry: { key: string; id: string } | undefined;
  const notes = o.online && !o.captain ? memoryStore() : o.settings;
  const sentKey = 'maestrale.captain.calling.sent.v1.' + (o.captain ?? 'solo');
  const orders = unansweredOrders(notes, sentKey, readable);
  let asking = false;
  /** Whether a hand-over may still wait for its answer, and when it is asked for again. */
  let owed = o.online;
  const waits = new Map<string, ReturnType<typeof growingWait>>();
  let reading: Promise<boolean> | undefined;
  /** Asked for while a read was under way: she may lie in another port by now. */
  let again = false;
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
    // The order that did it tells what it brought. Its answer can be lost, or be another page's.
    const mine = sending.value;
    // The words of the slip come after the helm. The deed itself is saved already.
    void words().then(
      ({ grown, handedOver, legMoments, paidMoment }) => {
        o.tell(legMoments(last, now));
        if (mine) return;
        const over = handedOver(last, now);
        if (!over) o.tell(grown(last, now));
        else if (orders.all().some((note) => note.last.task.now!.key === hand!.key)) {
          owed = true;
          void settle();
        } else o.tell([paidMoment(last, now, over, { renown })]);
      },
      () => undefined,
    );
  }
  const words = () => twice(() => import('./callingMoments'));
  /** Tells what a hand-over brought, and only then forgets the order that asks for it again. */
  async function tellPaid(
    { commandId, last, order, renown }: Omit<HandOver, 'commandId' | 'epoch'> & { commandId?: string },
    silverMinor?: number,
  ) {
    const { paidMoment } = await words();
    const hand = { ...last.task.now!, end: order.end };
    // After further changes the record no longer says what this one brought: the rules do.
    const next = task.value.rev === last.task.rev + 1 ? record.value : finished(last.record, hand, hand.end, 0);
    o.tell([paidMoment(last, { record: next, task: task.value }, hand, { silverMinor, renown })]);
    if (commandId) orders.drop(commandId);
  }
  function readable(saved: unknown): HandOver | undefined {
    const note = saved as HandOver | null;
    if (!note?.commandId || note.order?.action !== 'finish' || !note.last?.record || !note.last.task) return undefined;
    const { save, lost } = inspectCalling(JSON.stringify(note.last));
    const { now } = save.task;
    return !lost.length && now && understood(now)
      ? { ...note, renown: Number(note.renown) || 0, last: save }
      : undefined;
  }
  /**
   * The hand-over was settled and its answer never got here: a lost connection or a reload. The same order
   * is answered again with the same receipt and pays nothing twice, so the figures are the settled ones.
   */
  async function settle() {
    if (!owed || asking || sending.value) return;
    const waiting = orders.all();
    if (!waiting.length) return void (owed = false);
    const note = waiting.find(({ commandId, last }) => {
      if (task.value.now?.key === last.task.now!.key) return false;
      if (!waits.has(commandId)) waits.set(commandId, growingWait());
      return waits.get(commandId)!.over(Date.now());
    });
    if (!note) return;
    asking = true;
    waits.get(note.commandId)!.begin(Date.now());
    const { commandId, epoch, order } = note;
    try {
      const { receipt } = await readAgain<{ receipt: { total: number } }>('captain/calling', {
        ...order,
        commandId,
        epoch,
      });
      await tellPaid(note, receipt.total);
    } catch (e) {
      // It never arrived: the paper went another way.
      if (e instanceof OrderRefused) orders.drop(commandId);
    } finally {
      asking = false;
    }
  }
  /** What another tab saved for this voyage. */
  function reread() {
    const now = readSoloCalling(o.store);
    record.value = now.record;
    hold(now.task);
  }
  const firstWork = (offer: Offer) => o.firstWork(workById.get(offer.work)!.patron);
  async function solve(at: Town): Promise<readonly Offer[]> {
    const [{ offersAt }, { default: sea }] = await loadBoards();
    return offersAt(sea, (id) => ranks.get(id) ?? 0, null, at, now());
  }
  /** What the server or the solo save has now, with the papers of the port she lies in when it ends. */
  function fetchCallings(): Promise<boolean> {
    again = !!reading;
    return (reading ??= asked(readAll).finally(() => (reading = undefined)));
  }
  async function readAll() {
    let had: boolean;
    do {
      again = false;
      had = await readOnce();
    } while (again);
    return had;
  }
  async function readOnce() {
    const at = port.value;
    try {
      if (o.online) {
        const { calling } = await read<{ calling: (Required<CallingNews> & { board: Offer[] }) | null }>(
          'captain/calling' + (at ? '?port=' + encodeURIComponent(at.id) : ''),
        );
        follow(calling ?? { record: emptyRecord, task: noTask });
        loaded.value = true;
        if (at) board.value = { port: at.id, offers: (calling?.board ?? []).filter(understood) };
        void settle();
      } else if (at) board.value = { port: at.id, offers: await solve(at) };
      unread.value = '';
      return true;
    } catch (e) {
      unread.value = e instanceof Error ? e.message : 'The board is out of reach.';
      return false;
    }
  }
  /** Answers whether it was done. */
  async function order(request: CallingOrder): Promise<boolean> {
    if (sending.value) return false;
    forget();
    sending.value = true;
    const { now: hand } = task.value;
    /** Of what the order is about: the traits, or the commission. */
    const { rev } = request.action === 'carry' ? record.value : task.value;
    // The same order after a lost answer is the same command: it is carried out once. After any change of
    // what it is about it is a new one: the same paper may have been taken again.
    const key = JSON.stringify([request, rev]);
    // The log may have the patron from the order that lost its answer.
    if (request.action === 'finish' && hand && !(retry?.key === key && bonus.renown))
      bonus = { offer: hand.key, renown: firstWork(hand) };
    const last = { record: record.value, task: task.value };
    let silverMinor: number;
    let commandId: string | undefined;
    try {
      if (o.online) {
        if (retry?.key !== key) retry = { key, id: newCommandId() };
        const epoch = o.ship.value?.epoch;
        if (!epoch) throw Error('Waiting for the shared sea.');
        commandId = retry.id;
        if (request.action === 'finish') {
          owed = true;
          waits.delete(commandId);
          orders.keep({ commandId, epoch, order: request, last, renown: bonus.renown });
        }
        const { receipt } = await read<{ receipt: { total?: number } }>('captain/calling', {
          ...request,
          commandId,
          epoch,
        });
        silverMinor = receipt.total ?? 0;
      } else {
        // With the words that tell of it, so that nothing is paid in silence.
        const [{ soloCallingOrder }] = await Promise.all([twice(() => import('./soloOrders')), words()]).catch(() => {
          throw Error('That could not be loaded. Check your connection and try again.');
        });
        const papers = board.value?.port === port.value?.id ? board.value?.offers : undefined;
        silverMinor = soloCallingOrder(
          o.store,
          port.value?.id,
          papers ?? [],
          request,
          rev,
          () => soloTill(o.store),
          now(),
        );
      }
      retry = undefined;
      if (request.action === 'finish') {
        // The log may have loaded only after the order was given.
        const renown = hand ? bonus.renown || firstWork(hand) : 0;
        // Without its words the order stays, and is told when they load.
        if (hand) {
          asking = true;
          void tellPaid({ commandId, last, order: request, renown }, silverMinor)
            .catch(() => undefined)
            .finally(() => (asking = false));
        }
      }
      return true;
    } catch (e) {
      const refused = e instanceof OrderRefused;
      if (refused) retry = undefined;
      if (refused && commandId) orders.drop(commandId);
      // Another tab may have moved the commission on: show what is true now, and why this was refused.
      if (refused) await fetchCallings();
      if (!o.online) reread();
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
      if (portOf(hand, hand.end) === at.id)
        return {
          kind: 'over',
          title: workTitle(hand),
          line: 'Your pay is ready',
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

  if (o.online)
    watch(o.ship, (ship) => {
      if (ship?.ready && o.live.value && loaded.value) void settle();
    });
  const asked = useRereads({ ...o, known: () => loaded.value, ask: fetchCallings });
  const stop = onCalling((store, saved) => {
    if (!o.online && store === o.store) follow(saved);
  });
  // The same solo voyage in another tab.
  const saved = (e: StorageEvent) => {
    if (savedElsewhere(e, soloCallingKey)) reread();
  };
  if (o.online) readNews('calling', follow);
  else window.addEventListener('storage', saved);
  onScopeDispose(() => {
    stop();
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
    giver: quayWork(quay, task),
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
      keepNote(o.settings, asideKey, aside.value ?? '');
    },
  };
}
export type Callings = ReturnType<typeof useCallings>;
