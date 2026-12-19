<script setup lang="ts">
import { availableKg } from './armament';
import { stockId, catchBonus } from './fishCatch';
import { age } from './marketBook';
import { computed, inject, nextTick, ref, shallowRef, watch } from 'vue';
import type { Town } from './chart';
import { pinBookKey, type PinNotice } from './chartPins';
import PinToggle from './PinToggle.vue';
import { towns } from './directory';
import { ladderProceeds, townKm, type Buyer } from './leads';
import {
  boardLine,
  costShare,
  lotLimits,
  mass,
  nthUnit,
  posted,
  priceHolds,
  profitableUnits,
  publicQuote,
  quote,
  soloMarket,
  type Board,
  type Commodity,
} from './markets';
import { requestMarket } from './marketRequest';
import { matchingPorts, portRange, type PortList } from './portSearch';
import type { SoloStore } from './soloStore';
import {
  buyerDestination,
  bulkSummary,
  leadValue,
  presets,
  priceMoveText,
  quayAdvice,
  signed,
  silver,
  tonnes,
  typedUnits,
  type Destination,
  type QuayStatus,
} from './tradeDesk';

/**
 * The bill of lading: one good, one side, one destination and one quantity, with what the order
 * costs or earns and what it should make at the destination. It only prices and asks; the market
 * places the order (limit fields, command id) and reports the fill.
 *
 * In a narrow or short window (`compact`) the bill scrolls between its heading and a footer that
 * stays in reach: the warnings, a re-quote to accept, and the order button. tradeDesk.css orders
 * the rest for a thumb: side, quantity, destination, summary, then the details.
 */
const props = defineProps<{
  good: Commodity;
  group: 'held' | 'buy';
  board: Board;
  town: Town;
  online: boolean;
  store: SoloStore;
  canTrade: boolean;
  quay: QuayStatus;
  /** Lead buyers for buying here and for the stack aboard, best first. */
  buyers: readonly Buyer[];
  heldBuyers: readonly Buyer[];
  /** Destination to show first: a lead buyer's port, or another port chosen in All goods. */
  initialPort?: string;
  /** The port the captain chose in All goods (Compare): kept even when it leaves the leads. */
  fixedPort?: string;
  ports: PortList;
  showOnChart?: (town: Town) => void;
  busy: boolean;
  pending: boolean;
  /** A refused order the server re-quoted: Accept resends these units at `to`. */
  moved: { from: number; to: number; side: 'buy' | 'sell'; units: number } | null;
  /** The slip is open as a sheet over the ledger: it carries its own way back. */
  sheet: boolean;
  /** A phone-sized window: the footer holds the order button in reach. */
  compact: boolean;
}>();
const emit = defineEmits<{
  order: [side: 'buy' | 'sell', units: number, total: number];
  accept: [];
  change: [];
  find: [];
  /** Close the sheet. */
  close: [];
  /** The captain edited the order: the market keeps this good selected. */
  touch: [];
  /** A pin button was pressed: what it did, for the market's status line. */
  notice: [PinNotice];
}>();

const byId = new Map(towns.map((t) => [t.id, t]));
const portName = (id: string) => byId.get(id)?.name ?? id;
const id = computed(() => props.good.id);
const unitsOf = (n: number) => n.toLocaleString('en') + ' ' + (n === 1 ? props.good.unit : props.good.unitPlural);
const lower = computed(() => props.good.name.toLowerCase());

// The local market: the live curve when the board has it (at the quay, or any solo board), else posted prices.
const bonus = computed(() => catchBonus(id.value));
const line = computed(() => boardLine(props.board, id.value));
const stock = computed(() => (line.value ? (props.board.stock[stockId(id.value)] ?? line.value.target) : 0));
const prices = computed(() => posted(props.board, id.value));
const held = computed(() => props.board.hold[id.value] ?? 0);
const cost = computed(() => props.board.cost?.hold[id.value] ?? null);
const freeKg = computed(() => Math.max(0, availableKg(props.board) - mass(props.board.hold)));
/** The lead buyer for the chosen destination, if it is one. */
const chosenLead = computed(() => props.buyers.find((b) => b.port === choice.value) ?? null);
/**
 * Without the local curve (posted prices only, online away from the quay) the purse limit is the
 * posted price per unit, except for the lead's own quantity, which the server priced on the curve.
 */
