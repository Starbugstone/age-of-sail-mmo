<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { Town } from './chart';
import { goodsById } from './markets';
import { requestHistory } from './marketRequest';
import {
  describeEvent,
  describePoint,
  formatTime,
  moveCursor,
  pointAt,
  project,
  shapeHistory,
  silver,
  stepPath,
  summarise,
  type History,
} from './priceHistory';

const props = defineProps<{ commodity: string; town: Town; traded: boolean }>();
const emit = defineEmits<{ back: [] }>();
const scope = ref<'port' | 'map'>(props.traded ? 'port' : 'map');
const history = shallowRef<History>();
const error = ref('');
const loading = ref(false);
const reload = ref(0);
const cursor = ref<number>();
const good = computed(() => goodsById.get(props.commodity));
// One SVG unit per CSS pixel, so labels keep their size on a phone and on a wide board.
const width = ref(640);
const figure = ref<HTMLElement>();
const legendOpen = ref(false);
const compact = computed(() => width.value <= 576);
const volumeLabel = computed(() => (shaped.value?.maxVolume ? 'Peak ' + shaped.value.maxVolume : 'No trades'));
const box = computed(() => ({
  width: Math.max(160, Math.min(960, Math.floor(width.value))),
  height: compact.value ? 176 : 230,
  left: 52,
  right: compact.value ? 10 : 84,
  top: 12,
  bottom: 26,
}));
const volumeBox = { height: 64, top: 8, bottom: 18 };

// One read per scope and refresh; leaving the panel or switching scope drops the old answer.
watch(
  [scope, reload],
  ([which], previous, cleanup) => {
    if (which !== previous?.[0]) cursor.value = undefined;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    loading.value = true;
    error.value = '';
    requestHistory(props.commodity, which === 'port' ? props.town.id : null, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) history.value = data;
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) error.value = e instanceof Error ? e.message : 'History unavailable.';
      })
      .finally(() => {
        if (!controller.signal.aborted) loading.value = false;
      });
  },
  { immediate: true },
);
let timer: number | undefined;
const resize = new ResizeObserver(([entry]) => {
  if (entry) width.value = entry.contentRect.width;
});
watch(figure, (el, old) => {
  if (old) resize.unobserve(old);
  if (el) resize.observe(el);
});
onBeforeUnmount(() => resize.disconnect());
onMounted(() => {
  timer = window.setInterval(() => {
    if (!document.hidden) reload.value++;
  }, 60000);
});
onBeforeUnmount(() => window.clearInterval(timer));

const shaped = computed(() => (history.value ? shapeHistory(history.value) : undefined));
const geometry = computed(() => {
  const s = shaped.value;
  if (!s) return undefined;
  const { scale, x, y } = project(s, box.value);
  const volumeTop = box.value.height + volumeBox.top;
  const volumeH = volumeBox.height - volumeBox.top - volumeBox.bottom;
  const last = s.points.at(-1)!;
  // Direct labels at the right end; pull them apart when the two prices sit close.
  let buyY = y(last.buy),
    sellY = y(last.sell);
  if (sellY - buyY < 14) {
    const middle = (buyY + sellY) / 2;
    buyY = middle - 7;
    sellY = middle + 7;
  }
  return {
    ticks: scale.values.map((v) => ({ v, y: y(v) })),
    buy: stepPath(s.points, 'buy', x, y),
    sell: stepPath(s.points, 'sell', x, y),
    points: s.points.map((p, i) => ({ ...p, i, x: x(p.atMs), buyY: y(p.buy), sellY: y(p.sell) })),
    bars: s.points
      .map((p) => ({ x: x(p.atMs), units: p.bought + p.sold }))
      .filter((b) => b.units > 0)
      .map((b) => {
        const h = Math.max(2, Math.round((b.units / Math.max(1, s.maxVolume)) * volumeH));
        return { ...b, y: volumeTop + volumeH - h, h };
      }),
    volumeBase: volumeTop + volumeH,
    events: s.events.map((e) => ({ ...e, x1: x(e.fromMs), x2: Math.max(x(e.fromMs) + 2, x(e.toMs)) })),
    labels: { buyY, sellY, x: box.value.width - box.value.right + 8 },
    times: [
      { x: box.value.left, text: formatTime(s.startMs), anchor: 'start' },
      { x: box.value.width - box.value.right, text: 'Now', anchor: 'end' },
    ],
    x,
  };
});
const active = computed(() => {
  const s = shaped.value;
  if (!s) return undefined;
  return s.points[Math.min(cursor.value ?? s.points.length - 1, s.points.length - 1)];
});
const readout = computed(() => (active.value ? describePoint(active.value, undefined, shaped.value?.events) : ''));
const title = computed(
  () =>
    (good.value?.name ?? props.commodity) +
    (scope.value === 'port'
      ? ' at ' + props.town.name
      : ' · map average of ' + (history.value?.ports ?? '…') + ' towns'),
);
const unit = computed(() => good.value?.unit ?? 'unit');

