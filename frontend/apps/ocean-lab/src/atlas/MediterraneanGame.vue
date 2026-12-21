<script setup lang="ts">
import { foodJournal, foodNewsKey } from './foodNews';
import { useToll } from './useToll';
import FleetBank from './FleetBank.vue';
import terms from '@shared/data/economy/factions.json';
import bank from '@shared/data/economy/bank.json';
import {
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  shallowRef,
  onMounted,
  onBeforeUnmount,
  watchEffect,
  watch,
  provide,
} from 'vue';
import type { EnvironmentState, QualityPreset, Vec2 } from '@aos/contracts';
import type { RosterEntry } from '@aos/net-sync';
import { useKraken } from './onlineKraken/useKraken';
import { strikeCall } from './onlineKraken/helm';
import KrakenHelm from './onlineKraken/KrakenHelm.vue';
import { useDuel } from './duel/useDuel';
import DuelHelm from './duel/DuelHelm.vue';
import type { OnlineAccount } from '../gameBoot';
import { loadCaptainMenu, loadGuestBanner } from '../mode';
import ShipsNearby from './ShipsNearby.vue';
import { useFactionStanding } from './useFactionSignals';
import { allowsChallenge, challengeTarget } from './encounters';
import { playerFaction } from './factions';
import { isFormControl, isTradeShortcut } from '../input';
import SeaInventory from './SeaInventory.vue';
import { appearance, dock, dockingAdvice } from './harbour';
import { mobileActions, type MobileActionKind } from './mobileActions';
import { starterLook, type CaptainLook } from '../port/appearance';
import { berth } from '../port/paths';
const ShoreVisit = defineAsyncComponent(() => import('./ShoreVisit.vue'));
import { arrivalTimes, duration } from './arrival';
import { fittingNames } from './shipyard';
import { maxHull } from './repairs';
import { canvasToWorld } from '@aos/ui';
import { sail, type Reading } from './sailing';
import { useSound } from './useSound';
import { tradeSoundKey } from './tradeSound';
import { catchLabel } from './fishCatch';
import { groundKindLabel } from './fishing';
import { browserStore, memoryStore } from './soloStore';
import { captureShot, wantsCaptureShot } from './captureShot';
import { initialGraphics, recommendGraphics, saveGraphics, type GraphicsChoice } from './graphics';
import SailingInstruments from './SailingInstruments.vue';
import MobileTools from './MobileTools.vue';
import { coordinates, draw, type Town } from './chart';
import { distance } from './geography';
import { headingDeg } from '../multiplayer/intent';
import { landmarks } from './town';
import WorldAtlas from './WorldAtlas.vue';
import { onlinePinBook, pinBookKey, soloPinBook } from './chartPins';
import {
  awaySummary,
  describe as describeMove,
  fetchMoves,
  markSeen,
  newestId,
  notices,
  reason,
  reasonLabel,
  type MarketMove,
  type Mine,
  type MovesAnswer,
} from './marketMoves';
const MarketMovesDialog = defineAsyncComponent(() => import('./MarketMovesDialog.vue'));
import {
  NAMEPLATE_FILTERS,
  NAMEPLATE_FILTER_LABELS,
  loadNameplateFilter,
  saveNameplateFilter,
  type NameplateFilter,
} from '../multiplayer/nameplates';

/**
 * The online build's player (null in the demo). A guest keeps its purse, hold and market in this
 * page only; it sails the shared sea when the server gave it a guest identity (a label).
 */
const props = defineProps<{ account?: OnlineAccount | null }>();
const params = new URLSearchParams(location.search);
const identity = props.account?.identity;
const guest = identity?.kind === 'guest';
// The shared sea: a captain in the online build (or ?mp=1 in dev), or a guest the server admitted.
const online = guest
  ? identity.label !== null
  : import.meta.env.MODE === 'online' || (import.meta.env.MODE !== 'demo' && params.get('mp') === '1');
// Server markets and weather need an account: a guest uses the local solo market.
const services = online && !guest;
// A review capture (dev server, solo) keeps everything in this page and leaves the real save alone.
const capturing = import.meta.env.DEV && wantsCaptureShot(params, online);
const store = guest || capturing ? memoryStore() : browserStore();
// Shore reports are private chart annotations. Keep shared play out of the solo save.
function journalStorage() {
  if (!services) return store;
  try {
    return identity?.kind === 'captain' ? window.sessionStorage : memoryStore();
  } catch {
    return memoryStore();
  }
}
provide(
  foodNewsKey,
  foodJournal(journalStorage(), identity?.kind === 'captain' ? 'account-' + identity.userId : 'local'),
);
// Online build only: the demo bundle never loads account code (mode.ts).
const CaptainMenu =
  props.account?.identity.kind === 'captain' && loadCaptainMenu && defineAsyncComponent(loadCaptainMenu);
const GuestBanner = guest && loadGuestBanner && defineAsyncComponent(loadGuestBanner);
// The guest warning is a band above the HUD, so it never covers a control and is never covered.
const strip = ref<HTMLElement>();
const stripHeight = ref(0);
let stripSize: ResizeObserver | undefined;
const quality = ref(initialGraphics(params.get('quality')));
const renderer = ref('');
const recommendation = computed(() => recommendGraphics(renderer.value));
const settings = ref(false);
const instruments = ref<InstanceType<typeof SailingInstruments>>();
function plotBank() {
  const bank = ship.value?.bank;
  if (!bank) return;
  if (compact.value) closeMenu();
  else instruments.value?.closeSettings();
  void game?.plot({ x: bank.x, z: bank.z });
}
function plotOffshore() {
  const bank = ship.value?.offshoreBank;
  if (!bank) return;
  if (compact.value) closeMenu();
  else instruments.value?.closeSettings();
  void game?.plot({ x: bank.x, z: bank.z });
}
const ship = shallowRef<Reading>();
const kraken = useKraken((receipt) => game?.fired(receipt));
const {
  krakenWindow,
  show: showKraken,
  report: hunt,
  trajectory: huntPlan,
  stampedMs: huntAt,
  pending: huntPending,
  failure: huntFailure,
} = kraken;
const krakenNowMs = computed(() => Math.max(ship.value?.utcMs ?? 0, huntAt.value));
const huntWarning = computed(() => strikeCall(kraken.battle.value, krakenNowMs.value));
const fightingKraken = computed(() => kraken.battle.value?.status === 'fighting' && !kraken.battle.value.result);
const duel = useDuel((report, at) => game?.duelReport(report, at));
const { report: challenge, engaged: duelling, failure: duelFailure, pending: duelPending, log: duelLog } = duel;
const duelNow = computed(() => Math.max(ship.value?.utcMs ?? 0, duel.stampedMs.value));
const sights = computed(() => duel.aim(duelNow.value, ship.value));
const tracking = ref(!matchMedia('(prefers-reduced-motion: reduce)').matches);
function toggleView() {
  tracking.value = !tracking.value;
  game?.duelCamera(tracking.value);
}
const showDuel = computed(() => {
  const d = challenge.value;
  if (!d || !duel.show.value || fightingKraken.value) return false;
  if (duelling.value) return true;
  if (demand.value || showKraken.value) return false;
  // A withdrawn or expired offer must not leave the recipient a permanent panel.
  return !d.result || !!d.startMs || d.outgoing || duelNow.value < d.resolvedMs + 15000;
});
const combatHud = computed(() => duelling.value || showKraken.value);
const { sound, soundStatus, changeSound, bindAudio } = useSound(props.account, online ? undefined : store);
// The market's trade cues follow the same mute and effects volume as the sea.
provide(tradeSoundKey, () => sound.value);
// The captain's chart pins: on the server for a signed-in captain, else beside the solo purse and hold.
provide(pinBookKey, services ? onlinePinBook() : soloPinBook(store));
const error = ref(''),
  chart = ref(false),
  hide = ref(capturing && ['0', 'false'].includes(params.get('hud') ?? ''));
