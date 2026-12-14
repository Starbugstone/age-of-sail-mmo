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
  mass,
  profile,
  quote,
  unitPrice,
  soloMarket,
  type Board,
  type Order,
  type Side,
} from './markets';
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
    ? request(undefined, port.id)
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
const rows = computed(() => {
  const b = board.value;
  if (!b) return [];
  const kg = mass(b.hold);
  return commodities.map((c) => {
    const line = b.lines?.[c.id] ?? market.line(c.id),
      stock = b.stock[c.id] ?? line.target;
    const max = lotLimits(b, line, c);
    const qty = Number(amounts.value[c.id] ?? 1);
    const limit = Math.max(1, ...sides.map((side) => max[side]));
    const valid = Number.isSafeInteger(qty) && qty >= 1 && qty <= limit;
    const buy = quote(line, stock, 'buy', qty);
    const resale =
      compare.value && other.value
        ? quote(other.value.lines?.[c.id] ?? profile(compare.value).line(c.id), other.value.stock[c.id]!, 'sell', qty)
        : null;
    const margin = buy !== null && resale !== null ? resale - buy : null;
    return {
      ...c,
      stock,
      held: b.hold[c.id] ?? 0,
      stored: b.entrepot?.[c.id] ?? 0,
      qty,
      limit,
      buyPrice: unitPrice(line, 'buy'),
      sellPrice: unitPrice(line, 'sell'),
      max,
      margin,
      rating: stock < line.target ? 'Short' : stock > line.target ? 'Surplus' : 'Steady',
      orders: sides.map((side) => {
        const total = side === 'buy' || side === 'sell' ? quote(line, stock, side, qty) : 0;
        const after = kg + (side === 'buy' || side === 'withdraw' ? 1 : -1) * qty * c.unitMassKg;
        return { side, total, after, enabled: valid && qty <= max[side] && total !== null };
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
async function request(order?: Order, port = props.town.id) {
  const response = await fetch(remote + port, {
    method: order ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: order ? JSON.stringify(order) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  // The online build's session store opens "sign in again" over the scene (src/account/online.ts).
  if (response.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
  const body = (await response.json()) as { board: Board; error?: { message: string } };
  if (!response.ok) {
    if (order && response.status < 500) retry.value = undefined;
    throw Error(body.error?.message ?? 'Market unavailable');
  }
  return body.board;
}
async function load(order?: Order) {
  if (busy.value) return;
  busy.value = true;
  message.value = '';
  try {
    if (props.online) {
      retry.value = order;
      board.value = await request(order);
      retry.value = undefined;
    } else {
      const run = () => soloMarket(props.store, props.town, order);
      board.value = navigator.locks ? await navigator.locks.request('maestrale.solo.trade', run) : run();
    }
    emit('cargo', mass(board.value.hold));
    if (order) {
      const verb = { buy: 'Bought', sell: 'Sold', store: 'Stored', withdraw: 'Withdrew' }[order.side];
      message.value =
        verb +
        ' ' +
        order.units +
        ' × ' +
        commodities.find((c) => c.id === order.commodity)!.name +
        (props.storage ? '.' : ' for ' + silver(order.total) + ' silver.');
    }
  } catch (e) {
    message.value = retry.value
      ? 'Confirmation lost. Retry the same order to check it.'
      : e instanceof Error
        ? e.message
        : 'Market unavailable.';
  } finally {
    busy.value = false;
  }
}
function order(commodity: string, side: Side, total: number | null, units: number) {
  if (total === null || !canTrade.value || retry.value) return;
  const commandId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  void load({ commodity, side, total, units, epoch: props.ship?.epoch ?? 0, commandId });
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
        <span class="subtle">{{ storage ? 'Transfer cargo' : 'Unit prices update every 30 minutes' }}</span>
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
    </header>
    <div class="goods">
      <article v-for="c in rows" :key="c.id" class="good" :data-testid="'market-' + c.id" :aria-label="c.name">
        <div class="commodity">
          <h3>{{ c.name }}</h3>
          <span class="subtle">{{ c.unit }} · {{ c.unitMassKg }} kg</span
          ><span class="in-hold">{{ c.held }} in hold</span>
        </div>
        <div v-if="storage" class="prices">
          <strong>{{ c.stored }} stored</strong>
        </div>
        <div v-else class="prices">
          <strong class="price-rating">{{
            c.id === market.supply ? 'Local export' : c.id === market.demand ? 'Local import' : c.rating
          }}</strong>
          <span>Buy {{ silver(c.buyPrice) }} · Sell {{ silver(c.sellPrice) }} each</span>
          <span>{{ c.stock }} in stock · {{ c.rating }}</span>
          <span v-if="compare && other" class="subtle"
            >{{ compare.name }} ·
            {{ c.margin === null ? 'No quote' : (c.margin > 0 ? '+' : '') + silver(c.margin) + ' silver' }}</span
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
details small {
  display: block;
}
</style>
