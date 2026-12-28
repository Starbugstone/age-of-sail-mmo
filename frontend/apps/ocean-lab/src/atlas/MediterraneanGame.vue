<script setup lang="ts">
import { foodJournal, foodNewsKey } from './foodNews';
import { useChallengeWarning, useToll } from './useToll';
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
  type Component,
} from 'vue';
import type { EnvironmentState, QualityPreset, Vec2 } from '@aos/contracts';
import type { RosterEntry } from '@aos/net-sync';
import { useKraken } from './onlineKraken/useKraken';
import { strikeCall } from './onlineKraken/helm';
import { huntPrize } from './onlineKraken/huntPrize';
import KrakenHelm from './onlineKraken/KrakenHelm.vue';
import { useDuel } from './duel/useDuel';
import DuelHelm from './duel/DuelHelm.vue';
import type { OnlineAccount } from '../gameBoot';
import { loadCaptainMenu, loadGuestBanner } from '../mode';
import { useFactionStanding } from './useFactionSignals';
import FleetStanding from './FleetStanding.vue';
import { carries, usePurse } from './usePurse';
import { allowsChallenge, challengeTarget } from './encounters';
import { playerFaction } from './factions';
import { isFormControl, isTradeShortcut, pressed } from '../input';
import { appearance, dock, dockingAdvice } from './harbour';
import { helm, unconfirmed } from './marketRequest';
import { bankDoor } from './bankDoor';
import { renewBerth } from './berth';
import { outpostNear, outpostRange, outpostRangeM, type Outpost } from './outposts';
import { createOutpostBook, outpostBookKey } from './outpostStores';
import { portRange as range } from './portSearch';
import { helmSlip, quayAdvice, type HelmActionKind } from './helmActions';
import { useSeaFlow } from './useSeaFlow';
import { inTime, useVeil } from './useVeil';
import VoyageHint from './VoyageHint.vue';
import { boundFor, remainingM } from './bound';
import { learnPrices } from './soloBook';
import { starterLook, type CaptainLook } from '../port/appearance';
import { berth } from '../port/paths';
const loadShore = () => twice(() => import('./ShoreVisit.vue'));
const ShoreVisit = defineAsyncComponent(loadShore);
const loadAtlas = () => twice(() => import('./WorldAtlas.vue'));
const WorldAtlas = defineAsyncComponent(loadAtlas);
const loadBank = () => twice(() => import('./FleetBank.vue'));
const FleetBank = defineAsyncComponent(loadBank);
const TavernTable = defineAsyncComponent(() => twice(() => import('./company/TavernTable.vue')));
import { arrivalTimes, duration } from './arrival';
import { fittingNames } from './shipyard';
import { maxHull } from './repairs';
import { canvasToWorld } from '@aos/ui';
import type { sail, Reading } from './sailing';
import { useSound } from './useSound';
import { tradeSoundKey } from './tradeSound';
import { catchLabel } from './fishCatch';
import { groundKindLabel } from './fishing';
import { mendSaves } from './soloMend';
import { browserStore, memoryStore, notesStore } from './soloStore';
import { captureShot, wantsCaptureShot } from './captureShot';
import { initialGraphics, recommendGraphics, saveGraphics, type GraphicsChoice } from './graphics';
import SailingInstruments from './SailingInstruments.vue';
import MobileTools from './MobileTools.vue';
import SeaToolbar from './SeaToolbar.vue';
import { UiIcon, type IconName } from '@aos/ui';
import CaptainPlate from './CaptainPlate.vue';
import LoadingScreen from './LoadingScreen.vue';
import SeaBanner from './SeaBanner.vue';
import TargetFrame from './TargetFrame.vue';
import {
  type Announcement,
  createCrisisNews,
  createDiscoveries,
  createLandfall,
  portAnnouncement,
  reckoning,
} from './announcements';
import { crewWatch } from './crewWatch';
import TownPin from './TownPin.vue';
import { useCaptainLog } from './captainLog/useCaptainLog';
import { useStories, type Call } from './story/useStories';
import type { Marked } from './story/seaMark';
import { onePerPort, portMarks, type QuestPin } from './quest/questPins';
import { workTitle } from './calling/callingGuide';
import { portOf, turning } from './calling/callingRules';
import QuestTracker from './captainLog/QuestTracker.vue';
import { goalPursuit, workPursuit } from './captainLog/pursuit';
import { loadBoards, useCallings } from './calling/useCallings';
import type { LogPage } from './captainLog/logPages';
import { has } from './captainLog/logRules';
import { firstTradeKey } from './tradeDesk';
import { cargoPlanKey, useCargoPlan } from './cargoPlan';
import { useCompany } from './company/useCompany';
import { crisisKey, useCrisis } from './crisis/useCrisis';
import { crisisRibbon } from './crisis/crisisWords';
import { towns } from './directory';
import { mayChoose, spaceKg, type OfficerId } from './company/companyRules';
import { coordinates, drawInset, waterfront, type Town } from './chart';
import { useHeight } from './useHeight';
import { useLateChart } from './useLateChart';
import { distance } from './geography';
import { idle, loadLater, twice } from './later';
import { lateSlip, lateWindow } from './lateWindow';
import { headingDeg } from '../multiplayer/intent';
import { landmarks } from './town';
import { onlinePinBook, pinBookKey, soloPinBook } from './chartPins';
const StoryCall = defineAsyncComponent(() => twice(() => import('./story/StoryCall.vue')));
const CrisisCall = defineAsyncComponent(() => twice(() => import('./crisis/CrisisCall.vue')));
const WorkCall = defineAsyncComponent(() => twice(() => import('./calling/WorkCall.vue')));
// Other news waits for the slips, so they go when they cannot be shown. A late one blocks no key and is still told.
const LogMoment = lateSlip(
  () => import('./captainLog/LogMoment.vue'),
  () => (logNews.value = []),
);
/** A window that says so when it cannot open. */
const helmWindow = <T extends Component>(part: string, load: () => Promise<{ default: T }>, close: () => void) =>
  lateWindow(load, () => {
    close();
    lateChart.failed(part);
  });
