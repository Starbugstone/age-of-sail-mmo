import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import type { Town } from '../chart';
import { nearestPort } from '../geography';
import { read } from '../marketRequest';
import type { Outpost } from '../outposts';
import type { Reading } from '../sailing';
import { keepNote, memoryStore, savedElsewhere, type SoloStore } from '../soloStore';
import type { StoryNews } from '../story/serverStory';
import { rewardNotes } from '../quest/rewards';
import { useRereads } from '../useRereads';
import { trackedGoal } from './logGuide';
import { deedKey, lookout } from './lookout';
import { entryRenown, has, type LogEntry, type LogState } from './logRules';
import { moments, type Moment } from './moments';
import {
  applyNews,
  cachedLog,
  cacheLog,
  passNews,
  readNews,
  readWhole,
  unread,
  type LogNews,
  type ServerLog,
} from './serverLog';
import { noteDeed, onDeed, readSoloLog, soloLogKey } from './soloLog';

/** One choice for the whole browser, from before each captain kept their own. Still read when they have none. */
const sharedKey = 'maestrale.captain.log.goal.v1';
const chosenKey = (captain: number | null) => 'maestrale.captain.log.goal.v2.' + (captain ?? 'solo');
/** A sight the server did not confirm is offered again after this long. */
const AGAIN_MS = 60_000;
/** Reads in a row while the server's answer is older than what an action already told. */
const CATCH_UP = 3;
const LOOK_MS = 1000;

/**
 * The captain's log on this page (docs/captains-log.md). Solo and as a guest the same rules write
 * it beside the purse. Online the server writes it inside the actions it runs anyway and their
 * answers carry the change: this reads the whole log once, and never says what happened.
 */