function key(event: KeyboardEvent) {
  const count = shaped.value?.points.length ?? 0;
  if (!count) return;
  const next = moveCursor(cursor.value ?? count - 1, event.key, count);
  if (next === null) return;
  event.preventDefault();
  cursor.value = next;
}
function hover(event: PointerEvent) {
  const s = shaped.value;
  const svg = event.currentTarget as SVGSVGElement;
  if (!s) return;
  const rect = svg.getBoundingClientRect();
  const px = ((event.clientX - rect.left) / rect.width) * box.value.width;
  const plotW = box.value.width - box.value.left - box.value.right;
  const ms = s.startMs + ((px - box.value.left) / plotW) * (s.endMs - s.startMs);
  cursor.value = pointAt(s.points, ms);
}
</script>
<template>
  <section class="history" aria-label="Price history">
    <div class="head">
      <button class="back" @click="emit('back')">‹ Back</button>
      <h3>
        <svg aria-hidden="true" viewBox="0 0 64 64"><use :href="'./assets/cargo.svg#' + commodity" /></svg>
        {{ title }}
      </h3>
      <div class="scope" role="radiogroup" aria-label="Prices shown">
        <label :class="{ off: !traded }">
          <input v-model="scope" type="radio" value="port" :disabled="!traded" />
          {{ town.name }}{{ traded ? '' : ' · not traded' }}
        </label>
        <label>
          <input v-model="scope" type="radio" value="map" />
          Map average
        </label>
      </div>
    </div>
    <p class="summary" role="status">
      <template v-if="shaped">{{ summarise(shaped) }} · Silver per {{ unit }}</template>
      <template v-else-if="error">{{ error }} <button @click="reload++">Retry</button></template>
      <template v-else>Reading the price history…</template>
    </p>
    <button class="legend-toggle" :aria-expanded="legendOpen" @click="legendOpen = !legendOpen">
      Legend {{ legendOpen ? '−' : '+' }}
    </button>
    <ul class="legend" :class="{ expanded: legendOpen }" aria-label="Legend">
      <li>
        <svg aria-hidden="true" viewBox="0 0 24 8"><path class="buy" d="M1 4H23" /></svg> Buy price (solid)
      </li>
      <li>
        <svg aria-hidden="true" viewBox="0 0 24 8"><path class="sell" d="M1 4H23" /></svg> Sell price (dashed)
      </li>
      <li>
        <svg aria-hidden="true" viewBox="0 0 12 12"><circle class="dot traded" cx="6" cy="6" r="4" /></svg> Traded
        (observed)
      </li>
      <li>
        <svg aria-hidden="true" viewBox="0 0 12 12"><circle class="dot projected" cx="6" cy="6" r="4" /></svg>
        Projected (recovery, no trades)
      </li>
      <li>
        <svg aria-hidden="true" viewBox="0 0 12 12"><circle class="dot live" cx="6" cy="6" r="4" /></svg> Live price
      </li>
      <li v-if="shaped?.events.length">
        <svg aria-hidden="true" viewBox="0 0 12 12"><rect class="event-band" x="1" y="1" width="10" height="10" /></svg>
        Regional event (numbered, listed below)
      </li>
    </ul>
    <figure v-if="geometry && shaped" ref="figure" :class="{ stale: loading }">
      <svg
        class="plot"
        :viewBox="'0 0 ' + box.width + ' ' + (box.height + volumeBox.height)"
        tabindex="0"
        role="group"
        :aria-label="title + '. Use the arrow keys, Home and End to read each price.'"
        aria-describedby="price-history-readout"
        @keydown="key"
        @pointerdown="hover"
        @pointermove="hover"
        @pointerleave="if ($event.pointerType === 'mouse') cursor = undefined;"
      >
        <g class="grid">
          <template v-for="t in geometry.ticks" :key="t.v">
            <line :x1="box.left" :x2="box.width - box.right" :y1="t.y" :y2="t.y" />
            <text :x="box.left - 6" :y="t.y + 4" text-anchor="end">{{ silver(t.v) }}</text>
          </template>
        </g>
        <g v-for="e in geometry.events" :key="e.key" class="event">
          <rect
            class="event-band"
            :x="e.x1"
            :y="box.top"
            :width="e.x2 - e.x1"
            :height="box.height - box.top - box.bottom"
          />
          <line class="event-edge" :x1="e.x1" :x2="e.x1" :y1="box.top" :y2="box.height - box.bottom" />
          <text class="event-number" :x="e.x1 + 4" :y="box.top + 12">{{ e.n }}</text>
        </g>
        <path class="buy" :d="geometry.buy" />
        <path class="sell" :d="geometry.sell" />
        <g v-for="p in geometry.points" :key="p.i">
          <template v-if="p.kind !== 'opening'">
            <circle :class="'dot ' + p.kind" :cx="p.x" :cy="p.buyY" :r="p.kind === 'live' ? 4.5 : 3" />
            <circle :class="'dot ' + p.kind" :cx="p.x" :cy="p.sellY" :r="p.kind === 'live' ? 4.5 : 3" />
          </template>
        </g>
        <line
          v-if="active && cursor !== undefined"
          class="crosshair"
          :x1="geometry.x(active.atMs)"
          :x2="geometry.x(active.atMs)"
          :y1="box.top"
          :y2="geometry.volumeBase"
        />
        <text v-if="!compact" class="end-label" :x="geometry.labels.x" :y="geometry.labels.buyY + 4">
          Buy {{ silver(shaped.points.at(-1)!.buy) }}
        </text>
        <text v-if="!compact" class="end-label" :x="geometry.labels.x" :y="geometry.labels.sellY + 4">
          Sell {{ silver(shaped.points.at(-1)!.sell) }}
        </text>
        <text
          v-for="t in geometry.times"
          :key="t.text"
          class="time"
          :x="t.x"
          :y="box.height - 6"
          :text-anchor="t.anchor"
        >
          {{ t.text }}
        </text>
        <text class="volume-label" :x="box.left - 6" :y="geometry.volumeBase" text-anchor="end">Units</text>
        <line
          class="axis"
          :x1="box.left"
          :x2="box.width - box.right"
          :y1="geometry.volumeBase"
          :y2="geometry.volumeBase"
        />
        <rect v-for="b in geometry.bars" :key="b.x" class="bar" :x="b.x - 3" :y="b.y" width="6" :height="b.h" rx="2" />
        <text v-if="!compact" class="volume-label" :x="box.width - box.right + 8" :y="geometry.volumeBase">
          {{ volumeLabel }}
        </text>
      </svg>
      <figcaption id="price-history-readout" aria-live="polite">{{ readout }}</figcaption>
      <small v-if="compact">{{ volumeLabel }}</small>
    </figure>
    <section v-if="shaped?.events.length" class="events" aria-label="Regional events on this chart">
      <h4>Regional events</h4>
      <ol>
        <li v-for="e in shaped.events" :key="e.key" data-testid="history-event">{{ describeEvent(e) }}</li>
      </ol>
    </section>
    <details v-if="shaped" class="table">
      <summary>Show as table</summary>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Price history data">
        <table>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Kind</th>
              <th scope="col">Buy</th>
              <th scope="col">Sell</th>
              <th scope="col">Bought</th>
              <th scope="col">Sold</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, i) in [...shaped.points].reverse()" :key="i">
              <td>{{ formatTime(p.atMs) }}</td>
              <td>
                {{ { opening: 'Opening', traded: 'Traded', projected: 'Projected', live: 'Live' }[p.kind] }}
              </td>
              <td>{{ silver(p.buy) }}</td>
              <td>{{ silver(p.sell) }}</td>
              <td>{{ p.bought }}</td>
              <td>{{ p.sold }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
    <p class="note">
      A town posts a new price when captains trade, its stock recovers or a regional event shifts its supply. Points
      mark the half-hours where the price moved; between them it held. Live prices refresh every minute.
    </p>
  </section>
</template>
<style scoped>
.history {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-wrap: anywhere;
  overflow-y: auto;
  padding: 0.6em 0.95em 0.95em;
  background: var(--m-deep);
  color: var(--foam, var(--m-text));
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55em 1em;
}
h3 {
  flex: 1 1 14em;
  display: flex;
  align-items: center;
  gap: 0.5em;
  margin: 0;
  color: var(--brass, var(--m-brass));
  font: 600 1.25em/1.1 var(--serif, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Palatino, var(--m-serif));
}
h3 svg {
  width: 2em;
  height: 2em;
  flex: none;
}
button {
  min-height: 44px;
  touch-action: manipulation;
  padding: 0.35em 0.7em;
  border: 1px solid var(--brass-dim, var(--m-brass));
  border-radius: 0.32em;
  font: inherit;
  color: var(--foam, var(--m-text));
  background: var(--m-raised);
  cursor: pointer;
}
button:hover,
button:focus-visible {
  border-color: var(--brass, var(--m-brass));
  background: var(--m-raised);
}
.scope {
  display: flex;
  gap: 0.4em;
  flex-wrap: wrap;
}
.scope label {
  display: flex;
  align-items: center;
  gap: 0.35em;
  min-height: 44px;
  touch-action: manipulation;
  padding: 0 0.7em;
  border: 1px solid #7d5c2c;
  border-radius: 0.32em;
  cursor: pointer;
}
.scope label:has(input:checked) {
  border-color: var(--brass, var(--m-brass));
  background: var(--m-raised);
  font-weight: 650;
}
.scope label:has(input:focus-visible) {
  outline: 2px solid var(--brass, var(--m-brass));
  outline-offset: 2px;
}
.scope .off {
  color: var(--mist, var(--m-dim));
  cursor: default;
}
.summary,
.note {
  margin: 0.55em 0;
  color: var(--foam, var(--m-text));
}
.note {
  font-size: 0.9em;
  color: var(--mist, var(--m-dim));
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3em 1.1em;
  margin: 0 0 0.4em;
  padding: 0;
  list-style: none;
  font-size: 0.9em;
  color: var(--foam, var(--m-text));
}
.legend li {
  display: flex;
  align-items: center;
  gap: 0.35em;
}
.legend svg {
  width: 1.6em;
  height: 0.8em;
}
.legend svg[viewBox='0 0 12 12'] {
  width: 0.9em;
  height: 0.9em;
}
figure {
  margin: 0;
}
figure.stale {
  opacity: 0.6;
}
.plot {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 0.3em;
  touch-action: pan-y;
}
.plot:focus-visible {
  outline: 2px solid var(--brass, var(--m-brass));
  outline-offset: 2px;
}
.grid line,
.axis {
  stroke: var(--m-ink);
  stroke-width: 1;
}
text {
  fill: var(--mist, var(--m-dim));
  font-size: 12px;
}
.end-label {
  fill: var(--foam, var(--m-text));
  font-weight: 650;
}
path.buy,
path.sell {
  fill: none;
  stroke-width: 2;
  stroke-linejoin: round;
}
.buy {
  stroke: var(--brass, var(--m-brass));
}
.sell {
  stroke: var(--tide, var(--m-sea));
  stroke-dasharray: 6 4;
}
.legend path {
  stroke-width: 2.5;
  fill: none;
}
.dot {
  stroke-width: 1.5;
  stroke: var(--foam, var(--m-text));
}
.dot.traded {
  fill: var(--foam, var(--m-text));
}
.dot.projected {
  fill: var(--night, var(--m-ink));
}
.dot.live {
  fill: var(--night, var(--m-ink));
  stroke: var(--brass, var(--m-brass));
  stroke-width: 2.5;
}
.crosshair {
  stroke: var(--brass, var(--m-brass));
  stroke-width: 1;
}
.bar {
  fill: var(--mist, var(--m-dim));
}
.event-band {
  fill: var(--brass, var(--m-brass));
  fill-opacity: 0.1;
}
.legend .event-band {
  fill-opacity: 0.35;
  stroke: var(--brass, var(--m-brass));
}
.event-edge {
  stroke: var(--brass, var(--m-brass));
  stroke-width: 1;
  stroke-dasharray: 2 3;
}
.event-number {
  fill: var(--brass, var(--m-brass));
  font-weight: 700;
}
.events h4 {
  margin: 0.6em 0 0.2em;
  color: var(--brass, var(--m-brass));
  font: 600 1em/1.2 var(--serif, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Palatino, var(--m-serif));
}
.events ol {
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--foam, var(--m-text));
}
.events li {
  padding: 0.15em 0;
}
figcaption {
  min-height: 1.4em;
  margin-top: 0.3em;
  color: var(--foam, var(--m-text));
}
.table summary {
  cursor: pointer;
  color: var(--brass, var(--m-brass));
}
table {
  width: 100%;
  margin-top: 0.4em;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 0.25em 0.5em;
  text-align: right;
  border-bottom: 1px solid var(--m-shade);
}
th:first-child,
td:first-child,
th:nth-child(2),
td:nth-child(2) {
  text-align: left;
}
@media (prefers-reduced-motion: no-preference) {
  figure {
    transition: opacity 0.2s;
  }
}

