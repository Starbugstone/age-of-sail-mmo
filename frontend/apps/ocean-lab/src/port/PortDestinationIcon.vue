<script setup lang="ts">
import type { Stop } from './paths';
defineProps<{ id: Stop['id'] }>();
const paths = {
  market: 'M3 10v11h18V10M2 9l2-6h16l2 6c0 3-4 3-5 0-1 3-4 3-5 0-1 3-4 3-5 0-1 3-5 3-5 0Zm6 12v-6h5v6m4-6h1',
  inventory: 'M2 9l10-6 10 6v12H2ZM6 21V11h12v10m-12-7h12M6 17h12',
  chapel: 'M12 1v6m-2-4h4m-9 9 7-6 7 6M6 11v10h12V11m-8 10v-5a2 2 0 014 0v5',
  tavern: 'M5 8h12v13H5Zm12 2h2a3 3 0 010 6h-2M5 8C1 7 3 2 7 4c1-3 6-3 7 0 4-2 6 3 3 4M9 12v5m4-5v5',
  shipyard: 'M4 20 16 8m-7-2 4-4 8 8-4 4ZM2 22h7m5-4 4 4m-4-4 4-4 4 4-4 4',
  board: 'M12 2v15M12 3 4 14h8m3-9 5 9h-5ZM2 17h20l-4 5H6Z',
};
</script>
<template>
  <svg
    class="destination-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[id]" />
  </svg>
</template>
<style scoped>
.destination-icon {
  display: none;
}
</style>
