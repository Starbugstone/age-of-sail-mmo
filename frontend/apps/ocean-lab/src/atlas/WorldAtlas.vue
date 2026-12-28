<script setup lang="ts">
import starCatalogueUrl from '@shared/data/astronomy/stars.json?url';
import {
  computed,
  inject,
  provide,
  ref,
  shallowRef,
  nextTick,
  onMounted,
  onBeforeUnmount,
  watch,
  defineAsyncComponent,
} from 'vue';
import blurbs from 'virtual:place-blurbs';
import { type EnvironmentState, type Vec2, msToKnots, clamp } from '@aos/contracts';
import type { KrakenWindow } from '@aos/net-sync';
import { UiIcon } from '@aos/ui';
import {
  panChart,
  transformChart,
  PointerGesture,
  type AnchoredZoom,
  type ChartView,
  chartScale,
  boundedChartCentre,
  canvasToWorld,
  worldToCanvas,
} from '@aos/ui';
import {
  towns,
  coordinates,
  waterfront,
  bounds,
  type Hit,
  type LabelBox,
  type ShipMark,
  type Town,
  type Site,
  type ChartLayers as Layers,
} from './chart';
import { draw, onDryLand, openingSpanM, prepareChart, sites } from './chartDraw';
import { onSheet } from './chartSheet';
import { catchLabel } from './fishCatch';
import type { FishingMark } from './fishingChart';
import { groundKindLabel, groundMethodHint, nearestOffshoreGround, type Bank } from './fishing';
import { chartMarker } from './chartMarker';
import { arrivalTimes, duration, type Passage } from './arrival';
import { landmarks } from './town';
import bank from '@shared/data/economy/bank.json';
import { profile, commodities, soloInventory } from './markets';
import { distance } from './geography';
import { DISC_PX, easedView, Glide, goalPlace } from './chartMotion';
import { cargoPlanKey } from './cargoPlan';
import { sales, saleOf } from './chartSales';
import type { Bearings } from './captainLog/logGuide';
import { questSign, questWord } from './quest/questMark';
import './quest/questMark.css';
import type { QuestPin } from './quest/questPins';
import type { Pursuit } from './captainLog/pursuit';
import { useChartStep } from './captainLog/useStep';
import { normal } from './directory';
import { matchingPorts, portRange, portsByDistance, products } from './portSearch';
import PortMarket from './PortMarket.vue';
import CrisisMark from './crisis/CrisisMark.vue';
import MarkTie from './MarkTie.vue';
import CrisisCall from './crisis/CrisisCall.vue';
import { crisisKey } from './crisis/useCrisis';
import { arrivalHint, laneTag, loadArrivals, LANE_MARK, type ArrivalBoard } from './arrivals';
import { browserStore, type SoloStore } from './soloStore';
import ChartPins from './ChartPins.vue';
import PinEditor from './PinEditor.vue';
import PinIcon from './PinIcon.vue';
import SightIcon from './SightIcon.vue';
import NeedsBadge from './NeedsBadge.vue';
import { outpostById } from './outposts';
import { outpostBookKey, outpostNews, wants } from './outpostStores';
import { sightMarks } from './sights';
import { pointOfInterestAt, pointOfInterestLabels, type PointOfInterest } from './pointsOfInterest';
import {
  defaultGlyph,
  layoutPins,
  newPinId,
  pinBookKey,
  pinHeading,
  pinKind,
  pinScale,
  pinText,
  pinTitle,
  pinTown,
  soloPinBook,
  townNear,
  type ChartPin,
  type PinNotice,
  type PinMark,
} from './chartPins';
import { currentReports, foodLabel, foodNewsKey, reliefPassage, reportAge } from './foodNews';
import { marketMark, since, sourceText, type MarketBook } from './marketBook';
import { apiRequest } from '../apiRequest';
import { readKnowledge } from './marketKnowledge';
import { countryName } from './countries';
import { portAt, sightBound } from './bound';
import CourseCard from './CourseCard.vue';
import ChartLayers from './ChartLayers.vue';
import TownPin from './TownPin.vue';
import krakenRules from '@shared/data/pve/kraken-online.json';
import ReachSign from './quest/ReachSign.vue';
import { reachOfHunt } from './quest/reach';
import { huntStory, huntWords } from './quest/reachWords';
import HuntSign from './kraken/HuntSign.vue';
import { atHuntStation, huntMark, huntNotice, insideHunt, routeEntersHunt, type HuntNotice } from './kraken/huntChart';
const marketOpen = ref(false);

const TownVisit = defineAsyncComponent(() => import('./TownVisit.vue'));
/**
 * `online`: the server's markets and weather; `sharedSea`: the ship sails the shared sea (also a
 * guest with a local market); `store`: where a solo voyage keeps its purse and hold.
 */
