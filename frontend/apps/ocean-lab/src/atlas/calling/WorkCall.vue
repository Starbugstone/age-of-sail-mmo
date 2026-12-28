<script setup lang="ts">
/** What the commissions want of a captain who has just tied up. One tap hands the errand over or opens the page. */
import { ref, watch } from 'vue';
import QuestSign from '../quest/QuestSign.vue';
import { UiIcon } from '@aos/ui';
import type { Callings } from './useCallings';

const props = defineProps<{ callings: Callings }>();
const emit = defineEmits<{ open: [] }>();
const { quay, sending, giver } = props.callings;
const handing = ref(false);
/** Why the last tap did not hand it over. */
const failed = ref('');
async function act() {
  if (sending.value) return;
  const call = quay.value;
  if (call?.kind !== 'over') return emit('open');
  failed.value = '';
  handing.value = true;
  if (!(await props.callings.order(call.order))) failed.value = props.callings.failure.value;
  handing.value = false;
}
defineExpose({ act });
watch(
  () => quay.value?.kind,
  () => (failed.value = ''),
);
</script>

<template>
  <section v-if="quay" class="call warm" aria-label="Commissions" data-testid="work-call" :data-kind="quay.kind">
    <QuestSign v-if="giver" :mark="giver.mark" />
    <span v-else class="mark" aria-hidden="true"><UiIcon name="log" /></span>
    <span class="words"
      ><strong>{{ quay.title }}</strong> <span v-if="failed" role="alert" class="failed">{{ failed }}</span><span v-else
        ><template v-if="giver?.mark === 'return'">{{ giver.who }} · </template>{{ quay.line }}</span
      ></span
    >
    <button type="button" :disabled="sending" @click="act">
      {{ handing ? 'One moment…' : failed ? 'Try again' : quay.act }}
    </button>
  </section>
</template>

<style scoped src="../story/call.css"></style>
<style scoped>
.failed {
  color: #8a1f12;
  font-weight: 600;
}
</style>