const serverPriced = computed(() => {
  const b = chosenLead.value;
  return b && b.cost !== null && b.cost <= props.board.purse && b.units * props.good.unitMassKg <= freeKg.value
    ? b.units
    : 0;
});
const limits = computed(() =>
  line.value
    ? lotLimits(props.board, line.value, props.good)
    : {
        buy:
          prices.value && !prices.value.residentsOnly
            ? Math.max(
                0,
                serverPriced.value,
                Math.min(
                  Math.floor(props.board.purse / prices.value.buy),
                  Math.floor(freeKg.value / props.good.unitMassKg),
                ),
              )
            : 0,
        sell: held.value,
      },
);
// Away from the quay online the board has posted prices only: the lead's own cost (the server's
// curve) prices its quantity; any other quantity is the posted price for every unit, an estimate.
const costFor = (n: number) => {
  if (line.value) return quote(line.value, stock.value, 'buy', n);
  const lead = destination.value?.leadCost;
  if (lead && lead.units === n) return lead.cost;
  return prices.value ? prices.value.buy * n : null;
};
/** The buy total is the posted price times the units, not the curve: say so. */
const postedOnly = computed(
  () => !line.value && !(destination.value?.leadCost && destination.value.leadCost.units === qty.value),
);
const nthCost = (n: number) => (line.value ? nthUnit(line.value, stock.value, 'buy', n) : (prices.value?.buy ?? null));
const proceedsHere = (n: number) =>
  line.value ? quote(line.value, stock.value, 'sell', n) : prices.value ? prices.value.sell * n : null;

const canBuy = computed(() => !!prices.value && !prices.value.residentsOnly && !bonus.value);
const canSell = computed(() => !!prices.value && held.value > 0);
const side = ref<'buy' | 'sell'>((props.group === 'held' || !canBuy.value) && canSell.value ? 'sell' : 'buy');
/** Any edit of the order withdraws a pending re-quote: Accept must never send something else. */
function edited() {
  emit('touch');
  if (props.moved) emit('change');
}
function pickSide(to: 'buy' | 'sell') {
  if (side.value === to) return;
  side.value = to;
  qtyText.value = null;
  edited();
}

