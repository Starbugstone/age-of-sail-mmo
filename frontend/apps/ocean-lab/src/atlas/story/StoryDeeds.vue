<script setup lang="ts">
/** Decisions kept in the log: what was chosen, what happened and what it brought. */
import { dateline } from '../captainLog/logPages';
import type { Deed } from './outlook';
import StoryArt from './StoryArt.vue';

defineProps<{ deeds: Deed[] }>();
</script>

<template>
  <ol class="told">
    <li v-for="{ row, encounter, choice, end, came } in deeds" :key="row[0]">
      <StoryArt :name="encounter.art" />
      <span
        ><strong>{{ encounter.title }}</strong> <b>{{ choice.label }}</b> <span>{{ end.brief }}</span>
        <span class="came">{{ came || end.then?.task || 'Nothing changed.' }}</span>
        <small>{{ dateline({ at: row[3], near: row[4] }) }}</small></span
      >
    </li>
  </ol>
</template>

<style scoped>
.told {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  align-items: start;
  gap: 0.9em;
  padding: 0.6em 0;
  border-top: 1px dotted var(--rule);
}
li > span {
  display: grid;
}
strong {
  color: #5f2413;
  font: 600 1.06em var(--serif);
}
.came {
  color: #1d5a32;
  font-weight: 700;
}
small {
  color: var(--soft);
  font-size: 0.88em;
}
</style>
