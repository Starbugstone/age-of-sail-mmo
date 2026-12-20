<script setup lang="ts">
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
import { type EnvironmentState, type Vec2, msToKnots, clamp } from '@aos/contracts';
import type { KrakenWindow } from '@aos/net-sync';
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
  sites,
  coordinates,
  waterfront,
  bounds,
  draw,
  prepareChart,
  type Hit,
  type LabelBox,
  type ShipMark,
  type Town,
  type Site,
} from './chart';
import { catchLabel } from './fishCatch';
import type { FishingMark } from './fishingChart';
import { groundKindLabel, groundMethodHint, nearestOffshoreGround } from './fishing';
import { chartMarker } from './chartMarker';
import { arrivalTimes, duration, type Passage } from './arrival';
import { landmarks } from './town';
import { profile, commodities } from './markets';
import { distance } from './geography';
import { matchingPorts, portRange, portsByDistance, products } from './portSearch';
import PortMarket from './PortMarket.vue';
import { arrivalHint, laneTag, loadArrivals, LANE_MARK, type ArrivalBoard } from './arrivals';
import { browserStore, type SoloStore } from './soloStore';
import ChartPins from './ChartPins.vue';
import PinEditor from './PinEditor.vue';
import PinIcon from './PinIcon.vue';
import {
  defaultGlyph,
  layoutPins,
  newPinId,
  pinBookKey,
  pinKind,
  pinScale,
  pinText,
  pinTown,
  soloPinBook,
  type ChartPin,
  type PinMark,
} from './chartPins';
import { currentReports, foodLabel, foodNewsKey, reliefPassage, reportAge } from './foodNews';
import { marketMark, type MarketBook } from './marketBook';
import { read } from './marketRequest';
import { guestMarkets } from './guestMarkets';
import HuntSign from './kraken/HuntSign.vue';
import { atHuntStation, huntMark, huntNotice, insideHunt, routeEntersHunt } from './kraken/huntChart';
const marketOpen = ref(false);

const TownVisit = defineAsyncComponent(() => import('./TownVisit.vue'));
/**
 * `online`: the server's markets and weather; `sharedSea`: the ship sails the shared sea (also a
 * guest with a local market); `store`: where a solo voyage keeps its purse and hold.
 */
const props = withDefaults(
  defineProps<{
    compact?: boolean;
    ship?: ShipMark;
    passage?: Passage;
    utcNow?: () => number;
    online?: boolean;
    sharedSea?: boolean;
    krakenWindow?: KrakenWindow | null;
    krakenNowMs?: number;
    krakenWarning?: string;
    store?: SoloStore;
    /** Server time left to the destination while a voyage sails there; replaces the local estimate of it. */
    voyageSeconds?: number | null;
    offlineStatus?: string;
    /** Town id to open on, for Compare course from the market moves feed. */
    focus?: string;
  }>(),
  {
    compact: false,
    ship: undefined,
    passage: undefined,
    utcNow: undefined,
    online: false,
    sharedSea: false,
    krakenWindow: null,
    krakenNowMs: 0,
    krakenWarning: '',
    store: () => browserStore(),
    voyageSeconds: null,
    offlineStatus: '',
    focus: undefined,
  },
);
const knowledge = shallowRef<MarketBook>();
const journal = inject(foodNewsKey, null);
const hungryOnly = ref(false);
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
const showBook = ref(true);
const portMark = (id: string) =>
  knowledge.value && showBook.value ? marketMark(knowledge.value, id, product.value) : undefined;
