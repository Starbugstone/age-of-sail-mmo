<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';
import { FirstVoyage, type Lesson } from './firstVoyage';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';

const props = defineProps<{ ship: Reading; docked: boolean; store: SoloStore; canvas: HTMLCanvasElement }>();
const voyage = new FirstVoyage(props.store);
const touch = matchMedia('(pointer: coarse)').matches;
const hint = shallowRef<{ lesson: Lesson; text: string }>();
const gestures = new AbortController();

function refresh() {
  const facts = { ship: props.ship, docked: props.docked, touch };
  voyage.observe(facts);
  const next = voyage.hint(facts);
  if (next?.lesson !== hint.value?.lesson) hint.value = next;
}
function learnt(lesson: Lesson) {
  voyage.learn(lesson);
  refresh();
}
function dismiss() {
  voyage.dismiss();
  hint.value = undefined;
}
watch(() => [props.ship, props.docked], refresh, { immediate: true });
onMounted(() => {
  const options = { signal: gestures.signal, passive: true };
  const looked = () => learnt('look');
  props.canvas.addEventListener('wheel', looked, options);
  let travel = 0;
  props.canvas.addEventListener('pointerdown', () => (travel = 0), options);
  props.canvas.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons && (travel += Math.abs(event.movementX)) > 40) looked();
    },
    options,
  );
  const steered = () => {
    if (props.ship.speed > 1) learnt('steer');
  };
  window.addEventListener('keydown', (e) => /^(Key[AD]|Arrow(Left|Right))$/.test(e.code) && steered(), options);
  window.addEventListener(
    'pointerdown',
    (e) => e.target instanceof Element && e.target.closest('[aria-label^="Steer "]') && steered(),
    options,
  );
});
onBeforeUnmount(() => gestures.abort());
</script>

<template>
  <p v-if="hint" :key="hint.lesson" class="voyage-hint" role="status" data-testid="voyage-hint">
    <span>{{ hint.text }}</span>
    <button type="button" aria-label="Hide sailing hints" @click="dismiss">×</button>
  </p>
</template>

<style scoped>
.voyage-hint {
  grid-row: 1;
  align-self: end;
  display: flex;
  align-items: center;
  gap: 0.3em;
  max-width: min(32em, 100%);
  margin: 0;
  padding: 0 0 0 0.95em;
  border-radius: 4px;
  background: var(--m-panel);
  box-shadow: var(--m-frame);
  color: var(--m-text);
  font: 500 0.95em/1.3 var(--m-sans);
  pointer-events: none;
}
.voyage-hint button {
  flex: none;
  width: 44px;
  height: 44px;
  border: 0;
  background: none;
  color: var(--m-title);
  font-size: 1.25em;
  cursor: pointer;
  pointer-events: auto;
}
@media (prefers-reduced-motion: no-preference) {
  .voyage-hint {
    animation: hint-in 0.18s ease-out;
  }
  @keyframes hint-in {
    from {
      opacity: 0;
      translate: 0 0.5em;
    }
  }
}
/* A short or very narrow screen keeps its room for the helm. */
@media (max-height: 599px), (max-width: 339px) {
  .voyage-hint {
    display: none;
  }
}
</style>