const StoryScene = helmWindow(
  'story',
  () => import('./story/StoryScene.vue'),
  () => (story.value = undefined),
);
const CaptainLog = helmWindow(
  'log',
  () => import('./captainLog/CaptainLog.vue'),
  () => (logOpen.value = false),
);
const ShipsNearby = helmWindow(
  'list of ships',
  () => import('./ShipsNearby.vue'),
  () => (contactsOpen.value = false),
);
const SeaInventory = helmWindow(
  'cargo list',
  () => import('./SeaInventory.vue'),
  () => (inventoryOpen.value = false),
);
const MarketBookDialog = helmWindow(
  'market book',
  () => import('./MarketBookDialog.vue'),
  () => (bookOpen.value = false),
);
const CrisisWindow = helmWindow(
  'news of that town',
  () => import('./crisis/CrisisWindow.vue'),
  () => (crisisOpen.value = false),
);
const OutpostVisit = helmWindow(
  'provisions list',
  () => import('./OutpostVisit.vue'),
  () => (provisions.value = false),
);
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
const saves = guest || capturing ? memoryStore() : browserStore();
const mended = services ? { store: saves, told: '' } : mendSaves(saves);
const ship = shallowRef<Reading>();
const seaLive = ref(false);
const purse = usePurse(services, mended.store, ship, seaLive);
const { store } = purse;
const notes = notesStore(services, store);
/** Unknown until the server has shown the hold. */
const laden = () => purse.hold.value && carries(purse.hold.value);
/** What a damaged solo save lost, until the captain has read it. */
const saveNote = ref(mended.told);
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
/** The rows of orders wrap as their words need. On a phone held sideways the goal starts below them (standingRoom.css). */
const orders = ref<HTMLElement>();
const ordersHeight = useHeight(orders);
const quality = ref(initialGraphics(params.get('quality')));
const renderer = ref('');
const recommendation = computed(() => recommendGraphics(renderer.value));
const settings = ref(false);
const instruments = ref<InstanceType<typeof SailingInstruments>>();
function plotBank() {
  const bank = ship.value?.bank;
  if (!bank) return;
  closeMenu();
  void game?.plot({ x: bank.x, z: bank.z });
}
function plotOffshore() {
  const bank = ship.value?.offshoreBank;
  if (!bank) return;
  closeMenu();
  void game?.plot({ x: bank.x, z: bank.z });
}
const kraken = useKraken((receipt) => game?.fired(receipt), online ? undefined : (order) => game?.huntOrder(order));
const {
  krakenWindows,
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
  if (inset.value && insetView.value && insetShip.value)
    drawInset(inset.value, insetView.value, insetShip.value, !compact.value);
  if (!tools.value) return;
  tools.value.scrollTop = 0;
  if (wind) tools.value.querySelector('.conditions')?.scrollIntoView({ block: 'start' });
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
/** Where the course ends, and the whole way there. The marks between are the pilot's business. */
const bound = computed(() => {
  const r = ship.value;
  const end = r?.target && boundFor(r);
  if (!r || !end) return null;
  if (r.legs.length < 2) return { ...end, more: 0, total: '', way: '' };
  return {
    ...end,
    more: r.legs.length - 1,
    total: duration(voyageEta.value ?? arrivalTimes(r, r.legs).at(-1)!),
    way: range(remainingM(r.pos, r.legs)),
  };
});
const caption = computed(() => town.value && landmarks[town.value.id]?.name);
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
let game: Awaited<ReturnType<typeof sail>> | undefined;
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
const docked = shallowRef<Town | Outpost>(),
  ashore = shallowRef<{ bookChange?: string; town: Town; preview?: EnvironmentState; market?: boolean }>(),
  docking = ref(false),
  dockError = ref('');
// Lying off a fort, light or monastery that takes provisions: the boat goes in, the captain stays aboard.
const outpost = computed(() => (docked.value && 'crew' in docked.value ? docked.value : undefined));
const quayTown = computed(() => (docked.value && !('crew' in docked.value) ? docked.value : undefined));
const provisions = ref(false);
const { open: banking, label: bankLabel, choose: openBank, pass: passBank, since: sinceBank } = bankDoor(loadBank);
provide(cargoPlanKey, useCargoPlan(notes, purse.hold));
// Readings rest under the chart, but its market still trades.
watch(purse.hold, () => {
  if (ship.value && ship.value.laden !== laden()) ship.value = { ...ship.value, laden: laden() };
});
const outpostBook = createOutpostBook(services, store);
provide(outpostBookKey, outpostBook);
const visitors = shallowRef<RosterEntry[]>([]);
const look = shallowRef<CaptainLook>(starterLook);
function dress(next: CaptainLook) {
  look.value = next;
  game?.dress(next);
}
const captain = identity?.kind === 'captain' ? identity.captainId : null;
const captainLog = useCaptainLog({
  online: services,
  captain,
  store,
  settings: saves,
  ship,
  docked,
  story: () => stories.version(),
  live: seaLive,
  wanted: () => callings.wanted(),
});
const callings = useCallings({
  online: services,
  captain,
  store,
  settings: saves,
  ship,
  docked,
  tell: captainLog.tell,
  firstWork: captainLog.firstWork,
  live: seaLive,
});
const workCard = ref<InstanceType<typeof WorkCall>>();
const { quay, quayAtHelm, title: callingTitle, note: workNote } = callings;
const stories = useStories({
  online: services,
  captain,
  store,
  settings: saves,
  reading: () => story.value?.id,
  tell: captainLog.tell,
  ship,
  docked,
  busy: () => combatHud.value || !!demand.value || docking.value,
  water: (x, z, roomM) => !!game?.clearWater(x, z, roomM),
  refetch: () => captainLog.fetchLog(),
  cargo,
  standing: (value) => reputation.sync(value),
  fleet: () => reputation.standing.value?.reputation ?? 0,
});
const clock = () => (online && game ? game.utcNow() : Date.now());
const crisis = useCrisis({ online: services, store, now: clock });
const { page: crisisPage, nowMs: crisisNow } = crisis;
const crisisOpen = ref(false);
// The board belongs to one crisis: it closes with it, and so frees the helm.
watch(
  () => crisisPage.value?.id,
  () => (crisisOpen.value = false),
);
const crisisTown = computed(() => towns.find((t) => t.id === crisisPage.value?.port));
provide(crisisKey, { page: crisisPage, nowMs: crisisNow, solo: !services, open: () => (crisisOpen.value = true) });
/** Near enough to see the quay, or on it: the notice stays for as long as the ship does. */
const CRISIS_NEAR_M = 9000;
const crisisHere = computed(() => {
  const at = ship.value;
  if (!crisisPage.value || !crisisTown.value || !at) return false;
  return docked.value
    ? docked.value.id === crisisPage.value.port
    : distance(at.pos, crisisTown.value.pos) < CRISIS_NEAR_M;
});
// Solo the thanks are written here. Online they come with the sale (App\Crisis\Crises).
watch(() => crisisPage.value?.yours, stories.thank);
watch([() => docked.value?.id, crisisOpen], crisis.want);
/** The chart opens on the town, from the sea or from its quay. */
async function crisisChart() {
  const place = crisisTown.value;
  crisisOpen.value = false;
  if (!place) return;
  if (ashore.value) await leaveShore(place);
  else compareCourse(place.id);
}
const { call: storyCall, dress: shipDressed } = stories;
const story = shallowRef<{ kind: 'meet' | 'sight'; id: string }>();
/** The captain opens it. At sea she heaves to first, so that nothing drifts out of hail while they read. */
function openStory({ kind, id, at }: Call) {
  if (kind === 'sail' && at) return void plot(at);
  if (kind !== 'meet' && kind !== 'sight') return;
  if (!docked.value) game?.stop();
  story.value = { kind, id };
}
watch(shipDressed, (code) => game?.turnOut(code));
const { log: logged, goal: quest, news: logNews, loaded: logLoaded, failure: logFailure } = captainLog;
const hasTraded = computed(() => has(logged.value, 'goal', 'first-profit'));
provide(
  firstTradeKey,
  computed(() => logLoaded.value && !hasTraded.value),
);
const wardroom = useCompany({
  online: services,
  store,
  ship,
  docked,
  log: logged,
  logLoaded,
  tell: captainLog.tell,
  traits: callings.traits,
  live: seaLive,
});
const { company } = wardroom;
watch(company, (next) => game?.company(next));
// A won hunt is told like every finished mission, and once, also when the page closed on it. The server reports it
// for two minutes (App\Kraken\SeaEncounter): a page that stays closed for longer finds the silver in the purse, untold.
watch(
  () => huntPrize(kraken.battle.value),
  (prize) => {
    if (!prize) return;
    captainLog.tell([prize]);
    kraken.dismiss();
  },
);
/** What the tracker and the chart lead to: the commission in hand, else the goal followed. */
const pursuit = computed(() => {
  if (callings.tracked.value) return workPursuit(callings.tracked.value);
  return quest.value && logLoaded.value ? goalPursuit(quest.value, logged.value, services) : undefined;
});
/** Where somebody waits for the captain: the stories, and the port that pays for the commission in hand. */
const questPins = computed<readonly QuestPin[]>(() => {
  const task = callings.task.value.now;
  const end = task && turning(task) && task.end !== null && towns.find((t) => t.id === portOf(task, task.end!));
  if (!end) return onePerPort(stories.pins.value);
  return onePerPort([
    ...stories.pins.value,
    { key: task.key, mark: 'return', title: workTitle(task), at: waterfront(end), port: end.id },
  ]);
});
const questPorts = computed(() => portMarks(questPins.value));
/** What a story has put on the water. Its end waits until the page is closed, so that the captain sees it. */
const taleHere = computed(() => {
  const scene = stories.scene.value;
  const reading = story.value?.kind === 'meet' && story.value.id === scene?.id;
  return scene?.choice && reading ? { ...scene, choice: undefined } : scene;
});
/** The sign over it, or over the quay where somebody waits for a ship that has just tied up. */
const questSignHere = computed<Marked | undefined>(() => {
  if (!docked.value) return docking.value || combatHud.value ? undefined : stories.tale.value;
  const work = callings.giver.value;
  const waiting = work ? [...stories.givers.value, work] : stories.givers.value;
  const first = waiting.find(({ mark }) => mark === 'return') ?? waiting[0];
  return first && !('crew' in docked.value)
    ? { at: waterfront(docked.value), title: first.title, mark: first.mark }
    : undefined;
});
/** What wants the captain in the wardroom. */
const officersNote = computed(() => {
  const { unpaid, crew } = company.value;
  if (unpaid) return 'Unpaid';
  return crew.some((id) => mayChoose(company.value, id)) ? 'A speciality to choose' : '';
});
const logOpen = ref(false);
const logPage = ref<LogPage>();
const meeting = ref<OfficerId>();
function openLog(page?: LogPage, officer?: OfficerId) {
  logPage.value = page ?? (callings.tracked.value || workNote.value ? 'Commissions' : undefined);
  meeting.value = officer;
  game?.steer(0);
  if (menu.value) closeMenu();
  logOpen.value = true;
}
const inventoryOpen = ref(false);
function openInventory() {
  game?.steer(0);
  if (menu.value) closeMenu();
  inventoryOpen.value = true;
}
const bookOpen = ref(false);
function openBook() {
  game?.steer(0);
  if (menu.value) closeMenu();
  bookOpen.value = true;
}
/** The windows opened from the sea view. Under one, the helm's own keys rest. */
const windowOpen = computed(
  () =>
    contactsOpen.value ||
    inventoryOpen.value ||
    bookOpen.value ||
    provisions.value ||
    !!banking.value ||
    logOpen.value ||
    crisisOpen.value ||
    !!story.value,
);
const bookOwner = { online: services, sharedSea: online, store };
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
watch(ship, () => void purse.check(), { once: true });
watch(
  () => ship.value?.ready || undefined,
  () =>
    // The chart is engraved on a worker, so it does not wait behind the other parts.
    void idle()
      .then(() => import('./chartDraw'))
      .then(({ prepareChart }) => prepareChart(ship.value?.pos))
      .catch(() => undefined)
      .then(() => loadLater())
      .then(() => (services ? undefined : loadBoards()))
      .catch(() => undefined),
  { once: true },
);
// Silver that moves without a reply saying so: a toll taken at sea, a prize, a visit's news.
watch([tollNotice, () => kraken.battle.value?.result, () => docked.value?.id], () => purse.refresh(1500));
const challenger = computed(() => {
  const standing = reputation.standing.value;
  const nearby = ship.value?.contacts;
  if (!standing || !nearby?.length || docked.value || ashore.value || !allowsChallenge(ship.value!.pos)) return;
  const flag = playerFaction(standing.reputation);
  return nearby.find((crew) => !safe.value.includes(crew.id) && challengeTarget(crew, nearby, flag) === 'you');
});
const warningUntil = useChallengeWarning(
  () => challenger.value?.id,
  () => (showDuel.value ? challenge.value?.opponentId : undefined),
  () => (contactsOpen.value ? undefined : ship.value?.utcMs),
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
const flow = useSeaFlow({
  ship,
  docked: computed(() => !!docked.value),
  docking,
  onChart: chart,
  game: () => game,
  dock: async () => {
    if (town.value) await land(town.value);
  },
  store: online ? undefined : store,
});
const quickActions = computed(() => (menu.value ? [] : flow.actions.value));
const actionIcons: Record<HelmActionKind, IconName> = {
  dock: 'anchor',
  moor: 'anchor',
  outpost: 'anchor',
  market: 'market',
  fish: 'fish',
  net: 'fish',
  recover: 'oars',
  course: 'coast',
};
/** Never over a fight, a demand or a window, and never while she is being brought alongside or runs aground. */
const callsShown = computed(
  () =>
    !menu.value &&
    !minimized.value &&
    !windowOpen.value &&
    !combatHud.value &&
    !showDuel.value &&
    !demand.value &&
    !docking.value &&
    ship.value?.message !== 'Aground',
);
const slip = computed(
  () =>
    callsShown.value &&
    helmSlip({
      crisis: crisisHere.value,
      docked: !!docked.value,
      story: storyCall.value,
      work: !!quayAtHelm.value,
    }),
);
const slipOpens = {
  crisis: () => (crisisOpen.value = true),
  story: () => openStory(storyCall.value!),
  work: () => openLog('Commissions'),
};
function runQuickAction(kind: HelmActionKind) {
  if (kind === 'dock' || kind === 'market') {
    if (town.value) void land(town.value, undefined, kind === 'market');
  } else if (kind === 'moor' || kind === 'net') {
    flow.give(kind);
  } else if (kind === 'course') {
    void flow.resume();
  } else if (kind === 'outpost') {
    void lieOff();
  } else if (kind === 'fish') {
    void game?.fish();
  } else {
    rowClear();
  }
}
const captainName = computed(() => {
  if (identity?.kind === 'captain') return identity.displayName;
  return identity?.label ?? 'Captain';
});
const chosen = computed(() =>
  selectedShip.value === null ? undefined : ship.value?.contacts.find((c) => c.id === selectedShip.value),
);
const banner = ref<InstanceType<typeof SeaBanner>>();
const sideways = matchMedia('(max-height: 480px) and (orientation: landscape)');
/** A phone held sideways has no room for a ribbon and the log's slip at once: the slip waits. */
const ribbonAlone = computed(() => !!banner.value?.now && sideways.matches);
const landfall = createLandfall();
const discovery = createDiscoveries();
const crisisIsNews = createCrisisNews(notes, () => ({ page: crisisPage.value, nowMs: clock() }));
/** Somebody or something that will not wait has the screen. The log's news waits for it. */
const pressing = computed(
  () =>
    combatHud.value ||
    showDuel.value ||
    docking.value ||
    !!demand.value ||
    !!incoming.value ||
    (!!challenger.value && (ship.value?.utcMs ?? 0) < warningUntil.value),
);
/** News of a town in trouble waits for a clear view: nobody reads it under the chart, a window, a fight or the log's own slip. */
const seaCovered = () =>
  chart.value ||
  windowOpen.value ||
  combatHud.value ||
  showDuel.value ||
  !!logNews.value.length ||
  !!document.querySelector('dialog[open]');
/** A town in trouble is announced with that, once for each stage. Otherwise with the usual news. */
function announceTown(port: string, usual?: Announcement) {
  if (!banner.value) return;
  const page = crisisPage.value;
  const first = page?.port === port && crisisTown.value && crisisIsNews(page);
  const news = first ? { ...crisisRibbon(page, crisisTown.value.name, !services), ...first } : usual;
  if (news) banner.value.announce(news);
}
// Every captain who has made a first profit hears of a new stage once, wherever they sail, after the log's own slips.
watch(
  () =>
    [
      ship.value?.ready && !joinStatus.value && !!banner.value && hasTraded.value && !logNews.value.length,
      crisisPage.value?.id,
      crisisPage.value?.stage,
    ] as const,
  ([ready]) => {
    if (ready && crisisPage.value) announceTown(crisisPage.value.port);
  },
  { flush: 'post' },
);
watch(ship, (now) => {
  if (!now?.ready || ashore.value) return;
  const news = landfall(now.nearby.town, now.range, now.seaBasin);
  if (news && !combatHud.value) announceTown(now.nearby.town.id, news);
});
watch(
  () => ship.value?.sightings,
  (sightings) => {
    const news = sightings && discovery(sightings);
    if (news) banner.value?.announce(news);
  },
);
let purseOnArrival: number | undefined;
const atHelm = () => !docked.value && !ashore.value && !docking.value;
/** The camera and its button follow this one rule: he is never left in a view without the way out. */
const canLookOut = computed(() => atHelm() && !combatHud.value);
function board() {
  approach?.cancel();
  if (ashore.value?.town.id === docked.value?.id) seaNews.value = [];
  ashore.value = undefined;
  game?.visit();
  canvas.focus();
}
const veil = useVeil();
let townShown: (() => void) | undefined;
/** The sea's slow drift towards the quay while the town is built. */
let approach: Animation | undefined;
/** From town back to the helm. The market opened from the helm has no town to leave. */
async function leaveShore(chartAt?: Town) {
  if (ashore.value?.market) board();
  else await veil.across(board);
  if (chartAt) compareCourse(chartAt.id);
}
function undock() {
  const bill = docked.value && reckoning(docked.value.name, purseOnArrival, purse.minor.value);
  if (bill) banner.value?.announce(bill);
  docked.value = undefined;
  helm.moored = undefined;
  // Whoever waited on the quay stays there.
  story.value = undefined;
  provisions.value = false;
  if (banking.value) banking.value = false;
  passBank();
  menu.value = false;
  // A window that closes gives the focus back first.
  void nextTick(() => canvas.focus());
}
/** What the narrow plaque under the toolbar says, when there is something to say. */
const advice = computed(() => (ship.value && !docked.value ? quayAdvice(ship.value) : ''));
const seaNotes = computed(() => {
  const r = ship.value;
  if (dockError.value || advice.value) return true;
  return !!r && !docked.value && !!(r.activeGround || r.fishHint || r.netsOut || r.wildlifeNotice);
});
async function land(place: Town, preview?: EnvironmentState, market = false) {
  let bookChange: string | undefined;
  if (docking.value || !ship.value || !game) return;
  const bankChosen = sinceBank();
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
      // A guest on the shared sea keeps its visits in the server session (marketKnowledge.ts).
      if (!online && learnPrices(store, place.id, 'docked', game.utcNow()) !== 'known')
        bookChange = 'Prices recorded in your market book';
      game.moor();
      helmMinimized.value = false;
      docked.value = place;
      wardroom.arrived(place, game.utcNow());
      purseOnArrival = purse.minor.value;
      announceTown(place.id, portAnnouncement(place, ship.value.seaBasin));
    } catch (e) {
      dockError.value = e instanceof Error ? e.message : 'Could not dock. Try again.';
      menu.value = compact.value;
      return;
    } finally {
      docking.value = false;
    }
  }
  const moored = docked.value;
  const goAshore = () => {
    if (docked.value !== moored) return;
    // The market stays closed when the Bank was chosen after it while the town loaded.
    ashore.value = { town: place, preview, bookChange, market: market && !bankChosen() };
    game?.visit(online && docked.value?.id === place.id ? place.id : undefined);
    game?.walk(berth);
  };
  docking.value = true;
  approach?.cancel();
  // The sea drifts closer until the quay is drawn over it, so that nothing goes dark on the way.
  const drift =
    market || matchMedia('(prefers-reduced-motion: reduce)').matches
      ? undefined
      : canvas.animate([{ transform: 'none' }, { transform: 'scale(1.16)' }], {
          duration: 9000,
          easing: 'cubic-bezier(.2,.5,.5,1)',
          fill: 'forwards',
        });
  approach = drift;
  townShown = () => setTimeout(() => drift?.cancel(), 700);
  try {
    await inTime(loadShore());
    goAshore();
    if (!ashore.value) drift?.cancel();
  } catch {
    // She keeps her berth, so the same button tries again.
    drift?.cancel();
    dockError.value = 'The town did not load. Check the connection and try again.';
    menu.value = compact.value;
  } finally {
    docking.value = false;
  }
}
/** Dock at the nearest outpost and open the boat's errand. The ship stays on the water where she stopped. */
async function lieOff() {
  const near = ship.value && outpostNear(ship.value.pos);
  if (!near || !ship.value || !game || docking.value || dockingAdvice(ship.value, near.range)) return;
  const { epoch } = ship.value;
  menu.value = false;
  dockError.value = '';
  docking.value = true;
  try {
    if (online) {
      if (!epoch) throw Error('Waiting for the shared sea.');
      await dock(near.outpost.id, epoch);
    }
    if (epoch !== ship.value.epoch || dockingAdvice(ship.value, outpostRange(near.outpost, ship.value.pos)))
      throw Error('The ship moved. Try docking again.');
    game.moor();
    helmMinimized.value = false;
    docked.value = near.outpost;
    purseOnArrival = purse.minor.value;
    provisions.value = true;
  } catch (e) {
    dockError.value = e instanceof Error ? e.message : 'Could not dock. Try again.';
    menu.value = compact.value;
  } finally {
    docking.value = false;
  }
}
function castOff(waited = false) {
  board();
  undock();
  dockError.value = 'Mooring ended. ' + (waited ? unconfirmed + ' ' : '') + 'Check your position and dock again.';
}
/** The town and its windows stay open, with any order that waits for its answer. */
async function keepBerth(place: Town | Outpost, epoch: number) {
  const lies = () => docked.value === place && ship.value?.epoch === epoch;
  if (!(await renewBerth((ms) => dock(place.id, epoch, ms), lies, guest)) && lies()) castOff(helm.waited);
}
watch(ship, (now, old) => {
  helm.epoch = now?.epoch;
  if (!docked.value || !now) return;
  const adrift = outpost.value
    ? outpostRange(outpost.value, now.pos) >= outpostRangeM
    : now.range >= 475 || now.nearby.town.id !== docked.value.id;
  if (adrift || now.speed >= 1 || now.sails !== 'furled' || now.rowing) castOff();
  else if (now.epoch && now.epoch !== old?.epoch) void keepBerth(docked.value, now.epoch);
});
const atlas = ref<{ back(): boolean }>();
const lateChart = useLateChart(loadAtlas, () => {
  if (!chart.value) toggleChart();
});
function toggleChart() {
  if (!ship.value?.ready || ashore.value || docking.value || windowOpen.value) return;
  menu.value = false;
  if (!chart.value && !lateChart.ready()) return;
  chart.value = !chart.value;
  if (!chart.value) {
    game?.abortPlot();
    canvas.focus();
  }
}
// A guest's local hold never weighs on a ship the server sails (its plans carry an empty hold).
function cargo(kg: number) {
  if (!(guest && online)) game?.cargo(kg);
  // A sale at home may have helped a town.
  crisis.refresh();
}
function depart(id: string) {
  if (online || !game) return;
  undock();
  game.depart(id);
  flow.forget();
  toggleChart();
}
const insetShip = computed(() => ship.value && { ...ship.value, quests: questPins.value });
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
/** The log can be read on the quay too, and a course from there boards the ship first. */
async function sailFor(p: Vec2) {
  if (ashore.value) await leaveShore();
  await plot(p);
}
const hideHint = ref(false);
let hintTimer = 0;
function key(e: KeyboardEvent) {
  if (ashore.value || docking.value || windowOpen.value) return;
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
  if (!chart.value && !settings.value && !hide.value && ship.value?.ready) {
    const open = isTradeShortcut(e)
      ? openInventory
      : pressed(e, 'KeyB')
        ? openBook
        : pressed(e, 'KeyL')
          ? () => openLog()
          : pressed(e, 'KeyP')
            ? () => openLog('Wardroom')
            : pressed(e, 'KeyN') && !docked.value
              ? () => selectShip(null)
              : undefined;
    if (open) {
      e.preventDefault();
      open();
      return;
    }
  }
  if (pressed(e, 'KeyE') && !chart.value && !settings.value && !hide.value && ship.value?.ready) {
    const action = quickActions.value.find((a) => !a.disabled);
    // While a pirate waits for an answer the buttons can be hidden (standingRoom.css).
    const hidden = action && orders.value && getComputedStyle(orders.value).visibility === 'hidden';
    const unfold = slip.value && slip.value !== 'greeting' && slipOpens[slip.value];
    if (!combatHud.value && !hidden && (action || unfold)) {
      e.preventDefault();
      if (action) runQuickAction(action.kind);
      else if (unfold) unfold();
      return;
    }
  }
  if (menu.value && e.code === 'Escape') {
    e.preventDefault();
    closeMenu();
    return;
  }
  const editing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (chart.value && (e.code === 'Escape' || (e.code === 'KeyM' && !editing))) {
    e.stopImmediatePropagation();
    // Escape goes up one level: from a market or a card to the map, then to the helm.
    if (!e.repeat && !(e.code === 'Escape' && atlas.value?.back())) toggleChart();
    return;
  }
  if (e.code === 'KeyH' && !chart.value && !e.repeat) {
    menu.value = false;
    hide.value = !hide.value;
    window.clearTimeout(hintTimer);
    hideHint.value = hide.value;
    if (hide.value) hintTimer = window.setTimeout(() => (hideHint.value = false), 5000);
  }
}
function dismissAway() {
  game?.dismissAway();
}
const chartFocus = ref<string>();
/** Compare course: the chart opens on this town, with its sailing estimate and market. */
function compareCourse(port: string | null) {
  if (!port) return;
  bookOpen.value = contactsOpen.value = false;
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
    contactsOpen.value =
      inventoryOpen.value =
      bookOpen.value =
      logOpen.value =
      helmMinimized.value =
      hide.value =
        false;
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
    // Without it the chart only says that a place takes provisions.
    void outpostBook.load().catch(() => undefined);
  }
  if (strip.value) {
    stripSize = new ResizeObserver(() => (stripHeight.value = strip.value?.offsetHeight ?? 0));
    stripSize.observe(strip.value);
  }
  try {
    const outfit = appearance(services, store).catch(() => starterLook);
    const { sail } = await import('./sailing').catch((cause: unknown) => {
      throw new Error('Part of the game could not be downloaded. Check the connection and reload.', { cause });
    });
    const shot = capturing ? captureShot(params, online) : null;
    game = await sail(
      canvas,
      online,
      {
        graphics,
        adaptive: () => quality.value === 'auto',
        bindAudio,
        // A guest whose voyage stays in this page meets no Kraken, as on the shared sea.
        kraken: guest && !online ? undefined : kraken.sync,
        krakenPlan: kraken.plan,
        duel: duel.sync,
        duelPlan: duel.plan,
        duelImpact: duel.impact,
        standing: (value, patrol) => {
          reputation.sync(value);
          toll.sync(patrol);
        },
        look: () => [captainLog.look(), stories.asks()].includes(true),
        crisis: () => crisis.asks(),
        trouble: () => crisisPage.value,
        storyMark: () => questSignHere.value,
        tale: () => taleHere.value,
        questPorts: () => questPorts.value,
        visitors: (players) => (visitors.value = players),
        report: (r) => (ship.value = r),
        laden,
        course: (legs, message, picks) => {
          // Solo physics and regular HUD reports pause under the atlas.
          if (ship.value) ship.value = { ...ship.value, legs, picks, target: legs[0] ?? null, message };
        },
        chart: () => toggleChart(),
        selectShip,
        atHelm,
        lookOut: () => canLookOut.value,
        looking: () => ({
          quay: docked.value && ('landing' in docked.value ? docked.value.landing : docked.value.pos),
          ship: contactsOpen.value ? (selectedShip.value ?? undefined) : undefined,
        }),
        covered: () => chart.value || settings.value || inventoryOpen.value || provisions.value || !!ashore.value,
        hidden: () => hide.value,
        fail: (text) => (error.value = text),
        joinStatus: (value) => (joinStatus.value = value),
        seaLive: (value) => (seaLive.value = value),
        nameplates: () => (hide.value ? 'off' : nameplates.value),
        placeNote: outpostBook.caption,
      },
      store,
      // Offline voyages are for registered captains; a guest's courses stay local.
      online && !guest,
      shot,
    );
    game.company(company.value);
    void outfit.then(dress);
    game.turnOut(shot?.dress || shipDressed.value);
    canvas.focus();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    console.error(e);
  }
});
watchEffect(
  () => {
    if (expanded.value && !chart.value && inset.value && insetView.value && insetShip.value)
      drawInset(inset.value, insetView.value, insetShip.value, !compact.value);
  },
  { flush: 'post' },
);
onBeforeUnmount(() => {
  phone.removeEventListener('change', resizeHud);
  window.removeEventListener('keydown', key);
  clearTimeout(hintTimer);
  stripSize?.disconnect();
  game?.dispose();
});
</script>

