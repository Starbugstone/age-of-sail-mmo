<script setup lang="ts">
import { computed, ref } from 'vue';
import { contractPay, formatMoney, type TradeLabSnapshot } from '@aos/trade-lab';
import type { LabHandle } from './lab';

const props = defineProps<{ trade: TradeLabSnapshot; lab: () => LabHandle | null }>();
const emit = defineEmits<{ paid: [] }>();
const refusal = ref('');
const amount = computed(() => {
  const { active, bonus, canClaim } = props.trade.contracts;
  const lab = props.lab();
  return canClaim && active && lab
    ? formatMoney(contractPay(active.kind, bonus, active.premium), lab.tradeData.currency)
    : '';
});

function claim() {
  const result = props.lab()?.contract({ action: 'deliver', id: props.trade.contracts.nextId });
  if (!result) return;
  if (result.ok) emit('paid');
  else refusal.value = result.reason;
}
</script>
<template>
  <div v-if="amount" class="claim">
    <button type="button" @click="claim">Claim reward · {{ amount }}</button>
    <p v-if="refusal" role="alert">{{ refusal }}</p>
  </div>
</template>
<style scoped>
.claim button {
  width: 100%;
  min-height: 44px;
  padding: 0.55em 0.9em;
  color: #fff4d8;
  background: #144954;
  border-color: #b28c4c;
  font-weight: 650;
}
.claim p {
  margin: 0.45em 0;
  font-weight: 600;
}
</style>
