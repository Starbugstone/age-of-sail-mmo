<script setup lang="ts">
/** A chart pin's picture: the good's cargo icon, or the ink glyph of a plain mark (chartPins.ts). */
defineProps<{ icon: string; good?: string | null }>();
</script>
<template>
  <svg v-if="good" class="cargo" aria-hidden="true" viewBox="0 0 64 64">
    <use :href="'./assets/cargo.svg#' + good" />
  </svg>
  <svg
    v-else
    class="glyph"
    aria-hidden="true"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2.2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <template v-if="icon === 'alert'">
      <path stroke-width="3.4" d="M12 4v9.5" />
      <circle cx="12" cy="19.2" r="1.9" fill="currentColor" stroke="none" />
    </template>
    <path
      v-else-if="icon === 'star'"
      fill="currentColor"
      stroke-width="1.4"
      d="m12 2.8 2.8 5.9 6.5.8-4.8 4.5 1.3 6.4L12 17.2l-5.8 3.2 1.3-6.4L2.7 9.5l6.5-.8z"
    />
    <template v-else-if="icon === 'coin'">
      <ellipse cx="12" cy="7" rx="7" ry="3" />
      <path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" />
    </template>
    <template v-else-if="icon === 'anchor'">
      <circle cx="12" cy="4.8" r="2.1" />
      <path d="M12 7v13.5M8 10.5h8M4.5 13.5a7.5 7 0 0 0 15 0" />
    </template>
    <template v-else-if="icon === 'compass'">
      <circle cx="12" cy="12" r="9.2" stroke-width="1.6" />
      <path fill="currentColor" stroke-width="1" d="m12 4.2 1.9 5.9 5.9 1.9-5.9 1.9-1.9 5.9-1.9-5.9L4.2 12l5.9-1.9z" />
    </template>
    <path v-else-if="icon === 'hazard'" stroke-width="3.4" d="m6 6 12 12M18 6 6 18" />
    <g v-else-if="icon === 'spyglass'" fill="currentColor" stroke-width="1" transform="rotate(-35 12 12)">
      <rect x="1.5" y="8.6" width="8.5" height="6.8" rx="1" />
      <rect x="10" y="9.6" width="6.5" height="4.8" />
      <rect x="16.5" y="10.5" width="6" height="3" />
    </g>
    <template v-else>
      <path
        fill="currentColor"
        stroke-width="1.2"
        d="M12 2.2a6.3 6.3 0 0 0-6.3 6.3c0 4.6 6.3 13.3 6.3 13.3s6.3-8.7 6.3-13.3A6.3 6.3 0 0 0 12 2.2Z"
      />
      <circle class="eye" cx="12" cy="8.4" r="2.3" stroke="none" />
    </template>
  </svg>
</template>
<style scoped>
svg {
  display: block;
  width: 100%;
  height: 100%;
}
/* The pin's eye shows the face behind it. */
.eye {
  fill: var(--pin-face, #f7ebd0);
}
</style>