const inset = ref<HTMLCanvasElement>();
const joinStatus = ref<'retrying' | 'catching_up' | null>(null);
function reload() {
  window.location.reload();
}
// "Names over ships" on the shared sea, kept in this browser (multiplayer/nameplates.ts).
const nameplates = ref<NameplateFilter>(loadNameplateFilter(browserStorage()));
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const phone = matchMedia(
  '(max-width: 720px), (max-width: 1000px) and (max-height: 520px), (pointer: coarse) and (max-width: 1100px)',
);
const compact = ref(phone.matches);
const menu = ref(false);
const helmMinimized = ref(false);
const minimized = computed(() => compact.value && helmMinimized.value && !menu.value && !combatHud.value);
const helmToggle = ref<HTMLButtonElement>();
const menuButton = ref<HTMLButtonElement>();
const tools = ref<HTMLDivElement>();
function toggleHelm() {
  game?.steer(0);
  helmMinimized.value = !helmMinimized.value;
}
async function openMenu(wind = false) {
  game?.steer(0);
  menu.value = true;
  await nextTick();
  menuButton.value?.focus({ preventScroll: true });
  if (inset.value && insetView.value && ship.value)
    draw(inset.value, insetView.value, undefined, false, ship.value, true);
  if (tools.value) tools.value.scrollTop = wind ? tools.value.scrollHeight : 0;
}
const expanded = computed(() => !compact.value || menu.value);
function resizeHud() {
  compact.value = phone.matches;
  menu.value = false;
  game?.steer(0);
}
function closeMenu() {
  menu.value = false;
  if (minimized.value) void nextTick(() => helmToggle.value?.focus({ preventScroll: true }));
  else menuButton.value?.focus({ preventScroll: true });
}
const geo = computed(() => (ship.value ? coordinates(ship.value.pos) : null));
const town = computed(() => ship.value?.nearby.town);
/**
 * While a voyage sails to the destination, the server's time to it: the server decides when the
 * ship arrives. It replaces the local estimate wherever that estimate times the destination.
 */
const voyageEta = computed(() => {
  const v = ship.value?.voyage;
  return v?.status === 'sailing' ? v.remainingSeconds : null;
});
const offlineStatus = computed(() => {
  const reading = ship.value;
  if (!services || !reading?.target || reading.following !== null || reading.paused) return '';
  if (reading.voyage?.status === 'saving') return 'Saving route…';
  switch (reading.voyage?.offlineRefusal) {
    case 'offline_encounter':
      return 'Online only · Armed challenge';
    case 'offline_pursued':
      return 'Online only · Under pursuit';
    case 'offline_hostile':
      return `Online only · Hostile within ${terms.offlineHostileKm} km`;
    case 'offline_cooldown':
      return `Online only · Wait ${terms.offlineCooldownS} s after challenge`;
  }
  return reading.voyage?.status === 'sailing' ? 'Sails offline' : 'Online only';
});
/** The helm times the active stop: the server's figure only once that stop is the destination. */
const helmEta = computed(() => (ship.value && ship.value.legs.length <= 1 ? voyageEta.value : null));
const remaining = computed(() => {
  const r = ship.value;
  if (!r?.target) return '';
  return duration(helmEta.value ?? arrivalTimes(r, [r.target])[0]!);
});
const caption = computed(() => town.value && landmarks[town.value.id]?.name);
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
let game: Awaited<ReturnType<typeof sail>> | undefined;
const range = (metres: number) => (metres < 1000 ? Math.round(metres) + ' m' : (metres / 1852).toFixed(1) + ' nm');
function graphics(adapter: string): QualityPreset {
  renderer.value = adapter;
  return quality.value === 'auto' ? recommendation.value : quality.value;
}
function changeQuality(choice: GraphicsChoice) {
  quality.value = choice;
  game?.setQuality(choice === 'auto' ? recommendation.value : choice);
  saveGraphics(choice);
}
const seaNews = ref<string[]>([]);
const docked = shallowRef<Town>(),
  ashore = shallowRef<{ bookChange?: string; town: Town; preview?: EnvironmentState }>(),
  docking = ref(false),
  dockError = ref('');
const visitors = shallowRef<RosterEntry[]>([]);
const look = shallowRef<CaptainLook>(starterLook);
function dress(next: CaptainLook) {
  look.value = next;
  game?.dress(next);
}
const inventoryOpen = ref(false);
function openInventory() {
  game?.steer(0);
  if (menu.value) closeMenu();
  inventoryOpen.value = true;
}
const contactsOpen = ref(false),
  selectedShip = ref<number | null>(null);
