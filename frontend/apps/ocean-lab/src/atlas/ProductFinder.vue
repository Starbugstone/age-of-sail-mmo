<script setup lang="ts">
import { computed, inject, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import type { Town } from './chart';
import { requestOffers } from './marketRequest';
import { type Board, costRecorded, goodsById, type Offer, paidEach, posted, soloOffers } from './markets';
import {
  matchingPorts,
  matchingProducts,
  offersPerPage,
  orderByPrice,
  portRange,
  type PortOrder,
  type PortList,
  type TradeRole,
} from './portSearch';
import type { SoloStore } from './soloStore';
import { laneTag, type ArrivalBoard } from './arrivals';
import PinIcon from './PinIcon.vue';
import { defaultGlyph, newPinId, pinBookKey, productPin } from './chartPins';

const props = defineProps<{
  initial: string;
  here: Town;
  ports: PortList;
  online: boolean;
  store: SoloStore;
  board: Board;
  showOnChart?: (town: Town) => void;
  /** Busy and crowded ports carry their lane tag (docs/economy.md#expected-arrivals). */
  arrivals?: ArrivalBoard;
}>();
const emit = defineEmits<{
  compare: [town: Town, product: string];
  history: [town: Town, product: string];
  /** What a pin press did, for the market's status line. */
  notice: [string];
}>();
// The captain's chart pins (docs/chart-pins.md): one press pins this good on a listed town.
const book = inject(pinBookKey, null);
const pinned = computed(() => new Set(book?.pins.value.filter((p) => p.good === product.value).map((p) => p.port)));
async function togglePin(town: Town) {
  const name = current.value?.name ?? product.value;
  const pin = book && productPin(book.pins.value, town.id, product.value);
  if (!book) return;
  const done = pin
    ? await book.remove(pin.id)
    : await book.put({
        id: newPinId(),
        x: town.pos.x,
        z: town.pos.z,
        icon: defaultGlyph,
        good: product.value,
        port: town.id,
        note: '',
      });
  emit('notice', done ? `${pin ? 'Unpinned' : 'Pinned'} ${name} at ${town.name}.` : book.error.value);
}
const product = ref(props.initial);
const current = computed(() => goodsById.get(product.value));
const search = ref('');
const matches = computed(() => matchingProducts(search.value));
const filter = ref('');
const kind = ref<TradeRole | ''>('');
const order = ref<PortOrder>('nearest');
const page = ref(0);
const reload = ref(0);
const field = ref<HTMLInputElement>();
const results = ref<HTMLElement>();
const destinations = computed(() => matchingPorts(props.ports, filter.value, product.value, kind.value));
const start = computed(() => page.value * offersPerPage);
const end = computed(() => Math.min(start.value + offersPerPage, destinations.value.length));
const nearest = computed(() => order.value === 'nearest');
// Column heads double as sort buttons; pressing the active one goes back to nearest first.
const sorts: { value: PortOrder; label: string; arrow: string; note: string }[] = [
  { value: 'nearest', label: 'Port', arrow: '↑', note: 'Nearest first' },
  { value: 'buy', label: 'Buy', arrow: '↑', note: 'Lowest buy price first' },
  { value: 'sell', label: 'Sell', arrow: '↓', note: 'Highest sell price first' },
  { value: 'difference', label: 'Gain vs here', arrow: '↓', note: 'Best gain over the local buy price first' },
];
const targets = computed(() => (nearest.value ? destinations.value.slice(start.value, end.value) : null));
const prices = shallowRef<Map<string, Offer>>();
const ranked = computed(() => {
  if (order.value === 'nearest') return destinations.value;
  return prices.value ? orderByPrice(destinations.value, prices.value, order.value) : [];
});
const rows = computed(() =>
  ranked.value.slice(start.value, end.value).map((p) => ({ ...p, offer: prices.value?.get(p.town.id) })),
);
const error = ref('');
const local = computed(() => posted(props.board, product.value));
const localBuy = computed(() => (props.board.stock[product.value] === 0 ? null : (local.value?.buy ?? null)));
watch(localBuy, (buy) => {
  if (buy === null && order.value === 'difference') order.value = 'nearest';
});
const held = computed(() => props.board.hold[product.value] ?? 0);
const recorded = computed(() => costRecorded(props.board.cost?.hold[product.value]));
// An unrecorded cost is unknown, never 0: no margin is shown against it.
const paid = computed(() => (recorded.value ? paidEach(props.board.cost?.hold[product.value], held.value) : null));
const silver = (minor: number) => (minor / 100).toFixed(2);
const margin = (offer: Offer) => {
  const compareHere = order.value === 'difference' || held.value === 0;
  const cost = compareHere ? localBuy.value : paid.value;
  if (cost === null) return '';
  const gain = offer.sell - cost;
  return (gain > 0 ? '+' : '') + silver(gain) + (compareHere ? ' vs here' : ' vs paid');
};
const finder = ref<HTMLElement>();
function focusSearch() {
  if (!window.matchMedia('(pointer: coarse)').matches) field.value?.focus();
}
function choose(id: string) {
  product.value = id;
  filter.value = '';
  kind.value = '';
  order.value = 'nearest';
  if (finder.value) finder.value.scrollTop = 0;
  void nextTick(focusSearch);
}
onMounted(focusSearch);
watch(
  [filter, kind, product, order],
  () => {
    page.value = 0;
  },
  { flush: 'sync' },
);

watch([filter, kind, product, order, page], () => {
  if (results.value) results.value.scrollTop = 0;
});

watch(
  [targets, product, () => props.board, reload],
  ([entries, id], previous, cleanup) => {
    if (entries !== previous?.[0] || id !== previous?.[1]) prices.value = undefined;
    error.value = '';
    if (!id || entries?.length === 0) return;
    const controller = new AbortController();
    async function loadPrices() {
      try {
        const offers = props.online
          ? await requestOffers(id, entries?.map(({ town }) => town.id) ?? 'survey', controller.signal)
          : soloOffers(
              props.store,
              (entries ?? matchingPorts(props.ports, '', id)).map(({ town }) => town),
              id,
            );
        if (!controller.signal.aborted) prices.value = new Map(offers.map((offer) => [offer.port, offer]));
      } catch (e) {
        if (!controller.signal.aborted) {
          prices.value = undefined;
          error.value = e instanceof Error ? e.message : 'Prices unavailable.';
        }
      }
    }
    const timer = window.setTimeout(() => void loadPrices(), props.online && nearest.value && filter.value ? 250 : 0);
    cleanup(() => {
      clearTimeout(timer);
      controller.abort();
    });
  },
  { immediate: true },
);
</script>
<template>
  <section ref="finder" class="finder" aria-label="Find a product">
    <template v-if="!current">
      <label class="product-search">
        <strong>Find a product</strong>
        <input
          ref="field"
          v-model="search"
          type="search"
          aria-label="Search products"
          placeholder="Try glass, fish or silk"
          @keydown.enter="matches[0] && choose(matches[0].id)"
        />
        <span role="status">{{ matches.length }} {{ matches.length === 1 ? 'product' : 'products' }}</span>
      </label>
      <div class="catalogue">
        <button v-for="item in matches" :key="item.id" @click="choose(item.id)">
          <svg aria-hidden="true" viewBox="0 0 64 64"><use :href="'./assets/cargo.svg#' + item.id" /></svg>
          <span>{{ item.name }}</span>
        </button>
        <p v-if="!matches.length">No matching products. Try another name.</p>
      </div>
    </template>
    <template v-else>
      <div class="filters">
        <div class="product-bar">
          <button class="back" @click="choose('')">‹ Products</button>
          <h3>
            <svg aria-hidden="true" viewBox="0 0 64 64"><use :href="'./assets/cargo.svg#' + product" /></svg>
            {{ current.name }}
          </h3>
        </div>
        <input
          ref="field"
          v-model="filter"
          type="search"
          aria-label="Filter product ports"
          placeholder="Town or country"
        />
        <select v-model="kind" aria-label="Trading role">
          <option value="">All ports</option>
          <option value="Exporter">Exporters</option>
          <option value="Importer">Importers</option>
        </select>
      </div>
      <p class="origin">
        {{ here.name }} ·
        <template v-if="local">Buy {{ silver(local.buy) }} · Sell {{ silver(local.sell) }}</template>
        <template v-else>Not traded here</template>
        <template v-if="paid !== null"> · Paid {{ silver(paid) }} on average</template
        ><template v-else-if="held > 0"> · Cost unknown</template> · Silver per {{ current.unit }}
      </p>
      <div class="paging">
        <span role="status">
          <template v-if="destinations.length">{{ start + 1 }}–{{ end }} of {{ destinations.length }} ports</template>
          <template v-else>No matching ports</template>
          <small
            >{{ sorts.find(({ value }) => value === order)?.note }} ·
            <template v-if="online && !nearest">destination prices from the half-hour survey</template
            ><template v-else>straight line from {{ here.name }}</template></small
          >
        </span>
        <button :disabled="page === 0" aria-label="Previous ports" @click="page--">‹ Prev</button>
        <button :disabled="end >= destinations.length" aria-label="Next ports" @click="page++">Next ›</button>
      </div>
      <div class="sorts" role="group" aria-label="Sort ports">
        <button
          v-for="sort in sorts"
          :key="sort.value"
          :aria-pressed="order === sort.value"
          :aria-label="'Sort by ' + sort.note.toLowerCase()"
          :disabled="sort.value === 'difference' && localBuy === null"
          :title="
            sort.value === 'difference' && localBuy === null ? 'Not sold here, so there is no local price' : sort.note
          "
          @click="order = order === sort.value ? 'nearest' : sort.value"
        >
          {{ sort.label }} <span aria-hidden="true">{{ order === sort.value ? sort.arrow : '↕' }}</span>
        </button>
      </div>
      <div ref="results" class="results" aria-label="Ports trading this product" role="list">
        <div v-if="error" class="error" role="alert">{{ error }} <button @click="reload++">Retry prices</button></div>
        <div v-if="!nearest && destinations.length && !prices && !error" role="status" class="waiting">
          Checking prices…
        </div>
        <article
          v-for="{ town, metres, kind: role, offer } in rows"
          :key="town.id"
          :data-metres="metres"
          :data-port="town.id"
          role="listitem"
        >
          <div class="port">
            <button
              v-if="showOnChart"
              class="on-chart"
              :aria-label="'Show ' + town.name + ' on chart'"
              @click="showOnChart(town)"
            >
              {{ town.name }} · {{ town.country }} <span aria-hidden="true">↗</span>
            </button>
            <strong v-else>{{ town.name }} · {{ town.country }}</strong>
            <small>{{ [portRange(metres), role, laneTag(arrivals, town.id)].filter(Boolean).join(' · ') }}</small>
            <button
              v-if="online"
              class="history-link"
              :aria-label="'Price history of ' + current.name + ' at ' + town.name"
              @click="emit('history', town, product)"
            >
              Price history
            </button>
          </div>
          <template v-if="offer">
            <div class="buy">
              <strong>Buy {{ silver(offer.buy) }}</strong>
              <small>Stock · {{ offer.stockBand }}</small>
            </div>
            <div class="sell">
              <strong>Sell {{ silver(offer.sell) }}</strong>
              <small>Room · {{ offer.roomBand }}</small>
            </div>
            <span class="gain">{{ margin(offer) }}</span>
          </template>
          <span v-else class="waiting">{{ prices || error ? 'No quote' : 'Checking prices…' }}</span>
          <div class="actions">
            <button v-if="local" :aria-label="'Compare resale at ' + town.name" @click="emit('compare', town, product)">
              Compare
            </button>
            <button
              v-if="book"
              class="pin"
              :aria-pressed="pinned.has(town.id)"
              :aria-label="(pinned.has(town.id) ? 'Unpin ' : 'Pin ') + current.name + ' at ' + town.name"
              :title="
                pinned.has(town.id) ? 'Remove this pin from your chart' : 'Pin this good on the town, on your chart'
              "
              @click="togglePin(town)"
            >
              <span class="tack"><PinIcon :icon="defaultGlyph" /></span>{{ pinned.has(town.id) ? 'Pinned' : 'Pin' }}
            </button>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>
<style scoped>
.finder {
  min-height: 0;
  min-width: 0;
  overflow-wrap: anywhere;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  background: var(--night, #0f2230);
}
input,
select,
button {
  box-sizing: border-box;
  min-width: 0;
  min-height: 2.8em;
  padding: 0.4em 0.72em;
  border: 1px solid var(--brass-dim, #b99661);
  border-radius: 0.32em;
  font: inherit;
  color: var(--foam, #f3e9d6);
  background: var(--deep, #132b3b);
}
input {
  background: var(--night, #0f2230);
  color: var(--foam, #f3e9d6);
}
input::placeholder {
  color: var(--mist, #a9b9c0);
}
button,
select {
  cursor: pointer;
}
button:hover:enabled,
button:focus-visible {
  border-color: var(--brass, #dab075);
  background: #365764;
}
button:disabled {
  color: var(--mist, #a9b9c0);
  background: var(--night, #0f2230);
  border-color: #51616a;
  cursor: default;
}
h3,
.product-search strong {
  margin: 0;
  color: var(--brass, #dab075);
  font: 600 1.3em/1.1 var(--serif, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif);
}
.product-bar {
  display: contents;
}
.filters,
.product-search,
.paging,
h3 {
  display: flex;
  align-items: center;
  gap: 0.55em;
  flex-wrap: wrap;
}
.filters,
.product-search {
  padding: 0.75em 0.95em;
}
.product-search input {
  flex: 1 1 12em;
}
h3 {
  flex: 1;
  flex-wrap: nowrap;
}
h3 svg {
  width: 2.1em;
  height: 2.1em;
  flex: none;
}
.catalogue,
.results {
  min-height: 8em;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.catalogue {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(12em, 100%), 1fr));
  gap: 0.5em;
  padding: 0 0.95em 0.95em;
}
.catalogue button {
  display: flex;
  align-items: center;
  gap: 0.65em;
  min-height: 4.65em;
  text-align: left;
  background: var(--deep, #132b3b);
}
.catalogue svg {
  width: 3.2em;
  height: 3.2em;
  flex: none;
  border-radius: 0.35em;
  background: radial-gradient(ellipse at 48% 35%, #526055, #182d36);
}
.catalogue p {
  grid-column: 1/-1;
}
.origin,
.paging,
.error {
  padding: 0.5em 0.95em;
  margin: 0;
}
.origin {
  color: var(--foam, #f3e9d6);
  padding-top: 0;
}
.paging {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  border-block: 1px solid var(--brass-dim, #b99661);
  background: var(--deep, #132b3b);
}
small {
  display: block;
  color: var(--mist, #a9b9c0);
  font-size: 0.9em;
}
.sorts,
article {
  display: grid;
  gap: 0.5em;
  grid-template-columns: minmax(0, 2fr) minmax(6em, 1fr) minmax(6em, 1fr) minmax(7em, 1fr) 12.6em;
  align-items: center;
  padding: 0.6em 0.95em;
  overflow-wrap: anywhere;
}
.sorts {
  flex: none;
  padding-block: 0.4em;
  border-bottom: 1px solid var(--brass-dim, #b99661);
  background: var(--deep, #132b3b);
  /* Reserve the same gutter as the scrolling list so the heads sit over their columns. */
  overflow: hidden;
  scrollbar-gutter: stable;
}
.results {
  scrollbar-gutter: stable;
}
.sorts button {
  justify-self: start;
  min-height: 2.2em;
  padding: 0.2em 0.6em;
  font-weight: 650;
  background: transparent;
  border-color: transparent;
}
.sorts button[aria-pressed='true'],
.sorts button[aria-pressed='true']:hover:enabled {
  color: var(--night, #0f2230);
  background: var(--brass, #dab075);
  border-color: var(--brass, #dab075);
}
.sorts button span {
  margin-left: 0.2em;
}
article:nth-child(even) {
  background: var(--deep, #132b3b);
}
.port strong {
  color: var(--brass, #dab075);
}
.port .on-chart {
  color: var(--brass, #dab075);
  font-weight: 650;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  border: none;
  padding: 0;
  text-align: left;
  min-height: 1.8em;
  background: transparent;
}
.port .on-chart:hover {
  color: white;
}
.port .history-link {
  min-height: 1.8em;
  margin-top: 0.15em;
  padding: 0.1em 0.5em;
  font-size: 0.9em;
}
.gain {
  color: var(--tide, #79c6c6);
}
.waiting {
  grid-column: 2/5;
}
.actions {
  grid-column: 5;
  display: flex;
  justify-content: flex-end;
  gap: 0.3em;
}
.pin {
  min-width: 6.6em;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.3em;
}
.pin[aria-pressed='true'],
.pin[aria-pressed='true']:hover:enabled {
  background: var(--brass, #dab075);
  color: var(--night, #0f2230);
  --pin-face: var(--brass, #dab075);
}
.tack {
  --pin-face: var(--deep, #132b3b);
  flex: none;
  width: 1.15em;
  height: 1.15em;
}

.finder :focus-visible {
  outline: 2px solid var(--brass, #dab075);
  outline-offset: 2px;
}
.finder button {
  touch-action: manipulation;
  overflow-wrap: anywhere;
}
.finder input,
.finder select {
  font-size: max(16px, 1em);
}
@media (pointer: coarse) {
  .finder :is(button, input, select) {
    min-height: 44px;
  }
}
@container market (max-width: 48em) or (max-height: 32em) {
  .finder > * {
    flex: none;
  }
  .catalogue,
  .results {
    overflow: visible;
    overscroll-behavior: auto;
    scrollbar-gutter: auto;
    min-height: 0;
  }
  .filters,
  .product-search,
  .paging,
  .sorts {
    padding: 0.3em 0.55em;
    gap: 0.3em;
  }
  .filters input {
    flex: 1 1 9em;
  }
  h3 {
    font-size: 1.15em;
    min-width: 0;
  }
  h3 svg {
    width: 1.7em;
    height: 1.7em;
  }
  .origin {
    padding: 0 0.65em 0.3em;
    font-size: 0.92em;
  }
  .sorts {
    display: flex;
    flex-wrap: wrap;
    overflow: visible;
    scrollbar-gutter: auto;
  }
  .sorts button {
    flex: 1 0 auto;
    padding: 0.2em;
    font-size: max(12px, 0.92em);
    border-radius: 2em;
    border-color: var(--brass-dim, #b99661);
  }
  .sorts button span {
    margin: 0;
  }
  .finder :is(button, input, select) {
    min-height: 44px;
  }
  .paging button {
    padding-inline: 0.5em;
  }
}
@container market (max-width: 48em) {
  .filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .product-bar {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 0.6em;
  }
  .filters input,
  .filters select {
    width: 100%;
    padding-inline: 0.45em;
  }
  .catalogue {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .catalogue button {
    flex-direction: column;
    justify-content: center;
    text-align: center;
  }
  article {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas: 'port compare' 'buy sell' 'gain gain';
    padding: 0.4em 0.65em;
    gap: 0.2em 0.5em;
    border-bottom: 1px solid #dab07533;
  }
  .port {
    grid-area: port;
  }
  .port button {
    max-width: 100%;
  }
  .actions {
    grid-area: compare;
    flex-direction: column;
    min-width: 0;
  }
  .actions button {
    min-width: 0;
    padding-inline: 0.3em;
  }
  .buy {
    grid-area: buy;
  }
  .sell {
    grid-area: sell;
  }
  .gain {
    grid-area: gain;
  }
  .waiting {
    grid-area: 2 / 1 / 3 / -1;
  }
}
@container market (max-width: 36em) or (max-height: 26em) {
  .paging small {
    display: none;
  }
}
</style>
