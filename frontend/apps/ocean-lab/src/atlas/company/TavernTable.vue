<script setup lang="ts">
/** The table by the tavern window: officers who wait in this port, and the way to the wardroom. */
import { computed } from 'vue';
import LogInk from '../captainLog/LogInk.vue';
import { officers, type Company, type OfficerId } from './companyRules';
import OfficerFace from './OfficerFace.vue';

const props = defineProps<{ company: Company; port: string }>();
defineEmits<{ talk: [OfficerId] }>();
const waiting = computed(() =>
  officers.filter((o) => o.taverns.includes(props.port) && !props.company.crew.includes(o.id)),
);
</script>

<template>
  <ul v-if="waiting.length" class="table" data-testid="tavern-officers">
    <li v-for="o in waiting" :key="o.id">
      <LogInk />
      <OfficerFace :id="o.id" class="face" />
      <div>
        <strong>{{ o.name }}, {{ o.post.toLowerCase() }}</strong>
        <p>“{{ o.lines.found }}”</p>
        <button type="button" aria-haspopup="dialog" @click="$emit('talk', o.id)">Hear the terms</button>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.table {
  display: grid;
  gap: 0.8em;
  margin: 0 0 1em;
  padding: 0 0 1em;
  border-bottom: 1px solid #7a532059;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: 5.4rem minmax(0, 1fr);
  align-items: center;
  gap: 1em;
}
p {
  margin: 0.2em 0 0.5em;
  font: italic 1.08em/1.4 var(--m-serif, Georgia, serif);
}
</style>