// Destinations: the lead buyers, best first, then any other port.
const leadList = computed(() => [...props.buyers].sort((a, b) => leadValue(b) - leadValue(a) || a.km - b.km));
const choice = ref<string>(
  props.initialPort && !props.buyers.some((b) => b.port === props.initialPort)
    ? 'other'
    : (props.initialPort ?? leadList.value[0]?.port ?? 'other'),
);
const query = ref('');
const other = shallowRef<Town | undefined>(
  choice.value === 'other' && props.initialPort ? byId.get(props.initialPort) : undefined,
);
// Leads can arrive (or be refreshed) after the slip opened: follow them unless another port was chosen.
let chosen = !!props.fixedPort;
/** The captain picked a destination: the quantity returns to that buyer's suggestion. */
function markChosen() {
  chosen = true;
  qtyText.value = null;
  edited();
}
watch(leadList, (list) => {
  const current = choice.value;
  if (current !== 'other' && list.some((b) => b.port === current)) return;
  const back = other.value;
  if (current === 'other' && back && list.some((b) => b.port === back.id)) {
    // The other port is a lead again: show it as one, priced on its curve.
    choice.value = back.id;
    other.value = undefined;
    return;
  }
  if (chosen && current !== 'other') {
    // The captain's port left the shortlist: keep it, priced like any other port.
    other.value = byId.get(current);
    choice.value = 'other';
    return;
  }
  if (chosen || (current === 'other' && other.value)) return;
  const wanted = list.find((b) => b.port === props.initialPort) ?? list[0];
  choice.value = wanted?.port ?? 'other';
});
// The ledger's sort can change the row's lead (Best trip, Short hops): follow it until the captain chooses.
watch(
  () => props.initialPort,
  (port) => {
    if (chosen || !port || !props.buyers.some((b) => b.port === port)) return;
    choice.value = port;
  },
);
const otherBoard = shallowRef<Board>();
const otherError = ref('');
const suggestions = computed(() =>
  query.value.trim() ? matchingPorts(props.ports, query.value, id.value).slice(0, 6) : [],
);
// The captain's chart pins for this good (docs/chart-pins.md): quick choices under "Other port…".
const book = inject(pinBookKey, null);
const pinnedPorts = computed(() => {
  const pinned = new Set(book?.pins.value.filter((p) => p.good === id.value).map((p) => p.port));
  if (!pinned.size || query.value.trim()) return [];
  const listed = new Set(props.buyers.map((b) => b.port));
  return props.ports.filter((p) => pinned.has(p.town.id) && !listed.has(p.town.id)).slice(0, 6);
});
watch(
  other,
  (port, _, cleanup) => {
    otherBoard.value = undefined;
    otherError.value = '';
    if (!port) return;
    let live = true;
    cleanup(() => (live = false));
    if (props.board.guestMarkets) {
      otherBoard.value = props.board.guestMarkets[port.id];
      if (!otherBoard.value) otherError.value = 'Unknown market';
      return;
    }
    const read = props.online ? requestMarket(port.id) : Promise.resolve().then(() => soloMarket(props.store, port));
    void read.then(
      (b) => live && (otherBoard.value = b),
      () => live && (otherError.value = 'Prices at ' + port.name + ' are unavailable.'),
    );
  },
  { immediate: true },
);
/** Searching for a port is a destination choice: incoming leads must not replace it. */
function searching() {
  chosen = true;
  edited();
}
function pickOther(port: Town) {
  // A lead buyer found by name is that lead, priced on its curve.
  const lead = props.buyers.some((b) => b.port === port.id);
  other.value = lead ? undefined : port;
  query.value = '';
  choice.value = lead ? port.id : 'other';
  qtyText.value = null;
  chosen = true;
  edited();
}
const otherDestination = computed<Destination | null>(() => {
  const port = other.value,
    b = otherBoard.value;
  if (!port || !b) return null;
  const km = townKm(props.town, port);
  const remote = b.lines?.[id.value];
  const cap = limits.value.buy;
  if (remote) {
    const at = b.stock[id.value] ?? remote.target;
    const room = Math.max(0, 2 * remote.target - at);
    const q = publicQuote(remote, at);
    return {
      port: port.id,
      km,
      sell: q.sell,
      roomBand: q.roomBand,
      proceeds: (n) => (n < 1 ? 0 : quote(remote, at, 'sell', Math.min(n, room))),
      cap: room,
      best: profitableUnits(Math.min(cap, room), (n) => ({ cost: nthCost(n), gain: nthUnit(remote, at, 'sell', n) })),
      estimate: false,
      leadCost: null,
    };
  }
  const q = b.quotes?.[id.value];
  if (!q) return null;
  return {
    port: port.id,
    km,
    sell: q.sell,
    roomBand: q.roomBand,
    proceeds: (n) => q.sell * n,
    cap: null,
    best: profitableUnits(cap, (n) => ({ cost: nthCost(n), gain: q.sell })),
    estimate: true,
    leadCost: null,
  };
});
const destination = computed<Destination | null>(() => {
  if (choice.value === 'other') return otherDestination.value;
  const b = props.buyers.find((x) => x.port === choice.value);
  return b ? buyerDestination(b) : null;
});