export function useCaptainLog(o: {
  online: boolean;
  /** Whether the shared sea answers. */
  live: Readonly<Ref<boolean>>;
  /** The online captain this tab sails, when it is known. */
  captain: number | null;
  store: SoloStore;
  /** Where this browser keeps the chosen goal and a copy of the server's log. A guest's goal ends with the page. */
  settings: SoloStore;
  ship: Ref<Reading | undefined>;
  docked: Ref<Town | Outpost | undefined>;
  /** The version of the stories this page has, -1 while it misses a change: they are read with the log. */
  story(): number;
  /** What a commission in hand waits for, though it may be in the log already. */
  wanted(): readonly string[];
}) {
  let known: ServerLog = o.online && o.captain ? cachedLog(o.settings, o.captain) : unread;
  const log = shallowRef<LogState>(o.online ? known.log : readSoloLog(o.store));
  const loaded = ref(!o.online);
  const failure = ref('');
  const rewards = rewardNotes(o.online && !o.captain ? memoryStore() : o.settings, o.captain);
  /** The reward on the screen here. */
  let showing = '';
  /** What to tell, the oldest first. It begins with the rewards that a page closed on. */
  const news = shallowRef<readonly Moment[]>(rewards.read().waiting);
  const kept = shallowRef(rewards.read().kept);
  const goalKey = chosenKey(o.online ? o.captain : null);
  const chosen = ref(o.settings.getItem(goalKey) ?? o.settings.getItem(sharedKey));
  const goal = computed(() => trackedGoal(log.value, o.online, chosen.value));
  const offered = new Map<string, number>();
  let looking = false;
  let reading: Promise<boolean> | undefined;
  /** Asked for while a read was under way: what that read brings may already be old. */
  let again = false;
  /** The newest version any answer has named. A read that began before it does not hold it. */
  let newest = known.version;
  let lookedAt = 0;

  function tell(next: LogState, fresh: readonly LogEntry[]) {
    if (fresh.length) announce(moments(next, fresh, trackedGoal(next, o.online, chosen.value)?.title));
    log.value = next;
  }
  function announce(more: readonly Moment[]) {
    const fresh = rewards.add(more, o.ship.value?.utcMs ?? Date.now(), news.value);
    if (fresh.length) news.value = [...news.value, ...fresh];
    if (fresh.some((m) => m.keep)) kept.value = rewards.read().kept;
  }
  function keep(next: ServerLog, fresh: readonly LogEntry[]) {
    if (next.version !== known.version && o.captain) cacheLog(o.settings, o.captain, next);
    known = next;
    tell(next.log, fresh);
  }
  /** An answer that something newer was asked for or told since, of the log or of the stories. */
  const outdated = () => again || known.version < newest || o.story() < 0;
  /**
   * Reads what changed, and again when asked during a read. False when the newest could not be had: the
   * server was out of reach, or the last read allowed in a row was already old.
   */
  function fetchLog(): Promise<boolean> {
    if (!o.online) return Promise.resolve(true);
    again = !!reading;
    return (reading ??= asked(readLog).finally(() => (reading = undefined)));
  }
  async function readLog() {
    try {
      let behind = 0;
      for (let more = true; more;) {
        again = false;
        const had = known.version;
        const query = (known.version < 0 ? '' : 'version=' + known.version + '&') + 'story=' + o.story();
        const { story, ...page } = await read<LogNews & { story?: StoryNews }>('captain/log?' + query);
        passNews({ story });
        // The server never goes back, except when its log was made anew. The old number means nothing then,
        // and one told meanwhile may belong to the new log, so this reads once more.
        if (page.version < had) {
          newest = page.version;
          again = true;
        }
        const whole = readWhole(known, page);
        // What was written before this voyage is not news.
        keep(whole.known, loaded.value ? whole.fresh : []);
        loaded.value ||= !page.more;
        more = !!page.more || (outdated() && ++behind < CATCH_UP);
      }
      failure.value = '';
      return !outdated();
    } catch (e) {
      failure.value = e instanceof Error ? e.message : 'The log is out of reach.';
      return false;
    }
  }
  function answered(change: LogNews) {
    newest = Math.max(newest, change.version);
    // The read under way looks at the newest version when it is done.
    if (!loaded.value || reading) return;
    const next = applyNews(known, change);
    if (next) keep(next.known, next.fresh);
    else void fetchLog();
  }

  const asked = useRereads({ ...o, known: () => loaded.value && !outdated(), ask: fetchLog });
  watch(o.ship, (ship) => {
    if (!ship?.ready || ship.utcMs - lookedAt < LOOK_MS) return;
    lookedAt = ship.utcMs;
    if (!loaded.value) return;
    const berth = o.docked.value && !('crew' in o.docked.value) ? o.docked.value.id : null;
    for (const deed of lookout(ship, berth, log.value, o.wanted())) {
      if (!o.online) {
        noteDeed(o.store, deed, ship.utcMs, ship.nearby.town.id);
        continue;
      }
      const key = deedKey(deed);
      if (ship.utcMs - (offered.get(key) ?? -Infinity) < AGAIN_MS) continue;
      offered.set(key, ship.utcMs);
      looking = true;
    }
  });

  const stop = onDeed((store, next, fresh) => {
    if (!o.online && store === o.store) tell(next, fresh);
  });
  // The same captain in another tab: what it has shown is not shown again here.
  const saved = (e: StorageEvent) => {
    if (e.key === rewards.key) {
      const now = rewards.read();
      kept.value = now.kept;
      news.value = news.value.filter(({ reward: r }) => !r || r.key === showing || !now.told.includes(r.key));
    }
    if (!o.online && savedElsewhere(e, soloLogKey)) log.value = readSoloLog(o.store);
  };
  if (o.online) readNews('log', answered);
  window.addEventListener('storage', saved);
  onScopeDispose(() => {
    stop();
    if (o.online) readNews('log', undefined);
    window.removeEventListener('storage', saved);
  });

  return {
    log,
    loaded,
    failure,
    news,
    goal,
    fetchLog,
    /** Whether the next poll should ask the server's own lookout to report. */
    look: () => {
      const wanted = looking;
      looking = false;
      return wanted;
    },
    /** News from elsewhere waits its turn with the log's own. */
    tell: announce,
    /** The first news is on the screen, or a page has shown this reward itself. */
    shown(reward = news.value[0]?.reward?.key) {
      if (!reward) return;
      // A page that shows its own takes nothing off the screen.
      if (reward === news.value[0]?.reward?.key) showing = reward;
      rewards.shown(reward);
    },
    wasShown: (reward: string) => rewards.read().told.includes(reward),
    /** What finished commissions and hunts brought, the newest first. */
    kept,
    /** The renown for a first commission of this patron. */
    firstWork: (id: string) =>
      loaded.value && !has(log.value, 'patron', id) ? entryRenown({ kind: 'patron', id }) : 0,
    /** Put away, or its time is over. */
    told() {
      const [first, ...rest] = news.value;
      if (first?.reward) rewards.shown(first.reward.key);
      news.value = rest;
    },
    choose(id: string) {
      chosen.value = id;
      keepNote(o.settings, goalKey, id);
    },
    hailed(ship: number) {
      const at = o.ship.value;
      if (!o.online && at) noteDeed(o.store, { type: 'hail', ship }, at.utcMs, nearestPort(at.pos).town.id);
    },
  };
}
export type CaptainLogBook = ReturnType<typeof useCaptainLog>;
