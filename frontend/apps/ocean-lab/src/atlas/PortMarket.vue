<script setup lang="ts">
import { computed, ref, shallowRef, onMounted, watch } from 'vue';
import type { Town, ShipMark } from './chart';
import { waterfront, findTowns } from './chart';
import { distance } from './geography';
import type { SoloStore } from './soloStore';
import {
  commodities,
  lotLimits,
  cargoCapacityKg,
  goodsById,
  mass,
  limitFields,
  mid,
  nthUnit,
  paidEach,
  priceHolds,
  profile,
  profitableUnits,
  quote,
  unitPrice,
  soloMarket,
  type Board,
  type Line,
  type Order,
  type Receipt,
  type Side,
} from './markets';
import { nearbyNews, soloIndex, tradeClues } from './tradeIndex';
const props = defineProps<{ town: Town; storage?: boolean; ship?: ShipMark; online: boolean; store: SoloStore }>();
const emit = defineEmits<{ cargo: [number] }>();
const board = shallowRef<Board>();
const market = profile(props.town);
const amounts = ref<Record<string, number | string>>({});
const names = { buy: 'Buy', sell: 'Sell', store: 'Store', withdraw: 'Withdraw' };
const sides: Side[] = props.storage ? ['store', 'withdraw'] : ['buy', 'sell'];
const query = ref('');
const destinations = computed(() =>
  findTowns(query.value)
    .filter((t) => t.id !== props.town.id)
    .slice(0, 12),
);
const compare = shallowRef<Town>();
const other = shallowRef<Board>();
const compareError = ref('');
watch(compare, (port, _, cleanup) => {
  other.value = undefined;
  compareError.value = '';
  if (!port) return;
  let active = true;
  cleanup(() => {
    active = false;
  });
  const result = props.online
    ? request(undefined, port.id).then((r) => r.board)
    : Promise.resolve().then(() => soloMarket(props.store, port));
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
const canTrade = computed(
  () =>
    props.ship &&
    distance(props.ship.pos, waterfront(props.town)) < 475 &&
    (props.ship.speed ?? Infinity) < 1 &&
    props.ship.sails === 'furled' &&
    !props.ship.anchored &&
    !props.ship.rowing &&
    (!props.online || props.ship.epoch),
);
const silver = (amount: number) => (amount / 100).toFixed(2);
const signed = (amount: number) => (amount > 0 ? '+' : amount < 0 ? '−' : '±') + silver(Math.abs(amount));
const name = (id: string) => goodsById.get(id)?.name ?? id;
const lower = (id: string) => name(id).toLowerCase();
// Online the server sends the map index and the news; solo play surveys its own saved markets.
const index = computed(() => board.value?.index?.goods ?? (props.online ? {} : soloIndex(props.store).goods));
const news = computed(
  () => board.value?.news ?? (props.online || !board.value ? [] : nearbyNews(soloIndex(props.store), props.town)),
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
function versus(line: Line, basis: number, id: string) {
  const avg = index.value[id]?.average;
  if (!avg) return null;
  const pct = Math.round((100 * (mid(line, basis) - avg)) / avg);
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
  const shown = commodities.filter((c) => b.lines?.[c.id] || (b.hold[c.id] ?? 0) > 0 || (b.entrepot?.[c.id] ?? 0) > 0);
  return shown.map((c) => {
    const traded = !!b.lines?.[c.id];
    const line = b.lines?.[c.id] ?? market.line(c.id),
      stock = b.stock[c.id] ?? line.target,
      lots = b.lots?.[c.id] ?? 0,
      basis = stock - lots;
    const max = lotLimits(b, line, c);
    if (!traded) Object.assign(max, { buy: 0, sell: 0 });
    const qty = Number(amounts.value[c.id] ?? 1);
    const limit = Math.max(1, ...sides.map((side) => max[side]));
    const valid = Number.isSafeInteger(qty) && qty >= 1 && qty <= limit;
    const buy = quote(line, stock, 'buy', qty, lots);
    const there = other.value?.lines?.[c.id];
    const thereStock = there ? (other.value!.stock[c.id] ?? there.target) : 0,
      thereLots = other.value?.lots?.[c.id] ?? 0;
    const resale = compare.value && there ? quote(there, thereStock, 'sell', qty, thereLots) : null;
    const margin = buy !== null && resale !== null ? resale - buy : null;
    const held = b.hold[c.id] ?? 0,
      stored = b.entrepot?.[c.id] ?? 0;
    const paid = paidEach(b.cost?.hold[c.id], held),
      storedPaid = paidEach(b.cost?.entrepot[c.id], stored);
    const buyPrice = unitPrice(line, 'buy', basis),
      sellPrice = unitPrice(line, 'sell', basis);
    // Max profitable: buy while the last unit still resells dearer at the compared port; sell while it beats the price paid.
    const profitable = {
      buy:
        traded && compare.value && there
          ? profitableUnits(max.buy, (n) => ({
              cost: nthUnit(line, stock, 'buy', n, lots),
              gain: nthUnit(there, thereStock, 'sell', n, thereLots),
            }))
          : null,
      sell:
        traded && paid !== null
          ? profitableUnits(max.sell, (n) => ({ cost: paid, gain: nthUnit(line, stock, 'sell', n, lots) }))
          : null,
    };
    return {
      ...c,
      traded,
      stock,
      held,
      stored,
      paid,
      storedPaid,
      // Cost known for everything aboard? Unknown stacks predate cost records.
      paidKnown: held === 0 || (b.cost?.hold[c.id] ?? null) !== null,
      storedKnown: stored === 0 || (b.cost?.entrepot[c.id] ?? null) !== null,
      gain: traded && paid !== null ? sellPrice - paid : null,
      qty,
      limit,
      buyPrice,
      sellPrice,
      // How many units trade at the posted price on average before the curve moves it a soldo.
      holds: traded
        ? {
            buy: priceHolds(line, stock, 'buy', stock, lots),
            sell: priceHolds(line, stock, 'sell', 2 * line.target, lots),
          }
        : null,
      versus: traded ? versus(line, basis, c.id) : null,
      max,
      profitable,
      margin,
      rating: basis < line.target ? 'Short' : basis > line.target ? 'Surplus' : 'Steady',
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
        const priced = side === 'buy' || side === 'sell';
        const total = priced ? (traded && valid ? quote(line, stock, side, qty, lots) : null) : 0;
        const after = kg + (side === 'buy' || side === 'withdraw' ? 1 : -1) * qty * c.unitMassKg;
        const posted = side === 'buy' ? buyPrice : sellPrice;
        // Average unit price of this order and how far the curve moves it from the posted price.
        const summary =
          priced && total !== null && valid
            ? { average: total / qty, bulk: posted ? (100 * (total - qty * posted)) / (qty * posted) : 0 }
            : null;
        return { side, total, after, summary, enabled: valid && qty <= max[side] && total !== null };
      }),
    };
  });
});
function step(id: string, delta: number) {
  amounts.value[id] = Math.max(1, Math.trunc(Number(amounts.value[id] ?? 1)) + delta);
}
// Folded away in the demo build, which never trades on the server (mode.ts).
const remote = import.meta.env.MODE === 'demo' ? '' : '/api/v1/markets/';
const retry = shallowRef<Order>();
type Refusal = { code?: string; message: string; total?: number; available?: number };
class MarketError extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.message);
  }
}
async function request(order?: Order, port = props.town.id): Promise<{ board: Board; receipt?: Receipt | null }> {
  const response = await fetch(remote + port, {
    method: order ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: order ? JSON.stringify(order) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  // The online build's session store opens "sign in again" over the scene (src/account/online.ts).
  if (response.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
  const body = (await response.json()) as { board: Board; receipt?: Receipt | null; error?: Refusal };
  if (!response.ok) {
    if (order && response.status < 500) retry.value = undefined;
    throw new MarketError(body.error ?? { message: 'Market unavailable' });
  }
  return body;
}
/** The total the board quoted for the order in flight, to show any price move on the receipt. */
let quoted: number | null = null;
function receiptText(order: Order, filled: number | undefined) {
  const good = commodities.find((c) => c.id === order.commodity)!.name;
  const verb = { buy: 'Bought', sell: 'Sold', store: 'Stored', withdraw: 'Withdrew' }[order.side];
  if (props.storage || filled === undefined) return verb + ' ' + order.units + ' × ' + good + '.';
  let text =
    verb +
    ' ' +
    order.units +
    ' × ' +
    good +
    ' for ' +
    silver(filled) +
    ' silver (avg ' +
    silver(filled / order.units) +
    ').';
  if (quoted !== null && filled !== quoted) {
    // Adverse for a buy when it cost more, for a sale when it earned less; within the limit either way.
    const worse = order.side === 'buy' ? filled - quoted : quoted - filled;
    const pct = Math.abs((100 * worse) / quoted).toFixed(1);
    text +=
      worse > 0
        ? ' The price moved ' + silver(worse) + ' silver (' + pct + '%) against your quote, within the 2% limit.'
        : ' The price moved ' + silver(-worse) + ' silver (' + pct + '%) in your favour.';
  }
  return text;
}
async function load(order?: Order) {
  if (busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    let receipt: Receipt | null | undefined;
    if (props.online) {
      retry.value = order;
      ({ board: board.value, receipt } = await request(order));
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
    if (retry.value) message.value = 'Confirmation lost. Retry the same order to check it.';
    else {
      message.value = e instanceof Error ? e.message : 'Market unavailable.';
      // A refused order re-quotes: reload the board so every total shows the new price, then order again.
      if (order && (e instanceof MarketError ? e.refusal.code === 'price_changed' : !props.online)) {
        try {
          board.value = props.online ? (await request()).board : soloMarket(props.store, props.town);
          const total = e instanceof MarketError ? e.refusal.total : undefined;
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
  const commandId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  quoted = side === 'buy' || side === 'sell' ? total : null;
  const limit = side === 'buy' || side === 'sell' ? limitFields(total, side) : {};
  void load({ commodity, side, units, epoch: props.ship?.epoch ?? 0, commandId, ...limit });
}
onMounted(() => void load());
</script>
<template>
  <section class="market" :aria-label="storage ? 'Entrepôt' : 'Local market'">
    <header class="market-head">
      <h2>{{ storage ? 'Entrepôt' : 'Market' }} at {{ town.name }}</h2>
      <span>{{
        storage ? 'Private store across ports' : market.tier.name + ' · ' + (online ? 'Shared market' : 'Solo market')
      }}</span>
      <button :disabled="busy" @click="load(retry)">{{ retry ? 'Retry order' : 'Refresh' }}</button>
      <div v-if="board" class="summary">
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
          storage ? 'Transfer cargo' : 'Each unit moves the price; totals price the whole order'
        }}</span>
      </div>
      <details v-if="!storage">
        <summary>Compare resale {{ compare ? '· ' + compare.name : '' }}</summary>
        <input v-model="query" type="search" placeholder="Find a town" aria-label="Find resale port" />
        <select
          aria-label="Compare resale at"
          :value="compare?.id ?? ''"
          @change="compare = destinations.find((t) => t.id === ($event.target as HTMLSelectElement).value)"
        >
          <option value="">Choose port</option>
          <option v-for="dest in destinations" :key="dest.id" :value="dest.id">
            {{ dest.name }} · {{ dest.country }}
          </option>
        </select>
        <small>{{ compareError || 'Estimated margin at current stock, before travel costs.' }}</small>
      </details>
      <details v-if="!storage && rumours.length" class="rumours" data-testid="market-rumours">
        <summary>Word on the quay · {{ rumours[0]!.text }}</summary>
        <ul>
          <li v-for="r in rumours" :key="r.key">
            {{ r.text }} <span class="subtle">· {{ r.km.toLocaleString('en') }} km</span>
          </li>
        </ul>
        <small>Shortages and gluts are this half-hour's prices. Distances are straight lines, not courses.</small>
      </details>
    </header>
    <div class="goods">
      <article v-for="c in rows" :key="c.id" class="good" :data-testid="'market-' + c.id" :aria-label="c.name">
        <div class="commodity">
          <h3>{{ c.name }}</h3>
          <span class="subtle"
            >{{ c.class === 'staple' ? '' : c.class === 'luxury' ? 'Luxury · ' : 'Speciality · ' }}{{ c.unit }} ·
            {{ c.unitMassKg }} kg</span
          ><span class="in-hold">{{ c.held }} in hold</span>
          <span v-if="c.held" class="subtle" data-testid="paid-hold">{{
            c.paidKnown ? 'Paid ' + silver(c.paid!) + ' each on average' : 'Price paid unknown'
          }}</span>
        </div>
        <div v-if="storage" class="prices">
          <strong>{{ c.stored }} stored</strong>
          <span v-if="c.stored" class="subtle" data-testid="paid-stored">{{
            c.storedKnown ? 'Paid ' + silver(c.storedPaid!) + ' each on average' : 'Price paid unknown'
          }}</span>
        </div>
        <div v-else-if="!c.traded" class="prices">
          <strong class="price-rating">Not traded here</strong>
          <span class="subtle">{{ town.name }} has no buyers or sellers for {{ c.name.toLowerCase() }}.</span>
        </div>
        <div v-else class="prices">
          <strong class="price-rating">{{ c.role ?? c.rating }}</strong>
          <span>Buy {{ silver(c.buyPrice) }} · Sell {{ silver(c.sellPrice) }} for the next unit</span>
          <span v-if="c.holds" class="subtle" data-testid="price-holds"
            >Posted price holds for {{ c.holds.buy.toLocaleString('en') }} bought ·
            {{ c.holds.sell.toLocaleString('en') }} sold</span
          >
          <span v-if="c.versus" :class="'versus ' + c.versus.band" data-testid="versus-average"
            >{{ c.versus.text }} <span class="subtle">({{ silver(c.versus.avg) }})</span></span
          >
          <span>{{ c.stock }} in stock · {{ c.rating }}</span>
          <span v-if="c.gain !== null" :class="c.gain > 0 ? 'profit' : c.gain < 0 ? 'loss' : ''"
            >Sell here {{ signed(c.gain) }} each vs paid</span
          >
          <span v-if="compare && other" class="subtle"
            >{{ compare.name }} ·
            {{
              c.margin === null
                ? other.lines?.[c.id]
                  ? 'No quote'
                  : 'Not traded there'
                : (c.margin > 0 ? '+' : '') + silver(c.margin) + ' silver'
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
          <div class="max-actions">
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
              <span>{{ names[o.side] }}</span><strong>{{
                storage ? c.qty : o.total === null ? '—' : silver(o.total)
              }}</strong>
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
              o.enabled ? 'Hold after ' + o.after.toLocaleString('en') + ' kg' : 'Limit ' + c.max[o.side]
            }}</span>
          </div>
        </div>
      </article>
    </div>
    <footer class="receipt">
      <strong>Receipt</strong>
      <p role="status">
        {{
          message ||
          (busy
            ? 'Reading cargo…'
            : !canTrade
              ? 'Furl sails and stow oars below 1 kn within 475 m of this quay.'
              : storage
                ? 'Choose cargo to move.'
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
details {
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
</style>
