<script setup lang="ts">
import { age, type MarketBook } from './marketBook';
import { guestMarkets } from './guestMarkets';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { Town, ShipMark } from './chart';
import { waterfront } from './chart';
import { portsByDistance } from './portSearch';
import type { SoloStore } from './soloStore';
import {
  commodities,
  cargoCapacityKg,
  costRecorded,
  costShare,
  goodsById,
  mass,
  limitFields,
  lotLimits,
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
import CargoInventory from './CargoInventory.vue';
import ProductFinder from './ProductFinder.vue';
import { pinBookKey, pinTown, restoreProductPin, type PinNotice } from './chartPins';
import PriceHistory from './PriceHistory.vue';
import MarketMovesTab from './MarketMovesTab.vue';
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
} from './marketRequest';
import { nearbyNews, soloIndex, tradeClues } from './tradeIndex';
import { eventNote, parseEvents, soloTownEvents } from './eventNotes';
import type { ArrivalBoard } from './arrivals';
import { towns } from './directory';
import { useTradeLeads, type LeadBook } from './tradeLeads';
import { playTradeCue, primeTradeSound, tradeSoundKey } from './tradeSound';
import {
  deskLayout,
  fillStamp,
  freshness,
  noLeadNote,
  pickLead,
  pillParts,
  quayStatus,
  rankByLead,
  roleOf,
  silver,
  stockText,
  tonnes,
  versusAverage,
  type BuyRow,
  type HeldRow,
  type LeadSort,
  type LedgerPick,
} from './tradeDesk';

