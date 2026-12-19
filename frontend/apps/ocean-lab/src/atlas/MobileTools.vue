<script setup lang="ts">
defineProps<{ docked: boolean; contacts: number; pirates: number }>();
defineEmits<{ chart: []; cargo: []; ships: [] }>();
</script>

<template>
  <nav class="sea-tools" aria-label="Ship controls">
    <button type="button" class="shortcut" @click="$emit('chart')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 5 9 2l6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17m6-14v17" />
      </svg>
      Chart
    </button>
    <button type="button" class="shortcut" aria-haspopup="dialog" @click="$emit('cargo')">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m2 7 10-5 10 5v10l-10 5-10-5ZM2 7l10 5 10-5M12 12v10M7 4.5l10 5v4" />
      </svg>
      Cargo
    </button>
    <button
      v-if="!docked"
      type="button"
      class="shortcut"
      :aria-label="'Ships in sight · ' + contacts + (pirates ? ' · Pirates ' + pirates : '')"
      aria-haspopup="dialog"
      @click="$emit('ships')"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2v15M12 3 4 14h8m3-9 5 9h-5ZM2 17h20l-4 5H6Z" />
      </svg>
      Ships · {{ contacts }}
      <span v-if="pirates" class="flag" title="Pirates in sight">!</span>
    </button>
    <slot />
  </nav>
</template>
