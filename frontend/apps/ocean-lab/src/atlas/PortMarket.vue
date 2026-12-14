<script setup lang="ts">
import { computed, ref, shallowRef, onMounted } from 'vue';
import type { Town, ShipMark } from './chart';
import { waterfront } from './chart';
import { distance } from './geography';
import type { SoloStore } from './soloStore';
import {
  commodities,
  cargoCapacityKg,
  mass,
  profile,
  quote,
  soloMarket,
  type Board,
  type Order,
  type Side,
} from './markets';
const props = defineProps<{ town: Town; ship?: ShipMark; online: boolean; store: SoloStore }>();
const emit = defineEmits<{ cargo: [number] }>();
const board = shallowRef<Board>();
const market = profile(props.town);
const units = ref(1);
const busy = ref(false),
  message = ref('');
const canTrade = computed(
  () =>
    props.ship &&
    distance(props.ship.pos, waterfront(props.town)) < 475 &&
    (props.ship.speed ?? Infinity) < 1 &&
    props.ship.sails === 'furled' &&
    !props.ship.rowing &&
    (!props.online || props.ship.epoch),
);
const silver = (amount: number) => (amount / 100).toFixed(2);
const rows = computed(() =>
  commodities.map((c) => {
    const line = market.line(c.id),
      stock = board.value?.stock[c.id] ?? line.target;
    return {
      ...c,
      stock,
      held: board.value?.hold[c.id] ?? 0,
      buy: quote(line, stock, 'buy', units.value),
      sell: quote(line, stock, 'sell', units.value),
      target: line.target,
    };
  }),
);
// Folded away in the demo build, which never trades on the server (mode.ts).
const remote = import.meta.env.MODE === 'demo' ? '' : '/api/v1/markets/' + props.town.id;
const retry = shallowRef<Order>();
async function request(order?: Order) {
  const response = await fetch(remote, {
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
    if (response.status < 500) retry.value = undefined;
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
    if (order)
      message.value =
        (order.side === 'buy' ? 'Bought ' : 'Sold ') +
        order.units +
        ' × ' +
        commodities.find((c) => c.id === order.commodity)!.name +
        ' for ' +
        silver(order.total) +
        ' silver.';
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
function order(commodity: string, side: Side, total: number | null) {
  if (total === null || !canTrade.value || retry.value) return;
  const commandId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );
  void load({ commodity, side, total, units: units.value, epoch: props.ship?.epoch ?? 0, commandId });
}
onMounted(() => void load());
</script>
<template>
  <section class="market" aria-label="Local market">
    <div class="book">
      <div class="bar">
        <span>{{ market.tier.name }} · {{ online ? 'Shared market' : 'Solo market' }}</span>
        <button :disabled="busy" @click="load(retry)">{{ retry ? 'Retry order' : 'Refresh' }}</button>
      </div>
      <div v-if="board" class="bar">
        <strong>{{ silver(board.purse) }} silver</strong
        ><span>Hold {{ mass(board.hold).toLocaleString('en') }} / {{ cargoCapacityKg.toLocaleString('en') }} kg</span>
      </div>
      <div class="bar">
        <span>{{
          town.rank === 4
            ? 'Small reserves · prices change quickly'
            : town.rank === 1
              ? 'Deep reserves · steadier prices'
              : 'Prices follow local stock'
        }}</span>
        <label
          >Lot
          <select v-model.number="units" :disabled="busy">
            <option v-for="n in [1, 5, 10]" :key="n" :value="n">{{ n }}</option>
          </select></label
        >
      </div>
      <table v-if="board">
        <thead>
          <tr>
            <th>Goods</th>
            <th>Stock</th>
            <th>Aboard</th>
            <th>Buy</th>
            <th>Sell</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in rows" :key="c.id">
            <th>
              {{ c.name
              }}<small>{{
                c.id === market.supply ? 'Local export' : c.id === market.demand ? 'Local import' : c.unit
              }}</small>
            </th>
            <td>
              {{ c.stock }}<small>{{ c.stock < c.target ? 'Short' : c.stock > c.target ? 'Surplus' : 'Steady' }}</small>
            </td>
            <td>{{ c.held }}</td>
            <td>
              <button
                :aria-label="'Buy ' + c.name"
                :disabled="
                  busy ||
                  !!retry ||
                  !canTrade ||
                  c.buy === null ||
                  c.buy > board.purse ||
                  mass(board.hold) + c.unitMassKg * units > cargoCapacityKg
                "
                @click="order(c.id, 'buy', c.buy)"
              >
                {{ c.buy === null ? 'Low stock' : silver(c.buy) }}
              </button>
            </td>
            <td>
              <button
                :aria-label="'Sell ' + c.name"
                :disabled="busy || !!retry || !canTrade || c.sell === null || c.held < units"
                @click="order(c.id, 'sell', c.sell)"
              >
                {{ c.sell === null ? 'Full' : silver(c.sell) }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <div role="status">
        {{
          message ||
          (busy
            ? 'Reading market…'
            : !canTrade
              ? 'To trade, furl sails, stow oars and slow below 1 kn within 475 m of this quay.'
              : 'Prices in silver for the selected lot.')
        }}
      </div>
    </div>
  </section>
</template>
<style scoped>
.market {
  grid-column: 1/-1;
  grid-row: 2/-2;
  min-height: 0;
  overflow: auto;
  background: #0c1e28;
  padding: 0.5em;
}
.book {
  max-width: 48rem;
  margin: auto;
  color: #f6ead0;
  font-variant-numeric: tabular-nums;
}
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45em;
  flex-wrap: wrap;
  margin-bottom: 0.6em;
}
strong {
  font: 1.35em Georgia;
  color: #ffdc94;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: right;
}
td,
th {
  border-bottom: 1px solid #ac925e52;
  padding: 0.35em;
}
th {
  font-weight: 500;
  text-align: right;
}
thead {
  color: #ffda98;
}
th:first-child {
  text-align: left;
}
small {
  display: block;
  color: #a6c7cb;
}
button,
select {
  cursor: pointer;
  background: #24535c;
  color: #fff4d6;
  font: inherit;
  border: 1px solid #bda576;
  border-radius: 4px;
  padding: 0.5em;
  min-height: 2.4em;
}
td button {
  min-width: 5.2em;
}
button:not(:disabled):hover {
  background: #ffda98;
  color: #112630;
}
button:disabled {
  background: transparent;
  color: #becac9;
  border-color: #485960;
  cursor: default;
}
[role='status'] {
  padding: 0.7em 0;
  color: #ffda98;
}
@media (max-width: 540px) {
  .market {
    font-size: 12px;
    padding: 0;
  }
  td,
  th {
    padding: 0.32em 0.13em;
  }
  td button {
    padding: 0.38em 0.1em;
    min-width: 3.5em;
  }
}
</style>
