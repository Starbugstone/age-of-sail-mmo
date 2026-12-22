<script setup lang="ts">
import TownPin from './TownPin.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { commodities } from './markets';
import {
  ago,
  describe,
  reason,
  reasonLabel,
  saveWatch,
  type MarketMove,
  type Mine,
  type MovesAnswer,
} from './marketMoves';

/**
 * The market moves feed and the goods this captain watches (docs/economy.md#market-moves). The
 * parent owns the feed and its one-minute refresh; this dialog only reads it and saves the
 * watched goods. `away` is the "while you were away" summary from when the game opened.
 */
const props = defineProps<{ feed: MovesAnswer | null; away: readonly MarketMove[]; error: string }>();
const emit = defineEmits<{ close: []; compare: [string]; mine: [Mine] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
const mine = computed(() => props.feed?.mine ?? null);
const now = computed(() => props.feed?.serverTimeMs ?? Date.now());
const limit = computed(() => props.feed?.watchLimit ?? 8);
const status = ref('');
/**
 * The boxes follow the player's clicks at once and the saves go one after another, so the
 * focused checkbox is never disabled: disabling it would drop keyboard focus out of the dialog.
 */
const watching = ref<string[]>([...(mine.value?.watch ?? [])]);
let pending = 0,
  queue = Promise.resolve();
watch(
  () => mine.value?.watch,
  (list) => {
    if (list && !pending) watching.value = [...list];
  },
);
function row(m: MarketMove) {
  return { move: m, text: describe(m), when: ago(m.atMs, now.value), why: reasonLabel(reason(m, mine.value)) };
}
const awayRows = computed(() => props.away.map(row));
const feedRows = computed(() => (props.feed?.moves ?? []).map(row));
function toggle(id: string, on: boolean) {
  const rest = watching.value.filter((g) => g !== id);
  const next = on ? [...rest, id] : rest;
  watching.value = next;
  pending++;
  status.value = 'Saving…';
  queue = queue.then(async () => {
    try {
      const saved = await saveWatch(next);
      if (pending === 1) emit('mine', saved);
      status.value = on ? 'Watching ' + nameOf(id) + '.' : 'Stopped watching ' + nameOf(id) + '.';
    } catch (e) {
      status.value = e instanceof Error ? e.message : 'Could not save the goods you watch.';
      if (pending === 1) watching.value = [...(mine.value?.watch ?? [])];
    } finally {
      pending--;
    }
  });
}
const nameOf = (id: string) => commodities.find((c) => c.id === id)?.name ?? id;
function compare(port: string | null) {
  if (!port) return;
  emit('compare', port);
  dialog.value?.close();
}
</script>
<template>
  <dialog ref="dialog" aria-labelledby="moves-title" @close="emit('close')" @keydown.stop>
    <header>
      <h2 id="moves-title">Market moves</h2>
      <button autofocus @click="dialog?.close()">Close</button>
    </header>
    <p class="intro">
      Orders that moved a town’s price by 5% or more, and regional events (harvests, storms, blockades) when they start.
      Updated about once a minute.
      <template v-if="mine">
        The feed {{ mine.name === null ? 'calls you “a merchant”' : 'names you as Captain ' + mine.name }} ·
        <a href="/account#market-h" target="_blank" rel="noopener">Change on your account page</a>
      </template>
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <section v-if="awayRows.length" aria-labelledby="away-title">
      <h3 id="away-title">While you were away</h3>
      <ul>
        <li v-for="r in awayRows" :key="'away-' + r.move.id">
          <span class="text">{{ r.text }}</span>
          <small
            >{{ r.when }}<template v-if="r.why"> · {{ r.why }}</template></small
          >
          <span v-if="r.move.port" class="orders"
            ><TownPin :id="r.move.port" /><button @click="compare(r.move.port)">Compare course</button></span
          >
        </li>
      </ul>
    </section>
    <section aria-labelledby="feed-title">
      <h3 id="feed-title">Latest moves</h3>
      <p v-if="!feed && !error">Reading the feed…</p>
      <p v-else-if="feed && !feedRows.length">No large orders or events in the last day.</p>
      <ul v-else>
        <li v-for="r in feedRows" :key="r.move.id" :class="{ flagged: r.why }">
          <span class="text">{{ r.text }}</span>
          <small
            >{{ r.when }}<template v-if="r.why"> · {{ r.why }}</template></small
          >
          <span v-if="r.move.port" class="orders"
            ><TownPin :id="r.move.port" /><button @click="compare(r.move.port)">Compare course</button></span
          >
        </li>
      </ul>
    </section>
    <fieldset v-if="mine">
      <legend>Goods you watch · {{ watching.length }} of {{ limit }}</legend>
      <p class="hint">At sea you hear of moves in these goods and in anything in your hold.</p>
      <div class="goods">
        <label v-for="c in commodities" :key="c.id">
          <input
            type="checkbox"
            :checked="watching.includes(c.id)"
            :disabled="!watching.includes(c.id) && watching.length >= limit"
            @change="toggle(c.id, ($event.target as HTMLInputElement).checked)"
          />
          {{ c.name }}<template v-if="mine.carried.includes(c.id)"> · in hold</template>
        </label>
      </div>
    </fieldset>
    <p role="status" class="status">{{ status }}</p>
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
  width: min(34em, 92vw);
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
  justify-content: space-between;
  gap: 0.45em;
}
h2,
h3 {
  font: 600 1.4em Georgia;
  color: #ffdd97;
  margin: 0.3em 0;
}
h3 {
  font-size: 1.1em;
  margin-top: 0.9em;
}
a {
  color: #ffdd97;
}
.intro,
.hint {
  font-size: 0.9em;
  color: #e3d5b4;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35em;
  max-height: 34dvh;
  overflow: auto;
}
li {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.15em 0.5em;
  align-items: center;
  padding: 0.4em 0.5em;
  border: 1px solid #ba995f55;
  border-radius: 0.3em;
}
li.flagged {
  border-color: #ffdd97;
  border-left-width: 4px;
}
li small {
  grid-column: 1;
  color: #d9c9a3;
}
li .orders {
  display: flex;
  grid-column: 2;
  grid-row: 1 / span 2;
  align-items: center;
  gap: 0.4em;
}
button {
  color: inherit;
  background: #20485a;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  min-height: 44px;
  font: inherit;
  cursor: pointer;
  padding: 0.4em 0.6em;
}
button:hover,
button:focus-visible {
  color: #102633;
  background: #ffdd97;
}
fieldset {
  margin: 0.9em 0 0;
  border: 1px solid #ba995f88;
  border-radius: 0.3em;
}
legend {
  color: #ffdd97;
  padding: 0 0.3em;
}
.goods {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11em, 1fr));
  gap: 0.2em 0.6em;
}
label {
  display: flex;
  gap: 0.4em;
  align-items: center;
  min-height: 32px;
}
input {
  width: 1.1em;
  height: 1.1em;
}
.status {
  min-height: 1.3em;
  font-size: 0.9em;
}
</style>
