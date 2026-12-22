<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import TownPin from './TownPin.vue';
import { bookRows } from './bookTable';
import { normal } from './directory';
import { band, since, sourceText } from './marketBook';
import { readKnowledge, type BookOwner } from './marketKnowledge';

/**
 * The captain's market book (docs/economy.md#market-book): every port whose prices are known, how
 * old the news is and where it came from. Prices come from docking and from hailing merchants.
 */
const props = defineProps<{ owner: BookOwner; moves?: number; hasMoves?: boolean }>();
const emit = defineEmits<{ close: []; show: [port: string]; moves: [] }>();
const dialog = ref<HTMLDialogElement>();
const rows = shallowRef<ReturnType<typeof bookRows>>();
const now = ref(0);
const error = ref('');
const search = ref('');
const open = ref('');
const found = computed(() => {
  const key = normal(search.value.trim());
  return (rows.value ?? []).filter(
    (r) => !key || normal([r.name, r.country, ...r.goods.map((g) => g.name)].join(' ')).includes(key),
  );
});
const silver = (minor: number) => (minor / 100).toFixed(2);
const freshness = (at: number) => band((now.value - at) / 3600000);
async function load() {
  error.value = '';
  try {
    const { book } = await readKnowledge(props.owner);
    now.value = book.serverTimeMs;
    rows.value = bookRows(book);
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Your market book is unavailable.';
  }
}
onMounted(() => {
  dialog.value?.showModal();
  void load();
});
</script>
<template>
  <dialog ref="dialog" aria-labelledby="book-title" @close="emit('close')" @keydown.stop>
    <header>
      <h2 id="book-title">Market book</h2>
      <button v-if="hasMoves" type="button" data-testid="market-moves" @click="emit('moves')">
        Market moves<template v-if="moves"> · {{ moves }} new</template>
      </button>
      <button type="button" autofocus @click="dialog?.close()">Close</button>
    </header>
    <p class="intro">
      Prices you have seen for yourself or heard from other ships. Dock at a port to record its market. Hail a passing
      merchant for prices at the port it last left.
    </p>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load">Try again</button></p>
    <template v-else-if="rows">
      <label class="search">
        <span>{{ found.length }} {{ found.length === 1 ? 'port' : 'ports' }} known</span>
        <input
          v-model="search"
          type="search"
          aria-label="Search your market book"
          placeholder="Port, country or good"
        />
      </label>
      <ul>
        <li v-for="r in found" :key="r.id" :data-port="r.id">
          <div class="port">
            <strong>{{ r.name }}</strong><TownPin :id="r.id" />
            <small>{{ r.country }}</small>
          </div>
          <small class="news"
            ><span class="age" :data-age="freshness(r.observedAt)">{{ since(r.observedAt, now) }}</span> ·
            {{ sourceText(r.source, r.sourceRef) }}</small
          >
          <p class="tips">
            <span v-if="r.cheap"
              >Buy <b>{{ r.cheap.name }}</b> {{ silver(r.cheap.price) }}</span
            >
            <span v-if="r.dear"
              >Sell <b>{{ r.dear.name }}</b> {{ silver(r.dear.price) }}</span
            >
            <span v-if="!r.cheap && !r.dear" class="quiet">Nothing stands out against the ports you know</span>
          </p>
          <div class="actions">
            <button type="button" :aria-expanded="open === r.id" @click="open = open === r.id ? '' : r.id">
              {{ open === r.id ? 'Hide prices' : 'Prices' }}
            </button>
            <button type="button" :aria-label="'Show ' + r.name + ' on the chart'" @click="emit('show', r.id)">
              Show on chart
            </button>
          </div>
          <table v-if="open === r.id">
            <caption>
              Silver per unit at
              {{
                r.name
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">Good</th>
                <th scope="col">Buy</th>
                <th scope="col">Sell</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="g in r.goods" :key="g.id">
                <th scope="row">{{ g.name }}</th>
                <td>{{ g.buy === null ? 'residents' : silver(g.buy) }}</td>
                <td>{{ silver(g.sell) }}</td>
              </tr>
            </tbody>
          </table>
        </li>
      </ul>
      <p v-if="!found.length">
        {{ search ? 'No known port matches.' : 'No prices yet. Dock at a port or hail a merchant.' }}
      </p>
    </template>
    <p v-else role="status">Opening your market book…</p>
  </dialog>
</template>
<style scoped>
dialog {
  pointer-events: auto;
  color: #f6ead0;
  background: #142b38;
  border: 1px solid #ba995f;
  border-radius: 0.55em;
  padding: 1em;
  width: min(44em, 94vw);
  max-height: 88dvh;
  box-sizing: border-box;
  font: inherit;
}
dialog::backdrop {
  background: #04131f77;
}
header {
  display: flex;
  align-items: center;
  gap: 0.5em;
  position: sticky;
  top: -1em;
  z-index: 1;
  margin: -1em -1em 0;
  padding: 0.7em 1em 0.5em;
  background: #142b38;
}
h2 {
  flex: 1;
  margin: 0;
  font: 600 1.4em Georgia;
  color: #ffdd97;
}
.intro,
small,
.quiet {
  color: #d9c9a3;
}
.intro {
  margin: 0.2em 0 0.8em;
  max-width: 62ch;
}
.search {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.7em;
}
input {
  flex: 0 1 18em;
  min-width: 0;
  min-height: 40px;
  box-sizing: border-box;
  padding: 0.35em 0.6em;
  color: inherit;
  background: #0f2230;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  font: inherit;
}
ul {
  list-style: none;
  margin: 0.6em 0 0;
  padding: 0;
}
li {
  display: grid;
  grid-template-columns: minmax(9em, 1fr) minmax(10em, 1.25fr) auto;
  align-items: center;
  gap: 0.1em 0.9em;
  padding: 0.55em 0;
  border-top: 1px solid #ba995f55;
}
.port {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.15em 0.3em;
}
.port strong {
  color: #ffdd97;
  font: 600 1.12em Georgia;
}
.news {
  grid-column: 1;
  grid-row: 2;
}
.age::before {
  content: '';
  display: inline-block;
  width: 0.6em;
  height: 0.6em;
  margin-right: 0.4em;
  border-radius: 50%;
  background: #6fd0a6;
}
.age[data-age='recent']::before {
  background: #7fb8e6;
}
.age[data-age='old']::before {
  background: #e6b05a;
}
.age[data-age='stale']::before {
  background: #d9809a;
}
.tips {
  grid-column: 2;
  grid-row: 1 / span 2;
  display: grid;
  gap: 0.15em;
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.tips b {
  color: #ffdd97;
}
.actions {
  grid-column: 3;
  grid-row: 1 / span 2;
  display: flex;
  gap: 0.4em;
}
button:not(.pin-toggle) {
  color: inherit;
  background: #20485a;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  min-height: 36px;
  font: inherit;
  cursor: pointer;
  padding: 0.3em 0.65em;
}
button:not(.pin-toggle):is(:hover, :focus-visible) {
  color: #102633;
  background: #ffdd97;
}
table {
  grid-column: 1 / -1;
  width: 100%;
  margin: 0.4em 0;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
caption {
  text-align: left;
  color: #d9c9a3;
  padding-bottom: 0.2em;
}
th,
td {
  padding: 0.25em 0.5em;
  text-align: right;
  font-weight: 400;
  border-top: 1px solid #ba995f33;
}
th:first-child {
  text-align: left;
}
@media (max-width: 600px) {
  li {
    grid-template-columns: 1fr auto;
  }
  .tips {
    grid-column: 1 / -1;
    grid-row: auto;
  }
  .news {
    grid-column: 1 / -1;
  }
  .actions {
    grid-column: 1 / -1;
    grid-row: auto;
  }
  button:not(.pin-toggle) {
    min-height: 44px;
  }
}
</style>
