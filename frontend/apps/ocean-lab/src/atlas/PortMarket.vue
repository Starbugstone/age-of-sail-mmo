<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, onMounted, onBeforeUnmount, watch } from 'vue';
import type { Town, ShipMark } from './chart';
import { waterfront } from './chart';
import { matchingPorts, portRange, portsByDistance } from './portSearch';
import { distance } from './geography';
import type { SoloStore } from './soloStore';
import {
  commodities,
  lotLimits,
  cargoCapacityKg,
  goodsById,
  mass,
  limitFields,
  nthUnit,
  posted,
  costRecorded,
  paidEach,
  priceHolds,
  profile,
  profitableUnits,
  quote,
  soloMarket,
  type Board,
  type PublicQuote,
  type Order,
  type Receipt,
  type Side,
} from './markets';
import CargoInventory from './CargoInventory.vue';
import ProductFinder from './ProductFinder.vue';
import PriceHistory from './PriceHistory.vue';
import { newCommandId, OrderRefused, requestMarket, requestTrade } from './marketRequest';
import { nearbyNews, soloIndex, tradeClues } from './tradeIndex';
import { eventNote, parseEvents, soloTownEvents } from './eventNotes';
import { arrivalHint, laneTag, type ArrivalBoard } from './arrivals';
const props = defineProps<{
  town: Town;
  storage?: boolean;
  ship?: ShipMark;
  online: boolean;
  store: SoloStore;
  showOnChart?: (town: Town) => void;
  /** Expected arrivals for the resale list and product search (docs/economy.md#expected-arrivals). */
  arrivals?: ArrivalBoard;
}>();
const emit = defineEmits<{ cargo: [number] }>();
const board = shallowRef<Board>();
const market = profile(props.town);
const amounts = ref<Record<string, number | string>>({});
const names = { buy: 'Buy', sell: 'Sell', store: 'Store', withdraw: 'Withdraw' };
const sides = ['buy', 'sell'] as const;
const query = ref('');
const nearest = computed(() => portsByDistance(waterfront(props.town), props.town.id));
const destinations = computed(() => matchingPorts(nearest.value, query.value));
const searching = ref<string>();
// Online only: the solo game keeps no price history (docs/economy.md#price-history).
const charting = shallowRef<{ commodity: string; town: Town }>();
function chart(port: Town, id: string) {
  if (searching.value !== undefined) searching.value = id;
  charting.value = { commodity: id, town: port };
}
const choosing = ref(false);
const goods = ref<HTMLElement>();
const compare = shallowRef<Town>();
const other = shallowRef<Board>();
const compareError = ref('');
function compareProduct(port: Town, id: string) {
  query.value = '';
  compare.value = port;
  searching.value = undefined;
  void nextTick(() => {
    const row = goods.value?.querySelector<HTMLElement>('[data-testid="market-' + id + '"]');
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  });
}
watch([compare, board, searching], ([port, , finder], _, cleanup) => {
  other.value = undefined;
  compareError.value = '';
  if (finder !== undefined) {
    choosing.value = false;
    return;
  }
  if (!port) return;
  let active = true;
  cleanup(() => {
    active = false;
  });
  const result = props.online ? requestMarket(port.id) : Promise.resolve().then(() => soloMarket(props.store, port));
  void result
    .then((data) => {
      if (active) other.value = data;
    })
    .catch(() => {
      if (active) compareError.value = 'Comparison unavailable.';
    });
});
const busy = ref(false),
  message = ref('');
