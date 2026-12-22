<script setup lang="ts">
import type { PointOfInterestKind } from './pointsOfInterest';

/** One plain silhouette per kind of place, readable at 14 px in one ink. */
defineProps<{ kind: PointOfInterestKind }>();
const shapes: Record<PointOfInterestKind, string> = {
  lighthouse: 'M8.4 6h3.2l1 11H7.4ZM7.6 2.6h4.8v2.6H7.6ZM1.6 2.2l4.4 1v1.4l-4.4 1ZM18.4 2.2l-4.4 1v1.4l4.4 1Z',
  watchtower: 'M5.5 3h2v2h1.7V3h1.6v2h1.7V3h2v5h-1l1 9h-9l1-9h-1Z',
  fort: 'M2 5h3v2h2.6V5h4.8v2H15V5h3v12h-5.6v-3.2a2.4 2.4 0 0 0-4.8 0V17H2Z',
  temple: 'M10 2.5 18 7v1.6H2V7ZM3.5 9.8h2.2V15H3.5ZM8.9 9.8h2.2V15H8.9ZM14.3 9.8h2.2V15h-2.2ZM2 15.8h16v1.7H2Z',
  ruin: 'M3 5h3.4v10H3ZM8.3 8.6l3.4-1.8V15H8.3ZM13.6 11 17 9.4V15h-3.4ZM2 15.8h16v1.7H2Z',
  monastery: 'M9.2 1h1.6v1.6h1.6v1.5h-1.6v1.7L15 9.2V17h-3.6v-3.4H8.6V17H5V9.2l4.2-3.4V4.1H7.6V2.6h1.6Z',
  windmill:
    'M7.8 9.6h4.4l1.2 7.9H6.6ZM10 7.2l6.4-5 1.3 1.6L11.4 9l6 4.7-1.2 1.6L10 10.7l-6.2 4.6-1.2-1.6L8.6 9 2.3 3.8l1.3-1.6Z',
  tonnara: 'M1.5 5.5 6 8.6Q12.8 3 18.5 10 12.8 17 6 11.4l-4.5 3.1L3 10Z',
  'salt-pans': 'M2 15.5 6.6 7l3 5.3L12.4 6 18 15.5ZM2 16.4h16v1.3H2Z',
};
</script>
<template>
  <svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" :d="shapes[kind]" /></svg>
</template>
<style scoped>
svg {
  display: block;
  width: 1.05em;
  height: 1.05em;
}
</style>