const props = withDefaults(
  defineProps<{
    compact?: boolean;
    ship?: ShipMark & Partial<Bearings>;
    passage?: Passage;
    utcNow?: () => number;
    online?: boolean;
    sharedSea?: boolean;
    krakenWindows?: readonly KrakenWindow[];
    krakenNowMs?: number;
    krakenWarning?: string;
    store?: SoloStore;
    /** Server time left to the destination while a voyage sails there; replaces the local estimate of it. */
    voyageSeconds?: number | null;
    offlineStatus?: string;
    /** Town id to open on, for showing a town from the market book. */
    focus?: string;
    /** The goal or commission in hand. */
    goal?: Pursuit;
    /** Where somebody waits for the captain, or something new was sighted. */
    quests?: readonly QuestPin[];
  }>(),
  {
    compact: false,
    ship: undefined,
    passage: undefined,
    utcNow: undefined,
    online: false,
    sharedSea: false,
    krakenWindows: () => [],
    krakenNowMs: 0,
    krakenWarning: '',
    store: () => browserStore(),
    voyageSeconds: null,
    offlineStatus: '',
    focus: undefined,
    goal: undefined,
    quests: () => [],
  },
);
const knowledge = shallowRef<MarketBook>();
const journal = inject(foodNewsKey, null);
const reportTime = ref(props.utcNow?.() ?? Date.now());
let receivedAt = performance.now();
const timer = window.setInterval(() => {
  reportTime.value = knowledge.value
    ? knowledge.value.serverTimeMs + performance.now() - receivedAt
    : (props.utcNow?.() ?? Date.now());
}, 60000);
onBeforeUnmount(() => clearInterval(timer));
const foodReports = computed(() => {
  const now = reportTime.value;
  const reports = journal?.read(now, knowledge.value) ?? currentReports([], now, knowledge.value);
  return new Map(
    [...reports].map(([id, r]) => [
      id,
      {
        label: foodLabel(r, now) + reliefPassage(r, now, props.passage, props.ship?.legs, props.voyageSeconds),
        age: reportAge(r, now),
      },
    ]),
  );
});
/** Fishing grounds stay off until asked for: over the whole sea they hide the towns. */
const layers = ref<Layers>({
  pins: true,
  prices: true,
  food: true,
  fishing: false,
  villages: false,
  sites: false,
  sights: true,
  ships: true,
  goal: true,
});
const layersOpen = ref(false);
/** What the hold, or the good being looked for, fetches in each port with known prices. */
const fetched = computed(() =>
  sales(knowledge.value, props.online ? {} : soloInventory(props.store).hold, product.value),
);
const portMark = (id: string) => {
  if (!knowledge.value || !layers.value.prices) return;
  const sale = saleOf(fetched.value, id);
  const known = id in knowledge.value.entries;
  return {
    ...(known ? { color: marketMark(knowledge.value, id, product.value).color } : {}),
    ...(sale ? { sale } : {}),
  };
};
/** "Prices 2 h ago · seen in port", or nothing for a port the captain knows nothing about. */
function priceNews(id: string) {
  const entry = knowledge.value?.entries[id];
  return (
    entry && 'Prices ' + since(entry.observedAt, reportTime.value) + ' · ' + sourceText(entry.source, entry.sourceRef)
  );
}
onMounted(async () => {
  try {
    const { book } = await readKnowledge(
      { online: props.online, sharedSea: props.sharedSea, store: props.store },
      props.utcNow?.() ?? Date.now(),
    );
    receivedAt = performance.now();
    reportTime.value = book.serverTimeMs;
    knowledge.value = book;
  } catch {
    // Navigation remains available while the book is offline.
  }
});
const underWay = computed(() => props.online || props.sharedSea);
const emit = defineEmits<{
  ashore: [Town, EnvironmentState];
  depart: [string];
  cargo: [number];
  close: [];
  plot: [Vec2, boolean];
  edit: [number, Vec2, Vec2 | null];
}>();
function findShip() {
  if (!props.ship) return;
  clearSelection();
  move(props.ship.pos, 12000);
}
const coastUrl = new URL('../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url).href;
const canvas = ref<HTMLCanvasElement>();
/** Open water or a fishing ground the captain pointed at: what the place card then describes. */
type Spot = Vec2 & { name: string; note?: string; sight?: PointOfInterest };
const spot = shallowRef<Spot>();
const search = ref('');
const selected = shallowRef<Town | Site>();
const town = computed(() => (selected.value && 'name' in selected.value ? selected.value : undefined));
const goods = (id?: string) => commodities.find((c) => c.id === id)?.name;
const market = computed(() => (town.value ? profile(town.value) : undefined));
// Expected NPC trader arrivals (docs/economy.md#expected-arrivals): one board per tick, never on the movement poll.
const arrivals = shallowRef<ArrivalBoard>();
function refreshArrivals() {
  void loadArrivals(props.online, props.utcNow?.() ?? Date.now()).then((board) => {
    if (board) arrivals.value = board;
  });
}
const lane = computed(() => (town.value ? arrivalHint(arrivals.value, town.value) : undefined));
const view = shallowRef<ChartView>({ center: { x: 0, z: 0 }, spanM: 4000000, rotationRad: 0 });
/**
 * What the last frame drew: the marks over the canvas follow it, so they never run ahead of the coast.
 * `view` is where the captain asked to be, at once; the drawing eases there.
 */
const seen = shallowRef({ view: view.value, w: 0, h: 0, labels: [] as LabelBox[], grounds: [] as FishingMark[] });
const project = (p: Vec2) => worldToCanvas(p, seen.value.view, seen.value.w, seen.value.h);
const scale = computed(() => chartScale(seen.value.view.spanM));
const visiting = ref(false);
/** Which ports the directory lists. */
const lists = {
  all: 'All ports',
  known: 'Ports with known prices',
  food: 'Food shortages',
  villages: 'Villages',
  landmarks: 'Ports with a landmark',
} as const;
const only = ref<keyof typeof lists>('all');
/** A screenful first, so that the chart opens at once; the rest of the page follows when the sheet is up. */
const pageSize = ref(14);
const product = ref('');
// Keep a stable list under the pointer while the ship moves between HUD samples.
const reference = shallowRef({ ...(props.ship?.pos ?? view.value.center) });
watch(
  () => props.ship?.pos ?? view.value.center,
  (pos) => {
    if (distance(reference.value, pos) >= 100) reference.value = { ...pos };
  },
);
const nearest = computed(() => portsByDistance(reference.value));
// The captain's pins (docs/chart-pins.md). The game provides the book; a chart opened on its own keeps one in the solo store.
const book = inject(pinBookKey, null) ?? soloPinBook(props.store);
provide(pinBookKey, book);
/** One-shot: the next tap on the chart places a pin instead of plotting a waypoint. */
const placing = ref(false);
type AtlasPage = 'map' | 'route' | 'towns' | 'pins';
const list = ref<AtlasPage>(props.compact ? 'map' : 'towns');
const directory = ref<HTMLElement>();
function openPage(page: AtlasPage) {
  list.value = page;
  placing.value = false;
  void nextTick(() => {
    if (directory.value) directory.value.scrollTop = 0;
  });
}
watch(
  () => props.compact,
  (phone) => {
    if (!phone && (list.value === 'map' || list.value === 'route')) openPage('towns');
  },
);
function showRoute() {
  if (props.compact) openPage('route');
}
function placeOnChart() {
  const placingNext = !placing.value;
  if (props.compact) openPage('map');
  placing.value = placingNext;
}
const pinId = ref<string>();
const pin = computed(() => book.pins.value.find((p) => p.id === pinId.value));
/** The selected pin's place when it belongs to no town: what the details then describe. */
const freePin = computed(() => (pin.value && !pin.value.port ? { x: pin.value.x, z: pin.value.z } : undefined));
/** The pin removed last, until the next pin action: Undo puts it back. */
const removed = shallowRef<ChartPin>();
/** How long a Kraken stays under after a solo hunt. */
const restMin = krakenRules.restMs / 60000;
const hunts = computed(() => props.krakenWindows.flatMap((area) => huntNotice(area, props.krakenNowMs) ?? []));
/** The Kraken under the chosen place, else the nearest to the ship. */
const hunt = computed(() => hunts.value.find((h) => insideHunt(h.area, point.value)) ?? hunts.value[0]);
const seaMarks = computed(() => {
  const { w, h, labels, view: at } = seen.value;
  return hunts.value.flatMap((notice) => {
    const { area } = notice;
    const mark = huntMark(project(area), (w * area.radiusM) / at.spanM, w, h, labels);
    return mark ? [{ ...mark, notice }] : [];
  });
});
const crisis = inject(crisisKey, null);
const trouble = computed(() => {
  const page = crisis?.page.value;
  const place = page && towns.find((t) => t.id === page.port);
  return place && !placing.value && seen.value.w ? { page, place, ...project(place.pos) } : undefined;
});
const foodMarks = computed(() => {
  const { w, h } = seen.value;
  if (!w || !h || placing.value || !layers.value.food) return [];
  return [...foodReports.value].flatMap(([id, { label, age }]) => {
    const place = towns.find((t) => t.id === id);
    if (!place) return [];
    const { x, y } = project(place.pos);
    const showAge = town.value === place || seen.value.view.spanM < 250000;
    const inset = showAge ? 52 : 15;
    return x < 0 || x > w || y < 0 || y > h
      ? []
      : [
          {
            place,
            age: showAge ? age : '',
            x: clamp(x, inset, w - inset),
            y: clamp(y - 22, 15, h - 15),
            title: place.name + ' · ' + label,
          },
        ];
  });
});
// Places that take provisions, with what the captain saw on the last visit (docs/economy.md#outpost-provisions).
const outpostBook = inject(outpostBookKey, null);
function outpostNeeds(id: string) {
  const outpost = outpostById(id);
  return outpost && !outpost.closed
    ? outpostNews(outpost, outpostBook?.seen.value[id], props.utcNow?.() ?? Date.now())
    : undefined;
}
const sights = computed(() => {
  const { w, h } = seen.value;
  if (!layers.value.sights || placing.value) return [];
  return sightMarks(seen.value.view.spanM, w, h, project, seen.value.labels, sight.value?.id, outpostNeeds);
});
const pinSize = computed(() => pinScale(seen.value.view.spanM));
const marks = computed(() => {
  const { w, h } = seen.value;
  if (!layers.value.pins || !w || !h) return [];
  return layoutPins(book.pins.value, project, w, h, seen.value.view.spanM, pinId.value);
});
const townPins = computed(() => {
  const byTown = new Map<string, ChartPin[]>();
  for (const p of book.pins.value) if (p.port) byTown.set(p.port, [...(byTown.get(p.port) ?? []), p]);
  return byTown;
});
const herePins = computed(() => (town.value ? (townPins.value.get(town.value.id) ?? []) : []));
const pinSearch = ref('');
const pinOrder = ref<'nearest' | 'newest'>('nearest');
const listedPins = computed(() => {
  const key = normal(pinSearch.value.trim());
  const rows = book.pins.value.map((p) => ({
    pin: p,
    heading: pinHeading(p),
    detail: p.note ? pinTitle(p) : '',
    metres: distance(reference.value, p),
  }));
  const found = key ? rows.filter((r) => normal(r.heading + ' ' + pinText(r.pin)).includes(key)) : rows;
  return pinOrder.value === 'nearest' ? found.sort((a, b) => a.metres - b.metres) : found.reverse();
});
/** Where a course to the pin ends: off the quay for a town, else the pin itself. */
const pinCourse = (p: ChartPin) => pinTown(p)?.approach ?? pointOfInterestAt(p)?.approach ?? { x: p.x, z: p.z };
function plotTo(at: Vec2, append = false) {
  emit('plot', { x: at.x, z: at.z }, append);
}
function clearSelection() {
  selected.value = undefined;
  pinId.value = undefined;
  spot.value = undefined;
}
/** Anything the place card can describe. */
const chosen = computed(() => !!(selected.value || spot.value || pin.value));
function chooseSpot(at: Vec2, name = onDryLand(at) ? 'This spot' : 'Open water', note?: string) {
  clearSelection();
  if (directory.value) directory.value.scrollTop = 0;
  spot.value = { x: at.x, z: at.z, name, note };
  showRoute();
}
/** A light, fort or ruin: its story, and water beside it to sail for. */
function chooseSight(place: PointOfInterest) {
  chooseSpot(place.pos, place.name);
  spot.value = { ...spot.value!, sight: place };
  if (props.compact) move(place.pos);
}
/** Selects the pin; `show` also brings a pin on open chart into view (a town's pin always shows its town). */
function pickPin(p: ChartPin, show = false) {
  removed.value = undefined;
  placing.value = false;
  const place = pinTown(p);
  if (place) select(place);
  else {
    selected.value = spot.value = undefined;
    if (show) move(p, Math.min(view.value.spanM, 190000));
  }
  pinId.value = p.id;
  if (!place) showRoute();
}
function addPin(at: Vec2, place?: Town, note = '') {
  const made: ChartPin = {
    id: newPinId(),
    x: at.x,
    z: at.z,
    icon: defaultGlyph,
    good: null,
    port: place?.id ?? null,
    note,
  };
  // The book shows the pin at once, so it can be selected before the server answers.
  void book.put(made);
  const kept = book.pins.value.find((p) => p.id === made.id);
  if (kept) pickPin(kept);
  else placing.value = false;
}
/** P, or the card's button: the town's own pin once, else a new pin on the spot. */
function pinHere() {
  const had = town.value && herePins.value.find((p) => !p.good);
  if (had) pinId.value = had.id;
  else
    addPin(
      town.value?.pos ?? selected.value?.landing ?? spot.value ?? view.value.center,
      town.value,
      spot.value?.sight?.name,
    );
}
/** The pin beside a town's name was pressed: open its mark and note, or offer to put it back. */
function townPinned(notice: PinNotice) {
  removed.value = notice.removed;
  pinId.value = notice.pinned?.id;
}
async function removePin(p: ChartPin) {
  if (!(await book.remove(p.id))) return;
  removed.value = p;
  if (pinId.value === p.id) pinId.value = undefined;
}
function restorePin() {
  const p = removed.value;
  removed.value = undefined;
  if (!p) return;
  void book.put(p);
  if (book.pins.value.some((kept) => kept.id === p.id)) pickPin(p, true);
}
/** Opens a cluster: far enough in for its pins to stand apart, at least four times closer. */
function zoomPins(mark: PinMark) {
  const xs = mark.pins.map((p) => p.x);
  const zs = mark.pins.map((p) => p.z);
  const aspect = seen.value.w / Math.max(1, seen.value.h);
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...zs) - Math.min(...zs)) * aspect);
  clearSelection();
  move(mark.at, Math.max(8000, Math.min(view.value.spanM / 4, extent * 2.5)));
}
function showTownPins(port: string) {
  const place = towns.find((t) => t.id === port);
  if (place) select(place);
}
function cancelPlacing(e: KeyboardEvent) {
  if (!placing.value) return;
  // Escape ends placing only; it does not also close the chart.
  e.stopPropagation();
  placing.value = false;
}
const filtered = computed(() => {
  const key = normal(search.value.trim());
  const begins = (name: string) => normal(name).startsWith(key);
  const found = matchingPorts(nearest.value, search.value, product.value).filter(
    ({ town }) =>
      only.value === 'all' ||
      (only.value === 'known' && !!knowledge.value?.entries[town.id]) ||
      (only.value === 'food' && foodReports.value.has(town.id)) ||
      (only.value === 'villages' && town.rank === 4) ||
      (only.value === 'landmarks' && !!landmarks[town.id]),
  );
  // A name that begins as typed comes before one that only contains it, or that answers by another name.
  return key ? found.sort((a, b) => Number(begins(b.town.name)) - Number(begins(a.town.name))) : found;
});
watch([product, search, only], () => {
  pageSize.value = 60;
});
const gesture = new PointerGesture();
const legs = computed(() => props.ship?.legs ?? []);
const times = computed(() => {
  const local = props.passage ? arrivalTimes(props.passage, legs.value).map(duration) : [];
  const server = props.voyageSeconds ?? null;
  if (server !== null && local.length) local[local.length - 1] = duration(server);
  return local;
});
const moving = shallowRef<{ index: number; original: Vec2; x: number; y: number }>();
function focusStop(p: Vec2) {
  // A stop at a port shows that port.
  const place = sightBound(p);
  if (place && !props.compact) {
    chooseSight(place);
    return move(place.pos, Math.min(40000, view.value.spanM));
  }
  const at = portAt(p);
  if (at && !props.compact) return select(at);
  if (props.compact) openPage('map');
  clearSelection();
  move(p, 12000);
  canvas.value?.focus();
}
const point = computed(
  () => town.value?.pos ?? selected.value?.landing ?? freePin.value ?? spot.value ?? view.value.center,
);
/** The named light, fort or ruin the card describes, pinned or not. */
const sight = computed(() => spot.value?.sight ?? (freePin.value && pointOfInterestAt(freePin.value)));
const sightOutpost = computed(() => sight.value && outpostById(sight.value.id));
/** Where Set course sails: off the quay of a port, else the place itself. */
const destination = computed(() => selected.value?.approach ?? sight.value?.approach ?? freePin.value ?? spot.value);
/** The present course already ends there: offering to set it again would only confuse. */
const headedThere = computed(() => {
  const end = legs.value.at(-1);
  return !!end && !!destination.value && distance(end, destination.value) < 1;
});
const huntReach = computed(() => reachOfHunt(hunt.value!.area, props.sharedSea));
const huntHere = computed(() => hunt.value && insideHunt(hunt.value.area, point.value));
const withinHunt = computed(() => hunt.value && props.ship && insideHunt(hunt.value.area, props.ship.pos));
const atHuntCentre = computed(
  () =>
    hunt.value &&
    props.ship &&
    !selected.value &&
    !freePin.value &&
    atHuntStation(hunt.value.area, props.ship.pos, point.value),
);
const lateForHunt = computed(() => {
  if (!huntHere.value || withinHunt.value || !hunt.value || !props.passage) return false;
  const [seconds] = arrivalTimes(props.passage, [point.value]);
  return seconds !== undefined && props.krakenNowMs + seconds * 1000 >= hunt.value.area.endsMs;
});
const onCourse = ({ area }: HuntNotice) => !!props.ship && routeEntersHunt(area, props.ship.pos, legs.value);
const huntTitle = (notice: HuntNotice) =>
  `Show Kraken hunting ground · ${notice.area.name} · ${notice.countdown} · ${notice.until}${onCourse(notice) ? ' · On your route' : ''}`;
