<script setup lang="ts">
/** What the commissions want of a captain who has just tied up. One tap hands the errand over or opens the page. */
import { UiIcon } from '@aos/ui';
import type { Callings } from './useCallings';

const props = defineProps<{ callings: Callings }>();
const emit = defineEmits<{ open: [] }>();
const { quay, sending } = props.callings;
function act() {
  if (quay.value?.kind === 'over') void props.callings.order({ action: 'finish' });
  else emit('open');
}
</script>

<template>
  <section v-if="quay" class="call warm" aria-label="Commissions" data-testid="work-call" :data-kind="quay.kind">
    <span class="mark" aria-hidden="true"><UiIcon name="log" /></span>
    <span class="words"
      ><strong>{{ quay.title }}</strong> <span>{{ quay.line }}</span></span
    >
    <button type="button" :disabled="sending" @click="act">{{ quay.act }}</button>
  </section>
</template>

<style scoped src="../story/call.css"></style>