<template>
  <div v-if="GuestBanner || saveNote" ref="strip" class="guest-strip">
    <GuestBanner v-if="GuestBanner" />
    <p v-else class="save-note" role="alert" data-testid="save-note">
      <span>{{ saveNote }}</span> <button type="button" @click="saveNote = ''">Got it</button>
    </p>
  </div>
  <main
    class="sailing"
    :class="{ online, compact, expanded: menu, minimized, hunting: combatHud }"
    :style="{
      '--strip': GuestBanner || saveNote ? stripHeight + 'px' : undefined,
      '--orders': ordersHeight ? ordersHeight + 6 + 'px' : undefined,
    }"
    aria-label="Mediterranean sailing"
  >
    <LoadingScreen v-if="error || !ship?.ready || joinStatus" :failed="!!error" :resumed="!!account">
      <template v-if="error">{{ error }}</template>
      <template v-else-if="joinStatus === 'catching_up'">Catching up on your voyage…</template>
      <template v-else-if="joinStatus === 'retrying'">Could not join the shared sea. Retrying automatically.</template>
      <template v-else>{{ online ? 'Joining the Mediterranean…' : 'Preparing the Mediterranean…' }}</template>
      <template v-if="joinStatus === 'retrying' || error" #action>
        <button @click="reload">{{ guest ? 'Back to sign-in' : 'Reload' }}</button>
      </template>
    </LoadingScreen>
    <ShoreVisit
      v-else-if="ashore && game"
      :town="ashore.town"
      :stories="stories.givers.value"
      :work="callings.giver.value"
      :book-change="ashore.bookChange"
      :market="ashore.market"
      :sea-news="seaNews"
      :visitors="visitors"
      :tour="ashore.town.id !== docked?.id"
      :preview-weather="ashore.preview"
      :ship="ship"
      :online="services"
      :shared-guest="guest && online"
      :store="store"
      :look="look"
      :quality="game.quality"
      :muted="sound.muted"
      :utc-now="game.utcNow"
      :blocked="logOpen || !!story || crisisOpen || banking"
      :bank-label="bankLabel"
      :trouble="crisisPage?.port === ashore.town.id ? crisisPage.stage : undefined"
      @meet="openStory"
      @work="workCard ? workCard.act() : openLog('Commissions')"
      @shown="townShown?.()"
      @bank="openBank"
      @choose="passBank"
      @board="leaveShore()"
      @chart="leaveShore"
      @cargo="cargo"
      @refit="game.refit"
      @survey="game.survey"
      @move="game.walk"
      @dress="dress"
      @mute="changeSound({ muted: !sound.muted })"
    >
      <template #goal>
        <QuestTracker v-if="pursuit" :pursuit="pursuit" :ship="ship" ashore @open="openLog()" />
        <div class="notices">
          <CrisisCall
            v-if="crisisPage && crisisHere && crisisTown"
            :page="crisisPage"
            :town="crisisTown.name"
            :solo="!services"
            :now-ms="crisisNow"
            here
            @open="crisisOpen = true"
          />
          <StoryCall
            v-if="storyCall && docked && !(compact && logNews.length)"
            quay
            :call="storyCall"
            @open="openStory"
          />
          <WorkCall v-if="quay" ref="workCard" :callings="callings" @open="openLog('Commissions')" />
        </div>
      </template>
      <template #table>
        <TavernTable :company="company" :port="ashore.town.id" @talk="openLog('Wardroom', $event)" />
      </template>
    </ShoreVisit>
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
      <button
        v-if="compact && canLookOut"
        v-show="!menu"
        type="button"
        class="eye-toggle"
        aria-label="Captain’s view"
        aria-keyshortcuts="V"
        :aria-pressed="ship.captainView"
        @click="game?.captainView()"
      >
        <UiIcon name="eye" />
      </button>
      <div id="sailing-tools" ref="tools" class="tools" :class="{ plaque: menu }">
        <CaptainPlate
          v-if="expanded"
          :look="look"
          :name="captainName"
          :title="callingTitle"
          :sea="ship.seaBasin"
          :hull="ship.condition?.hull ?? maxHull"
          :load="ship.loadFraction"
          :crew="crewWatch(ship, !!docked)"
          :sails="ship.sails"
        />
        <SeaToolbar
          v-if="!compact"
          :docked="!!docked"
          :contacts="ship.contacts.length"
          :pirates="pirates"
          :ships-label="shipsLabel"
          :officers="officersNote"
          :work="workNote"
          @menu="instruments?.openSettings()"
          @cargo="openInventory"
          @ships="selectShip(null)"
          @book="openBook"
          @log="openLog()"
          @officers="openLog('Wardroom')"
        />
        <section v-show="compact ? menu : seaNotes" class="location plaque">
          <template v-if="compact">
            <span class="sea-label" role="status">{{ huntWarning || ship.seaBasin }}</span>
            <small v-if="geo"
              >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E' }} ·
              {{ ship.phase }}</small
            >
            <button aria-haspopup="dialog" data-testid="open-book" @click="openBook">Market book</button>
            <button aria-haspopup="dialog" @click="openLog()">Captain’s log</button>
            <button aria-haspopup="dialog" @click="openLog('Commissions')">
              Commissions<template v-if="workNote"> · {{ workNote }}</template>
            </button>
            <button aria-haspopup="dialog" @click="openLog('Wardroom')">
              Officers<template v-if="officersNote"> · {{ officersNote }}</template>
            </button>
            <template v-if="!docked && !ship.anchored">
              <button @click="plotBank">Fishing ground · {{ range(ship.bank.range) }}</button>
              <button v-if="ship.offshoreBank.id !== ship.bank.id" @click="plotOffshore">
                Offshore: {{ ship.offshoreBank.name }} · {{ range(ship.offshoreBank.range) }}
              </button>
            </template>
          </template>
          <template v-if="!docked">
            <small v-if="advice" data-testid="quay-advice">{{ advice }}</small>
            <div v-if="ship.activeGround" class="ground-banner" data-testid="active-ground">
              <strong>{{ ship.activeGround.name }} · {{ groundKindLabel(ship.activeGround.kind) }}</strong>
              <small>{{ catchLabel(ship.activeGround.kind) }}</small>
              <small v-if="ship.fishBout" class="bout-pill">Birds working · ×1.5 catch</small>
              <small v-if="!ship.canFish && !ship.netsOut && !ship.fishHint">{{ ship.netLabel }}</small>
            </div>
            <small v-if="ship.fishHint">{{ ship.fishHint }}</small>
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
          <svg v-if="!compact" class="rim" viewBox="0 0 184 184" aria-hidden="true">
            <defs>
              <linearGradient id="map-brass" x2=".5" y2="1">
                <stop stop-color="#ffe9b4" />
                <stop offset=".35" stop-color="#a87632" />
                <stop offset=".7" stop-color="#efcb86" />
                <stop offset="1" stop-color="#7a5524" />
              </linearGradient>
            </defs>
            <circle cx="92" cy="92" r="87" fill="none" stroke="#0b0603" stroke-width="10" />
            <circle cx="92" cy="92" r="87" fill="none" stroke="url(#map-brass)" stroke-width="7" />
            <circle cx="92" cy="92" r="87" fill="none" stroke="#2a1808" stroke-width="4" stroke-dasharray="1.2 6.392" />
            <path d="M92 1l5 8-5 9-5-9Z" fill="#ffeec4" stroke="#0b0603" />
          </svg>
          <div class="plate">
            <div class="whereabouts" :data-port="town?.id">
              <span
                ><strong :title="caption && ship.range < 2300 ? caption : ship.seaBasin">{{ town?.name }}</strong>
                <small>{{ range(ship.range) }}</small></span
              >
              <TownPin v-if="town" :id="town.id" />
            </div>
            <div class="views">
              <button type="button" aria-label="Open chart" aria-keyshortcuts="M" @click="toggleChart()">
                {{ compact ? 'Open chart' : 'Chart' }} <kbd v-if="!compact" class="m-key" aria-hidden="true">M</kbd>
              </button>
              <button
                v-if="!compact && canLookOut"
                type="button"
                class="own-eyes"
                aria-label="Captain’s view"
                aria-keyshortcuts="V"
                title="Captain’s view (V)"
                :aria-pressed="ship.captainView"
                @click="game?.captainView()"
              >
                <UiIcon name="eye" /><kbd class="m-key" aria-hidden="true">V</kbd>
              </button>
            </div>
          </div>
        </div>
        <div v-if="!compact || !menu" id="quest-slot" class="quest-slot">
          <QuestTracker
            v-if="pursuit && !minimized && !combatHud && !showDuel && !demand"
            :pursuit="pursuit"
            :ship="ship"
            :bound="bound?.name"
            :compact="compact"
            @open="openLog()"
            @course="plot"
          />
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
              <strong>{{ ship.seaBasin }}</strong>
              <small v-if="geo"
                >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E' }} ·
                {{ ship.phase
                }}<template v-if="online"> · Shared sea, {{ seaLive ? 'live' : 'not connected' }}</template></small
              >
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
      <MarketBookDialog v-if="bookOpen" :owner="bookOwner" @close="bookOpen = false" @show="compareCourse" />
      <SeaInventory
        v-if="inventoryOpen"
        :refits="ship?.refits ?? []"
        :berth-kg="spaceKg(company)"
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
        :owner="bookOwner"
        @show="compareCourse"
        @invite="duel.invite"
        @pursuit="duel.pursuit"
        @news="seaNews.push($event)"
        @hailed="captainLog.hailed"
        @look="selectedShip = $event"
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
      <div id="duel-notices"></div>
      <TargetFrame
        v-if="chosen && !compact && !combatHud && !showDuel && !windowOpen && !demand"
        class="target"
        :contact="chosen"
        :following="ship.following === chosen.id"
        @open="contactsOpen = true"
        @follow="game?.escort(chosen.id)"
        @stop="game?.cancel()"
        @clear="selectedShip = null"
      />
      <div class="helm-stack">
        <VoyageHint
          v-if="!menu && !combatHud && !showDuel && !windowOpen && !minimized"
          class="hint"
          :ship="ship"
          :docked="!!docked"
          :store="store"
          :canvas="canvas"
        />
        <Teleport
          v-if="showDuel && challenge && !menu && !windowOpen && !settings"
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
          v-else-if="showKraken && hunt && huntPlan && !menu && !windowOpen && !settings"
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
          v-if="(quickActions.length || slip) && !combatHud"
          ref="orders"
          class="quick-actions"
          role="group"
          aria-label="Available actions"
          :data-port="town?.id"
          data-testid="quick-actions"
        >
          <CrisisCall
            v-if="slip === 'crisis' && crisisPage && crisisTown"
            class="call"
            :page="crisisPage"
            :town="crisisTown.name"
            :solo="!services"
            :now-ms="crisisNow"
            @open="slipOpens.crisis"
          />
          <WorkCall v-else-if="slip === 'work'" :callings="callings" @open="slipOpens.work" />
          <StoryCall v-else-if="slip && storyCall" :quay="!!docked" :call="storyCall" @open="openStory" />
          <button
            v-for="action in quickActions"
            :key="action.kind"
            class="quick-action"
            :class="action.kind"
            :disabled="action.disabled"
            :data-testid="'quick-' + action.kind"
            @click="runQuickAction(action.kind)"
          >
            <UiIcon :name="actionIcons[action.kind]" />
            <span>{{ action.label }}</span>
            <kbd v-if="!compact && action === quickActions.find((a) => !a.disabled)" class="m-key" aria-hidden="true"
              >E</kbd
            >
          </button>
        </div>
        <section v-show="!menu && !minimized" id="sailing-helm" class="helm plaque" aria-label="Helm">
          <Teleport to="#mobile-course" :disabled="!compact">
            <div v-if="ship.awayNote && !combatHud" class="away" role="status" data-testid="away-note">
              <span>{{ ship.awayNote }}</span>
              <button @click="dismissAway">Dismiss</button>
            </div>
            <div v-if="ship.target || ship.message" class="course">
              <div v-if="ship.target" class="bound" data-testid="course">
                <span
                  ><template v-if="ship.paused">Paused · </template
                  >{{ ship.following === null ? 'Bound for' : 'Following' }} <strong>{{ bound?.name }}</strong><TownPin
                    v-if="bound?.town"
                    :id="bound.town.id"
                  /><span
                    v-if="bound?.total"
                    data-testid="voyage-eta"
                    :title="bound.way + ' to sail, in the current wind'"
                  >
                    · {{ bound.total }}</span
                  ></span
                >
                <small
                  ><template v-if="bound?.more">Next mark </template>{{ range(distance(ship.pos, ship.target)) }} ·
                  <span
                    data-testid="waypoint-eta"
                    :data-source="helmEta === null ? 'estimate' : 'server'"
                    :title="
                      helmEta === null
                        ? 'Estimated real sailing time remaining with the current wind'
                        : 'Voyage time left from the server: the ship sails on while you are away'
                    "
                    >Est. {{ remaining }}</span
                  ><template v-if="bound?.more"> · {{ bound.more }} more</template
                  ><template v-if="ship.manual"> · Manual sails</template
                  ><span v-if="offlineStatus" data-testid="offline-status"> · {{ offlineStatus }}</span></small
                >
                <small v-if="ship.message">{{ ship.message }}</small>
              </div>
              <template v-else>{{ ship.message }}</template>
              <button v-if="ship.target && ship.following === null" @click="game?.pause()">
                {{ ship.paused ? 'Resume' : 'Pause' }}
              </button>
              <button v-if="ship.target && ship.manual && !ship.paused" @click="game?.automatic()">Auto sails</button>
              <button @click="game?.cancel()">Cancel</button>
            </div>
          </Teleport>
          <!-- A phone keeps the course's own controls in its menu. The helm says what the pilot does. -->
          <p v-if="compact && !docked && ship.message" class="bound-for" role="status" data-testid="pilot-says">
            {{ ship.message }}
          </p>
          <p v-else-if="compact && bound" class="bound-for" data-testid="bound-for">
            {{ ship.paused ? 'Paused, bound for' : ship.following === null ? 'Bound for' : 'Following' }}
            <strong>{{ bound.name }}</strong> · {{ bound.total || remaining }}
          </p>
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
              <strong>Docked at {{ docked.name }}</strong
              ><TownPin v-if="quayTown" :id="quayTown.id" />
              <small v-if="ship.refits?.length" class="fitted"
                >Fitted · {{ ship.refits.map((id) => fittingNames[id]).join(' · ') }}</small
              >
            </div>
            <button v-if="outpost" class="gold" @click="provisions = true">Provisions</button>
            <template v-else-if="quayTown">
              <button class="gold" @click="land(quayTown, undefined, true)">Market</button>
              <button v-if="services && quayTown.rank === bank.portRank" aria-haspopup="dialog" @click="openBank">
                {{ bankLabel }}
              </button>
              <button @click="land(quayTown)">Go ashore</button>
            </template>
            <button @click="undock">Undock</button>
          </div>
          <div v-else class="orders" :inert="docking">
            <button aria-label="Steer port" @pointerdown="steer($event, -1)" @lostpointercapture="game?.steer(0)">
              <UiIcon name="port" /><kbd v-if="!compact" class="m-key" aria-hidden="true">A</kbd>
            </button>
            <button aria-label="Reduce sail" @click="game?.trim(-1)">
              <UiIcon name="lessSail" /><kbd v-if="!compact" class="m-key" aria-hidden="true">S</kbd>
            </button>
            <button aria-label="Raise sail" @click="game?.trim(1)">
              <UiIcon name="moreSail" /><kbd v-if="!compact" class="m-key" aria-hidden="true">W</kbd>
            </button>
            <button :aria-pressed="ship.rowing" @click="game?.row()">
              <UiIcon name="oars" />Oars<kbd v-if="!compact" class="m-key" aria-hidden="true">O</kbd>
            </button>
            <button
              v-if="(fightingKraken || duelling) && !ship.anchored"
              class="heave-to"
              title="Furl sail and ship the oars (X)"
              @click="game?.anchor()"
            >
              <UiIcon name="lessSail" />Heave to
            </button>
            <button v-else :disabled="ship.weighing" :aria-pressed="ship.anchored" @click="game?.anchor()">
              <UiIcon name="anchor" />{{ ship.weighing ? 'Raising…' : ship.anchored ? 'Weigh' : 'Anchor'
              }}<kbd v-if="!compact" class="m-key" aria-hidden="true">X</kbd>
            </button>
            <button aria-label="Steer starboard" @pointerdown="steer($event, 1)" @lostpointercapture="game?.steer(0)">
              <UiIcon name="starboard" /><kbd v-if="!compact" class="m-key" aria-hidden="true">D</kbd>
            </button>
          </div>
        </section>
      </div>
    </template>
    <OutpostVisit
      v-if="provisions && outpost && ship && game"
      :outpost="outpost"
      :online="services"
      :store="store"
      :epoch="ship.epoch ?? 0"
      :utc-now="game.utcNow"
      @close="provisions = false"
      @cargo="cargo"
    />
    <div class="veil" :class="{ drawn: veil.drawn.value }" aria-hidden="true"></div>
    <p v-if="hide && hideHint" class="plaque hide-hint" role="status">Controls hidden · press H to show them</p>
    <p v-if="lateChart.notice.value && !hide" class="plaque hide-hint late-chart" role="status">
      {{ lateChart.notice.value }}
    </p>
    <WorldAtlas
      v-if="chart && ship"
      ref="atlas"
      class="full"
      :compact="compact"
      :ship="ship"
      :passage="ship"
      :voyage-seconds="voyageEta"
      :kraken-windows="krakenWindows"
      :kraken-now-ms="krakenNowMs"
      :kraken-warning="huntWarning"
      :offline-status="offlineStatus"
      :online="services"
      :shared-sea="online"
      :store="store"
      :utc-now="game?.utcNow"
      :focus="chartFocus"
      :goal="pursuit"
      :quests="questPins"
      @close="toggleChart()"
      @ashore="land"
      @depart="depart"
      @plot="plot"
      @edit="(i, original, p) => game?.edit(i, original, p)"
      @cargo="cargo"
    />
    <SeaBanner v-if="ship?.ready && !hide" ref="banner" :covered="seaCovered" :class="{ ashore: !!ashore }" />
    <FleetBank
      v-if="banking !== undefined"
      v-model:open="banking"
      :berth="ashore ? undefined : quayTown?.id"
      :epoch="ship?.epoch"
    />
    <CaptainLog
      v-if="logOpen && ship"
      :log="logged"
      :ship="ship"
      :goal="quest"
      :online="services"
      :name="identity?.kind === 'captain' ? identity.displayName : undefined"
      :loaded="logLoaded"
      :failure="logFailure"
      :stories="stories"
      :wardroom="wardroom"
      :callings="callings"
      :port="quayTown"
      :shared-guest="guest && online"
      :kept="captainLog.kept.value"
      :page="logPage"
      :meeting="meeting"
      @order="wardroom.order"
      @close="logOpen = false"
      @choose="(callings.track(false), captainLog.choose($event))"
      @course="sailFor"
      @retry="captainLog.fetchLog"
    />
    <StoryScene
      v-if="story && ship"
      :id="story.id"
      :key="story.id"
      :company="company"
      :stories="stories"
      :kind="story.kind"
      :at="ship.pos"
      @shown="captainLog.shown"
      @close="story = undefined"
      @course="sailFor"
      @ship="openLog('Ship')"
    />
    <CrisisWindow
      v-if="crisisOpen && crisisPage && crisisTown"
      :page="crisisPage"
      :town="crisisTown.name"
      :solo="!services"
      :now-ms="crisisNow"
      :pennant="
        !!stories.state.value?.done.some(([page, , , , port]) => page === 'town-crisis' && port === crisisPage?.port)
      "
      @close="crisisOpen = false"
      @course="crisisChart"
    />
    <LogMoment
      v-if="logNews[0] && ship?.ready && !joinStatus && !pressing && !hide && !ribbonAlone"
      :moment="logNews[0]"
      @shown="captainLog.shown()"
      @told="captainLog.told"
    />
    <FleetStanding
      v-if="ship && !hide"
      :score="reputation.standing.value?.reputation"
      :score-failed="!!reputation.failure.value"
      :purse="purse.minor.value"
      :purse-failed="purse.failed.value"
      :bank="purse.bankMinor.value"
      :guest="guest"
      @check="(reputation.load(), purse.check())"
    />
  </main>
