<script setup lang="ts">
import CrisisCall from './crisis/CrisisCall.vue';
import { crisisKey } from './crisis/useCrisis';
import { availableKg } from './armament';
import { age, priceAge, type MarketBook } from './marketBook';
import { learnPrices, soloBook } from './soloBook';
import { stockId } from './fishCatch';
import { guestMarkets } from './guestMarkets';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { Town, ShipMark } from './chart';
import { waterfront } from './chart';
import { portRange, portsByDistance } from './portSearch';
import type { SoloStore } from './soloStore';
import {
  commodities,
  cargoGoods,
  boardLine,
  costRecorded,
  costShare,
  goodsById,
  mass,
  limitFields,
  lotLimits,
  orderNow,
  paidEach,
  posted,
  profile,
  quote,
  soloMarket,
  type Board,
  type Order,
  type Receipt,
  type Side,
} from './markets';
import { cargoPlanKey } from './cargoPlan';
import CargoInventory from './CargoInventory.vue';
import ProductFinder from './ProductFinder.vue';
import { pinBookKey, pinTown, restoreProductPin, type PinNotice } from './chartPins';
import TownPin from './TownPin.vue';
import TradeLedger from './TradeLedger.vue';
import OrderSlip from './OrderSlip.vue';
import {
  read,
  HarbourBusy,
  newCommandId,
  OrderRefused,
  requestLeads,
  requestMarket,
  requestTrade,
  SignInNeeded,
} from './marketRequest';
import { nearbyNews, soloIndex, tradeClues } from './tradeIndex';
import { eventNote, soloTownEvents } from './eventNotes';
import type { Passage } from './arrival';
import type { ArrivalBoard } from './arrivals';
import { crossing } from './crossing';
import { towns } from './directory';
import { useTradeLeads } from './tradeLeads';
import { usePriceOffer } from './priceOffer';
import { playTradeCue, primeTradeSound, tradeSoundKey } from './tradeSound';
import {
  deskLayout,
  fillStamp,
  firstTradeKey,
  noLeadNote,
  offerEnded,
  pickLead,
  pillParts,
  quayStatus,
  rankByLead,
  roleOf,
  silver,
  stockText,
  tonnes,
  tooMany,
  versusAverage,
  type BuyRow,
  type HeldRow,
  type LeadSort,
  type LedgerPick,
} from './tradeDesk';

/**
 * The market window (docs/economy.md): a trade desk (ledger and order slip), the product finder,
 * the entrepôt. Prices read anywhere; orders only at the quay.
 * The order path is unchanged: quoted totals become limit fields, every order a fresh command id
 * (a lost confirmation retries the same one), and solo trades take the solo lock.
 *
 * Layout follows the window's own box (tradeDesk.css): two panes when wide; in one pane the ledger
 * fills the window and a row opens the order slip as a sheet over it. The `back` slot puts the
 * host's way out in the header.
 */