/** Pressed again on the hunt already shown, the sign in the header goes on to the next one. */
function nextHunt() {
  const all = hunts.value;
  const next = huntHere.value ? all[(all.indexOf(hunt.value!) + 1) % all.length] : hunt.value;
  if (next) findHunt(next);
}
function findHunt(notice: HuntNotice) {
  const { x, z, radiusM, name } = notice.area;
  placing.value = false;
  chooseSpot({ x, z }, 'Kraken · ' + name);
  move({ x, z }, Math.max(8000, radiusM * 10));
  void nextTick(() => {
    if (directory.value) directory.value.scrollTop = 0;
    canvas.value?.focus({ preventScroll: true });
  });
}
/** The pointed-at place, drawn as a ring until the captain sails or looks elsewhere. */
const spotMark = computed(() => (spot.value && !spot.value.sight && seen.value.w ? project(spot.value) : null));
/** The next step of the goal in hand, when it has a place. */
const step = useChartStep(props, reference, inject(cargoPlanKey, null)?.plan);
const goalMark = computed(() => {
  const place = step.value?.place;
  const { w, h } = seen.value;
  if (!place || !w || placing.value || !layers.value.goal) return;
  const at = project(place.at);
  if (at.x < 0 || at.y < 0 || at.x > w || at.y > h) return;
  const mark = props.compact
    ? goalPlace(at, props.ship && project(props.ship.pos), w, h)
    : { ...at, aside: false, foot: h };
  return { ...mark, at };
});
const questMarks = computed(() => {
  const { w, h } = seen.value;
  if (!w || placing.value) return [];
  return props.quests
    .map((quest) => ({ ...quest, ...project(quest.at) }))
    .filter(({ x, y }) => x >= 0 && y >= 0 && x <= w && y <= h);
});
function showQuest({ at, port, title }: QuestPin) {
  const place = port && towns.find((t) => t.id === port);
  if (place) return select(place);
  chooseSpot(at, title);
  move(at, Math.min(190000, view.value.spanM));
}
function showGoal() {
  const place = step.value?.place;
  if (!place) return;
  const port = portAt(place.at);
  if (port) select(port);
  else {
    chooseSpot(place.at, place.name, step.value!.text);
    move(place.at, Math.min(190000, view.value.spanM));
  }
}
const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const wind = computed(() => {
  const { windFromRad: from, windSpeedMs } = props.ship ?? {};
  if (from === undefined || windSpeedMs === undefined) return;
  const point = points[((Math.round((from * 8) / Math.PI) % 16) + 16) % 16];
  return { turn: from + Math.PI, text: point + ' ' + Math.round(msToKnots(windSpeedMs)) + ' kn' };
});
const nearTown = computed(() => (town.value || !chosen.value ? undefined : townNear(point.value)));
const legEstimate = (p: Vec2) => (props.passage ? duration(arrivalTimes(props.passage, [p])[0]!) : undefined);
const berth = computed(() => (town.value ? coordinates(waterfront(town.value)) : null));
const geo = computed(() => coordinates(point.value));
const grounds = computed(() => seen.value.grounds);
const portNames = new Map(towns.map((t) => [t.id, t.name]));
function formatSize(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}
function fishingTitle(mark: FishingMark) {
  if (mark.count > 1) return 'Zoom to ' + mark.count + ' fishing grounds';
  const b = mark.bank;
  if (!b.offshore) {
    return `Fishing ground near ${portNames.get(b.port)} · Reef (${b.radiusM} m) · ${groundMethodHint(b)} · ${catchLabel(b.kind)}`;
  }
  const boutText = mark.bout ? ' · Birds working now' : '';
  const lampText = b.nightOnly ? (mark.lampOpen ? ' · Active now' : ' · Opens at dusk') : '';
  return `${b.name} · ${groundKindLabel(b.kind)} (${formatSize(b.radiusM)}) · ${groundMethodHint(b)} · ${catchLabel(b.kind)}${boutText}${lampText}`;
}
function markBadge(mark: FishingMark) {
  if (mark.count > 1) return String(mark.count);
  const b = mark.bank;
  const { spanM } = seen.value.view;
  if (!b.offshore) return spanM <= 50000 ? 'Reef' : '';
  if (spanM <= 140000) return b.name;
  switch (b.kind) {
    case 'shoal':
      return mark.bout ? 'Shoal · Boil' : 'Shoal';
    case 'bank':
      return 'Fishing bank';
    case 'trolling-lane':
      return 'Troll lane';
    case 'lamp':
      return 'Lamp';
    default:
      return 'Fishing';
  }
}
function chooseGround(mark: FishingMark, shift: boolean) {
  const { x, z } = mark.bank;
  if (mark.count > 1) {
    clearSelection();
    move({ x, z }, Math.max(12000, view.value.spanM / 4));
  } else if (shift && legs.value.length) plotTo({ x, z }, true);
  else chooseFishing(mark.bank);
}
function chooseFishing(bank: Bank) {
  const name = bank.offshore ? bank.name : 'Reef near ' + portNames.get(bank.port);
  chooseSpot(bank, name, [groundKindLabel(bank.kind), groundMethodHint(bank), catchLabel(bank.kind)].join(' · '));
  if (props.compact) move(bank);
}
function findFishing() {
  if (!props.ship?.bank) return;
  layers.value.fishing = true;
  layersOpen.value = false;
  const spanM = props.ship.bank.offshore ? Math.max(24000, props.ship.bank.radiusM * 18) : 12000;
  chooseFishing(props.ship.bank);
  move(props.ship.bank, spanM);
  canvas.value?.focus();
}
function findOffshore() {
  if (!props.ship) return;
  layers.value.fishing = true;
  layersOpen.value = false;
  const target = props.ship.offshoreBank ?? nearestOffshoreGround(props.ship.pos, props.ship.utcMs ?? Date.now());
  chooseFishing(target);
  move(target, Math.max(48000, target.radiusM * 26));
  canvas.value?.focus();
}
const observer = new ResizeObserver(() => {
  if (full) fit();
  else paint();
});
let full = true,
  frame = 0,
  zoomEnd = 0,
  hits: Hit[] = [];
