<script setup lang="ts">
/** What waits here, quietly: a mark at sea, somebody on the quay, a place worth a look. The captain opens it. */
import { computed } from 'vue';
import QuestSign from '../quest/QuestSign.vue';
import { quayName } from './quayName';
import { UiIcon } from '@aos/ui';
import { portRange } from '../portSearch';
import type { Call } from './useStories';

const props = defineProps<{ call: Call; quay?: boolean }>();
const emit = defineEmits<{ open: [call: Call] }>();
const act = computed(
  () => ({ meet: 'What is it?', sail: 'Sail there', sight: 'Look around', greeting: '' })[props.call.kind],
);
const line = computed(() => (props.call.rangeM === undefined ? props.call.line : portRange(props.call.rangeM)));
</script>

<template>
  <section class="call" :class="[call.kind, call.tone]" :aria-label="act || 'On the quay'" data-testid="story-call">
    <QuestSign v-if="call.mark" :mark="call.mark" />
    <span v-else class="mark" aria-hidden="true"><UiIcon :name="call.kind === 'sight' ? 'chart' : 'log'" /></span>
    <span class="words"
      ><strong v-if="call.title">{{ call.title }}</strong>
      <span v-if="line">{{ quay && call.kind === 'meet' ? quayName(call.id, line) : line }}</span></span
    >
    <button v-if="act" type="button" :disabled="call.kind === 'sight' && !!call.line" @click="emit('open', call)">
      {{ act }}
    </button>
  </section>
</template>

<style scoped src="./call.css"></style>
