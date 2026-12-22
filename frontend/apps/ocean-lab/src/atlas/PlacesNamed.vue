<script setup lang="ts">
import { computed } from 'vue';
import TownPin from './TownPin.vue';
import { towns } from './directory';

/** The ports a report, a rumour or a captain spoke of, each with its pin button. */
const props = defineProps<{ ids: readonly string[]; tone?: 'paper' | 'dark' }>();
const places = computed(() => [...new Set(props.ids)].flatMap((id) => towns.find((t) => t.id === id) ?? []));
</script>
<template>
  <p v-if="places.length" class="places">
    <span>Ports named</span>
    <span v-for="t in places" :key="t.id" class="place"
      ><b>{{ t.name }}</b
      ><TownPin :id="t.id" :tone="tone"
    /></span>
  </p>
</template>
<style scoped>
.places {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35em 0.8em;
  margin: 0.4em 0;
  font-size: 0.92em;
}
.place {
  display: inline-flex;
  align-items: center;
}
</style>