/** The drawing on its way to `view`, or nothing once it is there. */
let easing: { from: ChartView; since: number } | undefined;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const easeMs = 190;
/** Where the drawing is now: the eased place on the way to `view`. */
function drawn() {
  if (!easing) return view.value;
  const t = (performance.now() - easing.since) / easeMs;
  if (t >= 1) easing = undefined;
  return easing ? easedView(easing.from, view.value, Math.max(0, t)) : view.value;
}
/** Sends the drawing to `view` over a few frames, from wherever it is. A long way off it arrives at once. */
function ease(from: ChartView) {
  const to = view.value;
  const near =
    Math.hypot(to.center.x - from.center.x, to.center.z - from.center.z) < 1.5 * Math.max(from.spanM, to.spanM);
  easing = near && seen.value.w && !still.matches ? { from, since: performance.now() } : undefined;
}
function paint() {
  // Coalesce updates. A delayed frame must still paint even when a new ship
  // position arrives before every animation callback.
  if (frame || visiting.value || marketOpen.value) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const el = canvas.value;
    if (!el) return;
    let grounds: FishingMark[] = [];
    const at = drawn();
    const sheet = draw(el, at, {
      selected: selected.value,
      sites: layers.value.sites,
      ship: layers.value.ships || !props.ship ? props.ship : { ...props.ship, contacts: [] },
      villages: layers.value.villages || only.value === 'villages',
      interacting: !!zoomEnd || !!easing,
      landing: view.value,
      fishing: layers.value.fishing ? (marks) => (grounds = marks) : undefined,
      market: knowledge.value && layers.value.prices ? portMark : undefined,
      compact: props.compact,
      times: times.value,
      goal: goalMark.value && step.value?.place?.at,
    });
    hits = sheet.hits;
    seen.value = { view: at, w: el.clientWidth, h: el.clientHeight, labels: sheet.labels, grounds };
    if (easing || sheet.fading) paint();
  });
}
/** Frame the remaining voyage with room below its last mark for the chart controls. */
async function showVoyage() {
  if (props.compact) openPage('map');
  await nextTick();
  const el = canvas.value;
  if (!props.ship || !legs.value.length || !el) return;
  const points = [props.ship.pos, ...legs.value];
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const left = Math.min(...xs),
    right = Math.max(...xs);
  const top = Math.max(...zs),
    bottom = Math.min(...zs);
  const width = Math.max(1, el.clientWidth);
  const aspect = width / Math.max(1, el.clientHeight - 60);
  const extent = Math.max(right - left, (top - bottom) * aspect);
  const spanM = Math.max(12000, extent * 1.36);
  move({ x: (left + right) / 2, z: (bottom + top) / 2 - (28 * spanM) / width }, spanM);
}
function span() {
  const el = canvas.value!;
  return Math.max(bounds.maxX * 2, (bounds.maxZ * 2 * el.clientWidth) / Math.max(1, el.clientHeight)) * 1.015;
}
function fit() {
  const from = drawn();
  full = true;
  view.value = { center: { x: 0, z: 0 }, spanM: span(), rotationRad: 0 };
  ease(from);
}
function move(center: Vec2, spanM = view.value.spanM, eased = true) {
  const from = drawn();
  full = false;
  view.value = { center: boundedChartCentre(center, bounds), spanM, rotationRad: 0 };
  if (eased) ease(from);
  else easing = undefined;
}
function showOnChart(place: Town) {
  marketOpen.value = false;
  visiting.value = false;
  void nextTick(() => {
    select(place);
    canvas.value?.focus();
  });
}
function select(place: Town | Site) {
  showRoute();
  selected.value = place;
  pinId.value = spot.value = undefined;
  if ('pos' in place) {
    if (directory.value) directory.value.scrollTop = 0;
    const p = waterfront(place),
      c = place.pos;
    const aspect = canvas.value!.clientWidth / Math.max(1, canvas.value!.clientHeight);
    const extent = 2 * Math.max(Math.abs(p.x - c.x), Math.abs(p.z - c.z) * aspect);
    move({ x: (p.x + c.x) / 2, z: (p.z + c.z) / 2 }, Math.min(190000, Math.max(extent, view.value.spanM)));
  } else move(place.landing, Math.min(190000, view.value.spanM));
}
/** `held`: the fingers set the scale themselves, so the drawing follows without easing. */
function zoom(factor: number, anchor?: AnchoredZoom, held = false) {
  const el = canvas.value!;
  const p = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
  // Reproject the current land layer during a wheel burst or pinch.
  // Repaint at native scale once input settles, including in paused solo play.
  if (anchor) {
    clearTimeout(zoomEnd);
    zoomEnd = window.setTimeout(() => {
      zoomEnd = 0;
      paint();
    }, 120);
  }
  const next = transformChart(
    view.value,
    anchor ?? { factor, from: p, to: p },
    el.clientWidth,
    el.clientHeight,
    8000,
    span(),
  );
  if (next.spanM >= span()) fit();
  else move(next.center, next.spanM, !held);
}
function wheel(e: WheelEvent) {
  // From the canvas, not the event target: the wheel also turns over a pin or a fishing mark.
  const rect = canvas.value!.getBoundingClientRect();
  const p = { x: e.clientX - rect.x, y: e.clientY - rect.y };
  const factor = e.deltaY > 0 ? 1.32 : 0.76;
  zoom(factor, { factor, from: p, to: p });
}
function pan(dx: number, dy: number) {
  const el = canvas.value!;
  clearSelection();
  move(panChart(view.value, dx, dy, el.clientWidth, el.clientHeight), view.value.spanM, false);
}
/** The chart runs on a little after a flick, and stops under a finger. */
const glide = new Glide(pan);
function press(e: PointerEvent) {
  const kind = gesture.start(e);
  if (!kind) return;
  glide.stop();
  const el = canvas.value!;
  el.setPointerCapture(e.pointerId);
  moving.value = undefined;
  if (kind === 'pinch') return;
  let nearest = e.pointerType === 'touch' ? 22 : 13;
  legs.value.slice(0, -1).forEach((original, index) => {
    const { x, y } = worldToCanvas(original, view.value, el.clientWidth, el.clientHeight);
    const d = Math.hypot(e.offsetX - x, e.offsetY - y);
    if (d < nearest) {
      moving.value = { index, original, x, y };
      nearest = d;
    }
  });
}
function drag(e: PointerEvent) {
  const motion = gesture.move(e);
  if (motion?.kind === 'drag') {
    if (moving.value) moving.value = { ...moving.value, x: e.offsetX, y: e.offsetY };
    else {
      glide.track(motion.dx, motion.dy, e.timeStamp);
      pan(motion.dx, motion.dy);
    }
  }
  if (motion?.kind === 'pinch') {
    const { from, to, factor } = motion.zoom,
      rect = canvas.value!.getBoundingClientRect();
    zoom(
      factor,
      {
        factor,
        from: { x: from.x - rect.x, y: from.y - rect.y },
        to: { x: to.x - rect.x, y: to.y - rect.y },
      },
      true,
    );
  }
}
function release(e: PointerEvent) {
  const kind = gesture.end(e, e.type !== 'pointerup');
  if (!kind) return;
  if (kind === 'drag' && !moving.value && !still.matches) glide.release(e.timeStamp);
  if (moving.value) {
    const { index, original } = moving.value;
    moving.value = undefined;
    const el = canvas.value!;
    if (
      kind === 'drag' &&
      e.offsetX >= 0 &&
      e.offsetX < el.clientWidth &&
      e.offsetY >= 0 &&
      e.offsetY < el.clientHeight
    )
      emit('edit', index, original, canvasToWorld(e.offsetX, e.offsetY, view.value, el.clientWidth, el.clientHeight));
    if (kind !== 'tap') return;
    const mark = worldToCanvas(original, view.value, el.clientWidth, el.clientHeight);
    if (Math.hypot(mark.x - e.offsetX, mark.y - e.offsetY) <= 7) return focusStop(original);
  }
  if (kind !== 'tap') return;
  if (placing.value) {
    const el = canvas.value!;
    const marker = chartMarker(hits, e.offsetX, e.offsetY);
    if (marker && 'pos' in marker) return addPin(marker.pos, marker);
    return addPin(marker?.landing ?? canvasToWorld(e.offsetX, e.offsetY, view.value, el.clientWidth, el.clientHeight));
  }
  const bank =
    layers.value.fishing &&
    grounds.value.find((m) => m.count === 1 && Math.hypot(e.offsetX - m.x, e.offsetY - m.y) <= Math.max(5, m.radius));
  if (bank && view.value.spanM <= 50000) return chooseGround(bank, e.shiftKey);
  const marker = chartMarker(hits, e.offsetX, e.offsetY);
  if (marker) return select(marker);
  const el = canvas.value!;
  const place = canvasToWorld(e.offsetX, e.offsetY, view.value, el.clientWidth, el.clientHeight);
  // Point first, then sail: one stray click must never replace a voyage. Shift-click adds a stop.
  if (props.ship && e.shiftKey && legs.value.length) return plotTo(place, true);
  chooseSpot(place);
  if (props.compact) move(place);
  else if (!props.ship) move(place, Math.max(8000, view.value.spanM / 2));
}
/** Up one level, for Escape: true when there was something to close before the chart itself. */
function back() {
  if (placing.value) placing.value = false;
  else if (layersOpen.value) layersOpen.value = false;
  else if (marketOpen.value) marketOpen.value = false;
  else if (visiting.value) visiting.value = false;
  else if (chosen.value) clearSelection();
  else return false;
  return true;
}
defineExpose({ back });
function key(e: KeyboardEvent) {
  const dx = Number(e.key === 'ArrowLeft') - Number(e.key === 'ArrowRight');
  const dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
  if (dx || dy) {
    e.preventDefault();
    clearSelection();
    const el = canvas.value!;
    move(panChart(view.value, dx * 70, dy * 70, el.clientWidth, el.clientHeight));
  }
  if (e.key === '+' || e.key === '=') zoom(0.5);
  if (e.key === '-') zoom(2);
  if (e.key === 'Home') fit();
  if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) pinHere();
  if (props.ship && e.key === 'Enter') plotTo(destination.value ?? view.value.center, e.shiftKey);
}
interface Report {
  wind: { speedMs: number; fromRad: number | null };
  seaState: string;
  cloudCover: number | null;
  precipitationMm: number | null;
  source: string;
  stale: boolean;
  attribution: { text: string; licence: string; licenceUrl: string } | null;
}
const report = shallowRef<Report>();
const status = ref('');
watch(
  point,
  (pos, _, clean) => {
    // The MODE test lets the demo build drop this API call (pages.yml checks the bundle).
    if (import.meta.env.MODE === 'demo' || !props.online) return;
    report.value = undefined;
    status.value = 'Reading local weather…';
    const controller = new AbortController();
    let timer = 0;
    async function load() {
      try {
        const query = new URLSearchParams({
          scene: 'sea:mediterranean',
          x: String(Math.round(pos.x)),
          z: String(Math.round(pos.z)),
        });
        const { ok, body } = await apiRequest('weather/region?' + query.toString(), { signal: controller.signal });
        if (!ok || !body) throw new Error();
        if (controller.signal.aborted) return;
        report.value = (body as { weather: Report }).weather;
        status.value = '';
      } catch {
        if (controller.signal.aborted) return;
        status.value = 'Weather unavailable';
        report.value = undefined;
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void load(), 300000);
    }
    timer = window.setTimeout(() => void load(), 400);
    clean(() => {
      controller.abort();
      clearTimeout(timer);
    });
  },
  { immediate: true },
);
watch(town, refreshArrivals);
watch([knowledge, layers, only, product, view, selected, visiting, marketOpen, () => props.ship], paint);
onMounted(() => {
  void prepareChart()
    .then(paint)
    .catch(() => undefined);
  observer.observe(canvas.value!);
  rest = window.setTimeout(() => (pageSize.value = Math.max(60, pageSize.value)), 350);
  refreshArrivals();
  const focused = props.focus ? towns.find((t) => t.id === props.focus) : undefined;
  if (focused) select(focused);
  else if (props.ship && legs.value.length) void showVoyage();
  else if (props.ship) move(props.ship.pos, openingSpanM);
  else fit();
});
let rest = 0;
const stopSheets = onSheet(paint);
onBeforeUnmount(() => {
  stopSheets();
  glide.stop();
  clearTimeout(rest);
  observer.disconnect();
  clearTimeout(zoomEnd);
  cancelAnimationFrame(frame);
});
</script>
<template>
  <section
    class="atlas"
    :data-page="compact && !marketOpen && !visiting ? list : undefined"
    :class="{ trading: marketOpen && !!town }"
    aria-label="Mediterranean atlas"
  >
    <header>
      <button v-if="marketOpen || visiting" type="button" @click="back">
        ‹ {{ marketOpen && visiting ? 'Town' : 'Map' }}
      </button>
      <h2 v-if="!hunt || !compact || visiting || marketOpen">
        {{ visiting || marketOpen ? krakenWarning || town?.name : 'Mediterranean Sea'
        }}<TownPin v-if="visiting && !marketOpen && town" :id="town.id" />
      </h2>
      <button
        v-if="hunt && !visiting && !marketOpen"
        class="hunt-link"
        :aria-label="krakenWarning ? krakenWarning + ' · ' + huntTitle(hunt) : huntTitle(hunt)"
        :title="huntTitle(hunt)"
        @click="nextHunt"
      >
        <HuntSign />
        <span>
          <strong>Kraken · {{ hunt.countdown }}</strong>
          <small v-if="krakenWarning" role="status" data-testid="hunt-warning">{{ krakenWarning }}</small>
          <small v-else>{{
            withinHunt ? 'In the hunting area' : onCourse(hunt) ? 'On your route' : hunt.area.name
          }}</small>
        </span>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
          <circle cx="8" cy="8" r="5" />
          <path d="M8 0v5m0 6v5M0 8h5m6 0h5" />
        </svg>
      </button>
      <button v-if="visiting && !marketOpen" @click="marketOpen = true">Market</button>
      <button type="button" @click="$emit('close')">Close</button>
    </header>
    <div v-show="!visiting && !marketOpen" class="chart" @keydown.esc="cancelPlacing" @wheel.prevent="wheel">
      <canvas
        ref="canvas"
        tabindex="0"
        :class="{ placing }"
        :aria-label="
          compact
            ? 'North up. Drag to pan, pinch to zoom, tap to inspect a destination.'
            : 'North up. Arrow keys pan, plus and minus zoom. Choose a place, then Set course. Enter sets course for the chosen place or the centre. P pins it.'
        "
        @keydown="key"
        @pointerdown="press"
        @pointermove="drag"
        @pointerup="release"
        @pointercancel="release"
        @lostpointercapture="release"
      ></canvas>
      <svg v-if="seaMarks.length" class="hunt-area" aria-hidden="true">
        <defs>
          <pattern id="hunt-hatching" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <path d="M0 0V8" stroke="#9e3b2e" stroke-width="2" opacity=".34" />
          </pattern>
        </defs>
        <g v-for="mark in seaMarks" :key="mark.notice.area.startsMs">
          <circle :cx="mark.x" :cy="mark.y" :r="mark.radius" fill="#b63d2426" stroke="#fff1bc" stroke-width="4" />
          <circle
            :cx="mark.x"
            :cy="mark.y"
            :r="mark.radius"
            fill="url(#hunt-hatching)"
            stroke="#812b1f"
            stroke-width="2"
          />
          <line
            v-if="!placing"
            :x1="mark.rimX"
            :y1="mark.rimY"
            :x2="mark.left"
            :y2="mark.top"
            stroke="#73241d"
            stroke-width="1.5"
          />
        </g>
      </svg>
      <template v-if="!placing">
        <button
          v-for="mark in seaMarks"
          :key="mark.notice.area.startsMs"
          class="hunt-mark"
          :aria-label="huntTitle(mark.notice)"
          :title="huntTitle(mark.notice)"
          :style="{ left: mark.left + 'px', top: mark.top + 'px' }"
          @click="findHunt(mark.notice)"
        >
          <HuntSign />
        </button>
      </template>
      <CrisisMark
        v-if="trouble && crisis"
        :page="trouble.page"
        :town="trouble.place.name"
        :x="trouble.x"
        :y="trouble.y"
        :w="seen.w"
        :h="seen.h"
        :foot="compact ? 114 : 34"
        :scale="compact ? 14 + (scale.percent / 100) * seen.w : 0"
        :now-ms="crisis.nowMs.value"
        @pick="select(trouble.place)"
      />
      <svg v-if="grounds.length" class="grounds" aria-hidden="true">
        <g v-for="mark in grounds" :key="mark.bank.id">
          <line
            :x1="mark.x"
            :y1="mark.y"
            :x2="mark.left"
            :y2="mark.top"
            :stroke="
              mark.bank.kind === 'bank'
                ? '#8b5c1a'
                : mark.bank.kind === 'trolling-lane'
                  ? '#116d52'
                  : mark.bank.kind === 'lamp'
                    ? '#3c3684'
                    : '#075858'
            "
            stroke-width="1.5"
          />
          <circle
            v-if="mark.count === 1 && !mark.bank.offshore"
            :cx="mark.x"
            :cy="mark.y"
            :r="mark.radius"
            fill="#16cdc566"
            stroke="#065252"
            stroke-width="2"
          />
          <circle
            :cx="mark.x"
            :cy="mark.y"
            r="3"
            :fill="
              mark.bank.kind === 'bank'
                ? '#8b5c1a'
                : mark.bank.kind === 'trolling-lane'
                  ? '#116d52'
                  : mark.bank.kind === 'lamp'
                    ? '#3c3684'
                    : '#075858'
            "
            stroke="#fff4ce"
            stroke-width="1.5"
          />
        </g>
      </svg>
      <button
        v-for="mark in grounds"
        :key="mark.bank.id"
        class="fish-mark"
        :class="['kind-' + mark.bank.kind, { bout: mark.bout && mark.count === 1 }]"
        :style="{ left: mark.left + 'px', top: mark.top + 'px' }"
        :title="fishingTitle(mark)"
        :aria-label="fishingTitle(mark)"
        @click="chooseGround(mark, $event.shiftKey)"
      >
        <svg
          v-if="mark.bank.kind === 'bank' && mark.count === 1"
          width="16"
          height="14"
          viewBox="0 0 18 16"
          aria-hidden="true"
        >
          <path fill="none" stroke="currentColor" stroke-width="1.8" d="M9 2v11M5 5h8M3 10a6 5 0 0 0 12 0" />
          <circle cx="9" cy="2.5" r="1.4" fill="currentColor" />
        </svg>
        <svg
          v-else-if="mark.bank.kind === 'trolling-lane' && mark.count === 1"
          width="18"
          height="14"
          viewBox="0 0 20 14"
          aria-hidden="true"
        >
          <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M2 7h14M12 3l4 4-4 4" />
        </svg>
        <svg
          v-else-if="mark.bank.kind === 'lamp' && mark.count === 1"
          width="15"
          height="14"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="4" fill="currentColor" />
          <path stroke="currentColor" stroke-width="1.5" d="M8 1v2M8 13v2M1 8h2M13 8h2" />
        </svg>
        <svg v-else width="20" height="14" viewBox="0 0 24 16" aria-hidden="true">
          <path fill="currentColor" d="M1 2 7 6Q16 -3 24 8Q16 19 7 10L1 14 2 8Z" />
          <circle cx="18" cy="7" r="1.4" fill="#075858" />
        </svg>
        <span v-if="markBadge(mark)">{{ markBadge(mark) }}</span>
      </button>
      <button
        v-for="mark in sights"
        :key="mark.place.id"
        class="sight-mark"
        :class="{ named: mark.name }"
        :style="{ left: mark.x + 'px', top: mark.y + 'px' }"
        :title="mark.title"
        :aria-label="mark.title"
        :aria-pressed="sight === mark.place"
        @click="chooseSight(mark.place)"
      >
        <SightIcon :kind="mark.place.kind" /><span v-if="mark.name" aria-hidden="true">{{ mark.name }}</span
        ><NeedsBadge v-if="mark.needs" :state="mark.needs.state" />
      </button>
      <button
        v-for="mark in foodMarks"
        :key="mark.place.id"
        class="food-mark"
        :style="{ left: mark.x + 'px', top: mark.y + 'px' }"
        :title="mark.title"
        :aria-label="mark.title"
        @click="select(mark.place)"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M2 12h20c-1 5-4 8-10 8S3 17 2 12ZM8 20h8v2H8zM10.5 1h3l-.5 6h-2Z" />
          <circle cx="12" cy="9.5" r="1.25" />
        </svg>
        <span v-if="mark.age">{{ mark.age }}</span>
      </button>
      <ChartPins
        v-if="marks.length"
        :marks="marks"
        :size="pinSize.size"
        :close="pinSize.close"
        :selected-id="pinId"
        @pick="pickPin($event)"
        @town="showTownPins"
        @zoom="zoomPins"
      />
      <button
        v-for="quest in questMarks"
        :key="quest.key"
        class="quest-pin"
        :style="{ left: quest.x + 'px', top: quest.y + 'px' }"
        :title="questWord[quest.mark] + ' · ' + quest.title"
        :aria-label="questWord[quest.mark] + ' · ' + quest.title"
        data-testid="quest-pin"
        @click="showQuest(quest)"
      >
        <span class="quest-mark" aria-hidden="true">{{ questSign[quest.mark] }}</span>
      </button>
      <MarkTie
        v-if="goalMark?.aside && goal"
        class="goal-tie"
        :x="goalMark.at.x"
        :y="goalMark.at.y"
        :left="goalMark.x"
        :top="goalMark.y - DISC_PX"
        :foot="goalMark.foot"
      />
      <button
        v-if="goalMark && goal"
        class="goal-mark"
        :class="{ aside: goalMark.aside }"
        :style="{ left: goalMark.x + 'px', top: goalMark.y + 'px' }"
        :aria-label="'Goal · ' + goal.title + ' · ' + step!.place!.name"
        :title="goal.title + ' · ' + step!.text"
        @click="showGoal"
      >
        <UiIcon name="laurel" />
      </button>
      <span
        v-if="spotMark"
        class="spot"
        aria-hidden="true"
        :style="{ left: spotMark.x + 'px', top: spotMark.y + 'px' }"
      ></span>
      <ChartLayers
        v-if="layersOpen"
        v-model="layers"
        :has-grounds="!!ship?.bank"
        :food="foodReports.size"
        :sites="sites.length"
        @close="layersOpen = false"
        @wheel.stop
        @fishing="findFishing"
        @offshore="findOffshore"
      />
      <span v-if="moving" class="drag-mark" :style="{ left: moving.x + 'px', top: moving.y + 'px' }">{{
        moving.index + 1
      }}</span>
      <span v-if="placing || ship?.message" class="notice" role="status">{{
        placing
          ? compact
            ? 'Tap the chart to place a pin.'
            : 'Tap the chart to place a pin. Escape cancels.'
          : ship?.message
      }}</span>
      <div class="plates">
        <button v-if="goal && step?.place" type="button" class="plate-goal" data-testid="chart-goal" @click="showGoal">
          <UiIcon name="log" />
          <span
            ><strong>{{ goal.title }}</strong
            ><small>{{ step.place.name }} · {{ portRange(step.place.range) }}</small></span
          >
        </button>
        <span v-if="wind" class="plate-wind" :title="'Wind from the ' + wind.text">
          <svg viewBox="0 0 24 24" aria-hidden="true" :style="{ transform: 'rotate(' + wind.turn + 'rad)' }">
            <path d="M12 2 18 21 12 16.5 6 21Z" />
          </svg>
          <span class="said">Wind from </span>{{ wind.text }}
        </span>
      </div>
      <aside>
        <button :aria-pressed="layersOpen" :aria-expanded="layersOpen" @click="layersOpen = !layersOpen">Layers</button>
        <button :aria-pressed="placing" @click="placeOnChart">
          {{ compact && placing ? 'Cancel pin' : 'Place pin' }}
        </button>
        <button v-if="ship" @click="findShip">Find ship</button>
        <button aria-label="Zoom world in" @click="zoom(0.5)">+</button
        ><button aria-label="Zoom world out" @click="zoom(2)">−</button><button @click="fit">Fit</button>
      </aside>
      <span v-if="compact && legs.length && !placing && !ship?.message" class="waypoint-summary">
        {{ sightBound(legs.at(-1)!)?.name ?? portAt(legs.at(-1)!)?.name ?? 'Open water'
        }}<template v-if="times.length"> · {{ times.at(-1) }} to go</template>
      </span>
      <div class="scale" :style="{ width: scale.percent + '%' }"><i aria-hidden="true"></i>{{ scale.nm }} nm</div>
    </div>
    <div v-show="!visiting && !marketOpen && list !== 'map'" ref="directory" class="directory">
      <CourseCard
        v-if="ship && legs.length && (!compact || list === 'route')"
        :ship="ship"
        :passage="passage"
        :voyage-seconds="voyageSeconds"
        :offline-status="offlineStatus"
        @show="showVoyage"
        @find="focusStop"
        @edit="(i, original, to) => emit('edit', i, original, to)"
        @centre="(i, original) => emit('edit', i, original, view.center)"
      />
      <p v-if="compact && list === 'route' && !chosen" class="hint">
        Tap a port or open water on the chart, then choose Set course.
      </p>
      <div v-if="chosen" v-show="!compact || list === 'route'" class="details m-paper" aria-live="polite">
        <div class="card-head">
          <strong>{{ town ? town.name : selected ? 'Empty shore' : pin ? pinHeading(pin) : spot?.name }}</strong>
          <TownPin v-if="town" :id="town.id" tone="paper" @notice="townPinned" />
          <button type="button" class="close-card" aria-label="Close this card" @click="clearSelection">×</button>
        </div>
        <small class="where"
          ><template v-if="sight">{{ pointOfInterestLabels[sight.kind] }} · </template
          ><template v-if="town">{{ countryName(town.country) }}</template
          ><template v-else-if="nearTown"
            >{{ spot || selected || pin?.note ? 'Near ' + nearTown.name : 'Your pin'
            }}<TownPin
              v-if="spot || selected || pin?.note"
              :id="nearTown.id"
              tone="paper"
              @notice="removed = $event.removed" /></template
          ><template v-if="ship && destination"> · {{ portRange(distance(ship.pos, point)) }}</template
          ><span
            v-if="passage && destination && !atHuntCentre && !headedThere"
            data-testid="preview-eta"
            title="In the current wind, in a straight line"
          >
            · about {{ legEstimate(destination) }}</span
          ></small
        >
        <CrisisCall
          v-if="crisis && trouble && trouble.place === town"
          :page="trouble.page"
          :town="town.name"
          :solo="crisis.solo"
          :now-ms="crisis.nowMs.value"
          @open="crisis.open()"
        />
        <small v-if="spot?.note">{{ spot.note }}</small>
        <small v-if="sight">{{ blurbs[sight.id] }}</small>
        <template v-if="sightOutpost">
          <small v-if="sightOutpost.closed" data-testid="outpost-news">{{ sightOutpost.closed }}</small>
          <small v-else data-testid="outpost-news" class="outpost-news">
            <NeedsBadge :state="outpostNeeds(sightOutpost.id)!.state" />
            <span
              ><b>Buys {{ wants(sightOutpost) }}.</b><br />{{ outpostNeeds(sightOutpost.id)!.text }}</span
            >
          </small>
        </template>
        <small v-if="town" class="price-news" data-testid="price-news">{{
          priceNews(town.id) ?? 'No prices known. Dock there, or hail a ship that has just left it.'
        }}</small>
        <template v-if="hunt && huntHere">
          <small class="hunt-warning">
            <b v-if="lateForHunt">The Kraken may have moved on before you arrive.<br /></b>
            Hunting here {{ hunt.until }}, then he moves on.<br />
            <template v-if="withinHunt">You’re inside the hunting ground.</template>
            <template v-else
              >Sail inside {{ formatSize(hunt.area.radiusM) }}
              {{ sharedSea ? 'while online to join.' : 'to start the hunt.' }}</template
            >
            Sail or row out to escape.
            {{
              sharedSea
                ? 'One fight per captain until he moves.'
                : `He dives after a hunt and returns in ${restMin} minutes.`
            }}
          </small>
          <small v-if="sharedSea">
            Up to {{ hunt.area.maxParticipants }} ships. Crews that stay share what he brings.</small
          >
          <small data-testid="hunt-reach">
            <ReachSign :reach="huntReach" /><br />{{ huntWords(huntReach) }}<br />{{ huntStory }}</small
          >
        </template>
        <div class="card-actions">
          <button v-if="atHuntCentre || (ship && headedThere)" class="plot" @click="$emit('close')">
            Return to helm
          </button>
          <button
            v-else-if="ship && destination && !headedThere"
            class="plot"
            @click="plotTo(destination, $event.shiftKey)"
          >
            Set course
          </button>
          <button v-if="town" class="open-market" @click="marketOpen = true">Market prices</button>
          <button
            v-if="ship && legs.length && destination && !headedThere"
            title="Sail there after the end of your course"
            @click="plotTo(destination, true)"
          >
            Add stop
          </button>
          <button v-if="!town && !pin" class="save-pin" @click="pinHere">Pin this place</button>
        </div>
        <small v-if="ship && legs.length && !atHuntCentre" class="quiet">{{
          headedThere ? 'Your course ends here.' : 'Set course replaces your present course.'
        }}</small>
        <small v-if="town && foodReports.has(town.id)" class="food-label"
          >{{ foodReports.get(town.id)?.label }} · Supplies may have arrived</small
        >
        <small v-if="market && (market.makes.length || market.wants.length)" class="goods" data-testid="town-goods"
          ><span v-if="market.makes.length"><b>Makes</b> {{ market.makes.map(goods).join(', ') }}</span
          ><span v-if="market.wants.length"><b>Wants</b> {{ market.wants.map(goods).join(', ') }}</span></small
        >
        <small v-if="lane" class="lane" data-testid="port-arrivals" :data-level="lane.level" :title="lane.detail"
          ><span aria-hidden="true">{{ LANE_MARK[lane.level] }}</span> {{ lane.text }}</small
        >
        <div v-if="herePins.some((p) => p.good)" class="here-pins" role="group" aria-label="Pins here">
          <button
            v-for="p in herePins"
            :key="p.id"
            :aria-pressed="p.id === pinId"
            :aria-label="pinText(p)"
            :title="pinText(p)"
            @click="pinId = p.id === pinId ? undefined : p.id"
          >
            <span class="chip"><PinIcon :icon="p.icon" :good="p.good" /></span>{{ p.good ? pinKind(p) : 'This port' }}
          </button>
        </div>
        <PinEditor v-if="pin" :key="pin.id" :pin="pin" @change="book.put($event)" @remove="removePin(pin)" />
        <small v-if="book.error.value" class="pin-error" role="alert">{{ book.error.value }}</small>
        <details class="more">
          <summary>More about this place</summary>
          <small v-if="market"
            >{{ market.tier.name }} · Exports {{ goods(market.supply) }} · Imports {{ goods(market.demand) }}</small
          >
          <small v-if="town?.rank === bank.portRank && online">Fleet bank at the quay</small>
          <small v-if="town && landmarks[town.id]">Landmark · {{ landmarks[town.id]?.name }}</small>
          <small v-if="report"
            >{{
              report.source === 'fallback'
                ? 'Typical weather, no live report'
                : report.stale
                  ? 'Older forecast'
                  : 'Forecast'
            }}
            · {{ report.seaState }} · {{ msToKnots(report.wind.speedMs).toFixed(1) }} kn
            <template v-if="report.wind.fromRad !== null"
              >from {{ Math.round((report.wind.fromRad * 180) / Math.PI) % 360 }}°</template
            ></small
          >
          <small v-else-if="status">{{ status }}</small>
          <small v-if="report?.attribution"
            >{{ report.attribution.text }} · interpolated ·
            <a :href="report.attribution.licenceUrl" target="_blank" rel="noopener">{{
              report.attribution.licence
            }}</a></small
          >
          <small
            >{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}° {{ geo.lon < 0 ? 'W' : 'E'
            }}<template v-if="berth">
              · Quay {{ berth.lat.toFixed(3) }}° N, {{ Math.abs(berth.lon).toFixed(3) }}°
              {{ berth.lon < 0 ? 'W' : 'E' }}</template
            ></small
          >
          <small v-if="selected && !town">A possible settlement site. No quay or berth yet.</small>
          <div class="card-actions">
            <button v-if="town" @click="visiting = true">See it in 3D</button>
            <button v-if="selected" @click="move(selected.landing, clamp(15000, 8000, span()))">
              Zoom to the quay
            </button>
            <button v-if="ship && town && !underWay" @click="$emit('depart', town.id)">Start solo here</button>
          </div>
        </details>
      </div>
      <small v-if="removed" class="undo" role="status">Pin removed · <button @click="restorePin">Undo</button></small>
      <div v-if="!compact" class="lists" role="group" aria-label="Directory">
        <button :aria-pressed="list === 'towns'" @click="list = 'towns'">Ports</button>
        <button :aria-pressed="list === 'pins'" @click="list = 'pins'">Pins ({{ book.pins.value.length }})</button>
      </div>
      <template v-if="list === 'pins'">
        <div v-if="book.pins.value.length" class="finder">
          <input v-model="pinSearch" type="search" aria-label="Find a pin" placeholder="Note, port or good" />
          <select v-model="pinOrder" aria-label="Order of pins">
            <option value="nearest">Nearest first</option>
            <option value="newest">Newest first</option>
          </select>
        </div>
        <nav aria-label="Pins">
          <div v-for="{ pin: p, heading, detail, metres } in listedPins" :key="p.id" class="entry pin-entry">
            <button type="button" class="pin-row" :aria-pressed="p.id === pinId" @click="pickPin(p, true)">
              <span class="chip"><PinIcon :icon="p.icon" :good="p.good" /></span>
              <span>{{ heading }}</span>
              <small>{{ [detail, portRange(metres)].filter(Boolean).join(' · ') }}</small>
            </button>
            <button
              v-if="ship"
              type="button"
              class="side"
              :aria-label="'Set course for ' + heading"
              title="Set course"
              @click="plotTo(pinCourse(p))"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17 17 3M8 3h9v9" /></svg>
            </button>
            <button
              type="button"
              class="side"
              :aria-label="'Remove pin ' + heading"
              title="Remove pin"
              @click="removePin(p)"
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" /></svg>
            </button>
          </div>
          <span v-if="!listedPins.length">{{
            book.pins.value.length
              ? 'No pin matches.'
              : 'No pins yet. Press the small pin beside any port’s name, or use Place pin on the chart.'
          }}</span>
        </nav>
        <small v-if="book.pins.value.length">{{ book.pins.value.length }} of {{ book.limit }} pins</small>
      </template>
      <template v-if="list === 'towns'">
        <input
          v-model="search"
          type="search"
          aria-label="Find a port"
          placeholder="Find a port, by any of its names"
          @keydown.enter="filtered[0] && select(filtered[0].town)"
        />
        <div class="finder">
          <select v-model="only" aria-label="Ports to list">
            <option v-for="(label, id) in lists" :key="id" :value="id">
              {{ label }}{{ id === 'food' ? ' (' + foodReports.size + ')' : '' }}
            </option>
          </select>
          <select v-model="product" aria-label="Ports trading a product">
            <option value="">Any good</option>
            <option v-for="good in products" :key="good.id" :value="good.id">{{ good.name }}</option>
          </select>
        </div>
        <small
          >{{ filtered.length }} {{ filtered.length === 1 ? 'port' : 'ports' }} · nearest to
          {{ ship ? 'your ship' : 'the chart centre' }} first</small
        >
        <nav aria-label="Town directory">
          <div
            v-for="{ town: t, metres, kind } in filtered.slice(0, pageSize)"
            :key="t.id"
            v-memo="[
              t === town,
              metres,
              kind,
              product,
              foodReports,
              knowledge,
              reportTime,
              townPins.get(t.id),
              arrivals,
            ]"
            class="entry"
          >
            <button type="button" :data-metres="metres" :aria-pressed="t === town" @click="select(t)">
              <span class="port-line"
                ><b>{{ t.name }}</b> <small>{{ portRange(metres) }}</small></span
              >
              <small
                >{{ countryName(t.country)
                }}{{
                  [t.rank === 4 ? 'Village' : '', kind, landmarks[t.id]?.name]
                    .filter(Boolean)
                    .map((x) => ' · ' + x)
                    .join('')
                }}</small
              >
              <small v-if="foodReports.has(t.id)" class="food-label">{{ foodReports.get(t.id)?.label }}</small>
              <small
                v-if="knowledge?.entries[t.id]"
                class="market-age"
                data-testid="market-age"
                :style="{ '--age': marketMark(knowledge, t.id, product).color }"
                >{{ product ? marketMark(knowledge, t.id, product).label : priceNews(t.id) }}</small
              >
              <small v-if="townPins.get(t.id)?.some((p) => p.good)" class="pinned"
                ><span v-for="p in townPins.get(t.id)" :key="p.id" class="chip"
                  ><PinIcon :icon="p.icon" :good="p.good" /></span
                >Pinned ·
                {{
                  townPins
                    .get(t.id)
                    ?.filter((p) => p.good)
                    .map(pinKind)
                    .join(', ')
                }}</small
              >
              <small v-if="laneTag(arrivals, t.id)" class="lane" :data-level="arrivals?.ports[t.id]?.level">{{
                laneTag(arrivals, t.id)
              }}</small>
            </button>
            <TownPin :id="t.id" />
          </div>
          <button v-if="filtered.length > pageSize" @click="pageSize += 60">Show more</button>
          <span v-if="!filtered.length">No matching ports</span>
        </nav>
      </template>
    </div>
    <nav v-if="compact && !marketOpen && !visiting" class="chart-pages" aria-label="Chart views">
      <button :aria-pressed="list === 'map'" @click="openPage('map')">Map</button>
      <button :aria-pressed="list === 'route'" @click="openPage('route')">Route</button>
      <button :aria-pressed="list === 'towns'" @click="openPage('towns')">Ports</button>
      <button :aria-pressed="list === 'pins'" @click="openPage('pins')">Pins ({{ book.pins.value.length }})</button>
    </nav>
    <PortMarket
      v-if="marketOpen && town"
      :town="town"
      :show-on-chart="showOnChart"
      :shared-guest="sharedSea && !online"
      :online="online"
      :store="store"
      :ship="ship"
      :passage="passage"
      :arrivals="arrivals"
      @cargo="$emit('cargo', $event)"
    >
      <!-- On a phone the market takes the whole atlas: its header carries the way back. -->
      <template #back>
        <button type="button" class="market-back" @click="marketOpen = false">‹ {{ visiting ? 'Town' : 'Map' }}</button>
      </template>
    </PortMarket>
    <TownVisit
      v-if="visiting && town"
      v-show="!marketOpen"
      :can-land="!!ship"
      :suspended="marketOpen"
      :town="town"
      :utc-now="utcNow"
      :weather="report"
      @ashore="emit('ashore', town, $event)"
    />
    <footer>
      <span v-if="visiting && report?.attribution"
        >{{ report.attribution.text }} · interpolated ·
        <a :href="report.attribution.licenceUrl" target="_blank" rel="noopener">{{
          report.attribution.licence
        }}</a></span
      >
      <span v-else-if="ship"
        >{{ underWay ? 'Under way · Helm orders stay active' : 'Solo voyage paused' }} · North up</span
      >
      <span
        ><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener"
          >© OpenStreetMap contributors</a
        >
        · <a :href="coastUrl" download="shore.bin">Coast data (ODbL)</a> ·
        <a href="assets/world/relief/NOTICE.txt" target="_blank" rel="noopener">Copernicus DEM</a> ·
        <a href="https://esa-worldcover.org/en/data-access" target="_blank" rel="noopener">ESA WorldCover</a> ·
        <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> adapted under
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> ·
        <a href="assets/astronomy/NOTICE.txt" target="_blank" rel="noopener">Sky credits</a> ·
        <a :href="starCatalogueUrl" download="maestrale-stars.json">Star catalogue (CC BY-SA 4.0)</a></span
      >
    </footer>
  </section>