// Quantity: the text as typed, read as a whole number. null follows the suggested quantity; an
// empty string is the field cleared to type another number, and stays empty while it is edited.
const qtyText = ref<string | number | null>(null);
const max = computed(() => (side.value === 'buy' ? limits.value.buy : limits.value.sell));
const best = computed(() => {
  if (side.value === 'buy') {
    const n = destination.value?.best;
    return n ? Math.min(n, max.value) : null;
  }
  // Selling: the last unit that still sells above the average paid (exact, as leads.ts).
  if (!line.value || cost.value === null) return null;
  const l = line.value,
    s = stock.value,
    average = cost.value / held.value;
  return profitableUnits(max.value, (n) => ({ cost: average, gain: nthUnit(l, s, 'sell', n) }));
});
const suggested = computed(() =>
  Math.max(
    1,
    Math.min(Math.max(1, max.value), side.value === 'sell' ? max.value : (chosenLead.value?.units ?? best.value ?? 1)),
  ),
);
const qty = computed(() => typedUnits(qtyText.value, suggested.value));
const valid = computed(() => qty.value >= 1 && qty.value <= max.value);
// A typed quantity survives leads arriving or refreshing; only the captain's own choices reset it.
function set(n: number) {
  qtyText.value = Math.max(1, Math.min(Math.max(1, max.value), n));
  edited();
}
function typed(text: string) {
  qtyText.value = text;
  edited();
}
/** Leaving the field empty returns it to the suggested quantity. */
function settle() {
  if (qtyText.value === '') qtyText.value = null;
}
const quickPicks = computed(() => presets(side.value, max.value, best.value));
const tick = computed(() =>
  best.value && max.value > 1 && best.value < max.value ? (100 * (best.value - 1)) / (max.value - 1) : null,
);

// The bill: what it costs or earns here, and what it should make there.
const buyBill = computed(() => {
  if (!valid.value) return null;
  const n = qty.value;
  const pay = costFor(n);
  if (pay === null) return null;
  const dest = destination.value;
  const resale = dest ? dest.proceeds(n) : null;
  return {
    pay,
    summary: bulkSummary(n, pay, prices.value?.buy ?? 0),
    resale,
    profit: resale === null ? null : resale - pay,
    purseAfter: props.board.purse - pay,
    freeAfter: freeKg.value - n * props.good.unitMassKg,
  };
});
const sellBill = computed(() => {
  if (!valid.value) return null;
  const n = qty.value;
  const receive = proceedsHere(n);
  if (receive === null) return null;
  const paid = costShare(cost.value, held.value, n);
  return {
    receive,
    summary: bulkSummary(n, receive, prices.value?.sell ?? 0),
    paid,
    profit: paid === null ? null : receive - paid,
    purseAfter: props.board.purse + receive,
  };
});
const total = computed(() => (side.value === 'buy' ? (buyBill.value?.pay ?? null) : (sellBill.value?.receive ?? null)));
/**
 * The best other buyer against selling here, for the same units: as many as that buyer has room
 * for. When this quay takes fewer, `here` says how many, and the rest would not sell here today.
 */