const props = defineProps<{
  town: Town;
  /** Open on the entrepôt (the town's inventory service). */
  storage?: boolean;
  ship?: ShipMark;
  /** The ship as she would sail from here: it times the way to each buyer. */
  passage?: Passage;
  online: boolean;
  sharedGuest?: boolean;
  store: SoloStore;
  showOnChart?: (town: Town) => void;
  /** Expected arrivals for the product search (docs/economy.md#expected-arrivals). */
  arrivals?: ArrivalBoard;
}>();
const emit = defineEmits<{
  cargo: [number];
  /** An order is in flight: the host should not close the window under it. */
  trading: [boolean];
}>();
const board = shallowRef<Board>();
const market = profile(props.town);
const nearest = computed(() => portsByDistance(waterfront(props.town), props.town.id));
const byId = new Map(towns.map((t) => [t.id, t]));
const portName = (id: string) => byId.get(id)?.name ?? id;
/** Taken as the market opens: the wind shifts five times a second, a plan does not. */
const { passage } = props;
const sailingTime = (id: string) => {
  const to = byId.get(id);
  return passage && to ? crossing(passage, props.town, to) : '';
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const soundSettings = inject(tradeSoundKey, undefined);

type Tab = 'trade' | 'goods' | 'store';
const tab = ref<Tab>(props.storage ? 'store' : 'trade');
const tabs = computed(
  () =>
    [
      ['trade', 'Trade'],
      ['goods', 'Find ports'],
      ['store', 'Entrepôt'],
    ] as const,
);
const tabList = ref<HTMLElement>();
function tabKey(e: KeyboardEvent) {
  const ids = tabs.value.map(([id]) => id);
  const at = ids.indexOf(tab.value);
  const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : null;
  if (to === null) return;
  e.preventDefault();
  show(ids[(to + ids.length) % ids.length]!);
  void nextTick(() => tabList.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
}
const finderGood = ref('');
function show(id: Tab) {
  tab.value = id;
  sheet.value = false;
}
function findPorts(id: string) {
  finderGood.value = stockId(id);
  show('goods');
}

// The window's own box decides the layout, as the container queries in tradeDesk.css do.
const root = ref<HTMLElement>();
const layout = shallowRef(deskLayout(0, 0, 14));
let sizes: ResizeObserver | undefined;
function measure() {
  const el = root.value;
  if (!el) return;
  const next = deskLayout(el.clientWidth, el.clientHeight, parseFloat(getComputedStyle(el).fontSize));
  if (next.single !== layout.value.single || next.short !== layout.value.short) layout.value = next;
}

const crisis = inject(crisisKey, null);
/** The town's own crisis, over the prices it moves. */
const trouble = computed(() => {
  const page = crisis?.page.value;
  return page?.port === props.town.id ? page : undefined;
});
const busy = ref(false),
  message = ref('');
/** An order (not a refresh) is in flight. */
const trading = ref(false);
watch(trading, (on) => emit('trading', on));
/**
 * A failure stays on the receipt until the next action. A receipt or a notice is `quiet` again
 * after a few seconds: a narrow window then folds the line away (its text stays in the page).
 */
const lasting = ref(false),
  faded = ref(false);
let fadeTimer = 0;
function say(text: string) {
  lasting.value = false;
  message.value = text;
}
watch([message, lasting], ([text, keep]) => {
  window.clearTimeout(fadeTimer);
  faded.value = false;
  if (text && !keep) fadeTimer = window.setTimeout(() => (faded.value = true), 6000);
});
// A press on a pin button (docs/chart-pins.md): while its line is the status, the receipt offers
// to show the new pin's town on the chart, or to put a removed pin back, note included.
const pinBook = inject(pinBookKey, null);
const pinNote = shallowRef<PinNotice | null>(null);
function pinPressed(notice: PinNotice) {
  pinNote.value = notice;
  say(notice.text);
}
const pinAction = computed(() => (pinNote.value && message.value === pinNote.value.text ? pinNote.value : null));
const pinnedTown = computed(() => (pinAction.value?.pinned ? pinTown(pinAction.value.pinned) : undefined));
async function undoPin() {
  const pin = pinAction.value?.removed;
  if (pinBook && pin) pinPressed(await restoreProductPin(pinBook, pin));
}
const quay = computed(() => quayStatus(props.ship, props.town, props.online));
const atQuay = computed(() => quay.value.open);
const canTrade = computed(() => atQuay.value && !!board.value?.lines);
const name = (id: string) => goodsById.get(id)?.name ?? id;
const names = (staple: string, others: readonly string[]) => [staple, ...others].map(name).join(', ');
const lower = (id: string) => name(id).toLowerCase();

const leads = useTradeLeads({
  online: props.online,
  store: props.store,
  town: props.town,
  request: (port) => requestLeads(port),
  pause: () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve);
    }),
});
const shown = (b?: Board) => b && JSON.stringify([b.purse, b.hold, b.stock, b.refits]);
watch(board, (b, before) => {
  // Online the leads follow what the board shows: the minute refresh of a still market asks for nothing.
  if (!props.online || leads.status.value === 'unavailable' || shown(b) !== shown(before)) void leads.refresh(b);
});

