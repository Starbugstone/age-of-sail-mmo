<script setup lang="ts">
/** The action bar on a wide screen: the ways off the helm, each with its key. A new one is an ActionSlot. */
import { ActionSlot } from '@aos/ui';
defineProps<{
  docked: boolean;
  contacts: number;
  pirates: number;
  shipsLabel: string;
  officers: string;
  /** What waits in the log. */
  work: string;
}>();
defineEmits<{ menu: []; cargo: []; ships: []; book: []; log: []; officers: [] }>();
</script>

<template>
  <nav class="sea-bar plaque" aria-label="Ship controls">
    <slot></slot>
    <ActionSlot
      icon="cargo"
      label="Cargo"
      hotkey="I"
      aria-label="Cargo"
      aria-haspopup="dialog"
      @click="$emit('cargo')"
    />
    <ActionSlot
      v-if="!docked"
      icon="ships"
      label="Ships"
      hotkey="N"
      :count="contacts"
      :alarm="pirates ? '☠ ' + pirates : undefined"
      :aria-label="shipsLabel"
      :title="shipsLabel"
      aria-haspopup="dialog"
      @click="$emit('ships')"
    />
    <ActionSlot
      icon="book"
      label="Book"
      hotkey="B"
      aria-label="Market book"
      title="Market book"
      aria-haspopup="dialog"
      data-testid="open-book"
      @click="$emit('book')"
    />
    <ActionSlot
      icon="log"
      label="Log"
      hotkey="L"
      :alarm="work ? '!' : undefined"
      :aria-label="'Captain’s log' + (work && ' · ' + work)"
      :title="work || 'Captain’s log'"
      aria-haspopup="dialog"
      @click="$emit('log')"
    />
    <ActionSlot
      icon="crew"
      label="Officers"
      hotkey="P"
      :alarm="officers ? '!' : undefined"
      :aria-label="'Officers' + (officers && ' · ' + officers)"
      :title="officers || 'Officers'"
      aria-haspopup="dialog"
      @click="$emit('officers')"
    />
    <ActionSlot icon="helm" label="Menu" aria-label="Sailing menu" aria-haspopup="dialog" @click="$emit('menu')" />
  </nav>
</template>

<style scoped>
.sea-bar {
  right: 1em;
  bottom: 1em;
  display: flex;
  gap: 8px;
  padding: 10px;
}
/* Between the helm and the edge there is room for two columns. */
@media (max-width: 1180px) {
  .sea-bar {
    display: grid;
    grid-template-columns: auto auto;
  }
}
</style>