.legend-toggle {
  display: none;
}
.table-scroll {
  overflow-x: auto;
  overflow-wrap: normal;
}
.table summary {
  min-height: 44px;
  line-height: 44px;
  touch-action: manipulation;
}
.history :focus-visible {
  outline: 2px solid var(--brass, var(--m-brass));
  outline-offset: 2px;
}
.scope input {
  accent-color: var(--brass, var(--m-brass));
  font-size: max(16px, 1em);
}
@container market (max-width: 36em) or (max-height: 26em) {
  .history {
    padding: 0.3em 0.6em;
  }
  .head {
    gap: 0.3em 0.45em;
  }
  h3 {
    flex: 1 1 9em;
    min-width: 0;
    font-size: 1.1em;
  }
  h3 svg {
    width: 1.6em;
    height: 1.6em;
  }
  .scope {
    flex: 1 1 18em;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0;
  }
  .scope label {
    padding: 0 0.25em;
    justify-content: center;
    border-radius: 0.4em 0 0 0.4em;
  }
  .scope label:last-child {
    border-radius: 0 0.4em 0.4em 0;
  }
  .scope label:has(input:checked) {
    background: var(--brass, var(--m-brass));
    color: var(--night, var(--m-ink));
  }
  .scope input {
    margin: 0;
  }
  .summary {
    margin: 0.25em 0;
    font-size: 0.92em;
  }
  .legend-toggle {
    display: block;
    padding-block: 0;
  }
  .legend:not(.expanded) {
    display: none;
  }
  .legend.expanded {
    margin-top: 0.5em;
  }
  figcaption {
    font-size: max(13px, 1em);
  }
}
</style>