function selectShip(id: number | null) {
  menu.value = false;
  selectedShip.value = id;
  contactsOpen.value = true;
}
const toll = useToll(duel.pursuit);
const { demand, safe, notice: tollNotice, sending, failure } = toll;
const reputation = useFactionStanding(services, store);
watch(ship, reputation.load, { once: true });
const challenger = computed(() => {
  const standing = reputation.standing.value;
  const nearby = ship.value?.contacts;
  if (!standing || !nearby?.length || docked.value || ashore.value || !allowsChallenge(ship.value!.pos)) return;
  const flag = playerFaction(standing.reputation);
  return nearby.find((crew) => !safe.value.includes(crew.id) && challengeTarget(crew, nearby, flag) === 'you');
});
const warningUntil = ref(0);
watch(
  [() => challenger.value?.id, showDuel],
  ([id, inDuel], [previous]) => {
    // Rejoining a result can bring the old patrol back into sight. Don't
    // uncover its challenge in the spot where the captain tapped Dismiss.
    warningUntil.value =
      id && id !== previous && !inDuel && ship.value && !contactsOpen.value ? ship.value.utcMs + 8000 : 0;
  },
);
const incoming = computed(() => ship.value?.contacts.find((c) => c.hailing));
const pirates = computed(() => ship.value?.contacts.filter((c) => c.passage?.faction === 'Pirates').length ?? 0);
const shipsLabel = computed(
  () => 'Nearby ships · ' + (ship.value?.contacts.length ?? 0) + (pirates.value ? ' · Pirates ' + pirates.value : ''),
);
function rowClear() {
  menu.value = false;
  game?.recover();
}
const quickActions = computed(() =>
  compact.value && !menu.value && ship.value
    ? mobileActions(ship.value, { docked: Boolean(docked.value), docking: docking.value })
    : [],
);
function runQuickAction(kind: MobileActionKind) {
  if (kind === 'dock') {
    if (town.value) void land(town.value);
  } else if (kind === 'fish') {
    void game?.fish();
  } else {
    rowClear();
  }
}
const atHelm = () => !docked.value && !ashore.value && !docking.value;
function board() {
  if (ashore.value?.town.id === docked.value?.id) seaNews.value = [];
  ashore.value = undefined;
  game?.visit();
  canvas.focus();
}
function undock() {
  docked.value = undefined;
  menu.value = false;
  canvas.focus();
}
async function land(place: Town, preview?: EnvironmentState) {
  let bookChange: string | undefined;
  if (docking.value || !ship.value || !game) return;
  if (chart.value) toggleChart();
  menu.value = false;
  dockError.value = '';
  if (town.value?.id === place.id && !dockingAdvice(ship.value)) {
    const epoch = ship.value.epoch;
    docking.value = true;
    try {
      if (online) {
        if (!epoch) throw Error('Waiting for the shared sea.');
        bookChange = await dock(place.id, epoch);
      }
      if (epoch !== ship.value.epoch || town.value?.id !== place.id || dockingAdvice(ship.value))
        throw Error('The ship moved. Try docking again.');
      game.moor();
      helmMinimized.value = false;
      docked.value = place;
    } catch (e) {
      dockError.value = e instanceof Error ? e.message : 'Could not dock. Try again.';
      menu.value = compact.value;
      return;
    } finally {
      docking.value = false;
    }
  }
  ashore.value = { town: place, preview, bookChange };
  game.visit(online && docked.value?.id === place.id ? place.id : undefined);
  game.walk(berth);
}
watch(ship, (now, old) => {
  if (!docked.value || !now) return;
  if (
    now.epoch !== old?.epoch ||
    now.range >= 475 ||
    now.nearby.town.id !== docked.value.id ||
    now.speed >= 1 ||
    now.sails !== 'furled' ||
    now.rowing
  ) {
    board();
    undock();
    dockError.value = 'Mooring ended. Check your position and dock again.';
  }
});
function toggleChart() {
  if (!ship.value?.ready || ashore.value || docking.value || contactsOpen.value || inventoryOpen.value) return;
  menu.value = false;
  chart.value = !chart.value;
  if (!chart.value) {
    game?.abortPlot();
    canvas.focus();
  }
}
// A guest's local hold never weighs on a ship the server sails (its plans carry an empty hold).
function cargo(kg: number) {
  if (!(guest && online)) game?.cargo(kg);
}
function depart(id: string) {
  if (online || !game) return;
  undock();
  game.depart(id);
  toggleChart();
}
const insetView = computed(() => ship.value && { center: ship.value.pos, spanM: 3400, rotationRad: 0 });
async function plotInset(e: MouseEvent) {
  const el = inset.value;
  if (!el || !insetView.value) return;
  if (docked.value) undock();
  if (
    (await game?.plot(
      canvasToWorld(e.offsetX, e.offsetY, insetView.value, el.clientWidth, el.clientHeight),
      e.shiftKey,
    )) &&
    menu.value
  )
    closeMenu();
}
async function plot(p: Vec2, append = false) {
  if (docked.value) undock();
  await game?.plot(p, append);
}
function key(e: KeyboardEvent) {
  if (ashore.value || docking.value || contactsOpen.value || inventoryOpen.value) return;
  if (
    e.code === 'KeyF' &&
    duelling.value &&
    !e.defaultPrevented &&
    !e.repeat &&
    !isFormControl(e.target) &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !chart.value &&
    !menu.value &&
    !movesOpen.value &&
    !settings.value &&
    !hide.value &&
    !joinStatus.value &&
    ship.value?.ready &&
    !document.querySelector('dialog[open]')
  ) {
    e.preventDefault();
    void duel.order('fire', duelNow.value);
    return;
  }
  if (isTradeShortcut(e) && !chart.value && !settings.value && !hide.value && ship.value?.ready) {
    e.preventDefault();
    openInventory();
    return;
  }
  if (menu.value && e.code === 'Escape') {
    e.preventDefault();
    closeMenu();
    return;
  }
  const editing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (chart.value && (e.code === 'Escape' || (e.code === 'KeyM' && !editing))) {
    e.stopImmediatePropagation();
    if (!e.repeat) toggleChart();
    return;
  }
  if (e.code === 'KeyH' && !chart.value && !e.repeat) {
    menu.value = false;
    hide.value = !hide.value;
  }
}
function dismissAway() {
  game?.dismissAway();
}
/**
 * Market moves (docs/economy.md#market-moves), for a signed-in captain only: read when the game
 * opens (with the "while you were away" summary) and about once a minute while the tab is
 * visible. Never on the movement poll. Moves already in the feed when it was first read belong to
 * the summary; later ones in carried or watched goods become notices at sea.
 */
const feed = shallowRef<MovesAnswer | null>(null);
const feedError = ref('');
const awayMoves = shallowRef<readonly MarketMove[]>([]);
const movesAway = ref('');
const noticeAfter = ref<number | null>(null);
const movesOpen = ref(false);
const chartFocus = ref<string>();
const pending = computed(() =>
  feed.value && noticeAfter.value !== null ? notices(feed.value.moves, feed.value.mine, noticeAfter.value) : [],
);
const notice = computed(() => pending.value[0]);
const FEED_MS = 60_000;
let feedTimer = 0,
  lastFeed = 0;
