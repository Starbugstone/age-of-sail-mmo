<script setup lang="ts">
/** The crisis board in a window of its own, opened by the captain from the helm, the quay or the market. */
import { onMounted, ref } from 'vue';
import CrisisBoard from './CrisisBoard.vue';
import type { CrisisPage } from './crisisRules';
import { stageName } from './crisisWords';

defineProps<{ page: CrisisPage; town: string; solo: boolean; nowMs: number; pennant: boolean }>();
const emit = defineEmits<{ close: []; course: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="m-window crisis-window" aria-label="Town in trouble" @close="emit('close')">
    <header>
      <h2>{{ stageName(page) }} in {{ town }}</h2>
      <button type="button" class="close" autofocus @click="dialog?.close()">Close</button>
    </header>
    <div class="m-paper m-sheet">
      <CrisisBoard :page="page" :town="town" :solo="solo" :now-ms="nowMs" :pennant="pennant" />
      <button type="button" class="chart" @click="emit('course')">Show on chart</button>
    </div>
  </dialog>
</template>

<style scoped>
.crisis-window {
  width: min(38rem, var(--safe-width) - 1rem);
}
.chart {
  min-height: 44px;
  margin-top: 1em;
  padding: 0 1.2em;
}
</style>
