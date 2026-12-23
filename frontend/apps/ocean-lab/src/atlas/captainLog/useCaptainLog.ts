import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import type { Town } from '../chart';
import { nearestPort } from '../geography';
import { read } from '../marketRequest';
import type { Outpost } from '../outposts';
import type { Reading } from '../sailing';
import type { SoloStore } from '../soloStore';
import type { StoryNews } from '../story/serverStory';
import { trackedGoal } from './logGuide';
import { deedKey, lookout } from './lookout';
import type { LogEntry, LogState } from './logRules';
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

const chosenKey = 'maestrale.captain.log.goal.v1';
/** A sight the server did not confirm is offered again after this long. */
const AGAIN_MS = 60_000;
const RETRY_MS = 20_000;
const LOOK_MS = 1000;

/**
 * The captain's log on this page (docs/captains-log.md). Solo and as a guest the same rules write
 * it beside the purse. Online the server writes it inside the actions it runs anyway and their
 * answers carry the change: this reads the whole log once, and never says what happened.
 */
export function useCaptainLog(o: {
  online: boolean;
  /** The online captain this tab sails, when it is known. */
  captain: number | null;
  store: SoloStore;
  /** This browser's own storage, for the chosen goal and a copy of the server's log. */
  settings: SoloStore;
  ship: Ref<Reading | undefined>;
  docked: Ref<Town | Outpost | undefined>;
  /** The version of the stories this page has: they are read with the log. */
  story(): number;
}) {
  let known: ServerLog = o.online && o.captain ? cachedLog(o.settings, o.captain) : unread;
  const log = shallowRef<LogState>(o.online ? known.log : readSoloLog(o.store));
  const loaded = ref(!o.online);
  const failure = ref('');
  const news = shallowRef<readonly Moment[]>([]);
  const chosen = ref(o.settings.getItem(chosenKey));
  const goal = computed(() => trackedGoal(log.value, o.online, chosen.value));
  const offered = new Map<string, number>();
  let looking = false;
  let reading = false;
  let readAt = 0;
  let lookedAt = 0;

  function tell(next: LogState, fresh: readonly LogEntry[]) {
    if (fresh.length) news.value = [...news.value, ...moments(next, fresh)];
    log.value = next;
  }
  function keep(next: ServerLog, fresh: readonly LogEntry[]) {
    if (next.version !== known.version && o.captain) cacheLog(o.settings, o.captain, next);
    known = next;
    tell(next.log, fresh);
  }
  async function fetchLog() {
    if (!o.online || reading) return;
    reading = true;
    readAt = Date.now();
    try {
      for (let more = true; more;) {
        const query = (known.version < 0 ? '' : 'version=' + known.version + '&') + 'story=' + o.story();
        const { story, ...page } = await read<LogNews & { story?: StoryNews }>('captain/log?' + query);
        passNews({ story });
        const whole = readWhole(known, page);
        more = !!page.more;
        // What was written before this voyage is not news.
        keep(whole.known, loaded.value ? whole.fresh : []);
      }
      loaded.value = true;
      failure.value = '';
    } catch (e) {
      failure.value = e instanceof Error ? e.message : 'The log is out of reach.';
    } finally {
      reading = false;
    }
  }
  function answered(change: LogNews) {
    if (!loaded.value) return;
    const next = applyNews(known, change);
    if (next) keep(next.known, next.fresh);
    else void fetchLog();
  }

  watch(o.ship, (ship) => {
    if (!ship?.ready || ship.utcMs - lookedAt < LOOK_MS) return;
    lookedAt = ship.utcMs;
    if (!loaded.value) {
      if (Date.now() - readAt > RETRY_MS) void fetchLog();
      return;
    }
    const berth = o.docked.value && !('crew' in o.docked.value) ? o.docked.value.id : null;
    for (const deed of lookout(ship, berth, log.value)) {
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
  // The same solo voyage in another tab.
  const saved = (e: StorageEvent) => {
    if (e.key === soloLogKey) log.value = readSoloLog(o.store);
  };
  if (o.online) readNews('log', answered);
  else window.addEventListener('storage', saved);
  onScopeDispose(() => {
    stop();
    if (o.online) readNews('log', undefined);
    else window.removeEventListener('storage', saved);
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
    told: () => (news.value = news.value.slice(1)),
    choose(id: string) {
      chosen.value = id;
      o.settings.setItem(chosenKey, id);
    },
    hailed(ship: number) {
      const at = o.ship.value;
      if (!o.online && at) noteDeed(o.store, { type: 'hail', ship }, at.utcMs, nearestPort(at.pos).town.id);
    },
  };
}
export type CaptainLogBook = ReturnType<typeof useCaptainLog>;
