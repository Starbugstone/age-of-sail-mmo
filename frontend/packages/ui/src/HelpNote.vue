<script setup lang="ts">
/** Help behind a "?": the rule in full for the captain who asks, out of the way of the one who knows. */
import UiIcon from './UiIcon.vue';
defineProps<{ about: string }>();
</script>

<template>
  <details class="help-note">
    <summary :aria-label="'Help: ' + about" :title="about"><UiIcon name="help" /></summary>
    <div class="m-paper"><slot /></div>
  </details>
</template>

<style scoped>
.help-note[open] {
  flex-basis: 100%;
}
summary {
  --icon: 20px;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: 32px;
  height: 32px;
  border: 1px solid var(--m-brass);
  border-radius: 50%;
  background: var(--m-raised);
  color: var(--m-title);
  list-style: none;
  cursor: pointer;
}
summary::-webkit-details-marker {
  display: none;
}
.help-note[open] summary,
summary:hover {
  background: var(--m-gold);
  color: var(--m-ink);
}
summary:focus-visible {
  outline: 2px solid var(--m-focus);
  outline-offset: 2px;
}
.m-paper {
  margin-top: 0.5em;
  padding: 0.7em 0.9em;
  border-radius: 3px;
}
.m-paper :slotted(p) {
  margin: 0 0 0.5em;
}
.m-paper :slotted(p:last-child) {
  margin: 0;
}
@media (pointer: coarse) {
  summary {
    width: 44px;
    height: 44px;
  }
}
</style>
