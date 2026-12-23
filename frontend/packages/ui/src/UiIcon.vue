<script setup lang="ts">
import { computed } from 'vue';
import { icons, type Icon, type IconName } from './icons';

const props = defineProps<{ name: IconName }>();
const icon = computed<Icon>(() => icons[props.name]);
</script>

<template>
  <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path v-if="icon.tone" class="tone" :d="icon.tone" />
    <path v-if="icon.solid" class="solid" :d="icon.solid" />
    <path v-if="icon.line" class="line" :d="icon.line" />
  </svg>
</template>

<style scoped>
.ui-icon {
  display: block;
  flex: none;
  width: var(--icon, 1.5em);
  height: var(--icon, 1.5em);
  overflow: visible;
}
.solid,
.tone {
  fill: currentColor;
}
.tone {
  opacity: 0.3;
}
.line {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