/** The average of the other ports in the captain's book, once there are enough to compare with. */
const knownAverage = computed(() => {
  const sums = new Map<string, { sum: number; ports: number }>();
  for (const [port, market] of Object.entries(board.value?.known ?? {})) {
    if (port === props.town.id) continue;
    for (const id of Object.keys(market.lines ?? {})) {
      const row = sums.get(id) ?? { sum: 0, ports: 0 };
      const price = posted(market, id)!;
      sums.set(id, { sum: row.sum + (price.buy + price.sell) / 2, ports: row.ports + 1 });
    }
  }
  return (id: string) => {
    const row = sums.get(id);
    return row && row.ports >= 3 ? Math.round(row.sum / row.ports) : undefined;
  };
});
// The quay talks to a captain who is there. Nothing is overheard from the chart.
const solo = computed(() => !props.online && !props.sharedGuest);
const overheard = computed(() => solo.value && atQuay.value && !!board.value);
const news = computed(() => (overheard.value ? nearbyNews(soloIndex(props.store), props.town) : []));
const townEvents = computed(() => (overheard.value ? soloTownEvents(props.town.id, Date.now()) : []));
const clues = tradeClues(props.town);
const rumours = computed(() => [
  ...news.value.map((n) => ({
    key: 'news-' + n.port + n.commodity,
    port: n.port,
    text:
      n.kind === 'short'
        ? n.name + ' is short of ' + lower(n.commodity)
        : n.name + ' has a glut of ' + lower(n.commodity),
    km: n.km,
  })),
  ...(overheard.value ? clues : []).map((c) => ({
    key: c.kind + c.port + c.commodity,
    port: c.port,
    text:
      c.kind === 'sell'
        ? name(c.commodity) + ' fetches a high price at ' + c.name
        : name(c.commodity) + ' comes cheap from ' + c.name,
    km: c.km,
  })),
]);

const sort = ref<LeadSort>(inject(firstTradeKey, null)?.value ? 'hop' : 'trip');
const rangeKm = computed(() => leads.book.value?.rangeKm ?? 1500);
const buyRows = computed<BuyRow[]>(() => {
  const b = board.value;
  if (!b) return [];
  const free = availableKg(b) - mass(b.hold);
  const rows = commodities.flatMap((c) => {
    const prices = posted(b, c.id);
    if (!prices) return [];
    const role = roleOf(market, c.id);
    const event = townEvents.value.find((e) => e.commodity === c.id && e.active);
    const lead = pickLead(leads.book.value?.buy[c.id], sort.value);
    const affordable =
      !prices.residentsOnly &&
      b.purse >= prices.buy &&
      free >= c.unitMassKg &&
      (b.lines?.[c.id] ? (b.stock[c.id] ?? 1) > 0 : true);
    return [
      {
        id: c.id,
        name: c.name,
        role,
        event:
          prices.cause === 'Famished' ? prices.cause : event ? eventNote(event, Date.now()) : (prices.cause ?? null),
        stock: prices.residentsOnly ? 'Reserved' : stockText(prices.stockBand),
        buy: prices.buy,
        versus: versusAverage(prices, knownAverage.value(c.id)),
        lead,
        leadName: lead ? portName(lead.port) : '',
        leadTime: lead ? sailingTime(lead.port) : '',
        note: prices.residentsOnly ? 'Kept for residents' : noLeadNote(role, rangeKm.value, affordable, c.unit),
      },
    ];
  });
  return rankByLead(rows, sort.value);
});
const heldRows = computed<HeldRow[]>(() => {
  const b = board.value;
  if (!b) return [];
  return cargoGoods.flatMap((c) => {
    const units = b.hold[c.id] ?? 0;
    if (units < 1) return [];
    const recorded = costRecorded(b.cost?.hold[c.id]);
    const cost = recorded ? b.cost!.hold[c.id]! : null;
    const prices = posted(b, c.id);
    const line = boardLine(b, c.id);
    // Selling here: what this quay can take now, along its curve when the board has it.
    let here: HeldRow['here'] = null;
    if (prices) {
      const n = line ? Math.min(units, lotLimits(b, line, c).sell) : units;
      const proceeds =
        n < 1 ? 0 : line ? (quote(line, b.stock[stockId(c.id)] ?? line.target, 'sell', n) ?? 0) : prices.sell * n;
      const paid = costShare(cost, units, n);
      here = { units: n, proceeds, profit: paid === null ? null : proceeds - paid };
    }
    const best = pickLead(leads.book.value?.held[c.id], 'trip');
    const bestValue = best ? (best.profit ?? best.proceeds) : 0;
    const hereValue = here ? (here.profit ?? here.proceeds) : -Infinity;
    return [
      {
        id: c.id,
        name: c.name,
        amount: units.toLocaleString('en') + ' ' + (units === 1 ? c.unit : c.unitPlural),
        paid: recorded ? 'Paid ' + silver(paidEach(cost, units)!) + ' each' : 'Cost unknown',
        sell: prices?.sell ?? null,
        here,
        best,
        bestName: best ? portName(best.port) : '',
        bestTime: best ? sailingTime(best.port) : '',
        better: !!best && bestValue > hereValue,
      },
    ];
  });
});