const away = computed(() => {
  const b = [...props.heldBuyers].sort((x, y) => leadValue(y) - leadValue(x))[0];
  if (!b || !held.value) return null;
  const units = Math.min(held.value, b.cap);
  const here = Math.min(units, limits.value.sell);
  const more = ladderProceeds(b.ladder, units) - (here < 1 ? 0 : (proceedsHere(here) ?? 0));
  return { buyer: b, more, units, here, name: portName(b.port) };
});
const awayTown = computed(() => (away.value ? byId.get(away.value.buyer.port) : undefined));
const holds = computed(() =>
  line.value
    ? {
        buy: priceHolds(line.value, stock.value, 'buy', stock.value),
        sell: priceHolds(line.value, stock.value, 'sell', 2 * line.value.target),
      }
    : null,
);
const warnings = computed(() => {
  const out: string[] = [];
  if (side.value === 'buy' && valid.value) {
    const dest = destination.value;
    if (dest?.cap !== null && dest?.cap !== undefined && qty.value > dest.cap)
      out.push(portName(dest.port) + ' has room for about ' + unitsOf(dest.cap) + '. The rest would not sell there.');
    else if (best.value && qty.value > best.value)
      out.push(
        'Past ' +
          best.value.toLocaleString('en') +
          ', each extra ' +
          props.good.unit +
          ' earns less than it costs here.',
      );
  }
  if (side.value === 'sell' && sellBill.value?.profit !== null && (sellBill.value?.profit ?? 0) < 0)
    out.push('This sells below what you paid.');
  return out;
});
const invalidReason = computed(() => {
  if (valid.value) return '';
  if (side.value === 'buy' && prices.value?.residentsOnly) return 'Only deliveries are open for this food.';
  if (max.value < 1)
    return side.value === 'buy'
      ? props.board.purse < (prices.value?.buy ?? 0)
        ? 'Your purse can’t cover one ' + props.good.unit + '.'
        : 'No room in the hold, or the stalls are empty.'
      : 'This quay has no room for more ' + lower.value + '.';
  return 'Enter 1 to ' + max.value.toLocaleString('en') + '.';
});
const primaryLabel = computed(() =>
  side.value === 'buy'
    ? 'Buy ' +
      (valid.value ? unitsOf(qty.value) : props.good.unitPlural) +
      (total.value !== null ? ' · ' + silver(total.value) : '')
    : 'Sell ' +
      (valid.value ? unitsOf(qty.value) : props.good.unitPlural) +
      (total.value !== null ? ' · ' + silver(total.value) : ''),
);
function submit() {
  if (!valid.value || total.value === null || props.busy || props.pending) return;
  emit('order', side.value, qty.value, total.value);
}
const field = ref<HTMLInputElement>();
const primary = ref<HTMLButtonElement>();
/** Focus the slip's first useful control (Enter on a ledger row). */
function focus() {
  (primary.value ?? field.value)?.focus();
}
function change() {
  emit('change');
  void nextTick(() => field.value?.focus());
}
defineExpose({ focus });
const destTown = computed(() => (destination.value ? byId.get(destination.value.port) : undefined));
</script>
<template>
  <div class="bill" :class="{ open: sheet }">
    <div class="bill-head">
      <svg viewBox="0 0 64 64" aria-hidden="true"><use :href="'./assets/cargo.svg#' + good.id" /></svg>
      <div>
        <h3>{{ good.name }}</h3>
        <p>
          <template v-if="held"
            >{{ unitsOf(held) }} aboard ·
            {{ cost === null ? 'cost unknown' : 'paid ' + silver(Math.round(cost / held)) + ' each' }}</template
          >
          <template v-else-if="prices?.residentsOnly">Sell {{ silver(prices.sell) }} here</template>
          <template v-else-if="prices">Buy {{ silver(prices.buy) }} · sell {{ silver(prices.sell) }} here</template>
          <template v-else>Not traded at {{ town.name }}</template>
        </p>
        <p v-if="bonus">Fresh fish price + {{ silver(bonus) }} silver per crate</p>
        <p v-if="prices?.residentsOnly">All remaining food of this kind is for residents.</p>
        <p v-else-if="line?.residentReserve && !bonus">
          The village keeps {{ unitsOf(line.residentReserve) }} for residents.
        </p>
        <p v-if="prices?.cause">{{ prices.cause }}</p>
      </div>
      <PinToggle v-if="prices && !bonus" :good="good" :town="town" @notice="emit('notice', $event)" />
      <button v-if="sheet" type="button" class="shut" aria-label="Hide order slip" @click="emit('close')">
        <span aria-hidden="true">✕</span>
      </button>
    </div>

    <template v-if="!prices">
      <!-- A stack aboard that this port does not trade: point at its best buyer. -->
      <p class="empty">
        {{ town.name }} doesn’t trade {{ lower }}.
        <template v-if="away"
          >Best known buyer: <b>{{ away.name }}</b>,
          {{ away.buyer.profit !== null ? signed(away.buyer.profit) : 'pays ' + silver(away.buyer.proceeds) }} for
          {{ unitsOf(away.buyer.units) }} · {{ away.buyer.km.toLocaleString('en') }} km.</template
        >
      </p>
      <div v-if="away && awayTown" class="with-pin">
        <button v-if="showOnChart" type="button" class="cta plan" @click="showOnChart(awayTown)">
          Show {{ away.name }} on the chart
        </button>
        <PinToggle large :good="good" :town="awayTown" @notice="emit('notice', $event)" />
      </div>
    </template>
    <template v-else>
      <div class="sides" role="group" aria-label="Order side">
        <button type="button" :aria-pressed="side === 'buy'" :disabled="!canBuy" @click="pickSide('buy')">
          Buy · load
        </button>
        <button
          type="button"
          :aria-pressed="side === 'sell'"
          :disabled="!canSell"
          :title="canSell ? '' : 'Nothing aboard to sell'"
          @click="pickSide('sell')"
        >
          Sell · unload
        </button>
      </div>

      <div v-if="moved && !compact" class="moved" role="alert">
        <p>
          {{ moved.side === 'buy' ? 'Buying' : 'Selling' }} {{ unitsOf(moved.units) }}.
          {{ priceMoveText(moved.from, moved.to) }}
        </p>
        <div>
          <button type="button" class="accept" :disabled="busy" @click="emit('accept')">
            Accept: {{ moved.side }} {{ unitsOf(moved.units) }} for {{ silver(moved.to) }}
          </button>
          <button type="button" @click="change">Change amount</button>
        </div>
      </div>

      <div v-if="side === 'buy'" class="route">
        <fieldset class="buyers">
          <legend>Sell at</legend>
          <!-- A column of buyers when there is room; a row of chips to swipe on a phone. -->
          <div class="chips">
            <div v-for="b in leadList" :key="b.port" class="buyer" :class="{ on: choice === b.port }">
              <label>
                <input v-model="choice" type="radio" name="dest" :value="b.port" @change="markChosen" />
                <span
                  ><b>{{ portName(b.port) }}</b
                  ><small
                    >{{ b.km.toLocaleString('en') }} km {{ age(b)
                    }}<span class="rest"> · pays {{ silver(b.sell) }} · room {{ b.roomBand }}</span></small
                  ></span
                >
                <span class="p" :class="{ neg: (b.profit ?? 0) < 0 }"
                  >{{ signed(b.profit ?? b.proceeds)
                  }}<small v-if="compact && b.units !== qty">for {{ b.units.toLocaleString('en') }}</small></span
                >
              </label>
              <PinToggle
                v-if="byId.get(b.port)"
                :good="good"
                :town="byId.get(b.port)!"
                @notice="emit('notice', $event)"
              />
            </div>
            <div class="buyer" :class="{ on: choice === 'other' }">
              <label>
                <input v-model="choice" type="radio" name="dest" value="other" @change="markChosen" />
                <span
                  ><b>{{ other ? other.name : 'Other port…' }}</b
                  ><small v-if="otherDestination"
                    >{{ otherDestination.km.toLocaleString('en') }} km {{ age(otherBoard ?? undefined)
                    }}<span class="rest">
                      · pays {{ silver(otherDestination.sell) }} · room {{ otherDestination.roomBand }}</span
                    ></small
                  ><small v-else-if="other && otherBoard">Doesn’t trade {{ lower }}</small
                  ><small v-else-if="otherError">{{ otherError }}</small
                  ><small v-else-if="other">Reading prices…</small><small v-else>Any port by name</small></span
                >
              </label>
              <PinToggle
                v-if="other && !(otherBoard && !otherDestination)"
                :good="good"
                :town="other"
                @notice="emit('notice', $event)"
              />
            </div>
          </div>
          <div v-if="choice === 'other'" class="typeahead">
            <input
              v-model="query"
              type="search"
              aria-label="Find another port"
              placeholder="Town or country"
              autocomplete="off"
              @input="searching"
              @keydown.enter.prevent="suggestions[0] && pickOther(suggestions[0].town)"
            />
            <ul v-if="suggestions.length" aria-label="Matching ports">
              <li v-for="s in suggestions" :key="s.town.id">
                <button type="button" @click="pickOther(s.town)">
                  {{ s.town.name }} · {{ s.town.country }} <small>{{ portRange(s.metres) }}</small>
                </button>
              </li>
            </ul>
            <small v-else-if="query.trim()">No port by that name trades {{ lower }}.</small>
            <template v-else-if="pinnedPorts.length">
              <small id="pinned-ports">Pinned for {{ lower }}</small>
              <ul aria-labelledby="pinned-ports">
                <li v-for="s in pinnedPorts" :key="s.town.id">
                  <button type="button" @click="pickOther(s.town)">
                    {{ s.town.name }} · {{ s.town.country }} <small>{{ portRange(s.metres) }}</small>
                  </button>
                </li>
              </ul>
            </template>
          </div>
        </fieldset>
        <p v-if="chosenLead && best && suggested < best" class="hint">
          Suggested {{ unitsOf(suggested) }} in case other ships unload first. Best uses the last known prices.
        </p>
        <p v-if="!leadList.length" class="empty">
          No port within reach pays more than {{ town.name }} charges. Choose another port to compare.
        </p>
      </div>

      <div class="qty">
        <div class="qty-top">
          <label :for="'qty-' + good.id">Quantity</label>
          <span class="stepper">
            <button type="button" :aria-label="'Fewer ' + good.unitPlural" :disabled="!(qty > 1)" @click="set(qty - 1)">
              −
            </button>
            <input
              :id="'qty-' + good.id"
              ref="field"
              :value="qtyText ?? suggested"
              type="number"
              min="1"
              :max="Math.max(1, max)"
              inputmode="numeric"
              :aria-label="'Quantity of ' + good.name"
              @input="typed(($event.target as HTMLInputElement).value)"
              @blur="settle"
            />
            <button
              type="button"
              :aria-label="'More ' + good.unitPlural"
              :disabled="!(qty < max)"
              @click="set(qty + 1)"
            >
              +
            </button>
          </span>
        </div>
        <div v-if="max > 1" class="slider">
          <span v-if="tick !== null" class="mark" :style="{ left: tick + '%' }" aria-hidden="true"
            >Best {{ best }}</span
          >
          <input
            type="range"
            min="1"
            :max="max"
            :value="valid ? qty : suggested"
            :aria-label="'Quantity slider for ' + good.name"
            @input="set(Number(($event.target as HTMLInputElement).value))"
          />
        </div>
        <div class="presets">
          <button
            v-for="p in quickPicks"
            :key="p.label"
            type="button"
            :class="{ best: p.best }"
            :aria-pressed="valid && qty === p.units"
            @click="set(p.units)"
          >
            {{ p.label }}
          </button>
        </div>
      </div>

      <dl v-if="side === 'buy' && buyBill" class="sum">
        <dt>{{ canTrade ? 'You pay' : 'You would pay about' }}</dt>
        <dd>{{ silver(buyBill.pay) }}</dd>
        <dt>Average each</dt>
        <dd data-testid="order-summary">
          {{ unitsOf(qty) }} · avg {{ silver(buyBill.summary.average) }}
          <span class="soft">({{ buyBill.summary.note }})</span>
        </dd>
        <template v-if="destination && buyBill.resale !== null">
          <dt>Sells at {{ portName(destination.port) }} for about</dt>
          <dd>{{ silver(buyBill.resale) }}</dd>
          <div class="rule"></div>
          <dt class="big">Profit per trip</dt>
          <dd class="big" :class="{ neg: buyBill.profit! < 0 }">{{ signed(buyBill.profit!) }}</dd>
        </template>
        <dt>Purse after</dt>
        <dd>{{ silver(buyBill.purseAfter) }}</dd>
        <dt>Hold after</dt>
        <dd>{{ tonnes(buyBill.freeAfter) }} t free</dd>
      </dl>
      <dl v-else-if="side === 'sell' && sellBill" class="sum">
        <dt>{{ canTrade ? 'You receive' : 'You would receive about' }}</dt>
        <dd>{{ silver(sellBill.receive) }}</dd>
        <dt>Average each</dt>
        <dd data-testid="order-summary">
          {{ unitsOf(qty) }} · avg {{ silver(sellBill.summary.average) }}
          <span class="soft">({{ sellBill.summary.note }})</span>
        </dd>
        <dt>You paid for these</dt>
        <dd>{{ sellBill.paid === null ? 'Cost unknown' : silver(sellBill.paid) }}</dd>
        <div class="rule"></div>
        <template v-if="sellBill.profit !== null">
          <dt class="big">Profit</dt>
          <dd class="big" :class="{ neg: sellBill.profit < 0 }">{{ signed(sellBill.profit) }}</dd>
        </template>
        <dt>Purse after</dt>
        <dd>{{ silver(sellBill.purseAfter) }}</dd>
      </dl>
      <!-- Compact: the details scroll; the footer below stays in reach. -->
      <template v-if="compact">
        <details v-if="holds" class="holds" data-testid="price-holds">
          <summary>
            Posted price holds for <template v-if="!bonus">{{ holds.buy.toLocaleString('en') }} bought ·</template>
            {{ holds.sell.toLocaleString('en') }} sold
          </summary>
          <p>
            Every unit moves the price a little. Past those amounts the average climbs above the posted price when
            buying and falls below it when selling; the average each above already includes it.
          </p>
        </details>
        <p class="note">
          Profits are estimates at today’s prices, before the voyage<template v-if="destination?.estimate">
            (every unit at the posted price there)</template
          ><template v-if="side === 'buy' && postedOnly">
            (the cost here at the posted price; bulk buying costs more at the quay)</template
          >. Other captains and merchants move them.
        </p>
      </template>
      <div class="bill-foot">
        <p v-if="!valid" class="warn">{{ invalidReason }}</p>
        <p v-for="w in warnings" :key="w" class="warn">{{ w }}</p>
        <p v-if="side === 'sell' && away && away.more >= 100" class="warn hint with-pin">
          <span
            >{{ away.name }} would pay about {{ signed(away.more) }} more for {{ unitsOf(away.units) }} ·
            {{ away.buyer.km.toLocaleString('en') }} km away<template v-if="away.here < away.units">
              ({{ town.name }} takes only {{ away.here.toLocaleString('en') }} today)</template
            >.</span
          >
          <PinToggle v-if="awayTown" :good="good" :town="awayTown" @notice="emit('notice', $event)" />
        </p>
        <template v-if="!compact">
          <details v-if="holds" class="holds" data-testid="price-holds">
            <summary>
              Posted price holds for <template v-if="!bonus">{{ holds.buy.toLocaleString('en') }} bought ·</template>
              {{ holds.sell.toLocaleString('en') }} sold
            </summary>
            <p>
              Every unit moves the price a little. Past those amounts the average climbs above the posted price when
              buying and falls below it when selling; the average each above already includes it.
            </p>
          </details>
          <p class="note">
            Profits are estimates at today’s prices, before the voyage<template v-if="destination?.estimate">
              (every unit at the posted price there)</template
            ><template v-if="side === 'buy' && postedOnly">
              (the cost here at the posted price; bulk buying costs more at the quay)</template
            >. Other captains and merchants move them.
          </p>
        </template>
        <!-- A re-quote takes the order button's place until it is accepted or the amount changed. -->
        <div v-if="moved && compact" class="moved" role="alert">
          <p>
            {{ moved.side === 'buy' ? 'Buying' : 'Selling' }} {{ unitsOf(moved.units) }}.
            {{ priceMoveText(moved.from, moved.to) }}
          </p>
          <div>
            <button type="button" class="accept" :disabled="busy" @click="emit('accept')">
              Accept: {{ moved.side }} {{ unitsOf(moved.units) }} for {{ silver(moved.to) }}
            </button>
            <button type="button" @click="change">Change amount</button>
          </div>
        </div>
        <button
          v-else-if="canTrade"
          ref="primary"
          type="button"
          class="cta"
          :aria-label="(side === 'buy' ? 'Buy ' : 'Sell ') + good.name"
          :disabled="busy || pending || !valid || total === null"
          @click="submit"
        >
          {{ busy ? 'Confirming…' : primaryLabel }}
        </button>
        <template v-else>
          <button v-if="showOnChart" ref="primary" type="button" class="cta plan" @click="showOnChart(town)">
            Show {{ town.name }} on the chart
          </button>
          <p class="closed" role="note"><b>Trading opens at the quay.</b> {{ quayAdvice(quay) }} Plan the cargo now.</p>
        </template>
      </div>

      <div class="secondary">
        <button v-if="showOnChart && destTown" type="button" @click="showOnChart(destTown)">
          Show {{ destTown.name }} on the chart
        </button>
        <button type="button" :aria-label="'Find ports for ' + good.name" @click="emit('find')">
          {{ bonus ? 'Find fresh fish ports' : 'Find ports' }}
        </button>
      </div>
    </template>
  </div>
</template>