</template>
<style scoped>
.atlas {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 22em;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 0.65em;
  min-height: 0;
}
header,
footer,
aside {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35em;
}
header,
footer {
  grid-column: 1/-1;
}
h2 {
  font: 600 clamp(1em, 2.4vw, 1.55em) var(--m-serif);
  color: var(--m-title);
  margin: 0;
  text-align: center;
}
.atlas header button.hunt-link {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6em;
  min-height: 44px;
  padding: 3px 12px 3px 5px;
  border: 1px solid #d49c66;
  border-radius: 24px;
  background: linear-gradient(110deg, #642627, #35222a);
  color: #ffe0aa;
  font-weight: 400;
}
.atlas header button.hunt-link:hover {
  border-color: #ffdf9a;
  background: #692f2d;
}
.hunt-link span {
  text-align: left;
  line-height: 1.15;
}
.hunt-link small {
  display: block;
  font-size: 0.85em;
  color: #f7e4c7;
}
.hunt-warning {
  padding-left: 0.6em;
  border-left: 3px solid var(--m-bad);
  color: var(--m-text);
  line-height: 1.4;
}
.hunt-area {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.chart button.hunt-mark {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 44px;
  height: 44px;
  padding: 0;
  border: none;
  background: none;
  border-radius: 50%;
  filter: drop-shadow(0 1px 2px #37210a88);
}
.hunt-mark svg {
  vertical-align: middle;
}
@media (max-width: 460px) {
  .atlas header button.hunt-link {
    gap: 4px;
    padding: 2px 9px 2px 3px;
    font-size: 13px;
  }
  .hunt-link > svg:last-child {
    display: none;
  }
  .hunt-link strong {
    font-size: 14px;
  }
}
@media (max-width: 360px) {
  .atlas header button.hunt-link {
    padding: 2px 9px;
  }
  .hunt-link > svg {
    display: none;
  }
  .hunt-link strong {
    font-size: 13px;
  }
}
.notice,
.drag-mark {
  pointer-events: none;
  position: absolute;
  z-index: 2;
  background: var(--m-panel);
  color: var(--m-title);
  border-radius: 6px;
  box-shadow: var(--m-frame);
  padding: 0.6em 0.8em;
}
.notice {
  top: 0.6em;
  left: 0.6em;
  max-width: 80%;
}
.drag-mark {
  transform: translate(-50%, -50%);
  border-radius: 50%;
}
.chart {
  position: relative;
  overflow: hidden;
  border-radius: 4px;
  box-shadow:
    0 0 0 1px #0b0603,
    0 0 0 3px #7a5524,
    0 0 0 4px #0b0603;
}
/* The sheet darkens towards its edges, as paper does that has lain rolled for years. */
.chart::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: radial-gradient(120% 120% at 50% 45%, transparent 62%, #5a35123d);
  box-shadow: inset 0 0 26px #5a351240;
  pointer-events: none;
}
canvas {
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
  cursor: grab;
}
canvas:active {
  cursor: grabbing;
}
canvas.placing {
  cursor: crosshair;
}
.lists {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.3em;
  flex: none;
}
.here-pins {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3em;
}
.here-pins button,
.pinned {
  display: flex;
  align-items: center;
  gap: 0.3em;
}
.here-pins button {
  min-height: 2.2em;
  padding: 0.15em 0.5em;
  font-size: 0.87em;
}
.chip {
  flex: none;
  width: 1.5em;
  height: 1.5em;
}
nav button.pin-row {
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: 0.45em;
}
.pin-row small {
  grid-column: 2;
}
.undo button {
  min-height: 0;
  padding: 0.1em 0.5em;
}
canvas:focus-visible {
  outline: 3px solid #14565c;
  outline-offset: -4px;
}
.grounds {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
button.sight-mark {
  position: absolute;
  transform: translate(-12px, -50%);
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  min-width: 24px;
  min-height: 24px;
  padding: 0 3px;
  border: 1.5px solid #4a3a22;
  border-radius: 12px;
  background: #fbf0d0;
  color: #4a3a22;
  font: 600 12px var(--m-serif);
  white-space: nowrap;
  box-shadow: 0 1px 2px #40221266;
}
button.sight-mark :deep(.needs) {
  position: absolute;
  right: -5px;
  top: -6px;
}
.outpost-news {
  display: flex;
  align-items: flex-start;
  gap: 0.5em;
}
.outpost-news :deep(.needs) {
  margin-top: 0.15em;
}
button.sight-mark.named {
  padding-right: 8px;
}
button.sight-mark:is(:hover, :focus-visible, [aria-pressed='true']) {
  background: #4a3a22;
  color: #fbf0d0;
}
@media (pointer: coarse) {
  button.sight-mark::after {
    content: '';
    position: absolute;
    inset: -9px;
  }
}
button.food-mark {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  background: #882e1f;
  border: 2px solid #fff0c1;
  color: #fff0c1;
  border-radius: 16px;
  font: bold 12px var(--m-serif);
  white-space: nowrap;
  box-shadow: 0 2px 4px #40221288;
}
button.food-mark span {
  padding: 0 7px 0 3px;
}
button.food-mark:has(span) {
  padding-left: 5px;
}
button.food-mark:hover,
button.food-mark:focus-visible {
  background: #561b12;
  color: #fff0c1;
  outline: 2px solid #542815;
}
.atlas .food-label,
.pin-error {
  color: var(--m-bad);
}
button[aria-pressed='true'] .food-label {
  color: #7a2414;
}
button.fish-mark {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 0.3em;
  min-height: 28px;
  padding: 3px 7px;
  font: bold 12px var(--m-serif);
  background: #075858;
  border: 1.5px solid #fff4ce;
  color: #fff4ce;
  border-radius: 16px;
  box-shadow: 0 1px 3px #10212b88;
  white-space: nowrap;
}
button.fish-mark.kind-shoal {
  background: #0c6270;
}
button.fish-mark.kind-shoal.bout {
  background: #0b7a82;
  border-color: #ffda98;
}
button.fish-mark.kind-bank {
  background: #7c5218;
}
button.fish-mark.kind-trolling-lane {
  background: #14694d;
}
button.fish-mark.kind-lamp {
  background: #39347d;
}
button.fish-mark:hover,
button.fish-mark:focus-visible {
  background: #133646;
  color: white;
}
/* The place pointed at. */
.spot {
  position: absolute;
  width: 22px;
  height: 22px;
  border: 3px solid #b32c13;
  border-radius: 50%;
  box-shadow:
    0 0 0 2px #fff4ce,
    inset 0 0 0 2px #fff4ce;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
aside,
.scale {
  position: absolute;
  bottom: 0.6em;
}
aside {
  right: 0.6em;
  flex-wrap: wrap;
  justify-content: flex-end;
  max-width: calc(100% - 1.2em);
  font-size: clamp(11px, 2.8vw, 1em);
}
.scale {
  z-index: 1;
  left: 0.8em;
  color: #2a1c10;
  text-align: center;
  text-shadow:
    0 0 3px #f1e4c1,
    0 0 3px #f1e4c1,
    0 0 6px #f1e4c1;
  pointer-events: none;
  white-space: nowrap;
  font: 700 0.86em/1.3 var(--m-serif);
}
/* The bar itself: five black and white parts between two rules. */
.scale i {
  display: block;
  height: 5px;
  margin-bottom: 1px;
  border: 1px solid #2a1c10;
  background: repeating-linear-gradient(90deg, #2a1c10 0 20%, #f6ebcb 20% 40%);
  box-shadow: 0 0 0 1.5px #f1e4c1cc;
}
aside,
.plates {
  z-index: 1;
}
.plates {
  position: absolute;
  top: 0.6em;
  left: 0.6em;
  right: 0.6em;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5em;
  pointer-events: none;
}
/* On a phone they stand over the chart's buttons, within reach of the thumb. */
.atlas[data-page] .plates {
  top: auto;
  bottom: 57px;
  left: 5px;
  right: 5px;
  align-items: flex-end;
}
.atlas[data-page] .plate-wind .said {
  display: none;
}
.plate-goal,
.plate-wind {
  display: flex;
  align-items: center;
  gap: 0.5em;
  box-sizing: border-box;
  min-height: 44px;
  padding: 0.3em 0.8em;
  border: 0;
  border-radius: 7px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  color: var(--m-text);
  pointer-events: auto;
}
.plate-goal {
  --icon: 1.35em;
  min-width: 0;
  max-width: 22em;
  text-align: left;
  color: var(--m-title);
}
.plate-goal span {
  display: grid;
  min-width: 0;
  line-height: 1.25;
}
.plate-goal :is(strong, small) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.plate-goal small {
  color: var(--m-dim);
}
.plate-wind {
  flex: none;
  margin-left: auto;
  font-weight: 700;
}
.plate-wind .said {
  font-weight: 400;
  color: var(--m-dim);
}
.plate-wind svg {
  width: 20px;
  height: 20px;
  fill: var(--m-sea);
}
button.quest-pin {
  position: absolute;
  display: grid;
  place-items: end center;
  width: 36px;
  height: 40px;
  min-height: 0;
  padding: 0;
  border: 0;
  background: none;
  transform: translate(-50%, -100%);
}
button.goal-mark {
  position: absolute;
  --icon: 22px;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  min-height: 0;
  padding: 0;
  border: 2px solid #5f3d12;
  border-radius: 50%;
  background: var(--m-gold);
  color: #3a2208;
  transform: translate(-50%, calc(-100% - 9px));
  box-shadow:
    0 0 0 2px #fff4ce,
    0 3px 6px #40221288;
}
button.goal-mark:not(.aside)::after {
  content: '';
  position: absolute;
  top: calc(100% + 3px);
  border: 5px solid transparent;
  border-top-color: #5f3d12;
}
.goal-tie {
  --tie: #5f3d12;
}
.directory,
.details,
nav {
  display: flex;
  flex-direction: column;
  gap: 0.5em;
  min-height: 0;
}
.finder {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.35em;
  flex: none;
}
.card-head {
  display: flex;
  align-items: center;
}
/* The name stands at the left edge, so its tip opens over the free space on the right. */
.card-head :deep(.tip) {
  right: auto;
  left: calc(100% + 7px);
  width: 12em;
}
.close-card {
  width: 32px;
  min-height: 32px;
  margin-left: auto;
  padding: 0;
  font-size: 1.15em;
}
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35em;
}
.card-actions button {
  flex: 1 1 auto;
  padding-inline: 0.7em;
}
.card-actions .plot {
  flex: 1 1 100%;
  min-height: 44px;
  color: var(--m-ink);
  background: var(--m-gold);
  border-color: #a87632;
  font-weight: 700;
}
.goods {
  display: grid;
  gap: 0.15em;
}
.goods b,
.port-line b {
  color: var(--m-title);
}
.quiet,
.hint {
  color: var(--m-dim);
}
.hint {
  margin: 0;
}
.more[open] {
  display: grid;
  gap: 0.4em;
}
.more > * + * {
  display: block;
  margin-top: 0.35em;
}
summary {
  cursor: pointer;
  color: var(--m-title);
  font-size: 0.92em;
  line-height: 2;
}
.entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: stretch;
  gap: 0.2em;
}
.entry > .town-pin {
  align-self: center;
}
.pin-entry {
  grid-template-columns: minmax(0, 1fr) auto auto;
}
.entry .side {
  display: grid;
  place-items: center;
  width: 34px;
  padding: 0;
}
.side svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
}
.port-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5em;
}
.directory {
  overflow: auto;
}
.details {
  padding: 0.7em 0.8em 0.8em;
  border-radius: 4px;
  min-height: fit-content;
}
strong {
  font: 600 1.16em var(--m-serif);
  color: var(--m-title);
}
.details small {
  color: var(--m-dim);
}
nav {
  overflow: auto;
  min-height: 6em;
}
nav button {
  text-align: left;
  display: grid;
  gap: 0.25em;
}
.market-age::before {
  content: '';
  display: inline-block;
  width: 0.65em;
  height: 0.65em;
  margin-right: 0.45em;
  border: 1px solid #fff4ce;
  border-radius: 50%;
  background: var(--age);
}
/* Expected arrivals: the words carry the level; weight and a rule only reinforce them. */
.lane[data-level='busy'],
.lane[data-level='crowded'] {
  font-style: italic;
}
.lane[data-level='crowded'] {
  font-weight: 600;
  border-left: 3px solid currentColor;
  padding-left: 0.35em;
}
button {
  min-height: 2.55em;
  flex-shrink: 0;
  background: var(--m-raised);
  color: var(--m-title);
  border: 1px solid var(--m-brass);
  border-radius: 6px;
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
button[aria-pressed='true'] {
  --m-title: var(--m-ink);
  --m-dim: var(--m-ink-soft);
  background: var(--m-gold);
  color: var(--m-ink);
}
@media (hover: hover) {
  button:hover {
    filter: brightness(1.12);
  }
}
input[type='search'],
select {
  box-sizing: border-box;
  font: inherit;
  display: block;
  width: 100%;
  padding: 0.55em;
  margin-top: 0.3em;
}
input[type='search'],
select {
  border: 1px solid var(--m-brass);
  background: var(--m-deep);
  color: var(--m-text);
  border-radius: 5px;
}
select {
  margin: 0;
  min-width: 0;
}
select option {
  color: #2a1c10;
  background: #f3e6c4;
}
a {
  color: var(--m-title);
}
footer,
small {
  font-size: 0.82em;
}
/* The market's own way back (its header slot): only where the atlas header is put away for it. */
.market-back {
  display: none;
}
/* A phone with the market open: no second town heading and no attribution lines around it. */
@media (max-width: 720px), (max-height: 520px) {
  .atlas.trading > header,
  .atlas.trading > footer {
    display: none;
  }
  .atlas.trading > .market {
    grid-row: 1 / -1;
  }
  .market-back {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    white-space: nowrap;
  }
}
@media (max-width: 740px) and (orientation: portrait) {
  .atlas {
    grid-template-columns: 100%;
    grid-template-rows: auto minmax(0, 1fr) minmax(0, 0.92fr) auto;
    gap: 0.4em;
  }
  .directory {
    display: block;
  }
  .details {
    display: flex;
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    font-size: 0.88em;
    margin-bottom: 0.45em;
  }
  .details > .quiet {
    flex: 1 1 100%;
  }
  .card-head,
  .card-actions {
    flex: 1 1 100%;
  }
  nav {
    max-height: 12em;
  }
  footer {
    display: block;
    font-size: 0.72em;
  }
}
@media (max-height: 500px) and (orientation: landscape) {
  .atlas {
    grid-template-columns: minmax(0, 1fr) 15em;
    gap: 0.3em;
  }
  .directory {
    display: block;
  }
  .details {
    font-size: 0.88em;
  }
  footer {
    font-size: 0.72em;
  }
}
</style>
