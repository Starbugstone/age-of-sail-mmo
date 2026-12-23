<script setup lang="ts">
/**
 * Takes over the opening screen of index.html, which owns its styles. The bar runs on the compositor,
 * so it keeps moving while the world is built, and picks up where the page's own bar stood.
 */
import { UiIcon } from '@aos/ui';

const props = defineProps<{ failed?: boolean; resumed?: boolean }>();
const tips = [
  'Point the bow away from the striped sector of the compass. No sail draws there.',
  'A town pays most for what it does not make. The market book remembers every price you have seen.',
  'Merchants just out of port bring fresh prices. Hail one to hear them.',
  'Cast your nets where the birds are working: the shoal is up, and the catch is better.',
  'Reef early. A brig under full sail in a gale is slower, not braver.',
  'The pilot tacks for you. Click the sea to mark a course and mind the shoals yourself.',
  'Food ships are welcome where the stores run low. The harbour master knows where.',
  'Every captain of your fleet shares one standing with the merchants and the pirates.',
];
const tip = tips[Math.floor(Math.random() * tips.length)];
const logo = `${import.meta.env.BASE_URL}assets/brand/maestrale.webp`;
const begun = props.resumed ? 0 : -Math.round(performance.now());
</script>

<template>
  <div class="loading splash">
    <img :src="logo" width="960" height="640" alt="Maestrale" />
    <div v-if="!failed" class="splash-bar" aria-hidden="true"><i :style="{ animationDelay: begun + 'ms' }"></i></div>
    <div role="status" class="splash-word"><slot /></div>
    <slot name="action" />
    <p v-if="!failed" class="splash-tip"><UiIcon name="helm" />{{ tip }}</p>
  </div>
</template>

<style scoped>
.loading {
  z-index: 14;
}
.loading :deep(button) {
  min-height: 46px;
  padding: 0 24px;
  border: 1px solid #ffe9b4;
  border-radius: 6px;
  background: var(--m-gold);
  color: var(--m-ink);
  font: 700 16px var(--m-sans);
  cursor: pointer;
  pointer-events: auto;
}
.ui-icon {
  --icon: 20px;
  color: #f5d797;
}
</style>