async function refreshMoves() {
  if (!services) return;
  const first = noticeAfter.value === null;
  lastFeed = Date.now();
  try {
    const answer = await fetchMoves(first);
    feed.value = answer;
    feedError.value = '';
    if (noticeAfter.value === null) {
      noticeAfter.value = newestId(answer.moves);
      awayMoves.value = answer.mine?.away?.entries ?? [];
      movesAway.value = awaySummary(answer.mine);
    }
  } catch (e) {
    feedError.value = e instanceof Error ? e.message : 'Market moves unavailable.';
  }
}
function visibleAgain() {
  if (!document.hidden && Date.now() - lastFeed >= FEED_MS) void refreshMoves();
}
function seen(throughId: number) {
  void markSeen(throughId).catch(() => undefined);
}
function acknowledgeAway() {
  movesAway.value = '';
  seen(Math.max(newestId(awayMoves.value), newestId(feed.value?.moves ?? [])));
}
function reviewAway() {
  acknowledgeAway();
  movesOpen.value = true;
}
function dismissNotice() {
  const through = newestId(pending.value);
  if (!through) return;
  noticeAfter.value = Math.max(noticeAfter.value ?? 0, through);
  seen(through);
}
function updateMine(mine: Mine) {
  if (feed.value) feed.value = { ...feed.value, mine: { ...mine, away: feed.value.mine?.away ?? null } };
}
/** Compare course: the chart opens on the town of the move, with its sailing estimate and market. */
function compareCourse(port: string | null) {
  if (!port) return;
  movesOpen.value = false;
  menu.value = false;
  chartFocus.value = port;
  if (!chart.value) toggleChart();
}
watch(
  () => fightingKraken.value || duelling.value,
  (active) => {
    if (!active) return;
    if (chart.value) toggleChart();
    if (menu.value) closeMenu();
    contactsOpen.value = inventoryOpen.value = movesOpen.value = helmMinimized.value = hide.value = false;
    instruments.value?.closeSettings();
  },
);
watch(
  () => challenge.value?.id,
  () => {
    if (challenge.value?.outgoing && challenge.value.phase === 'invited') contactsOpen.value = false;
  },
);
watch(chart, (open) => {
  if (!open) chartFocus.value = undefined;
});
function steer(e: PointerEvent, dir: number) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  game?.steer(dir);
}
onMounted(async () => {
  phone.addEventListener('change', resizeHud);
  window.addEventListener('keydown', key);
  if (services) {
    void refreshMoves();
    feedTimer = window.setInterval(() => {
      if (!document.hidden) void refreshMoves();
    }, FEED_MS);
    document.addEventListener('visibilitychange', visibleAgain);
  }
  if (strip.value) {
    stripSize = new ResizeObserver(() => (stripHeight.value = strip.value?.offsetHeight ?? 0));
    stripSize.observe(strip.value);
  }
  try {
    const outfit = appearance(services, store).catch(() => starterLook);
    game = await sail(
      canvas,
      online,
      {
        graphics,
        bindAudio,
        kraken: kraken.sync,
        krakenPlan: kraken.plan,
        duel: duel.sync,
        duelPlan: duel.plan,
        duelImpact: duel.impact,
        standing: (value, patrol) => {
          reputation.sync(value);
          toll.sync(patrol);
        },
        visitors: (players) => (visitors.value = players),
        report: (r) => (ship.value = r),
        course: (legs, message) => {
          // Solo physics and regular HUD reports pause under the atlas.
          if (ship.value) ship.value = { ...ship.value, legs, target: legs[0] ?? null, message };
        },
        chart: () => toggleChart(),
        selectShip,
        atHelm,
        covered: () => chart.value || settings.value || inventoryOpen.value || !!ashore.value,
        hidden: () => hide.value,
        fail: (text) => (error.value = text),
        joinStatus: (value) => (joinStatus.value = value),
        nameplates: () => (hide.value ? 'off' : nameplates.value),
      },
      store,
      // Offline voyages are for registered captains; a guest's courses stay local.
      online && !guest,
      capturing ? captureShot(params, online) : null,
    );
    void outfit.then(dress);
    canvas.focus();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    console.error(e);
  }
});
watchEffect(
  () => {
    if (expanded.value && !chart.value && inset.value && insetView.value && ship.value)
      draw(inset.value, insetView.value, undefined, false, ship.value, true);
  },
  { flush: 'post' },
);
onBeforeUnmount(() => {
  phone.removeEventListener('change', resizeHud);
  window.removeEventListener('keydown', key);
  clearInterval(feedTimer);
  document.removeEventListener('visibilitychange', visibleAgain);
  stripSize?.disconnect();
  game?.dispose();
});
</script>