// The selected good. The first stack aboard, else the best lead, until the player picks.
const picked = ref<LedgerPick | null>(null);
/** A destination chosen elsewhere (Compare in All goods); otherwise the slip follows the row's lead. */
const chosenPort = ref<string>();
const selection = computed<LedgerPick | null>(() => {
  const p = picked.value;
  if (p && (p.group === 'held' ? heldRows.value : buyRows.value).some((r) => r.id === p.id)) return p;
  if (p && heldRows.value.some((r) => r.id === p.id)) return { id: p.id, group: 'held' };
  if (p && buyRows.value.some((r) => r.id === p.id)) return { id: p.id, group: 'buy' };
  const first = heldRows.value[0] ?? buyRows.value[0];
  return first ? { id: first.id, group: heldRows.value[0] ? 'held' : 'buy' } : null;
});
const initialPort = computed(() => {
  const s = selection.value;
  if (chosenPort.value) return chosenPort.value;
  return s?.group === 'buy' ? buyRows.value.find((r) => r.id === s.id)?.lead?.port : undefined;
});
const slipKey = ref(0);
/** One pane only: the order slip is open as a sheet over the ledger. */
const sheet = ref(false);
const sheetOpen = computed(() => sheet.value && layout.value.single && tab.value === 'trade');
/** The captain edited the slip: keep the good it shows when the ranking reorders or a pick vanished. */
function pin() {
  picked.value = selection.value;
}
/**
 * Selecting another row, or the same row for another destination, opens a fresh slip on that
 * row's lead. Selecting the row already shown keeps the slip and what was typed in it; `fresh`
 * rebuilds it anyway (after a fill, when the board under it changed).
 */
function select(pick: LedgerPick, port?: string, fresh = false) {
  const now = selection.value;
  const same = !fresh && now?.id === pick.id && now.group === pick.group && port === chosenPort.value;
  picked.value = pick;
  if (same) return;
  slipKey.value++;
  offer.edited();
  chosenPort.value = port;
  offer.end();
}
/** The slip's and the ledger's exposed handles, for moving focus between them. */
const slip = ref<{ focus(): void }>();
const ledger = ref<{ focusSelected(): void }>();
function toSlip() {
  void nextTick(() => {
    slip.value?.focus();
  });
}
function openSheet() {
  sheet.value = true;
  toSlip();
}
function closeSheet() {
  if (!sheet.value) return;
  sheet.value = false;
  void nextTick(() => ledger.value?.focusSelected());
}
/** A tap or Enter on a row: in one pane it opens the sheet; in two, Enter moves focus to the slip. */
function activate(pick: LedgerPick, via: 'pointer' | 'key') {
  select(pick);
  if (layout.value.single) openSheet();
  else if (via === 'key') toSlip();
}
// A sheet left open would reappear over the ledger when the window narrows again.
watch(
  () => layout.value.single,
  () => (sheet.value = false),
);
// Escape closes the sheet first, not the dialog the market sits in. Capture on the window: focus
// may rest outside the market, and the dialog's own cancel must not run.
function sheetKey(e: Event) {
  if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
  e.preventDefault();
  e.stopPropagation();
  closeSheet();
}
function listenForEscape(on: boolean) {
  for (const type of ['keydown', 'cancel'] as const)
    if (on) window.addEventListener(type, sheetKey, true);
    else window.removeEventListener(type, sheetKey, true);
}
watch(sheetOpen, listenForEscape);
function compareProduct(port: Town, id: string) {
  show('trade');
  select({ id, group: buyRows.value.some((r) => r.id === id) ? 'buy' : 'held' }, port.id);
  if (layout.value.single) openSheet();
}

// The hold eases to its new value (instantly under reduced motion).
function tween(source: () => number | undefined) {
  const shown = ref(source() ?? 0);
  let frame = 0;
  watch(source, (to) => {
    if (to === undefined) return;
    cancelAnimationFrame(frame);
    const from = shown.value;
    if (reduced || from === to) {
      shown.value = to;
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 280);
      shown.value = from + (to - from) * (1 - (1 - k) ** 3);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  });
  onBeforeUnmount(() => cancelAnimationFrame(frame));
  return shown;
}
const loadKg = computed(() => (board.value ? mass(board.value.hold) : 0));
const cargoCapacityKg = computed(() => availableKg(board.value ?? {}));
const freeShown = tween(() => (board.value ? cargoCapacityKg.value - loadKg.value : undefined));