/**
 * The market window (docs/economy.md): a trade desk (ledger and order slip), the product finder,
 * the entrepôt and, online, the market moves feed. Prices read anywhere; orders only at the quay.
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
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const soundSettings = inject(tradeSoundKey, undefined);

type Tab = 'trade' | 'goods' | 'store' | 'moves';
const tab = ref<Tab>(props.storage ? 'store' : 'trade');
const tabs = computed(() =>
  (
    [
      ['trade', 'Trade'],
      ['goods', 'All goods'],
      ['store', 'Entrepôt'],
      ['moves', 'Moves'],
    ] as const
  ).filter(([id]) => id !== 'moves' || (props.online && !board.value?.marketFog)),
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
// Online only: the solo game keeps no price history (docs/economy.md#price-history).
// The chart takes the trade tab's place and returns to where it was opened: a tab, or the open sheet.
const charting = shallowRef<{ commodity: string; town: Town; from: Tab; sheet: boolean }>();
function chart(port: Town, id: string) {
  charting.value = { commodity: id, town: port, from: tab.value, sheet: sheetOpen.value };
  // The finder is rebuilt on return: reopen it on the good that was charted.
  if (tab.value === 'goods') finderGood.value = id;
  sheet.value = false;
  tab.value = 'trade';
}
function closeChart() {
  const from = charting.value;
  if (!from) return;
  charting.value = undefined;
  tab.value = from.from;
  if (from.sheet && layout.value.single) openSheet();
}
/** The captain changed section: the chart and the sheet belong to the one left behind. */
function show(id: Tab) {
  tab.value = id;
  charting.value = undefined;
  sheet.value = false;
}
function findPorts(id: string) {
  finderGood.value = id;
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
watch(board, (b) => void leads.refresh(b));

// Online the server sends the map index and the news; solo play surveys its own saved markets.
const index = computed(
  () => board.value?.index?.goods ?? (props.online || board.value?.marketFog ? {} : soloIndex(props.store).goods),
);
const news = computed(
  () =>
    board.value?.news ??
    (props.online || !board.value || board.value.marketFog ? [] : nearbyNews(soloIndex(props.store), props.town)),
);
// Regional events in force here: the server names them online, solo play draws the public schedule.
const townEvents = computed(() =>
  !board.value || board.value.marketFog
    ? []
    : props.online
      ? parseEvents(board.value.events)
      : soloTownEvents(props.town.id, Date.now()),
);
const clues = tradeClues(props.town);
const rumours = computed(() => [
  ...news.value.map((n) => ({
    key: 'news-' + n.port + n.commodity,
    text:
      n.kind === 'short'
        ? n.name + ' is short of ' + lower(n.commodity)
        : n.name + ' has a glut of ' + lower(n.commodity),
    km: n.km,
  })),
  ...(board.value?.marketFog ? [] : clues).map((c) => ({
    key: c.kind + c.port + c.commodity,
    text:
      c.kind === 'sell'
        ? name(c.commodity) + ' fetches a high price at ' + c.name
        : name(c.commodity) + ' comes cheap from ' + c.name,
    km: c.km,
  })),
]);

const sort = ref<LeadSort>('trip');
const rangeKm = computed(() => leads.book.value?.rangeKm ?? 1500);
const buyRows = computed<BuyRow[]>(() => {
  const b = board.value;
  if (!b) return [];
  const free = cargoCapacityKg - mass(b.hold);
  const rows = commodities.flatMap((c) => {
    const prices = posted(b, c.id);
    if (!prices) return [];
    const role = roleOf(market, c.id);
    const event = townEvents.value.find((e) => e.commodity === c.id && e.active);
    const lead = pickLead(leads.book.value?.buy[c.id], sort.value);
    const affordable =
      b.purse >= prices.buy && free >= c.unitMassKg && (b.lines?.[c.id] ? (b.stock[c.id] ?? 1) > 0 : true);
    return [
      {
        id: c.id,
        name: c.name,
        role,
        event: event ? eventNote(event, Date.now()) : null,
        stock: stockText(prices.stockBand),
        buy: prices.buy,
        versus: versusAverage(prices, index.value[c.id]?.average),
        lead,
        leadName: lead ? portName(lead.port) : '',
        note: noLeadNote(role, rangeKm.value, affordable, c.unit),
      },
    ];
  });
  return rankByLead(rows, sort.value);
});
const heldRows = computed<HeldRow[]>(() => {
  const b = board.value;
  if (!b) return [];
  return commodities.flatMap((c) => {
    const units = b.hold[c.id] ?? 0;
    if (units < 1) return [];
    const recorded = costRecorded(b.cost?.hold[c.id]);
    const cost = recorded ? b.cost!.hold[c.id]! : null;
    const prices = posted(b, c.id);
    const line = b.lines?.[c.id];
    // Selling here: what this quay can take now, along its curve when the board has it.
    let here: HeldRow['here'] = null;
    if (prices) {
      const n = line ? Math.min(units, lotLimits(b, line, c).sell) : units;
      const proceeds = n < 1 ? 0 : line ? (quote(line, b.stock[c.id] ?? line.target, 'sell', n) ?? 0) : prices.sell * n;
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
const sheetOpen = computed(() => sheet.value && layout.value.single && tab.value === 'trade' && !charting.value);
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
  chosenPort.value = port;
  moved.value = null;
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

// Purse and hold ease to their new values (instantly under reduced motion).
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
const purseShown = tween(() => board.value?.purse);
const loadKg = computed(() => (board.value ? mass(board.value.hold) : 0));
const freeShown = tween(() => (board.value ? cargoCapacityKg - loadKg.value : undefined));

const retry = shallowRef<Order>();
/** The order a refusal re-quoted: Accept resends its units at the new total. */
const moved = shallowRef<{ order: Order; from: number; to: number } | null>(null);
const slipMoved = computed(() => {
  const m = moved.value;
  if (!m || m.order.commodity !== selection.value?.id) return null;
  if (m.order.side !== 'buy' && m.order.side !== 'sell') return null;
  return { from: m.from, to: m.to, side: m.order.side, units: m.order.units };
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
    transfer || item.id === 'fresh-fish'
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
 * After a fill: the row's stamp, the cue, and the slip moves to what the order changed. In one
 * pane the sheet closes instead, so the button under the thumb never turns from Buy into Sell.
 */
function filled(order: Order, before: Board | undefined, total: number | undefined) {
  if (order.side !== 'buy' && order.side !== 'sell') return;
  const id = order.commodity;
  const paid = before ? costShare(before.cost?.hold[id] ?? null, before.hold[id] ?? 0, order.units) : null;
  const stillHeld = (board.value?.hold[id] ?? 0) > 0;
  const group = order.side === 'buy' || stillHeld ? 'held' : 'buy';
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
      const data = props.sharedGuest ? await read<MarketBook>('market-book') : undefined;
      const markets = data?.marketFog ? guestMarkets(data, props.store) : undefined;
      const run = () => soloMarket(props.store, props.town, order, markets ? data?.serverTimeMs : undefined);
      const next = navigator.locks ? await navigator.locks.request('maestrale.solo.trade', run) : run();
      ({ receipt } = next);
      board.value =
        markets && data
          ? {
              ...next,
              marketFog: true,
              guestMarkets: markets,
              ...(atQuay.value
                ? { source: 'docked', observedAt: data.serverTimeMs, serverTimeMs: data.serverTimeMs }
                : {
                    lines: undefined,
                    stock: {},
                    quotes: data.entries[props.town.id]?.goods ?? {},
                    source: data.entries[props.town.id]?.source,
                    observedAt: data.entries[props.town.id]?.observedAt,
                    serverTimeMs: data.serverTimeMs,
                  }),
            }
          : next;
    }
    emit('cargo', mass(board.value.hold));
    if (order) {
      say(receiptText(order, receipt?.total));
      moved.value = null;
      filled(order, before, receipt?.total);
    }
  } catch (e) {
    lasting.value = true;
    if (e instanceof OrderRefused) retry.value = undefined;
    if (retry.value)
      message.value =
        e instanceof HarbourBusy
          ? 'The harbour is busy. Wait a moment, then retry the same order.'
          : 'Confirmation lost. Retry the same order to check it.';
    else {
      message.value = e instanceof Error ? e.message : 'Market unavailable.';
      // A refused order re-quotes: reload the board so every total shows the new price, then offer it.
      if (
        order &&
        !board.value?.guestMarkets &&
        (e instanceof OrderRefused ? e.refusal.code === 'price_changed' : !props.online)
      ) {
        try {
          board.value = props.online ? await requestMarket(props.town.id) : soloMarket(props.store, props.town);
          const priced = order.side === 'buy' || order.side === 'sell';
          const line = board.value.lines?.[order.commodity];
          const total =
            e instanceof OrderRefused
              ? e.refusal.total
              : priced && line
                ? (quote(
                    line,
                    board.value.stock[order.commodity] ?? line.target,
                    order.side as 'buy' | 'sell',
                    order.units,
                  ) ?? undefined)
                : undefined;
          if (priced && total !== undefined && quoted !== null && total !== quoted) {
            moved.value = { order, from: quoted, to: total };
            message.value = 'The price moved before the order filled. Accept the new price or change the amount.';
          } else if (total !== undefined) message.value += ' Now ' + silver(total) + ' silver for ' + order.units + '.';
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
function order(commodity: string, side: Side, total: number | null, units: number) {
  if (total === null || !canTrade.value || retry.value) return;
  const commandId = newCommandId();
  const priced = side === 'buy' || side === 'sell';
  quoted = priced ? total : null;
  const limit = priced ? limitFields(total, side) : {};
  if (priced) primeTradeSound(soundSettings?.());
  void load({ commodity, side, units, epoch: props.ship?.epoch ?? 0, commandId, ...limit });
}
function accept() {
  const m = moved.value;
  if (!m) return;
  order(m.order.commodity, m.order.side, m.to, m.order.units);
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
onBeforeUnmount(() => {
  window.clearInterval(refreshTimer);
  window.clearTimeout(stampTimer);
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
          ? board.value?.marketFog
            ? 'Choose a good. Profits use the last observed prices.'
            : 'Choose a good. Profits are estimates at today’s prices, before the voyage.'
          : 'Read only away from the quay. Plan a cargo now; trade when moored.'),
);
const surveyAge = (book: LeadBook | null) =>
  book && book.surveyAgeMs !== null ? book.surveyAgeMs + (Date.now() - book.readAtMs) : null;
const fresh = computed(() => {
  if (board.value?.marketFog) return age(board.value) || 'Unknown market · dock to record prices';
  if (tab.value === 'goods') return atQuay.value ? 'Local prices live' : 'Local prices posted';
  return freshness(atQuay.value, props.online ? surveyAge(leads.book.value) : null);
});
const topRumour = computed(() => rumours.value[0]);
const pill = computed(() => pillParts(quay.value.pill));
/** Nothing on the receipt needs reading: only the standing hint, or a receipt already seen. */
const quiet = computed(() => !!board.value && !retry.value && !moved.value && (!message.value || faded.value));
</script>
<template>
  <section
    ref="root"
    class="market trade-desk"
    :class="{ fog: board?.marketFog, transfers: storage, 'sheet-open': sheetOpen }"
    :aria-label="storage ? 'Cargo transfers' : 'Local market'"
  >
    <header class="top">
      <slot name="back" />
      <div class="port">
        <h2>{{ storage ? 'Entrepôt at ' + town.name : town.name }}</h2>
        <p>{{ market.tier.name }} · {{ town.country }} · {{ online ? 'Shared market' : 'Solo market' }}</p>
      </div>
      <span class="quay" :class="quay.open ? 'open' : 'away'" :title="quay.reasons.join(' · ')"
        ><i aria-hidden="true"></i>{{ pill[0] }}<span class="more">{{ pill[1] }}</span></span
      >
      <div v-if="board && !storage" class="money">
        <div class="stat">
          <span>Purse</span><strong>{{ silver(Math.round(purseShown)) }} silver</strong>
        </div>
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
            {{ r.text }} <span class="muted">· {{ r.km.toLocaleString('en') }} km</span>
          </li>
        </ul>
        <small>Shortages and gluts are this half-hour’s prices. Distances are straight lines, not courses.</small>
      </details>
    </nav>

    <template v-if="tab === 'trade'">
      <PriceHistory
        v-if="charting"
        :key="charting.town.id + '/' + charting.commodity"
        class="history"
        :commodity="charting.commodity"
        :town="charting.town"
        :traded="profile(charting.town).goods.includes(charting.commodity)"
        @back="closeChart"
      />
      <div v-else class="desk" :class="{ sheet: sheetOpen }">
        <TradeLedger
          ref="ledger"
          :observation="age(board)"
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
            :ports="nearest"
            :show-on-chart="showOnChart"
            :busy="busy"
            :pending="!!retry"
            :moved="slipMoved"
            :sheet="sheetOpen"
            :compact="layout.compact"
            @order="(side, units, total) => order(selectedGood!.id, side, total, units)"
            @accept="accept"
            @change="moved = null"
            @history="chart(town, selectedGood!.id)"
            @find="findPorts(selectedGood!.id)"
            @close="closeSheet"
            @touch="pin"
            @notice="pinPressed"
          />
          <p v-else class="empty">
            {{
              board?.marketFog && !board.source
                ? 'Unknown market. Dock to learn its prices.'
                : board
                  ? 'Nothing to trade here.'
                  : 'Reading the market…'
            }}
          </p>
        </aside>
      </div>
    </template>
    <ProductFinder
      v-else-if="tab === 'goods' && board"
      :key="finderGood"
      :initial="finderGood"
      :here="town"
      :online="online"
      :store="store"
      :board="board"
      :ports="nearest"
      :show-on-chart="showOnChart"
      :arrivals="arrivals"
      @compare="compareProduct"
      @history="chart"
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
        :pending="busy || !!retry"
        @transfer="(id, side, units) => order(id, side, 0, units)"
      />
    </div>
    <MarketMovesTab v-else-if="tab === 'moves'" :show-on-chart="showOnChart" />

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
