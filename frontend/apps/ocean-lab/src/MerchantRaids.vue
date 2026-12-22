<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { piracy, type MerchantAction, type MerchantOption } from '@aos/trade-lab';
import { bearingLabel } from '@aos/ui';
import { vectorToHeading } from '@aos/contracts';
import type { LabState } from './state';
import type { LabHandle } from './lab';
import { OFFLINE_ONLY } from './command';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null; targetId?: string }>();
const emit = defineEmits<{ close: [] }>();
const s = props.state;
const trade = computed(() => s.trade!);
const targets = computed(() => trade.value.piracy.targets);
const selected = ref<string | undefined>(
  props.targetId ?? s.ship.followingMerchant ?? [...targets.value].sort((a, b) => a.rangeM - b.rangeM)[0]?.id,
);
const target = computed(() => targets.value.find((t) => t.id === selected.value));
const bearing = computed(() => {
  const pos = target.value?.pos;
  return pos && bearingLabel(vectorToHeading(pos.x - s.ship.pos.x, pos.z - s.ship.pos.z));
});
const result = ref('');
const trading = ref(false);
const order = ref<{ id: number; action: MerchantAction }>();
const option = (action: MerchantAction) => target.value?.options.find((o) => o.action === action);
const pending = computed(() => order.value && option(order.value.action));
const tradeOptions = computed(() =>
  target.value?.options.filter(({ action }) => action === 'buy' || action === 'sell'),
);
const rangeReason = computed(() => {
  const choices = target.value?.options;
  return choices?.every((o) => o.reason === choices[0]?.reason) ? choices[0]?.reason : '';
});
const unavailable = computed(() => {
  if (rangeReason.value) return [];
  const reasons = new Set<string>();
  for (const { action, reason } of target.value?.options ?? []) {
    if (action !== 'buy' && action !== 'sell' && reason) reasons.add(reason);
  }
  return [...reasons];
});
const canFollow = computed(
  () => !trade.value.docked && !s.ship.anchor && !trade.value.fishing.cast && !trade.value.patrol.battle,
);

