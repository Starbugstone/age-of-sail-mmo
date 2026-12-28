<script setup lang="ts">
/** A town in trouble, said where the captain is: beside the helm, on its quay and in its market. */
import CrisisSign from './CrisisSign.vue';
import type { CrisisPage } from './crisisRules';
import { crisisLine } from './crisisStory';
import { stageName } from './crisisWords';

/** `here`: the captain stands in that town. */
defineProps<{ page: CrisisPage; town: string; solo: boolean; nowMs: number; here?: boolean }>();
defineEmits<{ open: [] }>();
</script>

<template>
  <section class="crisis-call" :data-stage="page.stage" aria-label="Town in trouble" data-testid="crisis-call">
    <CrisisSign :stage="page.stage" />
    <div class="words">
      <strong>{{ stageName(page) }} in {{ town }}</strong>
      <span>{{ crisisLine(page, nowMs, here) }}</span>
      {{ ' ' }}<small v-if="solo">Your solo world.</small>
    </div>
    <button type="button" aria-haspopup="dialog" @click="$emit('open')">Details</button>
  </section>
</template>

<style scoped>
.crisis-call {
  --stripe: #f4c430;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3em 0.7em;
  box-sizing: border-box;
  width: fit-content;
  max-width: 100%;
  margin: 0 auto 8px;
  padding: 7px 8px 7px 14px;
  border-left: 7px solid var(--stripe);
  border-radius: 3px;
  background:
    radial-gradient(120% 120% at 50% 50%, transparent 62%, #6e4a1c52),
    var(--m-paper-tile, none) #efe0bd;
  box-shadow:
    inset 0 0 0 1px #fff3cf99,
    0 0 0 1px #59401f,
    0 4px 16px #0008;
  color: #2a1c10;
  font: 14.5px/1.3 var(--m-sans, system-ui, sans-serif);
  text-align: left;
  pointer-events: auto;
}
.crisis-call[data-stage='peak'] {
  --stripe: #c8321f;
}
.crisis-call[data-stage='better'] {
  --stripe: #2f8a4c;
}
.crisis-call[data-stage='worse'] {
  --stripe: #6d5a86;
}
.words {
  flex: 1 1 15em;
  min-width: 0;
}
.words strong {
  display: block;
}
small {
  color: #6b4f2c;
  font-size: 13px;
  white-space: nowrap;
}
strong {
  color: #5f2413;
  font: 600 16.5px/1.2 var(--m-serif, Georgia, serif);
}
button {
  flex: none;
  min-height: 44px;
  margin-left: auto;
  padding: 0 1em;
  border: 1px solid #a87632;
  border-radius: 6px;
  background: linear-gradient(180deg, #ffe9b4, #eec475 48%, #d49d48);
  color: #2a1c10;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
}
button:focus-visible {
  outline: 2px solid #14565c;
  outline-offset: 2px;
}
@media (max-width: 480px) {
  .crisis-call {
    flex-wrap: nowrap;
    gap: 0.5em;
    padding: 5px 6px 5px 9px;
    font-size: 14px;
  }
  strong {
    font-size: 15px;
  }
  button {
    padding: 0 0.7em;
  }
}
</style>
