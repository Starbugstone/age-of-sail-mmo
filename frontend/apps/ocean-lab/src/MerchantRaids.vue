<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { piracy } from '@aos/trade-lab';
import { bearingLabel } from '@aos/ui';
import { vectorToHeading } from '@aos/contracts';
import type { LabState } from './state';
import type { LabHandle } from './lab';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const emit = defineEmits<{ close: [] }>();
const s = props.state;
const trade = computed(() => s.trade!);
const targets = computed(() => trade.value.piracy.targets);
const selected = ref(s.ship.followingMerchant ?? [...targets.value].sort((a, b) => a.rangeM - b.rangeM)[0]?.id);
const target = computed(() => targets.value.find((t) => t.id === selected.value));
const bearing = computed(() => {
  const pos = target.value?.pos;
  return pos && bearingLabel(vectorToHeading(pos.x - s.ship.pos.x, pos.z - s.ship.pos.z));
});
const result = ref('');
const order = ref<number | null>(null);
watch(selected, () => {
  order.value = null;
  result.value = '';
});
watch(
  () => target.value?.reason,
  (reason) => {
    if (reason) order.value = null;
  },
);
function raid() {
  const t = target.value;
  if (!t || t.reason) return;
  if (order.value === null) {
    order.value = trade.value.patrol.nextId;
    return;
  }
  const response = props.lab()?.raid(t.id, order.value);
  order.value = null;
  if (response) result.value = response.ok ? response.message : response.reason;
}
</script>
<template>
  <section class="raids" aria-label="Merchant raids">
    <div class="row">
      <h1>Merchant raids</h1>
      <button type="button" aria-label="Close merchant raids" @click="emit('close')">×</button>
    </div>
    <p>
      <strong>{{ trade.piracy.faction }}</strong> · Reputation {{ trade.piracy.reputation }}
    </p>
    <p>Raiding merchants lowers your reputation. Below zero you become a pirate.</p>
    <p v-if="!targets.length">No merchants in these waters.</p>
    <template v-else>
      <label for="merchant">NPC merchant</label>
      <select id="merchant" v-model="selected" :disabled="!!s.ship.followingMerchant">
        <option v-for="m in targets" :key="m.id" :value="m.id">{{ m.name }} · {{ Math.ceil(m.rangeM) }} m</option>
      </select>
      <template v-if="target">
        <p>{{ target.hull === 'lateen-coaster' ? 'Coaster' : 'Three-masted trader' }} · {{ bearing }}</p>
        <p v-if="!target.cooldownSec" class="terms">
          Take {{ piracy.units }} casks of wine. Lose {{ piracy.hullCost }} hull and up to
          {{ piracy.penalty }} reputation.
        </p>
        <p v-if="target.cooldownSec">Already raided · {{ target.cooldownSec }} s remaining</p>
        <p v-else-if="target.reason">{{ target.reason }}</p>
        <p v-else-if="order !== null" class="warning">Attack {{ target.name }} now?</p>
        <p v-else>In range · {{ trade.patrol.hull }} hull remaining</p>
        <div class="actions">
          <button v-if="order !== null" type="button" @click="order = null">Cancel</button>
          <button v-else-if="s.ship.followingMerchant" type="button" @click="lab()?.followMerchant(null)">
            Stop following
          </button>
          <button
            v-else-if="target.rangeM > piracy.rangeM && !target.cooldownSec"
            type="button"
            :disabled="!!trade.docked || !!s.ship.anchor || !!trade.fishing.cast"
            @click="lab()?.followMerchant(target.id)"
          >
            Follow at full sail
          </button>
          <button v-if="!target.cooldownSec" type="button" class="raid" :disabled="!!target.reason" @click="raid">
            {{ order === null ? 'Raid' : 'Confirm raid' }}
          </button>
        </div>
        <p role="status" class="warning">{{ result }}</p>
      </template>
    </template>
    <slot />
  </section>
</template>
<style scoped>
.raids {
  font-variant-numeric: tabular-nums;
}
.row,
.actions {
  display: flex;
  align-items: center;
  gap: 0.4em;
  flex-wrap: wrap;
  justify-content: space-between;
}
h1 {
  margin: 0;
  color: var(--hud-gold);
  font:
    600 1.24em/1.2 Georgia,
    serif;
}
p {
  margin: 0.4em 0;
}
p:empty {
  margin: 0;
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
label {
  display: block;
  margin-top: 0.75em;
  color: var(--hud-gold);
}
.terms {
  border-block: 1px solid #b996617f;
  padding-block: 0.45em;
}
.actions button {
  flex: auto;
}
.raid:enabled {
  color: #291308;
  background: #ffba8f;
}
.warning {
  color: var(--hud-gold);
  font-weight: 600;
}
</style>