// A fresh hail of the same hull should also start at the choice of orders.
watch([selected, () => props.targetId && s.ui.contact], () => {
  reset();
  result.value = '';
});
watch(
  () => pending.value?.reason,
  (reason) => {
    if (reason) {
      order.value = undefined;
      result.value = reason;
    }
  },
);
function reset() {
  order.value = undefined;
  trading.value = false;
}
function choose(action: MerchantAction | 'trade') {
  result.value = '';
  if (action === 'trade') trading.value = true;
  else order.value = { action, id: trade.value.patrol.nextId };
}
function commit(choice: MerchantOption) {
  const t = target.value;
  if (!t || choice.reason) return;
  const response = props.lab()?.merchantAction(t.id, choice.action, order.value?.id ?? trade.value.patrol.nextId);
  order.value = undefined;
  if (response) result.value = response.ok ? response.message : response.reason;
}
</script>
<template>
  <section class="raids" :aria-label="targetId ? 'Hail ' + target?.name : 'Merchant raids'">
    <header>
      <h1>{{ targetId ? target?.name : 'Merchant ships' }}</h1>
      <button type="button" aria-label="Close merchant orders" @click="emit('close')">×</button>
    </header>
    <p v-if="!trade.features.piracy" class="notice">{{ OFFLINE_ONLY }}</p>
    <p v-else-if="!target">No merchant in sight.</p>
    <template v-else>
      <select v-if="!targetId" v-model="selected" aria-label="NPC merchant">
        <option v-for="m in targets" :key="m.id" :value="m.id">{{ m.name }} · {{ Math.ceil(m.rangeM) }} m</option>
      </select>
      <p class="bearing">
        {{ target.hull === 'lateen-coaster' ? 'Coaster' : 'Three-masted trader' }} · {{ bearing }} ·
        {{ Math.ceil(target.rangeM) }} m
      </p>
      <p>{{ trade.piracy.faction }} · Reputation {{ trade.piracy.reputation }}</p>
      <p v-if="rangeReason" class="notice">{{ rangeReason }}</p>
      <template v-if="pending">
        <p class="terms">
          <strong>{{ pending.label }} {{ target.name }} now?</strong><br />{{ pending.terms }}
        </p>
        <p
          v-if="
            pending.action !== 'bribe' &&
            trade.piracy.faction !== 'Pirates' &&
            trade.piracy.reputation - (pending.action === 'attack' ? piracy.penalty : piracy.menace.penalty) <=
              -piracy.member
          "
        >
          This makes you a pirate.
        </p>
        <div class="actions">
          <button type="button" @click="reset">Cancel</button>
          <button type="button" class="commit" :disabled="!!pending.reason" @click="commit(pending)">
            Confirm {{ pending.action }}
          </button>
        </div>
      </template>
      <template v-else-if="trading">
        <p class="terms">
          {{ trade.wallet.text }} · Wine aboard {{ trade.hold.items.find((i) => i.commodityId === 'wine')?.units ?? 0 }}
        </p>
        <div class="offers">
          <button
            v-for="offer in tradeOptions"
            :key="offer.action"
            type="button"
            :disabled="!!offer.reason"
            @click="commit(offer)"
          >
            <strong>{{ offer.label }}</strong> · {{ offer.terms }}
            <small v-if="offer.reason && !rangeReason">{{ offer.reason }}</small>
          </button>
          <button type="button" @click="reset">Back</button>
        </div>
      </template>
      <template v-else>
        <div class="actions">
          <button type="button" class="hostile" :disabled="!!option('attack')?.reason" @click="choose('attack')">
            Attack
          </button>
          <button type="button" @click="choose('trade')">Trade</button>
          <button type="button" :disabled="!!option('menace')?.reason" @click="choose('menace')">Menace</button>
          <button type="button" :disabled="!!option('bribe')?.reason" @click="choose('bribe')">Bribe</button>
        </div>
        <p v-for="reason in unavailable" :key="reason" class="notice">{{ reason }}</p>
        <button
          v-if="s.ship.followingMerchant === target.id"
          type="button"
          class="follow"
          @click="lab()?.followMerchant(null)"
        >
          Stop following
        </button>
        <button
          v-else-if="target.rangeM > piracy.rangeM && canFollow"
          type="button"
          class="follow"
          @click="lab()?.followMerchant(target.id)"
        >
          Follow at full sail
        </button>
      </template>
      <p role="status" class="notice">{{ result }}</p>
    </template>
    <slot />
  </section>
</template>
<style scoped>
.raids {
  font-variant-numeric: tabular-nums;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6em;
}
h1 {
  margin: 0;
  color: var(--hud-gold);
  font:
    600 1.24em/1.2 Georgia,
    serif;
}
p {
  margin: 0.35em 0;
}
p:empty {
  margin: 0;
}
.bearing {
  color: #b7dadd;
}
button,
select {
  min-height: 38px;
  min-width: 38px;
}
select {
  display: block;
  width: 100%;
  margin-top: 0.3em;
  border: 1px solid var(--hud-border);
  border-radius: 0.3em;
  background: #101d25;
  color: var(--hud-ink);
  font: inherit;
}
.terms {
  border-block: 1px solid #b996617f;
  padding-block: 0.45em;
}
.actions,
.offers {
  display: grid;
  gap: 0.4em;
  margin-top: 0.65em;
}
.actions {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.offers small {
  display: block;
}
.follow {
  margin-top: 0.4em;
  width: 100%;
}
.commit:enabled {
  color: #291308;
  background: #ffcd8b;
}
.hostile:enabled {
  color: #ffd2be;
  border-color: #df896c;
}
.notice {
  color: var(--hud-gold);
  font-weight: 600;
}
</style>