<template>
  <div v-if="GuestBanner" ref="strip" class="guest-strip"><GuestBanner /></div>
  <main
    class="sailing"
    :class="{ online, compact, expanded: menu, minimized, hunting: combatHud }"
    :style="GuestBanner ? { top: `calc(var(--safe-top) + ${stripHeight}px)` } : undefined"
    aria-label="Mediterranean sailing"
  >
    <div v-if="error || !ship?.ready || joinStatus" class="loading plaque">
      <div role="status">
        <template v-if="error">{{ error }}</template>
        <template v-else-if="joinStatus === 'catching_up'">Catching up on your voyage…</template>
        <template v-else-if="joinStatus === 'retrying'"
          >Could not join the shared sea. Retrying automatically.</template
        >
        <template v-else>{{ online ? 'Joining the Mediterranean…' : 'Preparing the Mediterranean…' }}</template>
      </div>
      <button v-if="joinStatus === 'retrying' || error" @click="reload">
        {{ guest ? 'Back to sign-in' : 'Reload' }}
      </button>
    </div>
    <ShoreVisit
      v-else-if="ashore && game"
      :town="ashore.town"
      :book-change="ashore.bookChange"
      :sea-news="seaNews"
      :visitors="visitors"
      :tour="ashore.town.id !== docked?.id"
      :preview-weather="ashore.preview"
      :ship="ship"
      :online="services"
      :shared-guest="guest && online"
      :store="store"
      :look="look"
      :quality="quality === 'auto' ? recommendation : quality"
      :muted="sound.muted"
      :utc-now="game.utcNow"
      @board="board"
      @cargo="cargo"
      @refit="game.refit"
      @survey="game.survey"
      @move="game.walk"
      @dress="dress"
      @mute="changeSound({ muted: !sound.muted })"
    />
    <template v-else-if="!chart && !hide">
      <div v-if="menu" class="dismiss" aria-hidden="true" @click="closeMenu"></div>
      <MobileTools
        v-if="compact"
        v-show="!minimized"
        id="ship-shortcuts"
        :docked="!!docked"
        :contacts="ship.contacts.length"
        :pirates="pirates"
        @chart="toggleChart()"
        @cargo="openInventory"
        @ships="selectShip(null)"
      >
        <button
          ref="menuButton"
          class="menu-button"
          aria-label="Sailing menu"
          aria-controls="sailing-tools"
          :aria-description="ship.message || (ship.target ? 'Pilot active' : undefined)"
          :aria-expanded="menu"
          @click="menu ? closeMenu() : openMenu()"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path
              :d="menu ? 'M5 5l14 14M19 5L5 19' : 'M3 5h18M3 12h18M3 19h18'"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
          <span v-if="ship.message" class="flag" :title="ship.message">!</span>
          <span v-else-if="ship.target" class="flag" title="Pilot active">◆</span>
          <span class="menu-title">{{ menu ? 'Close' : 'Menu' }}</span>
        </button>
      </MobileTools>
      <button
        v-if="compact && !combatHud"
        v-show="!menu"
        ref="helmToggle"
        type="button"
        class="helm-toggle"
        aria-controls="sailing-helm ship-shortcuts"
        :aria-expanded="!minimized"
        :aria-label="minimized ? 'Show command panel' : 'Minimize command panel'"
        :title="minimized ? 'Show command panel' : 'Minimize command panel'"
        :aria-description="
          minimized ? ship.message || (pirates ? shipsLabel : ship.target ? 'Pilot active' : undefined) : undefined
        "
        @click="toggleHelm"
      >
        <svg
          viewBox="0 0 32 32"
          width="32"
          height="32"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <g v-if="minimized">
            <circle cx="16" cy="16" r="10" />
            <path d="M16 2v28M2 16h28M6 6l20 20M6 26 26 6" />
            <circle cx="16" cy="16" r="3" fill="var(--sea-ink)" />
          </g>
          <path v-else d="m8 11 8 8 8-8M8 24h16" />
        </svg>
        <span v-if="minimized && (ship.message || pirates)" class="flag" aria-hidden="true">!</span>
        <span v-else-if="minimized && ship.target" class="flag" aria-hidden="true">◆</span>
      </button>
      <div id="sailing-tools" ref="tools" class="tools" :class="{ plaque: menu }">
        <section v-show="expanded" class="location plaque" :data-port="town?.id">
          <span v-if="compact" class="sea-label" role="status">{{ huntWarning || ship.seaBasin }}</span>
          <div class="town-line">
            <button
              v-if="!compact"
              class="desk-menu"
              aria-label="Sailing menu"
              aria-haspopup="dialog"
              @click="instruments?.openSettings()"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1 3h14M1 8h14M1 13h14" fill="none" stroke="currentColor" stroke-width="1.6" />
              </svg>
              Menu
            </button>
            <strong :title="ship.range > 3500 ? ship.seaBasin : town?.name">{{
              !compact && ship.range > 3500
                ? ship.seaBasin + ' · ' + town?.name + ' ' + range(ship.range)
                : town?.name + ' · ' + range(ship.range)
            }}</strong>
            <button
              v-if="!compact"
              aria-keyshortcuts="I"
              aria-haspopup="dialog"
              title="Inventory · I"
              @click="openInventory"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M2 6 10 2l8 4v9l-8 4-8-4ZM2 6l8 4 8-4m-8 4v9M6 4l8 4v4" />
              </svg>
              Inventory
            </button>
            <button
              v-if="!compact && !docked"
              class="ships"
              :aria-label="shipsLabel"
              :title="shipsLabel"
              aria-haspopup="dialog"
              @click="selectShip(null)"
            >
              <svg width="19" height="18" viewBox="0 0 20 18" aria-hidden="true">
                <path fill="currentColor" d="M9 1v10H2zm2 2 6 8h-6zM0 13h20l-4 4H4z" /></svg
              >{{ ship.contacts.length }}<span v-if="pirates" class="pirate-count">Pirates {{ pirates }}</span>
            </button>
          </div>
          <template v-if="compact">
            <span v-if="caption && ship.range < 2300">{{ caption }}</span>
            <small v-if="geo"
              >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E' }} ·
              {{ ship.phase }}</small
            >
          </template>
          <template v-if="!docked && town && ship.range < 1200">
            <small v-if="dockingAdvice(ship)">{{ dockingAdvice(ship) }}</small>
            <div v-else class="quay-actions">
              <button :disabled="docking" @click="land(town)">
                {{ docking ? 'Mooring…' : 'Dock at ' + town.name }}
              </button>
              <button v-if="ship.canRecover" :disabled="docking" @click="rowClear">Row clear of shore</button>
            </div>
          </template>
          <button v-if="compact" aria-haspopup="dialog" @click="openInventory">Inventory</button>
          <button v-if="compact && !docked" aria-haspopup="dialog" @click="selectShip(null)">{{ shipsLabel }}</button>
          <button v-if="services" class="market-moves" data-testid="market-moves" @click="movesOpen = true">
            Market moves<template v-if="pending.length"> · {{ pending.length }} new</template>
          </button>
          <template v-if="!docked">
            <button v-if="compact && !ship.anchored" @click="plotBank">
              Fishing ground · {{ range(ship.bank.range) }}
            </button>
            <button v-if="compact && !ship.anchored && ship.offshoreBank.id !== ship.bank.id" @click="plotOffshore">
              Offshore: {{ ship.offshoreBank.name }} · {{ range(ship.offshoreBank.range) }}
            </button>
            <div v-if="ship.activeGround" class="ground-banner" data-testid="active-ground">
              <strong>{{ ship.activeGround.name }} · {{ groundKindLabel(ship.activeGround.kind) }}</strong>
              <small>{{ catchLabel(ship.activeGround.kind) }}</small>
              <small v-if="ship.fishBout" class="bout-pill">Birds working · ×1.5 catch</small>
            </div>
            <small v-if="ship.fishHint">{{ ship.fishHint }}</small>
            <button
              v-if="(ship.anchored || ship.activeGround || ship.netsOut) && !ship.weighing && !duelling"
              :disabled="!ship.canFish"
              data-testid="fish-action"
              @click="game?.fish()"
            >
              {{ ship.netLabel }}
            </button>
            <small v-if="ship.netsOut && ship.activeGround?.method === 'anchor'"
              >Weighing anchor abandons the catch.</small
            >
            <small v-else-if="ship.netsOut && ship.activeGround?.method === 'hove-to'"
              >Making way or leaving the ground abandons the catch.</small
            >
            <small v-else-if="ship.netsOut && ship.activeGround?.method === 'troll'"
              >Keep sailing at 2+ kn inside the lane until haul.</small
            >
            <small
              v-if="ship.wildlifeNotice && expanded"
              class="sighting-note"
              role="status"
              data-testid="wildlife-notice"
            >
              {{ ship.wildlifeNotice.text }}
            </small>
          </template>
          <small v-if="dockError" role="alert">{{ dockError }}</small>
        </section>
        <div v-show="expanded" id="mobile-course"></div>
        <div v-show="expanded" class="map plaque" data-testid="minimap">
          <canvas
            ref="inset"
            title="Tap water to set a waypoint"
            aria-label="Set waypoint on water or open chart for keyboard navigation"
            @click="plotInset"
          ></canvas>
          <button aria-label="Open chart" @click="toggleChart()">{{ compact ? 'Open chart' : 'Chart · M' }}</button>
        </div>
        <SailingInstruments
          ref="instruments"
          :compact="compact"
          class="conditions"
          :class="{ plaque: expanded }"
          :collapsed="!expanded"
          :ship="ship"
          :online="online"
          :quality="quality"
          :sound="sound"
          :sound-status="soundStatus"
          :renderer="renderer"
          :recommendation="recommendation"
          @expand="openMenu(true)"
          @settings="settings = $event"
          @update:quality="changeQuality"
          @sound="changeSound"
        >
          <template #details>
            <div class="position">
              <strong>{{ ship.seaBasin }} · {{ town?.name }} ({{ range(ship.range) }})</strong>
              <span v-if="caption && ship.range < 2300">{{ caption }}</span>
              <small v-if="geo"
                >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E' }} ·
                {{ ship.phase }}</small
              >
              <button v-if="!docked && !ship.anchored" @click="plotBank">
                Plot fishing ground · {{ range(ship.bank.range) }}
              </button>
              <button v-if="!docked && !ship.anchored" @click="plotOffshore">
                Plot offshore: {{ ship.offshoreBank.name }} · {{ range(ship.offshoreBank.range) }}
              </button>
              <details v-if="ship.sightings.length" class="sea-log" data-testid="sea-log">
                <summary>Sea log · {{ ship.sightings.length }} species spotted</summary>
                <ul>
                  <li v-for="s in ship.sightings" :key="s.speciesId">
                    <strong>{{ s.name }}</strong> · {{ s.sea }} ({{ s.count }}×)
                  </li>
                </ul>
              </details>
            </div>
          </template>
          <CaptainMenu v-if="CaptainMenu && account" :account="account" :leave-sea="game?.leaveForSignOut" />
          <template v-if="online" #settings>
            <label for="nameplates">Names over ships</label>
            <select
              id="nameplates"
              v-model="nameplates"
              data-testid="nameplate-filter"
              @change="saveNameplateFilter(browserStorage(), nameplates)"
            >
              <option v-for="f in NAMEPLATE_FILTERS" :key="f" :value="f">{{ NAMEPLATE_FILTER_LABELS[f] }}</option>
            </select>
          </template>
        </SailingInstruments>
      </div>
      <MarketMovesDialog
        v-if="movesOpen"
        :feed="feed"
        :away="awayMoves"
        :error="feedError"
        @close="movesOpen = false"
        @compare="compareCourse"
        @mine="updateMine"
      />
      <SeaInventory
        v-if="inventoryOpen"
        :refits="ship?.refits ?? []"
        :condition="ship?.condition"
        :online="services"
        :store="store"
        @close="inventoryOpen = false"
      />
      <ShipsNearby
        v-if="contactsOpen"
        :ship="ship"
        :initial="selectedShip"
        :reputation="reputation"
        :safe="safe"
        :can-invite="!combatHud && !demand && (!challenge || !!challenge.result)"
        :inviting="duelPending === 'invite'"
        :invite-target="duel.inviteTarget.value"
        :duel-failure="duelFailure"
        :online="services"
        :guest="guest"
        :store="store"
        @invite="duel.invite"
        @pursuit="duel.pursuit"
        @news="seaNews.push($event)"
        @close="contactsOpen = false"
        @follow="game?.escort($event)"
        @stop="game?.cancel()"
      />
      <aside
        v-if="
          compact &&
          !combatHud &&
          !showDuel &&
          !menu &&
          !docked &&
          ship.wildlifeNotice &&
          !demand &&
          !incoming &&
          !tollNotice &&
          !challenger
        "
        class="wildlife-banner"
        role="status"
        data-testid="wildlife-notice"
      >
        {{ ship.wildlifeNotice.text }}
      </aside>
      <div v-if="!duelling && !showDuel" class="signals">
        <section
          v-if="demand && ship.utcMs < demand.deadlineMs && !docked && !menu"
          class="plaque hail toll"
          aria-label="Pirate toll"
        >
          <strong>{{ demand.name }} demands {{ (demand.amountMinor / 100).toFixed(2) }} silver</strong>
          <p>
            {{ Math.ceil((demand.deadlineMs - ship.utcMs) / 1000) }} s to pay or sail on. Refuse and they may give
            chase. Hull damage lasts until repaired.
          </p>
          <button :disabled="sending || !ship.epoch" @click="toll.answer('pay', ship.epoch)">Pay toll</button>
          <button :disabled="sending || !ship.epoch" @click="toll.answer('refuse', ship.epoch)">Refuse toll</button>
          <p v-if="failure" role="alert">{{ failure }}</p>
        </section>
        <section v-else-if="tollNotice && !menu && !docked" class="plaque hail toll" aria-label="Voyage log">
          <span role="status">{{ tollNotice }}</span>
          <button @click="tollNotice = ''">Dismiss</button>
        </section>
        <button v-if="incoming && !menu && !docked" class="plaque hail" @click="selectShip(incoming.id)">
          {{ incoming.name }} is hailing you
        </button>
        <button
          v-else-if="
            !demand && !tollNotice && challenger && !contactsOpen && !menu && !docked && ship.utcMs < warningUntil
          "
          class="plaque hail"
          @click="selectShip(challenger.id)"
        >
          {{ challenger.name }} challenges you
        </button>
      </div>
      <button
        v-if="!compact && ship.canRecover && !menu && !docked && dockingAdvice(ship)"
        class="plaque recover"
        @click="rowClear"
      >
        Row clear of shore
      </button>
      <div id="duel-notices"></div>
      <div class="helm-stack">
        <Teleport
          v-if="showDuel && challenge && !menu && !inventoryOpen && !contactsOpen && !settings && !movesOpen"
          to="#duel-notices"
          :disabled="duelling"
        >
          <DuelHelm
            :key="challenge.id"
            :d="challenge"
            :hud="sights"
            :compact="compact"
            :pending="duelPending"
            :failure="duelFailure"
            :now="duelNow"
            :confirmed="duel.stampedMs.value"
            :log="duelLog"
            :ratings="duel.ratings.value"
            :impacts="duel.impacts.value"
            :tracking="tracking"
            @rate="duel.rate"
            @order="duel.order($event, duelNow)"
            @dismiss="duel.dismiss"
            @camera="toggleView"
          />
        </Teleport>
        <KrakenHelm
          v-else-if="
            showKraken && hunt && huntPlan && !menu && !inventoryOpen && !contactsOpen && !settings && !movesOpen
          "
          :report="hunt"
          :plan="huntPlan"
          :now="krakenNowMs"
          :stamped="huntAt"
          :compact="compact"
          :pending="huntPending"
          :failure="huntFailure"
          @order="kraken.order"
          @dismiss="kraken.dismiss"
        />
        <div
          v-if="quickActions.length && !combatHud"
          class="quick-actions"
          role="group"
          aria-label="Available actions"
          data-testid="quick-actions"
        >
          <button
            v-for="action in quickActions"
            :key="action.kind"
            class="quick-action"
            :class="action.kind"
            :disabled="action.disabled"
            :data-testid="'quick-' + action.kind"
            @click="runQuickAction(action.kind)"
          >
            <svg
              v-if="action.kind === 'dock'"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="8" cy="3.2" r="1.4" />
              <path d="M8 4.8v8.4M5 7h6M3.5 10.5a4.5 4.5 0 0 0 9 0" />
            </svg>
            <svg
              v-else-if="action.kind === 'fish'"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M1.5 8c2.4-3.4 6.8-3.4 9.6 0-2.8 3.4-7.2 3.4-9.6 0Zm9.6 0 3.4-2.6v5.2Z" />
              <circle cx="4.8" cy="7.5" r="0.6" fill="currentColor" stroke="none" />
            </svg>
            <svg
              v-else
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 13 13 3M7.5 3H13v5.5" />
            </svg>
            <span>{{ action.label }}</span>
          </button>
        </div>
        <section v-show="!menu && !minimized" id="sailing-helm" class="helm plaque" aria-label="Helm">
          <Teleport to="#mobile-course" :disabled="!compact">
            <div v-if="ship.awayNote && !combatHud" class="away" role="status" data-testid="away-note">
              <span>{{ ship.awayNote }}</span>
              <button @click="dismissAway">Dismiss</button>
            </div>
            <div v-if="movesAway && !combatHud" class="away moves" role="status" data-testid="moves-away">
              <span>{{ movesAway }}</span>
              <button @click="reviewAway">Review</button>
              <button @click="acknowledgeAway">Dismiss</button>
            </div>
            <div v-else-if="notice && !combatHud" class="away moves" role="status" data-testid="moves-notice">
              <span
                >{{ describeMove(notice) }} · {{ reasonLabel(reason(notice, feed?.mine ?? null))
                }}<template v-if="pending.length > 1"> · {{ pending.length - 1 }} more</template></span
              >
              <button v-if="notice.port" @click="compareCourse(notice.port)">Compare course</button>
              <button @click="dismissNotice">Dismiss</button>
            </div>
            <div v-if="ship.target || ship.message" class="course">
              <template v-if="ship.target"
                ><span
                  >{{ ship.paused ? 'Paused' : ship.manual ? 'Pilot · Manual sails' : 'Pilot' }} ·
                  {{ range(distance(ship.pos, ship.target)) }}</span
                >
                <span
                  data-testid="waypoint-eta"
                  :data-source="helmEta === null ? 'estimate' : 'server'"
                  :title="
                    helmEta === null
                      ? 'Estimated real sailing time remaining with the current wind'
                      : 'Voyage time left from the server: the ship sails on while you are away'
                  "
                  >Est. {{ remaining }}</span
                >
                <small v-if="offlineStatus" data-testid="offline-status">{{ offlineStatus }}</small>
                <small v-if="ship.message">{{ ship.message }}</small></template
              >
              <template v-else>{{ ship.message }}</template>
              <button v-if="ship.target && ship.following === null" @click="game?.pause()">
                {{ ship.paused ? 'Resume' : 'Pause' }}
              </button>
              <button v-if="ship.target && ship.manual && !ship.paused" @click="game?.automatic()">Auto sails</button>
              <button @click="game?.cancel()">Cancel</button>
            </div>
          </Teleport>
          <div class="readings">
            <span data-testid="hud-speed">{{ ship.speed.toFixed(1) }} kn</span>
            <strong>{{ String(Math.round(headingDeg(ship.headingRad)) % 360).padStart(3, '0') }}°</strong>
            <span class="rig-reading">
              <small
                v-if="ship.condition && ship.condition.hull < maxHull && !combatHud"
                data-testid="hull-condition"
                title="Repairs available at the shipyard ashore"
                >Hull {{ ship.condition.hull }}</small
              >
              <span data-testid="sail-setting">{{ ship.sails }}</span>
            </span>
          </div>
          <div v-if="docked" class="berth">
            <div>
              <strong>Docked at {{ docked.name }}</strong>
              <small v-if="ship.refits?.length" class="fitted"
                >Fitted · {{ ship.refits.map((id) => fittingNames[id]).join(' · ') }}</small
              >
            </div>
            <FleetBank v-if="services && docked.rank === bank.portRank" :berth="docked.id" :epoch="ship.epoch" />
            <button @click="land(docked)">Go ashore</button><button @click="undock">Undock</button>
          </div>
          <div v-else class="orders" :inert="docking">
            <button aria-label="Steer port" @pointerdown="steer($event, -1)" @lostpointercapture="game?.steer(0)">
              {{ compact ? '‹' : '‹ A' }}
            </button>
            <button :aria-label="compact ? 'Reduce sail' : undefined" @click="game?.trim(-1)">
              <svg v-if="compact" width="31" height="24" viewBox="0 0 31 24" aria-hidden="true">
                <path d="M14 19 25 3v16ZM27 10l3 9h-3Z" fill="currentColor" />
                <path d="M1 12h10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
              <template v-else>− S</template>
            </button>
            <button :aria-label="compact ? 'Raise sail' : undefined" @click="game?.trim(1)">
              <svg v-if="compact" width="31" height="24" viewBox="0 0 31 24" aria-hidden="true">
                <path d="M14 19 25 3v16ZM27 10l3 9h-3Z" fill="currentColor" />
                <path d="M1 12h10M6 7v10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
              <template v-else>+ W</template>
            </button>
            <button :aria-pressed="ship.rowing" @click="game?.row()">Oars</button>
            <button
              v-if="(fightingKraken || duelling) && !ship.anchored"
              class="heave-to"
              title="Furl sail and ship the oars (X)"
              @click="game?.anchor()"
            >
              Heave to
            </button>
            <button v-else :disabled="ship.weighing" :aria-pressed="ship.anchored" @click="game?.anchor()">
              {{ ship.weighing ? 'Raising…' : ship.anchored ? 'Weigh' : 'Anchor' }}
            </button>
            <button aria-label="Steer starboard" @pointerdown="steer($event, 1)" @lostpointercapture="game?.steer(0)">
              {{ compact ? '›' : 'D ›' }}
            </button>
          </div>
        </section>
      </div>
    </template>
    <WorldAtlas
      v-if="chart && ship"
      class="full"
      :compact="compact"
      :ship="ship"
      :passage="ship"
      :voyage-seconds="voyageEta"
      :kraken-window="krakenWindow"
      :kraken-now-ms="krakenNowMs"
      :kraken-warning="huntWarning"
      :offline-status="offlineStatus"
      :online="services"
      :shared-sea="online"
      :store="store"
      :utc-now="game?.utcNow"
      :focus="chartFocus"
      @back="toggleChart()"
      @close="toggleChart()"
      @ashore="land"
      @depart="depart"
      @plot="plot"
      @edit="(i, original, p) => game?.edit(i, original, p)"
      @cargo="cargo"
    />
  </main>