const retry = shallowRef<Order>();
/** The order a refusal re-quoted. Only the Trade page has the slip that can accept it. */
const offer = usePriceOffer({
  good: () => selection.value?.id,
  open: () => canTrade.value && tab.value === 'trade',
  message,
});
const stamp = shallowRef<(LedgerPick & { text: string; key: number }) | null>(null);
let stampTimer = 0;
/** The total the board quoted for the order in flight, to show any price move on the receipt. */
let quoted: number | null = null;
function receiptText(order: Order, filled: number | undefined) {
  const verb = { buy: 'Bought', sell: 'Sold', store: 'Stored', withdraw: 'Withdrew' }[order.side];
  const item = goodsById.get(order.commodity)!;
  const transfer = order.side === 'store' || order.side === 'withdraw';
  const label =
    transfer || stockId(item.id) === 'fresh-fish'
      ? (order.units === 1 ? item.unit : item.unitPlural) + ' of ' + item.name.toLowerCase()
      : '× ' + item.name;
  const text = verb + ' ' + order.units + ' ' + label;
  if (transfer || filled === undefined) return text + '.';
  const paid = text + ' for ' + silver(filled) + ' silver (avg ' + silver(filled / order.units) + ').';
  if (quoted === null || filled === quoted) return paid;
  // Adverse for a buy when it cost more, for a sale when it earned less; within the limit either way.
  const worse = order.side === 'buy' ? filled - quoted : quoted - filled;
  const pct = Math.abs((100 * worse) / quoted).toFixed(1);
  return (
    paid +
    (worse > 0
      ? ' The price moved ' + silver(worse) + ' silver (' + pct + '%) against your quote, within the 2% limit.'
      : ' The price moved ' + silver(-worse) + ' silver (' + pct + '%) in your favour.')
  );
}
/**
 * After a fill: a short rest, then for a trade the row's stamp and the cue. The slip stays on the side the captain was working,
 * so the button under the pointer never turns from Buy into Sell. In one pane the sheet closes.
 */
