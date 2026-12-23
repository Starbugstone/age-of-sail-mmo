<script setup lang="ts">
import { computed, onMounted, shallowRef, ref } from 'vue';
import { ago, describe, fetchMoves, reason, reasonLabel, type MovesAnswer } from './marketMoves';
import { towns } from './directory';
import type { Town } from './chart';

/**
 * The market moves feed inside the market window (online only): big orders and regional events
 * of the last day, read once when the tab opens. Watching goods stays in the HUD's Market moves.
 */
defineProps<{ showOnChart?: (town: Town) => void }>();
const feed = shallowRef<MovesAnswer | null>(null);
const error = ref('');
const byId = new Map(towns.map((t) => [t.id, t]));
const rows = computed(() =>
  (feed.value?.moves ?? []).map((m) => ({
    move: m,
    text: describe(m),
    when: ago(m.atMs, feed.value?.serverTimeMs ?? Date.now()),
    why: reasonLabel(reason(m, feed.value?.mine ?? null)),
    town: m.port ? byId.get(m.port) : undefined,
  })),
);
onMounted(async () => {
  try {
    feed.value = await fetchMoves(false);
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Market moves unavailable.';
  }
});
</script>
<template>
  <section class="moves" aria-label="Market moves">
    <p class="intro">Large orders and regional events of the last day.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!feed">Reading the feed…</p>
    <p v-else-if="!rows.length">No large orders or events in the last day.</p>
    <ul v-else>
      <li v-for="r in rows" :key="r.move.id" :class="{ flagged: r.why }">
        <span>{{ r.text }}</span>
        <small
          >{{ r.when }}<template v-if="r.why"> · {{ r.why }}</template></small
        >
        <button v-if="r.town && showOnChart" class="link" @click="showOnChart(r.town)">
          Show {{ r.town.name }} on the chart
        </button>
      </li>
    </ul>
  </section>
</template>
<style scoped>
.moves {
  overflow: auto;
  padding: 0.6em 1.15em 1em;
  min-height: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
.intro {
  color: var(--mist, var(--m-dim));
  margin: 0.2em 0 0.6em;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 1px;
}
li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.15em 0.8em;
  padding: 0.55em 0.2em;
  border-bottom: 1px solid var(--m-line);
}
li small {
  color: var(--mist, var(--m-dim));
  grid-column: 1;
}
li .link {
  grid-row: 1 / 3;
  grid-column: 2;
  align-self: center;
}
li.flagged {
  border-inline-start: 3px solid var(--brass, var(--m-brass));
  padding-inline-start: 0.6em;
}

.moves li .link {
  min-height: 44px;
  min-width: 0;
  padding: 0.45em 0.75em;
  border: 1px solid var(--brass-dim, var(--m-brass));
  border-radius: 0.35em;
  background: var(--m-deep);
  color: var(--brass, var(--m-brass));
  overflow-wrap: anywhere;
  cursor: pointer;
  touch-action: manipulation;
}
.link:focus-visible {
  outline: 2px solid var(--brass, var(--m-brass));
  outline-offset: 2px;
}
@container market (max-width: 36em) {
  li {
    grid-template-columns: minmax(0, 1fr);
  }
  li .link {
    grid-area: auto / 1;
    margin-top: 0.35em;
  }
}
</style>
