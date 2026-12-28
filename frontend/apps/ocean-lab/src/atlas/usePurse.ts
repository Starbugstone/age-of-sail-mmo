import { onBeforeUnmount, onMounted, ref, shallowRef, type Ref } from 'vue';
import { requestInventory, watchReplies } from './marketRequest';
import { soloInventory, soloTradeKey } from './markets';
import type { Reading } from './sailing';
import { journalKey, savedElsewhere, type SoloStore } from './soloStore';
import { useRereads } from './useRereads';

const amount = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1e12 ? value : undefined;
type Money = {
  purse?: unknown;
  purseMinor?: unknown;
  receipt?: { purseMinor?: unknown };
  balanceMinor?: unknown;
  board?: { purse?: unknown; hold?: unknown } | null;
  hold?: unknown;
};
/** Units aboard by good. */
export type Hold = Readonly<Record<string, number>>;
/** Orders that can move silver. The guns' own orders (kraken, duel) never do. */
const paid = /^(markets\/|outposts\/|bank\/|captain\/(company|calling|story\/choice)|market-notes|movement\/factions)/;

/** Orders whose answer has the purse only in the receipt, which a repeated order answers as it was. */
const receipts = /^captain\/(company|calling)$/;

/** The purse in a reply the game asked for anyway: a market or outpost board, the hold, the bank or a toll. */
export function purseIn(path: string, reply: unknown) {
  const body = (reply && typeof reply === 'object' ? reply : {}) as Money;
  if (path === 'captain/inventory') return amount(body.purse);
  if (path === 'bank' || path === 'movement/factions/toll') return amount(body.purseMinor);
  if (path === 'captain/company' || path === 'captain/calling') return amount(body.receipt?.purseMinor);
  return /^(markets|outposts)\//.test(path) ? amount(body.board?.purse) : undefined;
}

/** The hold in the same replies, where they carry it. */
export function holdIn(path: string, reply: unknown) {
  const body = (reply && typeof reply === 'object' ? reply : {}) as Money;
  const hold =
    path === 'captain/inventory' ? body.hold : /^(markets|outposts)\//.test(path) ? body.board?.hold : undefined;
  return hold && typeof hold === 'object' ? (hold as Hold) : undefined;
}
export const carries = (hold: Hold | undefined, good?: string) =>
  !!hold && (good === undefined ? Object.values(hold).some((units) => units > 0) : (hold[good] ?? 0) > 0);

/** Tells the plate when a solo rule writes the save that holds the purse. */
export function watchedStore(store: SoloStore, changed: () => void): SoloStore {
  return {
    getItem: (key) => store.getItem(key),
    setItem(key, value) {
      store.setItem(key, value);
      // A deed is saved once its journal is, also when there is no room to finish it.
      if (key === soloTradeKey || (key === journalKey && value)) changed();
    },
  };
}

/**
 * The current captain's purse and hold, for display only. Online they follow the replies that already
 * carry them, and are asked for once on joining, after an order whose reply has no purse, when
 * `refresh` is told of an event, and on returning to the tab. It is read again after
 * a failed read and after a lost answer (useRereads.ts), and there is no other timer. Solo they are read from the save after each write.
 */
export function createPurse(online: boolean, base: SoloStore, asked: ReturnType<typeof useRereads> = (read) => read()) {
  const minor = ref<number>();
  const hold = shallowRef<Hold>();
  const bankMinor = ref<number>();
  const failed = ref(false);
  let sailing = 0; // paid orders without an answer yet
  let settled = 0; // paid orders begun or answered: a page read across one may be older than it
  /** Orders without an answer: the next one there may be an old receipt, with the purse of its day. */
  const unanswered = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checkedAt = 0;

  function solo() {
    try {
      const saved = soloInventory(base);
      minor.value = amount(saved.purse);
      hold.value = saved.hold;
    } catch {
      minor.value = hold.value = undefined;
    }
    failed.value = minor.value === undefined;
  }
  async function check() {
    if (!online) return solo();
    checkedAt = Date.now();
    failed.value = false;
    failed.value = !(await asked(() =>
      requestInventory().then(
        () => true,
        () => false,
      ),
    ));
  }
  /** Several events at once make one request. */
  function refresh(delayMs = 400) {
    clearTimeout(timer);
    timer = setTimeout(() => void check(), delayMs);
  }
  function reply(path: string, order: boolean, again = false) {
    const paying = order && paid.test(path);
    if (paying) ++sailing;
    const begun = paying ? ++settled : settled;
    return (body?: unknown) => {
      if (paying) {
        --sailing;
        ++settled;
      }
      const old = (paying && body !== undefined && unanswered.delete(path)) || again;
      if (paying && body === undefined && receipts.test(path)) unanswered.add(path);
      const purse = old ? undefined : purseIn(path, body);
      if (purse !== undefined && (paying || (!sailing && begun === settled))) {
        minor.value = purse;
        hold.value = holdIn(path, body) ?? hold.value;
        failed.value = false;
        if (path === 'bank') bankMinor.value = amount((body as Money).balanceMinor);
      } else if (paying || purse !== undefined) refresh();
    };
  }
  const stop = () => clearTimeout(timer);
  const stale = () => Date.now() - checkedAt > 10_000;
  return {
    minor,
    hold,
    bankMinor,
    failed,
    refresh,
    check,
    reply,
    stale,
    stop,
    store: online ? base : watchedStore(base, solo),
  };
}

export function usePurse(
  online: boolean,
  base: SoloStore,
  ship: Readonly<Ref<Reading | undefined>>,
  live: Readonly<Ref<boolean>>,
) {
  // Also after a lost answer to a docking: it may have paid wages, and nothing else reads the purse then.
  const again = () => void purse.check();
  const asked = useRereads({ online, live, ship, known: () => !purse.failed.value, ask: again });
  const purse = createPurse(online, base, asked);
  const returned = () => {
    if (!document.hidden && purse.stale()) purse.refresh(0);
  };
  // The same solo voyage traded in another tab.
  const saved = (e: StorageEvent) => {
    if (savedElsewhere(e, soloTradeKey)) void purse.check();
  };
  onMounted(() => {
    if (online) {
      watchReplies(purse.reply);
      document.addEventListener('visibilitychange', returned);
    } else {
      void purse.check();
      window.addEventListener('storage', saved);
    }
  });
  onBeforeUnmount(() => {
    purse.stop();
    if (online) watchReplies(undefined);
    document.removeEventListener('visibilitychange', returned);
    window.removeEventListener('storage', saved);
  });
  return purse;
}