</template>

<style scoped>
.veil {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: var(--m-deep);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.42s ease-out;
}
.veil.drawn {
  opacity: 1;
  pointer-events: auto;
  transition: opacity 0.14s linear;
}
.toll {
  width: min(24rem, 92vw);
  box-sizing: border-box;
  text-align: center;
  color: var(--m-title);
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
  padding-inline: 1.2em;
}
/* A phone held sideways has room beside a notice, not below it. */
@media (max-height: 480px) {
  .notices {
    display: flex;
    justify-content: center;
    gap: 8px;
  }
  .notices > * {
    margin-inline: 0;
  }
}
.berth {
  display: flex;
  gap: 0.45em;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
}
.berth button:where(:not(.pin-toggle)) {
  min-height: 44px;
}
.berth .fitted {
  display: block;
  color: var(--m-title);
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
  border-bottom: 1px solid var(--m-brass);
  background: var(--m-panel);
  color: var(--m-text);
  font: 13px/1.35 var(--m-sans);
}
.save-note {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.9em;
  margin: 0;
}
.save-note button {
  flex: none;
  min-height: 44px;
  padding: 0 1em;
  border: 1px solid var(--m-brass);
  border-radius: 6px;
  background: var(--m-raised);
  color: var(--m-title);
  font: inherit;
  cursor: pointer;
}
.sailing {
  position: fixed;
  inset: calc(var(--safe-top) + var(--strip, 0px)) var(--safe-right) var(--safe-bottom) var(--safe-left);
  font: 14px/1.35 var(--m-sans);
  pointer-events: none;
  color: var(--m-text);
  font-variant-numeric: tabular-nums lining-nums;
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
  border-radius: 8px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  padding: 0.75em;
}
.full {
  inset: 0.65em;
  z-index: 10;
}
strong {
  font: 600 1.18em var(--m-serif);
  color: var(--m-title);
}
small {
  color: var(--m-dim);
}
.location,
.conditions,
.map,
.helm {
  display: grid;
  gap: 0.32em;
}
.captain-plate {
  position: absolute;
  top: 0.8em;
  left: 0.8em;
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
  top: 9em;
  width: fit-content;
  max-width: min(23em, 40vw);
  padding: 0.6em 0.85em;
  font-size: 13px;
  gap: 0.24em;
}
.sailing:not(.compact) .location small {
  max-width: 26em;
  text-wrap: balance;
}
.sailing:not(.compact) .conditions {
  padding: 5px 0.9em 5px 5px;
  border-radius: 57px 10px 10px 57px;
  font-size: 13px;
  width: auto;
}
.ground-banner {
  display: flex;
  flex-direction: column;
  gap: 0.15em;
  padding: 0.3em 0.55em;
  border-left: 3px solid var(--m-sea);
  background: #1c434a80;
  font-size: 0.92em;
}
.bout-pill {
  color: var(--m-title);
  font-weight: 700;
}
.sighting-note {
  color: var(--m-sea);
  font-style: italic;
}
.sea-log {
  font-size: 0.9em;
  border-top: 1px solid var(--m-line);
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
}
/* A round chart in a brass ring, with its name on a plate below. */
.sailing:not(.compact) .map {
  gap: 0;
  width: 178px;
  padding: 0;
  background: none;
  box-shadow: none;
}
.sailing:not(.compact) .map canvas {
  box-sizing: border-box;
  width: 170px;
  height: 170px;
  border-radius: 50%;
}
.sailing:not(.compact) .map .rim {
  position: absolute;
  top: -7px;
  left: -3px;
  width: 184px;
  height: 184px;
  pointer-events: none;
}
.sailing:not(.compact) .map .plate {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 5px;
  box-sizing: border-box;
  width: 172px;
  margin-top: -14px;
  padding: 7px 10px 9px;
  border-radius: 7px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
}
.map canvas {
  cursor: crosshair;
}
.whereabouts {
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-sizing: border-box;
  width: 100%;
}
.whereabouts > span {
  display: grid;
  min-width: 0;
}
.whereabouts strong {
  overflow: hidden;
  font-size: 1.1em;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.views {
  display: flex;
  gap: 5px;
  width: 100%;
}
.views button {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
  padding-block: 0.25em;
}
.views .own-eyes {
  --icon: 21px;
  flex: none;
  padding-inline: 0.45em;
}
.quest-slot {
  position: absolute;
  top: 262px;
  right: 1em;
  width: 250px;
}
.target {
  position: absolute;
  z-index: 3;
  top: max(1em, var(--slip-end, 0px) + 8px);
  left: 50%;
  transform: translateX(-50%);
}
/* Between the captain and the purse when both leave the room, else a row lower. */
@media (max-width: 1460px) {
  .target {
    top: max(126px, var(--slip-end, 0px) + 8px);
  }
}
/* On a phone it is one line under the captain's standing, beside the compass. */
.compact .quest-slot {
  top: 58px;
  right: 6px;
  width: auto;
  max-width: min(300px, 100% - 92px);
}
.quest-slot:empty {
  display: none;
}
.hide-hint {
  bottom: 1em;
  left: 50%;
  margin: 0;
  padding: 0.5em 1em;
  transform: translateX(-50%);
  pointer-events: none;
}
/* Over open sky, clear of the helm and the plaques on every layout. */
.late-chart {
  top: 32%;
  bottom: auto;
  box-sizing: border-box;
  width: max-content;
  max-width: calc(100% - 2em);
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
  gap: 7px;
}
.course {
  flex-wrap: wrap;
  padding: 0 0.35em 0.4em;
  border-bottom: 1px solid var(--m-line);
}
.bound {
  display: grid;
  flex: 1 1 12em;
  min-width: 0;
}
.bound strong {
  font-size: 1.1em;
}
.away {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.32em;
  padding: 0.25em 0.6em;
  font-size: 0.92em;
}
.readings {
  padding: 0 0.5em;
}
.sailing:not(.compact) .readings {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  font-size: 15px;
}
.sailing:not(.compact) .readings strong {
  min-width: 3.3em;
  padding: 1px 10px 2px;
  border: 1px solid #7d5c2c;
  border-radius: 14px;
  background: #0a0604;
  font-size: 17px;
  text-align: center;
}
.rig-reading {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 0.55em;
  white-space: nowrap;
}
.rig-reading > span::first-letter {
  text-transform: uppercase;
}
.rig-reading small {
  color: var(--m-bad);
  font-weight: 700;
}
button:where(:not(.action-slot, .clear)) {
  font: inherit;
  font-weight: 700;
  color: var(--m-title);
  border-radius: 5px;
  background: var(--m-raised);
  border: 1px solid #7d5c2c;
  box-shadow: inset 0 1px #ffffff1f;
  padding: 0.45em 0.8em;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  white-space: nowrap;
  transition: filter var(--m-quick);
}
.orders button {
  position: relative;
  flex: 1;
}
.sailing:not(.compact) .orders button {
  --icon: 25px;
  display: grid;
  justify-items: center;
  align-content: center;
  width: 62px;
  height: 54px;
  padding: 2px;
  background: radial-gradient(circle at 50% 28%, #35535d, #1a2d36 60%, #101d24);
  font-size: 12px;
  line-height: 1.1;
}
.orders .m-key {
  position: absolute;
  top: -5px;
  left: -4px;
}
.sailing:not(.compact) .orders button:is(:first-child, :last-child) {
  --icon: 31px;
}
.sailing:not(.compact) .orders button:is(:first-child) .m-key {
  z-index: 1;
}
button.gold,
button:where(:not(.action-slot, .clear)):active,
button:where(:not(.action-slot, .clear))[aria-pressed='true'],
.sailing:not(.compact) .orders button:is(:active, [aria-pressed='true']) {
  color: var(--m-ink);
  border-color: #ffe9b4;
  background: var(--m-gold);
}
button:focus-visible {
  outline: 2px solid var(--m-focus);
  outline-offset: 2px;
}
button:disabled {
  opacity: 0.6;
  cursor: default;
}
@media (hover: hover) {
  button:where(:not(.action-slot, .clear)):hover:enabled {
    border-color: #ffe9b4;
    filter: brightness(1.2);
  }
}
/* A narrower window: the captain, the notes and the compass keep to the left edge. */
@media (max-width: 960px) and (min-height: 521px) {
  .sailing:not(.compact) .tools {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.6em;
    padding: 0.8em;
  }
  .sailing:not(.compact) :is(.captain-plate, .location, .conditions) {
    position: static;
  }
  .target {
    top: 74px;
    right: 208px;
    left: auto;
    transform: none;
  }
}
/* A short one: the goal stands beside the small chart, not between it and the action bar. */
@media (max-width: 1180px) and (max-height: 660px) {
  .sailing:not(.compact) .quest-slot {
    top: 72px;
    right: 208px;
    width: 230px;
  }
  .target {
    top: 214px;
  }
}
@media (max-width: 870px) {
  .location {
    max-width: min(16em, var(--safe-width) - 14em);
    overflow-wrap: anywhere;
  }
  .location button {
    white-space: normal;
  }
}
</style>
<style scoped src="./mobileSailing.css"></style>
<style scoped>
/* The helm sets the height of what stands on it: the gold actions, or the hunt controls.
   The split thumb controls in landscape already leave room between the pods. */
.sailing:not(.compact) .helm-stack {
  position: absolute;
  inset: 0 0 14px;
  display: grid;
  grid-template-rows: 1fr auto auto;
  justify-items: center;
  gap: 10px;
}
/* A tablet on its side has its thumb controls in two pods: the hint stands under the gold actions. */
@media (orientation: landscape) and (min-width: 540px) {
  .sailing.compact .hint {
    position: absolute;
    top: calc(var(--standing-room, 12px) + 60px);
    left: 50%;
    transform: translateX(-50%);
  }
}
@media (max-width: 355px) {
  .sailing.compact.hunting .orders button.heave-to {
    font-size: 12px;
    padding-inline: 1px;
  }
}
.sailing:not(.compact) .helm {
  grid-row: 3;
  position: static;
  transform: none;
  min-width: 340px;
  max-width: min(30em, 100% - 32px);
  padding: 9px 12px 12px;
  gap: 7px;
}
/* The course or the quay orders share one row with their buttons. */
.sailing:not(.compact) .helm:has(.berth, .course) {
  max-width: min(42em, 100% - 32px);
}
.sailing:not(.compact) .quick-actions {
  grid-row: 2;
}
.sailing.hunting:not(.compact) .helm {
  width: min(368px, 100% - 32px);
}
/* Six orders, one of them "Heave to", share the width of the fight's own panel. */
.sailing.hunting:not(.compact) .orders {
  gap: 4px;
}
.sailing.hunting:not(.compact) .orders button {
  width: auto;
  min-width: 0;
  padding-inline: 0;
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
