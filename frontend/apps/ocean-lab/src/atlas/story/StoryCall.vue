<script setup lang="ts">
/** What waits here, quietly: a mark at sea, somebody on the quay, a place worth a look. The captain opens it. */
import { computed } from 'vue';
import { UiIcon } from '@aos/ui';
import { portRange } from '../portSearch';
import type { Call } from './useStories';

const props = defineProps<{ call: Call }>();
const emit = defineEmits<{ open: [call: Call] }>();
const act = computed(
  () => ({ meet: 'Hear them out', sail: 'Steer for it', sight: 'Look around', greeting: '' })[props.call.kind],
);
const line = computed(() => (props.call.rangeM === undefined ? props.call.line : portRange(props.call.rangeM)));
</script>

<template>
  <section class="call" :class="[call.kind, call.tone]" :aria-label="act || 'On the quay'" data-testid="story-call">
    <span class="mark" aria-hidden="true"><UiIcon :name="call.kind === 'sight' ? 'chart' : 'log'" /></span>
    <span class="words"
      ><strong v-if="call.title">{{ call.title }}</strong> <span v-if="line">{{ line }}</span></span
    >
    <button v-if="act" type="button" :disabled="call.kind === 'sight' && !!call.line" @click="emit('open', call)">
      {{ act }}
    </button>
  </section>
</template>

<style scoped>
.call {
  display: flex;
  align-items: center;
  gap: 0.7em;
  box-sizing: border-box;
  width: fit-content;
  max-width: 100%;
  margin: 0 auto 8px;
  padding: 7px 8px 7px 12px;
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
.mark {
  flex: none;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 47% 53% 50% 50% / 52% 48% 53% 47%;
  background: radial-gradient(circle at 36% 30%, #c65540, #8c2716 58%, #651a0e);
  color: #f8d9c8;
}
.mark :deep(svg) {
  width: 18px;
  height: 18px;
}
.warm .mark {
  background: radial-gradient(circle at 36% 30%, #6fa36f, #2f6440 58%, #1d4a2c);
}
.cold .mark {
  background: radial-gradient(circle at 36% 30%, #7d8b96, #46535d 58%, #2f3a42);
}
.words {
  display: grid;
  min-width: 0;
}
.greeting .words {
  max-width: 34em;
  padding-right: 0.5em;
  font: italic 15px/1.35 var(--m-serif, Georgia, serif);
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
button:disabled {
  border-color: #7a532066;
  background: none;
  color: #5b452c;
  cursor: default;
}
@media (max-width: 480px) {
  .call {
    gap: 0.5em;
    padding: 5px 6px 5px 9px;
    font-size: 13px;
  }
  .call:not(.greeting) strong {
    font-size: 15px;
  }
  button {
    padding: 0 0.7em;
  }
}
button:focus-visible {
  outline: 2px solid #14565c;
  outline-offset: 2px;
}
</style>
