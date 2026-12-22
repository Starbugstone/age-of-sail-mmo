<script setup lang="ts">
import { computed } from 'vue';
import PinToggle from './PinToggle.vue';
import type { PinNotice } from './chartPins';
import { towns } from './directory';

/** The pin button to put beside a town named by its id, such as a port in a report or a passage. */
const props = defineProps<{
  id: string;
  tone?: 'paper' | 'dark';
}>();
const emit = defineEmits<{ notice: [PinNotice] }>();
const town = computed(() => towns.find((t) => t.id === props.id));
</script>
<template>
  <PinToggle v-if="town" class="town-pin" :town="town" :tone="tone ?? 'dark'" @notice="emit('notice', $event)" />
</template>
<style scoped>
.town-pin {
  display: inline-grid;
  /* Some notices let clicks through to the sea. This button never does. */
  pointer-events: auto;
  margin: 0 0.15em 0 0.35em;
  vertical-align: middle;
}
</style>