const atQuay = computed(
  () =>
    props.ship &&
    distance(props.ship.pos, waterfront(props.town)) < 475 &&
    (props.ship.speed ?? Infinity) < 1 &&
    props.ship.sails === 'furled' &&
    !props.ship.anchored &&
    !props.ship.rowing &&
    (!props.online || props.ship.epoch),
);
const canTrade = computed(() => !!atQuay.value && !!board.value?.lines);
const silver = (amount: number) => (amount / 100).toFixed(2);
const signed = (amount: number) => (amount > 0 ? '+' : amount < 0 ? '−' : '±') + silver(Math.abs(amount));
const name = (id: string) => goodsById.get(id)?.name ?? id;
const lower = (id: string) => name(id).toLowerCase();
// Online the server sends the map index and the news; solo play surveys its own saved markets.
const index = computed(() => board.value?.index?.goods ?? (props.online ? {} : soloIndex(props.store).goods));
const news = computed(
  () => board.value?.news ?? (props.online || !board.value ? [] : nearbyNews(soloIndex(props.store), props.town)),
);
// Regional events in force here: the server names them online, solo play draws the public schedule.
const townEvents = computed(() =>
  !board.value ? [] : props.online ? parseEvents(board.value.events) : soloTownEvents(props.town.id, Date.now()),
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
  ...clues.map((c) => ({
    key: c.kind + c.port + c.commodity,
    text:
      c.kind === 'sell'
        ? name(c.commodity) + ' fetches a high price at ' + c.name
        : name(c.commodity) + ' comes cheap from ' + c.name,
    km: c.km,
  })),
]);
/** Local posted mid price against the map average, in whole percent. */
function versus(prices: PublicQuote, id: string) {
  const avg = index.value[id]?.average;
  if (!avg) return null;
  const pct = Math.round((100 * (Math.floor((prices.buy + prices.sell) / 2) - avg)) / avg);
  const band = pct <= -5 ? 'below' : pct >= 5 ? 'above' : 'near';
  return {
    band,
    avg,
    text:
      band === 'near'
        ? 'Near map average'
        : (band === 'below' ? '▼ ' : '▲ ') + Math.abs(pct) + '% ' + band + ' map average',
  };
}
const rows = computed(() => {
  const b = board.value;
  if (!b) return [];
  const kg = mass(b.hold);
  // Listed goods, then anything aboard or stored that this town does not trade.
  const shown = commodities.filter(
    (c) => b.lines?.[c.id] || b.quotes?.[c.id] || (b.hold[c.id] ?? 0) > 0 || (b.entrepot?.[c.id] ?? 0) > 0,
  );
  return shown.map((c) => {
    const prices = posted(b, c.id);
    const traded = !!prices;
    // Exact stock, lots and lines only at the quay; elsewhere the board carries public quotes.
    const line = canTrade.value ? b.lines?.[c.id] : undefined;
    const stock = line ? (b.stock[c.id] ?? line.target) : undefined;
    const lots = line ? (b.lots?.[c.id] ?? 0) : 0;
    const max = line ? lotLimits(b, line, c) : { buy: 0, sell: 0 };
    const qty = Number(amounts.value[c.id] ?? 1);
    // Remote comparisons estimate a cargo without using an exact stock or buyer limit.
    const limit = line ? Math.max(1, max.buy, max.sell) : 10000;
    const valid = Number.isSafeInteger(qty) && qty >= 1 && qty <= limit;
    const totalFor = (side: 'buy' | 'sell') => {
      if (!prices || !Number.isSafeInteger(qty) || qty < 1 || qty > 10000) return null;
      // At the quay the whole order is priced along the curve; elsewhere it is an estimate at the posted price.
      return line && stock !== undefined ? quote(line, stock, side, qty, lots) : prices[side] * qty;
    };
    const buy = totalFor('buy');
    const there = other.value && posted(other.value, c.id);
    // Solo boards carry every line, so a solo comparison prices the resale along the destination's curve too.
    const thereLine = other.value?.lines?.[c.id];
    const thereStock = thereLine ? (other.value!.stock[c.id] ?? thereLine.target) : 0,
      thereLots = other.value?.lots?.[c.id] ?? 0;
    const resale = !there
      ? null
      : thereLine
        ? quote(thereLine, thereStock, 'sell', qty, thereLots)
        : Number.isSafeInteger(qty) && qty >= 1
          ? there.sell * qty
          : null;
    const margin = buy !== null && resale !== null ? resale - buy : null;
    const held = b.hold[c.id] ?? 0;
    const paid = paidEach(b.cost?.hold[c.id], held);
    const buyPrice = prices?.buy ?? 0,
      sellPrice = prices?.sell ?? 0;
    // Max profitable: buy while the last unit still resells dearer at the compared port; sell while it beats the price paid.
    const profitable = {
      buy:
        line && stock !== undefined && compare.value && there
          ? profitableUnits(max.buy, (n) => ({
              cost: nthUnit(line, stock, 'buy', n, lots),
              gain: thereLine ? nthUnit(thereLine, thereStock, 'sell', n, thereLots) : there.sell,
            }))
          : null,
      sell:
        line && stock !== undefined && paid !== null
          ? profitableUnits(max.sell, (n) => ({ cost: paid, gain: nthUnit(line, stock, 'sell', n, lots) }))
          : null,
    };
    const event = townEvents.value.find((e) => e.commodity === c.id && e.active);
    return {
      ...c,
      traded,
      event: event ? eventNote(event, Date.now()) : null,
      stock,
      held,
      paid,
      // Unrecorded stacks predate cost records; they read as paid 0 so the margin still shows.
      paidKnown: held === 0 || costRecorded(b.cost?.hold[c.id]),
      gain: traded && paid !== null ? sellPrice - paid : null,
      qty,
      limit,
      buyPrice,
      sellPrice,
      // How many units trade at the posted price on average before the curve moves it a soldo.
      holds:
        line && stock !== undefined
          ? {
              buy: priceHolds(line, stock, 'buy', stock, lots),
              sell: priceHolds(line, stock, 'sell', 2 * line.target, lots),
            }
          : null,
      destination: there,
      prices,
      versus: prices ? versus(prices, c.id) : null,
      max,
      profitable,
      margin,
      rating:
        stock !== undefined && line
          ? stock - lots < line.target
            ? 'Short'
            : stock - lots > line.target
              ? 'Surplus'
              : 'Steady'
          : 'Market',
      role:
        c.id === market.supply
          ? 'Local export'
          : c.id === market.demand
            ? 'Local import'
            : market.makes.includes(c.id)
              ? 'Made here'
              : market.wants.includes(c.id)
                ? 'Wanted here'
                : null,
      orders: sides.map((side) => {
        const total = totalFor(side);
        const after = kg + (side === 'buy' ? 1 : -1) * qty * c.unitMassKg;
        const unit = side === 'buy' ? buyPrice : sellPrice;
        // Average unit price of this order and how far the curve moves it from the posted price.
        const summary =
          line && total !== null && valid
            ? { average: total / qty, bulk: unit ? (100 * (total - qty * unit)) / (qty * unit) : 0 }
            : null;
        return { side, total, after, summary, enabled: valid && qty <= max[side] && total !== null };
      }),
    };
  });
});
function step(id: string, delta: number) {
  amounts.value[id] = Math.max(1, Math.trunc(Number(amounts.value[id] ?? 1)) + delta);
}
const retry = shallowRef<Order>();
/** The total the board quoted for the order in flight, to show any price move on the receipt. */
let quoted: number | null = null;
function receiptText(order: Order, filled: number | undefined) {
  const verb = { buy: 'Bought', sell: 'Sold', store: 'Stored', withdraw: 'Withdrew' }[order.side];
  const item = goodsById.get(order.commodity)!;
  const label =
    props.storage || item.id === 'fresh-fish'
      ? (order.units === 1 ? item.unit : item.unitPlural) + ' of ' + item.name.toLowerCase()
      : '× ' + item.name;
  const text = verb + ' ' + order.units + ' ' + label;
  if (props.storage || filled === undefined) return text + '.';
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
async function load(order?: Order, automatic = false) {
  if (busy.value) return;
  busy.value = true;
  if (!automatic) message.value = '';
  try {
    let receipt: Receipt | null | undefined;
    if (props.online) {
      retry.value = order;
      ({ board: board.value, receipt } = await requestTrade(props.town.id, order));
      retry.value = undefined;
    } else {
      const run = () => soloMarket(props.store, props.town, order);
      const next = navigator.locks ? await navigator.locks.request('maestrale.solo.trade', run) : run();
      ({ receipt } = next);
      board.value = next;
    }
    emit('cargo', mass(board.value.hold));
    if (order) message.value = receiptText(order, receipt?.total);
  } catch (e) {
    if (e instanceof OrderRefused) retry.value = undefined;
    if (retry.value) message.value = 'Confirmation lost. Retry the same order to check it.';
    else {
      message.value = e instanceof Error ? e.message : 'Market unavailable.';
      // A refused order re-quotes: reload the board so every total shows the new price, then order again.
      if (order && (e instanceof OrderRefused ? e.refusal.code === 'price_changed' : !props.online)) {
        try {
          board.value = props.online ? await requestMarket(props.town.id) : soloMarket(props.store, props.town);
          const total = e instanceof OrderRefused ? e.refusal.total : undefined;
          if (total !== undefined) message.value += ' Now ' + silver(total) + ' silver for ' + order.units + '.';
        } catch {
          // Keep the refusal on screen; Refresh reloads the board.
        }
      }
    }
  } finally {
    busy.value = false;
  }
}
function order(commodity: string, side: Side, total: number | null, units: number) {
  if (total === null || !canTrade.value || retry.value) return;
  const commandId = newCommandId();
  const priced = side === 'buy' || side === 'sell';
  quoted = priced ? total : null;
  const limit = priced ? limitFields(total, side) : {};
  void load({ commodity, side, units, epoch: props.ship?.epoch ?? 0, commandId, ...limit });
}
let refreshTimer: number | undefined;
onMounted(() => {
  void load();
  if (!props.storage)
    refreshTimer = window.setInterval(() => {
      if (!document.hidden && !retry.value) void load(undefined, true);
    }, 60000);
});
onBeforeUnmount(() => window.clearInterval(refreshTimer));
watch(atQuay, (arrived) => {
  if (arrived && board.value?.quotes && !retry.value) void load();
});
</script>
<template>
  <section class="market" :aria-label="storage ? 'Cargo transfers' : 'Local market'">
    <header class="market-head">
      <h2>{{ storage ? 'Entrepôt' : 'Market' }} at {{ town.name }}</h2>
      <span v-if="!storage">{{ market.tier.name }} · {{ online ? 'Shared market' : 'Solo market' }}</span>
      <span v-else-if="board">{{ silver(board.purse) }} silver</span>
      <button :disabled="busy" @click="load(retry)">{{ retry ? 'Retry order' : 'Refresh' }}</button>
      <div v-if="board && !storage" class="summary">
        <span
          >Purse <strong>{{ silver(board.purse) }} silver</strong></span
        >
        <span
          >Hold
          <strong
            >{{ mass(board.hold).toLocaleString('en') }} / {{ cargoCapacityKg.toLocaleString('en') }} kg</strong
          ></span
        >
        <span class="subtle">{{
          canTrade ? 'Each unit moves the price; totals price the whole order' : 'Estimates · exact stock at the quay'
        }}</span>
      </div>
      <div v-if="!storage" class="tools">
        <button v-if="searching === undefined" :disabled="!board" @click="searching = ''">Find a product</button>
        <button v-else @click="searching = undefined">‹ Back to trade</button>
        <details v-if="searching === undefined" @toggle="choosing = ($event.target as HTMLDetailsElement).open">
          <summary>Compare resale {{ compare ? '· ' + compare.name : '' }}</summary>
          <div v-if="choosing" class="choice">
            <input
              v-model="query"
              type="search"
              placeholder="Town or country"
              aria-label="Find resale port"
              @input="compare = undefined"
            />
            <select
              aria-label="Compare resale at"
              :value="compare?.id ?? ''"
              @change="
                compare = destinations.find(({ town }) => town.id === ($event.target as HTMLSelectElement).value)?.town
              "
            >
              <option value="">{{ destinations.length ? 'Choose port · nearest first' : 'No matching ports' }}</option>
              <option v-for="{ town: dest, metres } in destinations" :key="dest.id" :value="dest.id">
                {{
                  [dest.name, dest.country, portRange(metres), laneTag(arrivals, dest.id)].filter(Boolean).join(' · ')
                }}
              </option>
            </select>
            <small>Distance from {{ town.name }} in a straight line. Estimated margin before travel costs.</small>
          </div>
        </details>
        <small v-if="compareError" role="alert">{{ compareError }}</small>
        <small v-if="compare && arrivals" data-testid="compare-arrivals">{{
          arrivalHint(arrivals, compare)?.text
        }}</small>
      </div>
      <details
        v-if="!storage && searching === undefined && rumours.length"
        class="rumours"
        data-testid="market-rumours"
      >
        <summary>Word on the quay · {{ rumours[0]!.text }}</summary>
        <ul>
          <li v-for="r in rumours" :key="r.key">
            {{ r.text }} <span class="subtle">· {{ r.km.toLocaleString('en') }} km</span>
          </li>
        </ul>
        <small>Shortages and gluts are this half-hour's prices. Distances are straight lines, not courses.</small>
      </details>
    </header>
    <template v-if="storage">
      <CargoInventory
        v-if="board"
        :cargo="board"
        storage
        :can-transfer="!!canTrade"
        :pending="busy || !!retry"
        @transfer="(id, side, units) => order(id, side, 0, units)"
      />
    </template>
    <PriceHistory
      v-else-if="charting"
      :key="charting.town.id + '/' + charting.commodity"
      :commodity="charting.commodity"
      :town="charting.town"
      :traded="profile(charting.town).goods.includes(charting.commodity)"
      @back="charting = undefined"
    />
    <ProductFinder
      v-else-if="searching !== undefined && board"
      :initial="searching"
      :here="town"
      :online="online"
      :store="store"
      :board="board"
      :ports="nearest"
      :show-on-chart="showOnChart"
      :arrivals="arrivals"
      @compare="compareProduct"
      @history="chart"
    />
    <div v-else ref="goods" class="goods">
      <article
        v-for="c in rows"
        :key="c.id"
        class="good"
        tabindex="-1"
        :data-testid="'market-' + c.id"
        :aria-label="c.name"
      >
        <div class="commodity">
          <h3>{{ c.name }}</h3>
          <span class="subtle"
            >{{ c.class === 'staple' ? '' : c.class === 'luxury' ? 'Luxury · ' : 'Speciality · ' }}{{ c.unit }} ·
            {{ c.unitMassKg }} kg</span
          ><span class="in-hold"
            >{{ c.held }}{{ c.id === 'fresh-fish' ? (c.held === 1 ? ' crate' : ' crates') : '' }} in hold</span
          >
          <span v-if="c.held" class="subtle" data-testid="paid-hold">{{
            'Paid ' + silver(c.paid!) + (c.paidKnown ? ' each on average' : ' each · no purchase recorded')
          }}</span>
          <button class="find" :aria-label="'Find ports for ' + c.name" @click="searching = c.id">Find ports</button>
          <button v-if="online" class="find" :aria-label="'Price history of ' + c.name" @click="chart(town, c.id)">
            Price history
          </button>
        </div>
        <div v-if="!c.traded" class="prices">
          <strong class="price-rating">Not traded here</strong>
          <span class="subtle">{{ town.name }} has no buyers or sellers for {{ c.name.toLowerCase() }}.</span>
        </div>
        <div v-else class="prices">
          <strong class="price-rating">{{ c.role ?? c.rating }}</strong>
          <span v-if="c.event" class="event-note" data-testid="market-event">{{ c.event }}</span>
          <span>Buy {{ silver(c.buyPrice) }} · Sell {{ silver(c.sellPrice) }} for the next unit</span>
          <span v-if="c.holds" class="subtle" data-testid="price-holds"
            >Posted price holds for {{ c.holds.buy.toLocaleString('en') }} bought ·
            {{ c.holds.sell.toLocaleString('en') }} sold</span
          >
          <span v-if="c.versus" :class="'versus ' + c.versus.band" data-testid="versus-average"
            >{{ c.versus.text }} <span class="subtle">({{ silver(c.versus.avg) }})</span></span
          >
          <span v-if="c.stock !== undefined">{{ c.stock }} in stock · {{ c.rating }}</span>
          <span v-else-if="c.prices">Stock · {{ c.prices.stockBand }} · Room · {{ c.prices.roomBand }}</span>
          <span v-if="c.gain !== null" :class="c.gain > 0 ? 'profit' : c.gain < 0 ? 'loss' : ''"
            >Sell here {{ signed(c.gain) }} each vs paid</span
          >
          <span v-if="compare && other" class="subtle"
            >{{ compare.name }} ·
            {{
              c.margin === null
                ? c.destination
                  ? 'No quote'
                  : 'Not traded there'
                : (c.margin > 0 ? '+' : '') + silver(c.margin) + ' silver est.'
            }}</span
          >
        </div>
        <div class="order-size">
          <div class="stepper">
            <button :aria-label="'Decrease quantity of ' + c.name" :disabled="c.qty <= 1" @click="step(c.id, -1)">
              −
            </button>
            <input
              :value="amounts[c.id] ?? 1"
              type="number"
              min="1"
              :max="c.limit"
              inputmode="numeric"
              :aria-label="'Quantity of ' + c.name"
              @input="amounts[c.id] = ($event.target as HTMLInputElement).value"
            />
            <button :aria-label="'Increase quantity of ' + c.name" :disabled="c.qty >= c.limit" @click="step(c.id, 1)">
              +
            </button>
          </div>
          <div v-if="canTrade" class="max-actions">
            <button v-for="side in sides" :key="side" :disabled="!c.max[side]" @click="amounts[c.id] = c.max[side]">
              Max {{ side }}
            </button>
            <template v-for="side in ['buy', 'sell'] as const" :key="'p' + side">
              <button
                v-if="!storage && c.profitable[side] !== null"
                :disabled="!c.profitable[side]"
                :title="
                  side === 'buy'
                    ? 'Stop where the next unit no longer resells dearer at ' + compare?.name
                    : 'Stop where the next unit sells for less than you paid on average'
                "
                @click="amounts[c.id] = c.profitable[side]!"
              >
                Max profitable {{ side }}
              </button>
            </template>
          </div>
        </div>
        <div class="orders">
          <div v-for="o in c.orders" :key="o.side" class="order">
            <button
              :aria-label="names[o.side] + ' ' + c.name"
              :disabled="busy || !!retry || !canTrade || !o.enabled"
              @click="order(c.id, o.side, o.total, c.qty)"
            >
              <span>{{ names[o.side] }}</span><strong>{{ o.total === null ? '—' : silver(o.total) }}</strong>
            </button>
            <span v-if="o.summary" class="subtle" data-testid="order-summary"
              >{{ c.qty.toLocaleString('en') }} {{ c.qty === 1 ? c.unit : c.unitPlural }} · avg
              {{ silver(o.summary.average) }}
              {{
                Math.abs(o.summary.bulk) < 0.05
                  ? '(posted price)'
                  : '(' + (o.summary.bulk > 0 ? '+' : '−') + Math.abs(o.summary.bulk).toFixed(1) + '% bulk)'
              }}</span
            >
            <span class="subtle">{{
              !canTrade
                ? 'Estimate'
                : o.enabled
                  ? 'Hold after ' + o.after.toLocaleString('en') + ' kg'
                  : 'Limit ' + c.max[o.side]
            }}</span>
          </div>
        </div>
      </article>
    </div>
    <footer v-if="searching === undefined && !charting" class="receipt">
      <strong>{{ storage && !message ? 'Entrepôt' : 'Receipt' }}</strong>
      <p role="status">
        {{
          message ||
          (busy
            ? 'Reading cargo…'
            : !canTrade
              ? 'Furl sails and stow oars below 1 kn within 475 m of this quay.'
              : storage
                ? 'Choose a stack to deposit or withdraw cargo.'
                : 'Totals in silver for the selected quantities.')
        }}
      </p>
    </footer>
  </section>
</template>
<style scoped src="../market.css"></style>
<style scoped>
.market {
  grid-column: 1/-1;
  grid-row: 2/-2;
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  height: 100%;
  max-width: 70em;
  justify-self: center;
  container: market / size;
}
button,
select,
input {
  font: inherit;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  padding: 0.35em 0.55em;
  background: #244958;
  color: #fff4d6;
  max-width: 100%;
}
button,
summary {
  cursor: pointer;
}
summary {
  color: #ffd994;
}
button:hover:enabled {
  background: #346171;
}
.tools {
  display: flex;
  flex: 1 1 100%;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.45em 1em;
}
.tools details {
  flex: 1 1 auto;
  min-width: 0;
}
.choice {
  display: flex;
  gap: 0.5em;
  padding-block: 0.4em;
  flex-wrap: wrap;
}
.choice input,
.choice select {
  box-sizing: border-box;
  flex: 1 1 12em;
  min-width: 0;
}
.choice small {
  flex-basis: 100%;
}
.find {
  justify-self: start;
  margin-top: 0.2em;
  font-size: 0.9em;
}
.tools,
.rumours {
  grid-column: 1/-1;
}
.market-head .tools button {
  grid-area: auto;
}
.rumours {
  flex-basis: 100%;
}
.rumours ul {
  margin: 0.3em 0;
  padding-inline-start: 1.2em;
}
/* Colour repeats the ▲/▼, the signs and the words; it never carries the meaning alone. */
.versus.below {
  color: #9fd6e8;
}
.versus.above {
  color: #ffc58a;
}
.profit {
  color: #a8e0b0;
}
.loss {
  color: #ffaaa0;
}
details small {
  display: block;
}
/* A regional event: the words carry the meaning; the rule only marks the note. */
.event-note {
  border-inline-start: 3px solid #ffc58a;
  padding-inline-start: 0.4em;
}
</style>