const resting = ref(false);
let restTimer = 0;
function filled(order: Order, before: Board | undefined, total: number | undefined) {
  // The second press of a double click must not place another order.
  resting.value = true;
  window.clearTimeout(restTimer);
  restTimer = window.setTimeout(() => (resting.value = false), 700);
  if (order.side !== 'buy' && order.side !== 'sell') return;
  const id = order.commodity;
  const paid = before ? costShare(before.cost?.hold[id] ?? null, before.hold[id] ?? 0, order.units) : null;
  const stillHeld = (board.value?.hold[id] ?? 0) > 0;
  const group = order.side === 'sell' && stillHeld ? 'held' : 'buy';
  closeSheet();
  select({ id, group }, undefined, true);
  const text = fillStamp(
    order.side,
    order.units,
    paid === null || total === undefined ? null : total - paid,
    total ?? 0,
  );
  stamp.value = { id, group, text, key: Date.now() };
  window.clearTimeout(stampTimer);
  stampTimer = window.setTimeout(() => (stamp.value = null), 1800);
  playTradeCue(order.side === 'buy' ? 'crate' : 'coin', soundSettings?.());
}
/** The browser's own market: a solo captain's, or a guest's at the time and with the news of the shared sea. */
async function soloBoard(order?: Order): Promise<{ board: Board; receipt: Receipt | undefined }> {
  const session = props.sharedGuest ? await read<MarketBook>('market-book') : undefined;
  const now = session?.serverTimeMs ?? Date.now();
  const run = () => soloMarket(props.store, props.town, order, now);
  const next = navigator.locks ? await navigator.locks.request('maestrale.solo.trade', run) : run();
  if (!session && atQuay.value) learnPrices(props.store, props.town.id, 'docked', now);
  const { book: data, markets } = session
    ? { book: session, markets: guestMarkets(session, props.store) }
    : soloBook(props.store, now);
  const seen = data.entries[props.town.id];
  const shown: Board = {
    ...next,
    known: markets,
    ...(atQuay.value
      ? { source: 'docked', observedAt: now, serverTimeMs: now }
      : {
          lines: undefined,
          stock: {},
          quotes: seen?.goods ?? {},
          source: seen?.source,
          sourceRef: seen?.sourceRef ?? null,
          observedAt: seen?.observedAt,
          serverTimeMs: now,
        }),
  };
  return { board: shown, receipt: next.receipt };
}
async function load(order?: Order, automatic = false) {
  if (busy.value) return;
  busy.value = true;
  trading.value = !!order;
  if (!automatic) say('');
  const before = board.value;
  try {
    let receipt: Receipt | null | undefined;
    if (props.online) {
      retry.value = order;
      ({ board: board.value, receipt } = await requestTrade(props.town.id, order));
      retry.value = undefined;
    } else {
      ({ board: board.value, receipt } = await soloBoard(order));
    }
    emit('cargo', mass(board.value.hold));
    if (order) {
      say(receiptText(order, receipt?.total));
      offer.end();
      filled(order, before, receipt?.total);
      if (order.side === 'buy') cargoPlan?.load(order.commodity, loadingFor);
    } else if (offer.made.value) {
      const ended = offerEnded(orderNow(board.value, offer.made.value.order), offer.made.value);
      if (ended) {
        message.value = ended;
        offer.end();
      }
    }
  } catch (e) {
    lasting.value = true;
    if (order) offer.end();
    if (e instanceof OrderRefused) retry.value = undefined;
    if (retry.value)
      message.value =
        e instanceof HarbourBusy
          ? 'The harbour is busy. Wait a moment, then retry the same order.'
          : e instanceof SignInNeeded
            ? e.message
            : 'Confirmation lost. Retry the same order to check it.';
    else {
      message.value = e instanceof Error ? e.message : 'Market unavailable.';
      // A refused order re-quotes: reload the board so every total shows the new price, then offer it.
      if (order && (e instanceof OrderRefused ? e.refusal.code === 'price_changed' : !props.online)) {
        try {
          board.value = props.online ? await requestMarket(props.town.id) : (await soloBoard()).board;
          const priced = order.side === 'buy' || order.side === 'sell';
          const now = orderNow(board.value, order);
          // Without a total the server has said itself how many it can fill, and why.
          const told = e instanceof OrderRefused && e.refusal.total === undefined;
          // The board just read is newer than the refusal, and the bill beside the offer uses it.
          const total = told
            ? undefined
            : (now?.total ?? (e instanceof OrderRefused ? e.refusal.total : undefined) ?? undefined);
          if (!told && now && total !== quoted && now.most < order.units) message.value = tooMany(order.side, now.most);
          else if (priced && total !== undefined && quoted !== null && total !== quoted)
            offer.make(order, quoted, total);
          else if (total !== undefined) message.value += ' Now ' + silver(total) + ' silver for ' + order.units + '.';
        } catch {
          // Keep the refusal on screen; the minute refresh reloads the board.
        }
      }
    }
  } finally {
    busy.value = false;
    trading.value = false;
  }
}
const cargoPlan = inject(cargoPlanKey, null);
/** The buyer named on the slip of the order in flight. */
let loadingFor: string | undefined;
function touched() {
  offer.edited();
  pin();
}
function order(commodity: string, side: Side, total: number | null, units: number, to?: string) {
  if (total === null || !canTrade.value || retry.value) return;
  const commandId = newCommandId();
  loadingFor = to;
  const priced = side === 'buy' || side === 'sell';
  quoted = priced ? total : null;
  offer.ordered();
  // The ledger may reorder before the answer: the slip stays on the good that was bought or sold.
  if (priced) pin();
  const limit = priced ? limitFields(total, side) : {};
  if (priced) primeTradeSound(soundSettings?.());
  void load({ commodity, side, units, epoch: props.ship?.epoch ?? 0, commandId, ...limit });
}
function accept() {
  const m = offer.made.value;
  if (!m) return;
  order(m.order.commodity, m.order.side, m.to, m.order.units, loadingFor);
}
let refreshTimer: number | undefined;
onMounted(() => {
  measure();
  if (root.value && typeof ResizeObserver !== 'undefined') {
    sizes = new ResizeObserver(measure);
    sizes.observe(root.value);
  }
  void load();
  refreshTimer = window.setInterval(() => {
    // The entrepôt keeps its selection: it reloads only after a transfer.
    if (!document.hidden && !retry.value && tab.value !== 'store') void load(undefined, true);
  }, 60000);
});
/** The board read before the town's trouble took its next turn shows the wrong prices. */
let dressed = trouble.value?.stage;
watch([() => trouble.value?.stage, tab, busy, retry], ([stage]) => {
  if (stage === dressed || tab.value === 'store' || busy.value || retry.value) return;
  dressed = stage;
  void load(undefined, true);
});
onBeforeUnmount(() => {
  window.clearInterval(refreshTimer);
  window.clearTimeout(stampTimer);
  window.clearTimeout(restTimer);
  window.clearTimeout(fadeTimer);
  sizes?.disconnect();
  listenForEscape(false);
  if (trading.value) emit('trading', false);
});
watch(atQuay, (arrived) => {
  if (arrived && board.value?.quotes && !retry.value) void load();
});

