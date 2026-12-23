<script setup lang="ts">
/** One square of the action bar: an icon, its name, its key and how many things wait behind it. */
import UiIcon from './UiIcon.vue';
import type { IconName } from './icons';
defineProps<{ icon: IconName; label: string; hotkey?: string; count?: number; alarm?: string }>();
</script>

<template>
  <button type="button" class="action-slot" :aria-keyshortcuts="hotkey">
    <UiIcon :name="icon" />
    <span class="name">{{ label }}</span>
    <span v-if="count" class="count" aria-hidden="true">{{ count }}</span>
    <span v-if="alarm" class="alarm" aria-hidden="true">{{ alarm }}</span>
    <kbd v-if="hotkey" class="m-key" aria-hidden="true">{{ hotkey }}</kbd>
  </button>
</template>

<style scoped>
.action-slot {
  --icon: 28px;
  position: relative;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 2px;
  box-sizing: border-box;
  width: 60px;
  height: 60px;
  padding: 4px 2px 3px;
  border: 1px solid #7d5c2c;
  border-radius: 7px;
  background: radial-gradient(circle at 50% 28%, #35535d, #1a2d36 60%, #101d24);
  box-shadow:
    inset 0 0 0 1px #0b0603,
    inset 0 1px 0 1px #ffffff1f;
  color: #f5d797;
  cursor: pointer;
  touch-action: manipulation;
  user-select: none;
  transition:
    transform var(--m-quick),
    filter var(--m-quick);
}
.action-slot:focus-visible {
  outline: 2px solid var(--m-focus);
  outline-offset: 2px;
}
@media (hover: hover) {
  .action-slot:hover:enabled {
    border-color: #ffe9b4;
    filter: brightness(1.22);
    transform: translateY(-2px);
  }
}
.action-slot:active:enabled {
  transform: translateY(1px);
  filter: brightness(0.88);
}
.action-slot:disabled {
  opacity: 0.5;
  cursor: default;
}
.name {
  max-width: 100%;
  overflow: hidden;
  color: #f8ecd3;
  font: 700 11.5px/1.15 var(--m-sans);
  white-space: nowrap;
  text-overflow: ellipsis;
}
.m-key {
  position: absolute;
  top: -7px;
  left: -5px;
}
.count,
.alarm {
  position: absolute;
  top: -7px;
  right: -5px;
  min-width: 1.15em;
  padding: 0.12em 0.32em;
  border: 1px solid #0b0603;
  border-radius: 1em;
  background: #f5d797;
  color: #2a1c10;
  font: 700 11.5px/1.2 var(--m-sans);
  text-align: center;
}
.alarm {
  top: auto;
  bottom: 16px;
  background: #a5301f;
  color: #fff3e2;
}
@media (prefers-reduced-motion: reduce) {
  .action-slot {
    transition: none;
  }
}
</style>