onMounted(async () => {
  if (!underWay.value) return;
  try {
    const data = await read<MarketBook>('market-book');
    if (!props.online) guestMarkets(data, props.store);
    receivedAt = performance.now();
    reportTime.value = data.serverTimeMs;
    knowledge.value = data;
  } catch {
    // Navigation remains available while the book is offline.
  }
});
const underWay = computed(() => props.online || props.sharedSea);
const emit = defineEmits<{
  ashore: [Town, EnvironmentState];
  depart: [string];
  cargo: [number];
  back: [];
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
const append = ref(false);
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
const scale = computed(() => chartScale(view.value.spanM));
const showSites = ref(false),
  monuments = ref(false),
  visiting = ref(false);
const villages = ref(false),
  pageSize = ref(60);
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
const showPins = ref(true);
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
const size = shallowRef({ w: 0, h: 0 });
const labels = shallowRef<LabelBox[]>([]);
const hunt = computed(() => huntNotice(props.krakenWindow, props.krakenNowMs));
const seaMark = computed(() => {
  if (!hunt.value) return null;
  const { w, h } = size.value;
  const { area } = hunt.value;
  return huntMark(worldToCanvas(area, view.value, w, h), (w * area.radiusM) / view.value.spanM, w, h, labels.value);
});
const foodMarks = computed(() => {
  const { w, h } = size.value;
  if (!w || !h || placing.value) return [];
  return [...foodReports.value].flatMap(([id, { label, age }]) => {
    const place = towns.find((t) => t.id === id);
    if (!place) return [];
    const { x, y } = worldToCanvas(place.pos, view.value, w, h);
    const showAge = town.value === place || view.value.spanM < 250000;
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
const pinSize = computed(() => pinScale(view.value.spanM));
const marks = computed(() => {
  const { w, h } = size.value;
  if (!showPins.value || !w || !h) return [];
  return layoutPins(book.pins.value, (p) => worldToCanvas(p, view.value, w, h), w, h, view.value.spanM, pinId.value);
});
const townPins = computed(() => {
  const byTown = new Map<string, ChartPin[]>();
  for (const p of book.pins.value) if (p.port) byTown.set(p.port, [...(byTown.get(p.port) ?? []), p]);
  return byTown;
});
const herePins = computed(() => (town.value ? (townPins.value.get(town.value.id) ?? []) : []));
const nearPins = computed(() =>
  book.pins.value.map((p) => ({ pin: p, metres: distance(reference.value, p) })).sort((a, b) => a.metres - b.metres),
);
function clearSelection() {
  selected.value = undefined;
  pinId.value = undefined;
}
/** Selects the pin; `show` also brings a pin on open chart into view (a town's pin always shows its town). */
function pickPin(p: ChartPin, show = false) {
  removed.value = undefined;
  placing.value = false;
  const place = pinTown(p);
  if (place) select(place);
  else {
    selected.value = undefined;
    if (show) move(p, Math.min(view.value.spanM, 190000));
  }
  pinId.value = p.id;
  if (!place) showRoute();
}
function addPin(at: Vec2, place?: Town) {
  const made: ChartPin = {
    id: newPinId(),
    x: at.x,
    z: at.z,
    icon: defaultGlyph,
    good: null,
    port: place?.id ?? null,
    note: '',
  };
  // The book shows the pin at once, so it can be selected before the server answers.
  void book.put(made);
  const kept = book.pins.value.find((p) => p.id === made.id);
  if (kept) pickPin(kept);
  else placing.value = false;
}
function pinHere() {
  addPin(town.value?.pos ?? selected.value?.landing ?? view.value.center, town.value);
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
  const aspect = size.value.w / Math.max(1, size.value.h);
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
const filtered = computed(() =>
  matchingPorts(nearest.value, search.value, product.value).filter(
    ({ town }) =>
      (!hungryOnly.value || foodReports.value.has(town.id)) &&
      (!monuments.value || landmarks[town.id]) &&
      (!villages.value || town.rank === 4),
  ),
);
watch([product, search, monuments, villages, hungryOnly], () => {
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
  if (props.compact) openPage('map');
  clearSelection();
  move(p, 12000);
  canvas.value?.focus();
}
const point = computed(() => town.value?.pos ?? selected.value?.landing ?? freePin.value ?? view.value.center);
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
const onCourse = computed(
  () => hunt.value && props.ship && routeEntersHunt(hunt.value.area, props.ship.pos, legs.value),
);
const huntTitle = computed(() => {
  const notice = hunt.value;
  return notice
    ? `Show Kraken hunting ground · ${notice.area.name} · ${notice.countdown} · ${notice.hours}${onCourse.value ? ' · On your route' : ''}`
    : '';
});
function findHunt() {
  if (!hunt.value) return;
  const { x, z, radiusM } = hunt.value.area;
  placing.value = false;
  clearSelection();
  showRoute();
  move({ x, z }, Math.max(8000, radiusM * 10));
  void nextTick(() => {
    if (directory.value) directory.value.scrollTop = 0;
    canvas.value?.focus({ preventScroll: true });
  });
}
const legEstimate = (p: Vec2) => (props.passage ? duration(arrivalTimes(props.passage, [p])[0]!) : undefined);
const berth = computed(() => (town.value ? coordinates(waterfront(town.value)) : null));
const geo = computed(() => coordinates(point.value));
const showFishing = ref(!props.compact);
const grounds = shallowRef<FishingMark[]>([]);
function setGrounds(marks: FishingMark[]) {
  grounds.value = marks;
}
const portNames = new Map(towns.map((t) => [t.id, t.name]));
function formatSize(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}
function fishingTitle(mark: FishingMark) {
  if (mark.count > 1) return 'Zoom to ' + mark.count + ' fishing grounds';
  const b = mark.bank;
  if (!b.offshore) {
    return `Plot fishing ground near ${portNames.get(b.port)} · Reef (${b.radiusM} m) · ${groundMethodHint(b)} · ${catchLabel(b.kind)}`;
  }
  const boutText = mark.bout ? ' · Birds working now' : '';
  const lampText = b.nightOnly ? (mark.lampOpen ? ' · Active now' : ' · Opens at dusk') : '';
  return `Plot ${b.name} · ${groundKindLabel(b.kind)} (${formatSize(b.radiusM)}) · ${groundMethodHint(b)} · ${catchLabel(b.kind)}${boutText}${lampText}`;
}
function markBadge(mark: FishingMark) {
  if (mark.count > 1) return String(mark.count);
  const b = mark.bank;
  if (!b.offshore) return view.value.spanM <= 50000 ? 'Reef' : '';
  if (view.value.spanM <= 140000) return b.name;
  switch (b.kind) {
    case 'shoal':
      return mark.bout ? 'Shoal · Boil' : 'Shoal';
    case 'bank':
      return 'Bank';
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
  } else if (props.compact) {
    clearSelection();
    move({ x, z });
    showRoute();
  } else emit('plot', { x, z }, append.value || shift);
}
function findFishing() {
  if (!props.ship?.bank) return;
  showFishing.value = true;
  const spanM = props.ship.bank.offshore ? Math.max(24000, props.ship.bank.radiusM * 18) : 12000;
  clearSelection();
  move(props.ship.bank, spanM);
  canvas.value?.focus();
}
function findOffshore() {
  if (!props.ship) return;
  showFishing.value = true;
  const target = props.ship.offshoreBank ?? nearestOffshoreGround(props.ship.pos, props.ship.utcMs ?? Date.now());
  clearSelection();
  move(target, Math.max(48000, target.radiusM * 26));
  canvas.value?.focus();
}
const observer = new ResizeObserver(() => {
  const el = canvas.value;
  if (el) size.value = { w: el.clientWidth, h: el.clientHeight };
  if (full) fit();
  else paint();
});
let full = true,
  frame = 0,
  zoomEnd = 0,
  hits: Hit[] = [];
function paint() {
  // Coalesce updates. A delayed frame must still paint even when a new ship
  // position arrives before every animation callback.
  if (frame || visiting.value || marketOpen.value) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!showFishing.value) grounds.value = [];
    if (canvas.value) {
      const sheet = draw(
        canvas.value,
        view.value,
        selected.value,
        showSites.value,
        props.ship,
        false,
        villages.value,
        !!zoomEnd,
        showFishing.value ? setGrounds : undefined,
        knowledge.value && showBook.value ? portMark : undefined,
        props.compact,
      );
      hits = sheet.hits;
      labels.value = sheet.labels;
    }
  });
}
/** Frame the remaining voyage with room below its last mark for the chart controls. */
async function showVoyage() {
  openPage('map');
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
  full = true;
  view.value = { center: { x: 0, z: 0 }, spanM: span(), rotationRad: 0 };
}
function move(center: Vec2, spanM = view.value.spanM) {
  full = false;
  view.value = { center: boundedChartCentre(center, bounds), spanM, rotationRad: 0 };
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
  pinId.value = undefined;
  if ('pos' in place) {
    if (foodReports.value.has(place.id) && directory.value) directory.value.scrollTop = 0;
    const p = waterfront(place),
      c = place.pos;
    const aspect = canvas.value!.clientWidth / Math.max(1, canvas.value!.clientHeight);
    const extent = 2 * Math.max(Math.abs(p.x - c.x), Math.abs(p.z - c.z) * aspect);
    move({ x: (p.x + c.x) / 2, z: (p.z + c.z) / 2 }, Math.min(190000, Math.max(extent, view.value.spanM)));
  } else move(place.landing, Math.min(190000, view.value.spanM));
}
function zoom(factor: number, anchor?: AnchoredZoom) {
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
  else move(next.center, next.spanM);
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
  move(panChart(view.value, dx, dy, el.clientWidth, el.clientHeight));
}
function press(e: PointerEvent) {
  const kind = gesture.start(e);
  if (!kind) return;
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
    else pan(motion.dx, motion.dy);
  }
  if (motion?.kind === 'pinch') {
    const { from, to, factor } = motion.zoom,
      rect = canvas.value!.getBoundingClientRect();
    zoom(factor, {
      factor,
      from: { x: from.x - rect.x, y: from.y - rect.y },
      to: { x: to.x - rect.x, y: to.y - rect.y },
    });
  }
}
function release(e: PointerEvent) {
  const kind = gesture.end(e, e.type !== 'pointerup');
  if (!kind) return;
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
    showFishing.value &&
    grounds.value.find((m) => m.count === 1 && Math.hypot(e.offsetX - m.x, e.offsetY - m.y) <= Math.max(5, m.radius));
  if (bank && view.value.spanM <= 50000) return chooseGround(bank, e.shiftKey);
  const marker = chartMarker(hits, e.offsetX, e.offsetY);
  if (marker) return select(marker);
  clearSelection();
  const el = canvas.value!;
  const place = canvasToWorld(e.offsetX, e.offsetY, view.value, el.clientWidth, el.clientHeight);
  if (props.ship && (props.compact || (hunt.value && insideHunt(hunt.value.area, place)))) {
    // An imprecise tap must never dismiss the chart or commit a voyage on a phone.
    move(place);
    showRoute();
  } else if (props.ship) emit('plot', place, append.value || e.shiftKey);
  else move(place, Math.max(8000, view.value.spanM / 2));
}
function key(e: KeyboardEvent) {
  const dx = Number(e.key === 'ArrowLeft') - Number(e.key === 'ArrowRight');
  const dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
  if (dx || dy) {
    e.preventDefault();
    pan(dx * 70, dy * 70);
  }
  if (e.key === '+' || e.key === '=') zoom(0.5);
  if (e.key === '-') zoom(2);
  if (e.key === 'Home') fit();
  if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) pinHere();
  if (props.ship && e.key === 'Enter') emit('plot', view.value.center, append.value || e.shiftKey);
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
        const res = await fetch('/api/v1/weather/region?' + query.toString(), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!res.ok) throw new Error();
        const body = (await res.json()) as { weather: Report };
        if (controller.signal.aborted) return;
        report.value = body.weather;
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
watch(
  [
    knowledge,
    showBook,
    product,
    view,
    selected,
    showSites,
    showFishing,
    villages,
    visiting,
    marketOpen,
    () => props.ship,
  ],
  paint,
);
onMounted(() => {
  void prepareChart()
    .then(paint)
    .catch(() => undefined);
  observer.observe(canvas.value!);
  refreshArrivals();
  const focused = props.focus ? towns.find((t) => t.id === props.focus) : undefined;
  if (focused) select(focused);
  else if (props.compact && legs.value.length) void showVoyage();
  else if (props.compact && props.ship) move(props.ship.pos, 240000);
  else if (props.ship) findShip();
  else fit();
});
onBeforeUnmount(() => {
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
      <button type="button" @click="marketOpen ? (marketOpen = false) : visiting ? (visiting = false) : $emit('back')">
        ‹ {{ marketOpen ? (visiting ? 'Town' : 'Map') : visiting ? 'Map' : ship ? 'Helm' : 'Local chart' }}
      </button>
      <h2 v-if="!hunt || !compact || visiting || marketOpen">
        {{ visiting || marketOpen ? krakenWarning || town?.name : 'Mediterranean Sea' }}
      </h2>
      <button
        v-if="hunt && !visiting && !marketOpen"
        class="hunt-link"
        :aria-label="krakenWarning ? krakenWarning + ' · ' + huntTitle : huntTitle"
        :title="huntTitle"
        @click="findHunt"
      >
        <HuntSign />
        <span>
          <strong>Kraken {{ hunt.active ? '· ' : '' }}{{ hunt.countdown }}</strong>
          <small v-if="krakenWarning" role="status" data-testid="hunt-warning">{{ krakenWarning }}</small>
          <small v-else>{{ withinHunt ? 'In the hunting area' : onCourse ? 'On your route' : hunt.area.name }}</small>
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
            : 'North up. Arrow keys pan, plus and minus zoom. Tap water to set a waypoint or press Enter to use the centre. P pins the selected town or the centre.'
        "
        @keydown="key"
        @pointerdown="press"
        @pointermove="drag"
        @pointerup="release"
        @pointercancel="release"
        @lostpointercapture="release"
      ></canvas>
      <svg v-if="seaMark && hunt" class="hunt-area" aria-hidden="true">
        <defs>
          <pattern id="hunt-hatching" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <path d="M0 0V8" stroke="#9e3b2e" stroke-width="2" opacity=".34" />
          </pattern>
        </defs>
        <circle
          :cx="seaMark.x"
          :cy="seaMark.y"
          :r="seaMark.radius"
          fill="#b63d2426"
          stroke="#fff1bc"
          stroke-width="4"
        />
        <circle
          :cx="seaMark.x"
          :cy="seaMark.y"
          :r="seaMark.radius"
          fill="url(#hunt-hatching)"
          stroke="#812b1f"
          stroke-width="2"
          :stroke-dasharray="hunt.active ? undefined : '6 4'"
        />
        <line
          v-if="!placing"
          :x1="seaMark.rimX"
          :y1="seaMark.rimY"
          :x2="seaMark.left"
          :y2="seaMark.top"
          stroke="#73241d"
          stroke-width="1.5"
        />
      </svg>
      <button
        v-if="seaMark && !placing"
        class="hunt-mark"
        :aria-label="huntTitle"
        :title="huntTitle"
        :style="{ left: seaMark.left + 'px', top: seaMark.top + 'px' }"
        @click="findHunt"
      >
        <HuntSign />
      </button>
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
      <div v-if="showFishing && ship?.bank" class="fish-legend" aria-label="Fishing ground legend">
        <span class="leg-reef">Reef · Anchor</span>
        <span class="leg-shoal">Shoal · Hove-to</span>
        <span class="leg-bank">Bank · Anchor</span>
        <span class="leg-lane">Trolling · 2+ kn</span>
        <span class="leg-lamp">Lamp · Night</span>
      </div>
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
      <aside>
        <button :aria-pressed="placing" @click="placeOnChart">
          {{ compact && placing ? 'Cancel pin' : 'Place pin' }}
        </button>
        <button v-if="ship?.bank" :aria-pressed="showFishing" @click="showFishing = !showFishing">Fishing zones</button>
        <button v-if="ship" @click="findShip">Find ship</button>
        <button aria-label="Zoom world in" @click="zoom(0.5)">+</button
        ><button aria-label="Zoom world out" @click="zoom(2)">−</button><button @click="fit">Fit</button>
      </aside>
      <span v-if="compact && legs.length && !placing && !ship?.message" class="waypoint-summary">
        Waypoint 1 of {{ legs.length }}<template v-if="times.length"> · {{ times.at(-1) }} to go</template>
      </span>
      <div class="scale" :style="{ width: scale.percent + '%' }">{{ scale.nm }} nm</div>
    </div>
    <div v-show="!visiting && !marketOpen && list !== 'map'" ref="directory" class="directory">
      <button v-if="compact && legs.length && list === 'route'" class="route-overview" @click="showVoyage">
        Show full route<template v-if="times.length"> · {{ times.at(-1) }} remaining</template>
      </button>
      <details v-if="legs.length > 1 && (!compact || list === 'route')" class="itinerary">
        <summary>
          {{ legs.length }} waypoints<template v-if="times.length"> · Est. {{ times.at(-1) }}</template>
        </summary>
        <small
          >Estimated time from now at current wind{{
            voyageSeconds == null ? '' : '; the destination time is the server’s, for the voyage under way'
          }}. Drag a numbered stop, or pan with the arrow keys and move it to the centre.</small
        >
        <div v-for="(stop, i) in legs" :key="i" class="leg">
          <button :aria-label="'Find waypoint ' + (i + 1)" @click="focusStop(stop)">
            {{ i + 1 }}<template v-if="times[i]"> · {{ times[i] }}</template>
          </button>
          <template v-if="i < legs.length - 1">
            <button :aria-label="'Move waypoint ' + (i + 1) + ' to centre'" @click="emit('edit', i, stop, view.center)">
              To centre
            </button>
            <button :aria-label="'Remove waypoint ' + (i + 1)" @click="emit('edit', i, stop, null)">Remove</button>
          </template>
          <span v-else>Destination</span>
        </div>
      </details>
      <div v-show="!compact || list === 'route'" class="details" aria-live="polite">
        <strong>{{
          town
            ? town.name + ' · ' + town.country
            : selected
              ? 'Unsurveyed shore'
              : pin
                ? 'Pin · ' + pinKind(pin)
                : huntHere
                  ? 'Kraken · ' + hunt?.area.name
                  : 'Chart centre'
        }}</strong>
        <template v-if="hunt && huntHere">
          <small class="hunt-warning">
            <b v-if="lateForHunt">You may arrive after the hunt ends.<br /></b>
            {{ hunt.active ? 'Hunt open' : 'Hunt begins ' + hunt.countdown }} · {{ hunt.hours }}<br />
            <template v-if="withinHunt"
              >You’re inside the hunting ground.{{ hunt.active ? '' : ' Stay online here for the start.' }}</template
            >
            <template v-else>Sail inside {{ formatSize(hunt.area.radiusM) }} while online to join.</template>
            Sail or row out to escape. One entry per captain.
          </small>
          <small
            >Up to {{ hunt.area.maxParticipants }} ships · {{ hunt.area.rewardSilver }} silver
            <template v-if="hunt.area.rewardPerExtraSilver">
              + {{ hunt.area.rewardPerExtraSilver }} per extra ship</template
            >. Crews that stay split the prize.</small
          >
        </template>
        <span
          >{{ town ? 'Town · ' : '' }}{{ geo.lat.toFixed(3) }}° N · {{ Math.abs(geo.lon).toFixed(3) }}°
          {{ geo.lon < 0 ? 'W' : 'E' }}</span
        >
        <small v-if="town && foodReports.has(town.id)" class="food-label"
          >{{ foodReports.get(town.id)?.label }} · Supplies may have arrived</small
        >
        <small v-if="offlineStatus" data-testid="offline-status">{{ offlineStatus }}</small>
        <small v-if="ship?.target && passage" data-testid="active-eta"
          >Current waypoint ·
          {{ voyageSeconds != null && legs.length <= 1 ? duration(voyageSeconds) : legEstimate(ship.target) }}
          remaining</small
        >
        <small v-if="passage && (!atHuntCentre || append)" data-testid="preview-eta"
          >Est. to {{ selected ? 'approach' : freePin ? 'pin' : 'centre' }} ·
          {{ legEstimate(selected?.approach ?? freePin ?? view.center) }} sailing time at current wind, direct</small
        >
        <small v-if="berth"
          >■ Quay · {{ berth.lat.toFixed(3) }}° N · {{ Math.abs(berth.lon).toFixed(3) }}°
          {{ berth.lon < 0 ? 'W' : 'E' }}</small
        >
        <small v-if="market"
          >{{ market.tier.name }} · Exports {{ goods(market.supply) }} · Imports {{ goods(market.demand) }}</small
        >
        <small v-if="market && (market.makes.length || market.wants.length)" data-testid="town-goods"
          ><template v-if="market.makes.length">Makes {{ market.makes.map(goods).join(', ') }}</template
          ><template v-if="market.makes.length && market.wants.length"> · </template
          ><template v-if="market.wants.length">Wants {{ market.wants.map(goods).join(', ') }}</template></small
        >
        <small v-if="lane" class="lane" data-testid="port-arrivals" :data-level="lane.level" :title="lane.detail"
          ><span aria-hidden="true">{{ LANE_MARK[lane.level] }}</span> {{ lane.text }}</small
        >
        <span v-if="town && landmarks[town.id]">{{ landmarks[town.id]?.name }}</span>
        <span v-if="report"
          >{{ report.source === 'fallback' ? 'Fallback' : report.stale ? 'Stale forecast' : 'Forecast' }} ·
          {{ report.seaState }} · {{ msToKnots(report.wind.speedMs).toFixed(1) }} kn
          <template v-if="report.wind.fromRad !== null"
            >from {{ Math.round((report.wind.fromRad * 180) / Math.PI) % 360 }}°</template
          ></span
        >
        <span v-else-if="status">{{ status }}</span>
        <small v-if="report?.attribution"
          >{{ report.attribution.text }} · interpolated ·
          <a :href="report.attribution.licenceUrl" target="_blank" rel="noopener">{{
            report.attribution.licence
          }}</a></small
        >
        <div v-if="herePins.length" class="here-pins" role="group" aria-label="Pins here">
          <button
            v-for="p in herePins"
            :key="p.id"
            :aria-pressed="p.id === pinId"
            :aria-label="pinText(p)"
            :title="pinText(p)"
            @click="pinId = p.id === pinId ? undefined : p.id"
          >
            <span class="chip"><PinIcon :icon="p.icon" :good="p.good" /></span>{{ pinKind(p) }}
          </button>
        </div>
        <PinEditor v-if="pin" :key="pin.id" :pin="pin" @change="book.put($event)" @remove="removePin(pin)" />
        <small v-if="book.error.value" class="pin-error" role="alert">{{ book.error.value }}</small>
        <small v-if="removed" class="undo" role="status">Pin removed · <button @click="restorePin">Undo</button></small>
        <button v-if="town || !pin" class="save-pin" @click="pinHere">
          {{ town ? 'Pin town' : selected ? 'Pin shore site' : 'Pin centre' }}
        </button>
        <button v-if="ship?.bank" @click="findFishing">Find nearest fishing ground</button>
        <button v-if="ship?.bank" @click="findOffshore">Find nearest offshore ground</button>
        <button v-if="ship && legs.length" :aria-pressed="append" @click="append = !append">
          Add stop {{ append ? '✓' : compact ? '' : '· Shift-click' }}
        </button>
        <button v-if="atHuntCentre && !append" class="plot" @click="$emit('close')">Return to helm</button>
        <button
          v-else-if="ship"
          class="plot"
          @click="$emit('plot', selected?.approach ?? freePin ?? view.center, append || $event.shiftKey)"
        >
          {{
            selected
              ? 'Plot approach'
              : freePin
                ? 'Sail to pin'
                : huntHere && !withinHunt
                  ? 'Sail to hunting ground'
                  : 'Sail to centre'
          }}
        </button>
        <button v-if="ship && town && !underWay" @click="$emit('depart', town.id)">Start solo here</button>
        <small v-if="town && portMark(town.id)">{{ portMark(town.id)?.label }}</small>
        <button v-if="town" class="open-market" @click="marketOpen = true">Market</button>
        <button v-if="town" @click="visiting = true">Explore in 3D</button>
        <button v-if="selected" @click="move(selected.landing, clamp(15000, 8000, span()))">Inspect landing</button>
        <small v-if="selected && !town">Potential settlement site · no claim or berth</small>
      </div>
      <div v-if="!compact" class="lists" role="group" aria-label="Directory">
        <button :aria-pressed="list === 'towns'" @click="list = 'towns'">Towns</button>
        <button :aria-pressed="list === 'pins'" @click="list = 'pins'">Pins ({{ book.pins.value.length }})</button>
      </div>
      <template v-if="list === 'pins'">
        <label class="show-pins"><input v-model="showPins" type="checkbox" /> Show pins on the chart</label>
        <small
          >{{ book.pins.value.length }} of {{ book.limit }} pins · nearest to
          {{ ship ? 'your ship' : 'chart centre' }} first</small
        >
        <nav aria-label="Pins">
          <button
            v-for="{ pin: p, metres } in nearPins"
            :key="p.id"
            type="button"
            class="pin-row"
            :aria-pressed="p.id === pinId"
            @click="pickPin(p, true)"
          >
            <span class="chip"><PinIcon :icon="p.icon" :good="p.good" /></span>
            <span>{{ pinKind(p) }}{{ pinTown(p) ? ' · ' + pinTown(p)?.name : '' }} · {{ portRange(metres) }}</span>
            <small v-if="p.note">{{ p.note }}</small>
          </button>
          <span v-if="!nearPins.length"
            >No pins yet. Select a town and choose Pin town, use Place pin on the chart, or press the small pin beside a
            town in a market.</span
          >
        </nav>
      </template>
      <label v-if="list === 'towns'"
        >Find a town · {{ filtered.length }} of {{ towns.length }}
        <input
          v-model="search"
          type="search"
          aria-label="Find a town"
          placeholder="Town or historic name"
          @keydown.enter="filtered[0] && select(filtered[0].town)"
        />
      </label>
      <select v-if="list === 'towns'" v-model="product" aria-label="Ports trading a product">
        <option value="">All products</option>
        <option v-for="good in products" :key="good.id" :value="good.id">{{ good.name }}</option>
      </select>
      <div v-if="list === 'towns'" class="choices">
        <label><input v-model="villages" type="checkbox" /> Villages</label>
        <label><input v-model="monuments" type="checkbox" /> Landmarks</label>
        <label><input v-model="showSites" type="checkbox" /> Shore sites</label>
      </div>
      <label v-if="list === 'towns' && (foodReports.size || hungryOnly)" class="food-label">
        <input v-model="hungryOnly" type="checkbox" /> Food reports · {{ foodReports.size }}
      </label>
      <label v-if="knowledge && list === 'towns'"
        ><input v-model="showBook" type="checkbox" /> Market book · age at chart opening</label
      >
      <small v-if="list === 'towns' && showSites">{{ sites.length }} possible sites · zoom in for diamonds</small>
      <small v-if="list === 'towns'">Nearest to {{ ship ? 'your ship' : 'chart centre' }} · straight line</small>
      <nav v-if="list === 'towns'" aria-label="Town directory">
        <button
          v-for="{ town: t, metres, kind } in filtered.slice(0, pageSize)"
          :key="t.id"
          type="button"
          :data-metres="metres"
          :aria-pressed="t === town"
          @click="select(t)"
        >
          <span>{{ t.name }} · {{ t.country }} · {{ portRange(metres) }}</span>
          <small v-if="foodReports.has(t.id)" class="food-label">{{ foodReports.get(t.id)?.label }}</small>
          <small
            v-if="portMark(t.id)"
            :style="{ color: portMark(t.id)?.color }"
            class="market-age"
            data-testid="market-age"
            >{{ portMark(t.id)?.label }}</small
          >
          <small v-if="kind || t.rank === 4">{{
            [t.rank === 4 ? 'Village' : '', kind].filter(Boolean).join(' · ')
          }}</small>
          <small v-if="landmarks[t.id]">{{ landmarks[t.id]?.name }}</small>
          <small v-if="townPins.get(t.id)" class="pinned"
            ><span v-for="p in townPins.get(t.id)" :key="p.id" class="chip"
              ><PinIcon :icon="p.icon" :good="p.good" /></span
            >Pinned · {{ townPins.get(t.id)?.map(pinKind).join(', ') }}</small
          >
          <small v-if="laneTag(arrivals, t.id)" class="lane" :data-level="arrivals?.ports[t.id]?.level">{{
            laneTag(arrivals, t.id)
          }}</small>
        </button>
        <button v-if="filtered.length > pageSize" @click="pageSize += 60">Show more</button>
        <span v-if="!filtered.length">No matching towns</span>
      </nav>
    </div>
    <nav v-if="compact && !marketOpen && !visiting" class="chart-pages" aria-label="Chart views">
      <button :aria-pressed="list === 'map'" @click="openPage('map')">Map</button>
      <button :aria-pressed="list === 'route'" @click="openPage('route')">Route</button>
      <button :aria-pressed="list === 'towns'" @click="openPage('towns')">Towns</button>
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
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></span
      >
    </footer>
  </section>
</template>
<style scoped>
.atlas {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 19em;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 0.65em;
  min-height: 0;
}
header,
footer,
.choices,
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
  font:
    600 clamp(1em, 2.4vw, 1.55em) Georgia,
    serif;
  color: #ffda98;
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
  border-left: 3px solid #f4966d;
  color: #ffe3ba;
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
.itinerary {
  flex: none;
  padding: 0.55em;
  border: 1px solid #867249;
  background: #10212b;
}
summary {
  cursor: pointer;
  color: #ffda98;
  line-height: 2;
}
.leg {
  display: flex;
  align-items: center;
  gap: 0.3em;
  flex-wrap: wrap;
  font-size: 0.85em;
  margin-top: 0.4em;
}
.leg button:first-child {
  flex: 1;
}
.notice,
.drag-mark {
  pointer-events: none;
  position: absolute;
  background: #10212b;
  color: #ffda98;
  border: 1px solid #ffda98;
  padding: 0.6em;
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
  border: 1px solid #bc9e67;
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
.pin-error {
  color: #ffc9b8;
}
canvas:focus-visible {
  outline: 3px solid #f4c783;
  outline-offset: -4px;
}
.grounds {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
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
  font:
    bold 12px Georgia,
    serif;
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
.atlas .food-label {
  color: #ffc286;
}
button.fish-mark {
  position: absolute;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: 0.3em;
  min-height: 28px;
  padding: 3px 7px;
  font:
    bold 12px Georgia,
    serif;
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
.fish-legend {
  position: absolute;
  top: 0.6em;
  right: 0.6em;
  display: flex;
  flex-wrap: wrap;
  gap: 0.35em;
  pointer-events: none;
  font-size: 0.76em;
}
.fish-legend span {
  padding: 2px 7px;
  border-radius: 10px;
  border: 1px solid #fff4ceaa;
  color: #fff4ce;
  font-weight: 600;
}
.fish-legend .leg-reef {
  background: #075858ee;
}
.fish-legend .leg-shoal {
  background: #0c6270dd;
}
.fish-legend .leg-bank {
  background: #7c5218dd;
}
.fish-legend .leg-lane {
  background: #14694ddd;
}
.fish-legend .leg-lamp {
  background: #39347ddd;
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
  left: 0.65em;
  background: #f5e6bf;
  color: #2b2924;
  text-align: center;
  border: solid #2b2924;
  border-width: 0 2px 2px;
  pointer-events: none;
  white-space: nowrap;
  font-size: 0.86em;
}
.directory,
.details,
nav {
  display: flex;
  flex-direction: column;
  gap: 0.5em;
  min-height: 0;
}
.choices {
  flex-wrap: wrap;
  font-size: 0.87em;
}
.directory {
  overflow: auto;
}
.details {
  background: #10212b;
  border: 1px solid #867249;
  padding: 0.6em;
  min-height: fit-content;
}
strong {
  font:
    600 1.16em Georgia,
    serif;
  color: #ffda98;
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
.market-age {
  justify-self: start;
  background: #f5e6bf;
  padding: 0.15em 0.4em;
  border-radius: 0.2em;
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
  background: #233843;
  color: #ffe4ae;
  border: 1px solid #ac925e;
  border-radius: 0.28em;
  font: inherit;
  cursor: pointer;
}
button:hover,
button[aria-pressed='true'] {
  background: #ffda98;
  color: #112630;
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
select {
  border: 1px solid #ac925e;
  background: #233843;
  color: #ffe4ae;
  border-radius: 0.28em;
  margin: 0;
  min-width: 0;
}
a {
  color: #ffda98;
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