const selectedGood = computed(() => (selection.value ? goodsById.get(selection.value.id) : undefined));
const status = computed(
  () =>
    message.value ||
    (busy.value && !board.value
      ? 'Reading the market…'
      : tab.value === 'store'
        ? canTrade.value
          ? 'Choose a stack to deposit or withdraw cargo.'
          : 'Read only away from the quay. Transfers open when moored.'
        : canTrade.value
          ? 'Choose a good. Profits use the last prices you know.'
          : 'Read only away from the quay. Plan a cargo now; trade when moored.'),
);
const fresh = computed(() => {
  if (atQuay.value) return 'Prices here are live';
  return board.value?.source ? 'Prices ' + age(board.value) : 'No prices known';
});
/** The captain has never seen this market, nor met a ship that has. */
const unknown = computed(() => !!board.value && !atQuay.value && !board.value.source);
const topRumour = computed(() => rumours.value[0]);
const pill = computed(() => pillParts(quay.value.pill));
/** Nothing on the receipt needs reading: only the standing hint, or a receipt already seen. */
const quiet = computed(() => !!board.value && !retry.value && !offer.made.value && (!message.value || faded.value));
</script>
<template>
  <section
    ref="root"
    class="market trade-desk"
    :class="{ transfers: storage, 'sheet-open': sheetOpen }"
    :aria-label="storage ? 'Cargo transfers' : 'Local market'"
  >
    <header class="top">
      <slot name="back" />
      <div class="port">
        <h2>{{ storage ? 'Entrepôt at ' + town.name : town.name }}<TownPin :id="town.id" @notice="pinPressed" /></h2>
        <p>{{ market.tier.name }} · {{ town.country }} · {{ online ? 'Shared market' : 'Solo market' }}</p>
      </div>
      <span class="quay" :class="quay.open ? 'open' : 'away'" :title="quay.reasons.join(' · ')"
        ><i aria-hidden="true"></i>{{ pill[0] }}<span class="more">{{ pill[1] }}</span></span
      >
      <div v-if="board && !storage" class="money">
        <div class="stat">
          <span>Hold</span><strong>{{ tonnes(freeShown) }} t free</strong>
          <meter
            class="gauge"
            min="0"
            :max="cargoCapacityKg"
            :value="loadKg"
            :aria-label="'Hold ' + tonnes(loadKg) + ' of ' + tonnes(cargoCapacityKg) + ' t loaded'"
          ></meter>
        </div>
      </div>
    </header>
    <CrisisCall
      v-if="trouble && crisis && !storage"
      class="in-market"
      :page="trouble"
      :town="town.name"
      :solo="crisis.solo"
      :now-ms="crisis.nowMs.value"
      here
      @open="crisis.open()"
    />
    <!-- The town's entrepôt is a transfers-only window, as compact as before the trade desk. -->
    <nav v-if="!storage" class="bar" aria-label="Market sections">
      <div ref="tabList" class="tabs" role="tablist" @keydown="tabKey">
        <button
          v-for="[id, label] in tabs"
          :key="id"
          type="button"
          role="tab"
          :aria-selected="tab === id"
          :tabindex="tab === id ? 0 : -1"
          @click="show(id)"
        >
          {{ label }}
        </button>
      </div>
      <details v-if="topRumour && tab === 'trade'" class="rumours" data-testid="market-rumours">
        <summary>
          Word on the quay · <em>{{ topRumour.text }}</em>
        </summary>
        <ul>
          <li v-for="r in rumours" :key="r.key">
            {{ r.text }} <span class="muted">· {{ portRange(r.km * 1000) }}</span
            ><TownPin :id="r.port" @notice="pinPressed" />
          </li>
        </ul>
        <small>Shortages and gluts are this half-hour’s prices. Distances are straight lines, not courses.</small>
      </details>
    </nav>

    <template v-if="tab === 'trade'">
      <div class="desk" :class="{ sheet: sheetOpen }">
        <TradeLedger
          ref="ledger"
          :observation="atQuay ? '' : priceAge(board)"
          :unknown="unknown ? town.name : ''"
          :held="heldRows"
          :buy="buyRows"
          :selected="selection"
          :sort="sort"
          :status="board ? leads.status.value : 'loading'"
          :stamp="stamp"
          :reduced="reduced"
          :locked="sheetOpen"
          @select="select"
          @activate="activate"
          @sort="sort = $event"
        />
        <!-- One pane: the slip is a sheet over the ledger, and the dimmed ledger closes it. -->
        <div class="scrim" aria-hidden="true" @click="closeSheet"></div>
        <aside class="ticket" aria-label="Order slip">
          <OrderSlip
            v-if="board && selection && selectedGood"
            ref="slip"
            :key="selection.group + selection.id + slipKey"
            :good="selectedGood"
            :group="selection.group"
            :board="board"
            :town="town"
            :online="online"
            :store="store"
            :can-trade="canTrade"
            :quay="quay"
            :buyers="leads.book.value?.buy[selectedGood.id] ?? []"
            :held-buyers="leads.book.value?.held[selectedGood.id] ?? []"
            :initial-port="initialPort"
            :fixed-port="chosenPort"
            :sailing-time="sailingTime"
            :ports="nearest"
            :show-on-chart="showOnChart"
            :busy="busy"
            :pending="!!retry || resting"
            :moved="offer.shown.value"
            :sheet="sheetOpen"
            :compact="layout.compact"
            @order="(side, units, total, to) => order(selectedGood!.id, side, total, units, to)"
            @accept="accept"
            @change="offer.end()"
            @find="findPorts(selectedGood!.id)"
            @close="closeSheet"
            @touch="touched"
            @notice="pinPressed"
          />
          <div v-else-if="unknown" class="empty unknown">
            <h3>You have no prices for {{ town.name }} yet</h3>
            <p>Dock there, or hail a merchant that has just left it. What they tell you goes into your market book.</p>
            <p><b>Makes</b> {{ names(market.supply, market.makes) }}</p>
            <p><b>Wants</b> {{ names(market.demand, market.wants) }}</p>
            <button v-if="showOnChart" type="button" class="cta plan" @click="showOnChart(town)">
              Show {{ town.name }} on the chart
            </button>
          </div>
          <p v-else class="empty">{{ board ? 'Nothing to trade here.' : 'Reading the market…' }}</p>
        </aside>
      </div>
    </template>
    <ProductFinder
      v-else-if="tab === 'goods' && board"
      :key="finderGood"
      :initial="finderGood"
      :here="town"
      :online="online"
      :board="board"
      :ports="nearest"
      :show-on-chart="showOnChart"
      :arrivals="arrivals"
      @compare="compareProduct"
      @notice="pinPressed"
    />
    <div v-else-if="tab === 'store'" class="store">
      <p v-if="!canTrade" class="readonly" role="note">
        Read only: {{ quay.reasons.length ? quay.reasons.join(' · ') : 'moor at the quay' }} to move cargo.
      </p>
      <CargoInventory
        v-if="board"
        :cargo="board"
        storage
        :can-transfer="canTrade"
        :pending="busy || !!retry || resting"
        @transfer="(id, side, units) => order(id, side, 0, units)"
      />
    </div>

    <footer class="receipt" :class="{ quiet }">
      <strong>Receipt</strong>
      <p role="status">{{ status }}</p>
      <button v-if="retry" type="button" class="retry" :disabled="busy" @click="load(retry)">Retry order</button>
      <button v-else-if="pinAction?.removed" type="button" class="retry" @click="undoPin">Undo</button>
      <button
        v-else-if="pinnedTown && showOnChart"
        type="button"
        class="retry"
        :aria-label="'Show ' + pinnedTown.name + ' on the chart'"
        @click="showOnChart(pinnedTown)"
      >
        Show on chart
      </button>
      <span class="fresh">{{ fresh }}</span>
    </footer>
  </section>
</template>
<style src="./tradeDesk.css"></style>
<style scoped>
.market {
  grid-column: 1/-1;
  grid-row: 2/-2;
}
</style>