</template>

<style scoped>
.toll {
  width: min(24rem, 92vw);
  box-sizing: border-box;
  text-align: center;
  color: #ffdf9e;
}
.toll button {
  min-height: 44px;
  margin: 0.35em;
}
.signals {
  position: absolute;
  display: grid;
  justify-items: center;
  gap: 0.4em;
  top: 12%;
  left: 50%;
  transform: translateX(-50%);
  z-index: 4;
}
.signals .plaque.hail {
  position: static;
  min-height: 44px;
}
.plaque.recover {
  top: 21%;
  left: 50%;
  transform: translateX(-50%);
  min-height: 44px;
  z-index: 4;
}
.berth {
  display: flex;
  gap: 0.45em;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
}
.berth button {
  min-height: 44px;
}
.berth .fitted {
  display: block;
  color: #ffda98;
}
.location small {
  max-width: 16em;
}

.guest-strip {
  position: fixed;
  top: var(--safe-top);
  right: var(--safe-right);
  left: var(--safe-left);
  z-index: 11;
  box-sizing: border-box;
  padding: 0.45em 0.9em;
  border-bottom: 1px solid #d5b275b3;
  background: #102633f0;
  color: #fff4d6;
  font:
    13px/1.35 system-ui,
    sans-serif;
}
.sailing {
  position: fixed;
  inset: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
  font:
    14px/1.35 system-ui,
    sans-serif;
  pointer-events: none;
  color: #fff4d6;
  font-variant-numeric: tabular-nums;
}
.tools,
#mobile-course,
.helm-stack {
  display: contents;
}
.plaque,
.full {
  position: absolute;
  pointer-events: auto;
  border: 1px solid #d5b275b3;
  border-radius: 6px;
  background: #102633e8;
  box-shadow:
    0 2px 12px #0f172540,
    inset 0 0 0 3px #142631;
  padding: 0.75em;
}
.full {
  inset: 0.65em;
  z-index: 10;
  background: #102633;
}
.loading {
  display: grid;
  justify-items: center;
  gap: 0.75em;
  width: max-content;
  max-width: calc(100% - 3em);
  text-align: center;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font:
    20px Georgia,
    serif;
}
strong {
  font:
    600 1.27em Georgia,
    serif;
  color: #ffdf9e;
}
small {
  color: #efdbb7;
}
.location,
.conditions,
.map,
.helm {
  display: grid;
  gap: 0.32em;
}
.location {
  top: 1em;
  left: 1em;
}
.position {
  display: grid;
  gap: 0.32rem;
  margin-bottom: 0.85em;
}
.sailing:not(.compact) .location {
  width: fit-content;
  max-width: min(34em, 57vw);
  padding: 0.28em 0.42em;
  font-size: 13px;
  gap: 0.24em;
}
.sailing:not(.compact) .location:has(.quay-actions + .market-moves) {
  grid-template-columns: 1fr auto;
}
.sailing:not(.compact) .location > :not(.quay-actions, .market-moves) {
  grid-column: 1 / -1;
}
.sailing:not(.compact) .location small {
  max-width: 22em;
  text-wrap: balance;
  padding: 0.1em 0.3em;
}
.sailing:not(.compact) .conditions {
  padding: 0.52em;
  font-size: 13px;
  width: 17.5em;
}
.town-line {
  display: flex;
  gap: 0.45em;
  align-items: center;
  min-width: 0;
}
.sailing:not(.compact) .town-line strong {
  font-size: 1.12em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.town-line button {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  min-height: 30px;
  padding: 0.2em 0.42em;
  border-color: #ac925e88;
}
.town-line button:not(:hover) {
  background: transparent;
}
.ships:not(:hover) .pirate-count {
  color: #ffb59e;
}
.quay-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.32em;
}
.quay-actions button {
  flex: 1 1 auto;
}
.sailing:not(.compact) .location > button,
.sailing:not(.compact) .quay-actions button {
  padding: 0.34em 0.5em;
}
.ground-banner {
  display: flex;
  flex-direction: column;
  gap: 0.15em;
  padding: 0.25em 0.45em;
  border-radius: 4px;
  background: #10323f;
  border: 1px solid #4fa9a888;
  font-size: 0.86em;
}
.bout-pill {
  color: #ffda98;
  font-weight: 600;
}
.sighting-note {
  color: #cdebe9;
  font-style: italic;
}
.sea-log {
  font-size: 0.85em;
  border-top: 1px solid #ac925e55;
  padding-top: 0.35em;
}
.sea-log ul {
  margin: 0.3em 0 0;
  padding-left: 1.1em;
}
.map {
  top: 1em;
  right: 1em;
  justify-items: center;
  overflow: hidden;
  padding: 0.45em;
}
.map canvas {
  cursor: crosshair;
  width: 10em;
  height: 7em;
  border-radius: 2px;
}
.conditions {
  bottom: 1em;
  left: 1em;
}
.helm {
  bottom: 1em;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 3em);
}
.readings,
.orders,
.course {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.32em;
}
.course {
  flex-wrap: wrap;
}
.away {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.32em;
  padding: 0.25em 0.6em;
  font-size: 0.85em;
}
.away.moves {
  flex-wrap: wrap;
  border-left: 3px solid #ffdd97;
}
.away.moves span {
  flex: 1 1 14em;
}
.readings {
  padding: 0.25em 0.6em;
}
.rig-reading {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 0.55em;
  white-space: nowrap;
}
.rig-reading small {
  color: #ffce8a;
  font-weight: 600;
}
button {
  font: inherit;
  color: #ffe4ae;
  border-radius: 4px;
  background: #1a3745;
  border: 1px solid #ac925e;
  padding: 0.45em 0.75em;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  white-space: nowrap;
}
.orders button {
  flex: 1;
  min-height: 42px;
}
button:active,
button[aria-pressed='true'] {
  color: #102633;
  background: #ffdc95;
}
@media (hover: hover) {
  button:hover {
    color: #102633;
    background: #ffdc95;
  }
}
.map:hover {
  background: #193644;
  color: #fff1d2;
}
@media (max-width: 1100px) and (min-height: 521px) {
  .sailing:not(.compact) .tools {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6em;
    padding: 1em;
  }
  .sailing:not(.compact) :is(.location, .conditions) {
    position: static;
  }
}
@media (max-width: 870px) {
  .sailing {
    font-size: 12px;
  }
  .location {
    max-width: min(16em, var(--safe-width) - 14em);
    overflow-wrap: anywhere;
  }
  .location button {
    white-space: normal;
  }
  .map canvas {
    width: 8em;
    height: 6.5em;
  }
  .online:not(.compact) .tools {
    padding-top: 3em;
  }
  .online .map {
    top: 3em;
  }
  .orders button {
    padding: 0.4em 0.5em;
  }
}
@media (min-width: 480px) and (max-height: 520px) {
  .sailing {
    font-size: 11px;
  }
  .conditions,
  .online .conditions {
    left: calc(50% + 1.65em);
    top: 1em;
    bottom: auto;
    transform: translateX(-50%);
  }
  .online .conditions {
    top: 3em;
  }
  .location {
    max-width: calc(50% - 11.5em);
  }
  .helm {
    bottom: 0.45em;
  }
  .orders button {
    min-height: 35px;
  }
  .conditions {
    padding: 0.4em;
    gap: 0;
  }
}
</style>
<style scoped src="./mobileSailing.css"></style>
<style scoped>
/* Let the ordinary helm determine the height of the hunt controls above it.
   The split thumb controls in landscape already leave room between the pods. */
.sailing.hunting:not(.compact) .helm-stack {
  position: absolute;
  inset: 0 0 14px;
  display: grid;
  grid-template-rows: 1fr auto auto;
  justify-items: center;
  gap: 6px;
}
@media (max-width: 355px) {
  .sailing.compact.hunting .orders button.heave-to {
    font-size: 12px;
    padding-inline: 1px;
  }
}
.sailing.hunting:not(.compact) .helm {
  grid-row: 3;
  position: static;
  transform: none;
  width: min(368px, 100% - 32px);
}
.sailing.hunting:not(.compact) .location,
.sailing:not(.compact):has(#duel-notices:not(:empty)) .location {
  max-width: min(34em, max(240px, 50vw - 230px));
}
@media (orientation: portrait), (max-width: 539px) {
  .sailing.compact.hunting:not(.expanded) .helm-stack {
    inset: 0 0 calc(8px + var(--sea-nav));
    transform: none;
    margin-inline: auto;
    grid-template-rows: 1fr auto auto;
    gap: 5px;
  }
  .sailing.compact.hunting .helm {
    grid-row: 3;
  }
  .sailing.compact.hunting:not(.expanded) .sea-tools {
    padding-right: 4px;
  }
}
</style>
