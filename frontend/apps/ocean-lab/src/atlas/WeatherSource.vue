<script setup lang="ts">
defineProps<{ online: boolean; source: string; stale: boolean }>();
</script>
<template>
  <small v-if="online && (source === 'met-norway' || source === 'open-meteo')">
    {{ source === 'met-norway' ? 'MET Norway' : 'Open-Meteo.com' }} ·
    <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> ·
    {{ stale ? 'Stale blend' : 'Interpolated wind' }}
  </small>
  <small v-else>{{
    online ? (source === 'fallback' ? 'Fallback weather' : 'Regional weather') : 'Solo · simulated wind'
  }}</small>
</template>
<style scoped>
small,
a {
  color: var(--m-dim);
}
</style>
