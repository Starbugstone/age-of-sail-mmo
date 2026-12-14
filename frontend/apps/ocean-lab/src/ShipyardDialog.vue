<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';
import { msToKnots } from '@aos/contracts';
import {
  fleet,
  patrol,
  formatMoney,
  isHull,
  shipPrices,
  type Outfit,
  type TradeLabSnapshot,
  type YardItem,
} from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { CONFIRMING, OFFLINE_ONLY, useCommand } from './command';

const props = defineProps<{ snapshot: TradeLabSnapshot | null; lab: () => LabHandle | null }>();
const open = defineModel<boolean>({ required: true });
const dialog = ref<HTMLDialogElement | null>(null);
const message = ref('');
const { pending, run } = useCommand();
const descriptions: Record<Outfit, [string, string]> = {
  sweeps: ['Long sweeps', 'Row 20% faster.'],
  canvas: ['Light canvas', 'Reach sailing speed sooner. Acceleration time falls 15%.'],
  arms: ['Crew pistols', 'Replace cutlasses with pistols for 15% more boarding strength.'],
  cannons: ['Gilded cannon trim', 'Decorative gold bands. All demo ships already carry bow, side and deck cannons.'],
};
const rows = computed(() => {
  const t = props.snapshot;
  const book = props.lab()?.tradeData;
  if (!open.value || !t?.docked || !book) return [];
  return (Object.keys(shipPrices) as YardItem[]).map((id) => {
    const owned = t.captain.owned.includes(id);
    const price = owned ? 0 : shipPrices[id];
    const ship = isHull(id) ? fleet[id] : null;
    const [name, detail] = isHull(id)
      ? [fleet[id].name, `${fleet[id].cargoCapacityKg / 1000} t hold · ${fleet[id].draftEmptyM} m empty draft`]
      : descriptions[id];
    const reason =
      owned && (!ship || t.captain.hull === id)
        ? ship
          ? 'Current ship'
          : 'Fitted'
        : ship && t.hold.usedKg > ship.cargoCapacityKg
          ? 'Store or sell cargo first'
          : ship && !t.persisted
            ? 'Local saves required'
            : t.wallet.minor < price
              ? 'Short of silver'
              : '';
    return {
      id,
      name,
      detail,
      handling: ship
        ? `Empty hull · ${msToKnots(ship.maxSpeedMs).toFixed(1)} kn top speed · ${Math.round((ship.maxYawRateRadS * 180) / Math.PI)}°/s max turn`
        : '',
      reason,
      price: owned ? 'Owned' : formatMoney(price, book.currency),
      action: owned ? 'Switch ships' : ship ? 'Buy and board' : 'Fit',
    };
  });
});
function show(result: { ok: true; message: string } | { ok: false; reason: string }) {
  message.value = result.ok ? result.message : result.reason;
}
function repair() {
  const hull = props.snapshot?.captain.hull;
  if (hull) run(() => props.lab()?.repair(hull), show);
}
function buy(id: YardItem) {
  run(() => props.lab()?.outfit(id), show);
}
watchPostEffect(() => {
  const el = dialog.value;
  if (open.value && props.snapshot?.docked) {
    if (el && !el.open) {
      message.value = '';
      el.showModal();
    }
  } else if (el?.open) el.close();
});
</script>

<template>
  <dialog ref="dialog" class="yard" aria-labelledby="yard-title" @cancel="open = false" @close="open = false">
    <header>
      <h2 id="yard-title">Shipyard</h2>
      <button type="button" autofocus @click="open = false">Close <kbd>Esc</kbd></button>
    </header>
    <p>{{ snapshot?.docked?.name }} · Purse {{ snapshot?.wallet.text }}</p>
    <p>Outfits travel with you. Change ships here for free once you own them. Boarding reloads the lab.</p>
    <section v-if="snapshot && snapshot.patrol.costMinor">
      <div>
        <strong>Hull · {{ snapshot.patrol.hull }}/{{ patrol.hull }}</strong
        ><br />
        Full repairs · {{ snapshot.patrol.repairs }}
        <div v-if="snapshot.wallet.minor < snapshot.patrol.costMinor">Trade or fish for the balance.</div>
      </div>
      <p v-if="!snapshot.features.repair">{{ OFFLINE_ONLY }}</p>
      <button
        v-else
        type="button"
        :disabled="snapshot.wallet.minor < snapshot.patrol.costMinor || pending"
        @click="repair"
      >
        Repair hull
      </button>
    </section>
    <section v-for="row in rows" :key="row.id" :data-testid="'yard-' + row.id">
      <div>
        <strong>{{ row.name }}</strong> · {{ row.price }}<br />{{ row.detail }}
        <template v-if="snapshot && isHull(row.id) && snapshot.captain.damage[row.id]">
          · {{ snapshot.captain.damage[row.id] }} damage
        </template>
        <div v-if="row.handling">{{ row.handling }}</div>
      </div>
      <button
        type="button"
        :disabled="!!row.reason || pending"
        :aria-label="(row.reason || row.action) + ' · ' + row.name"
        @click="buy(row.id)"
      >
        {{ row.reason || row.action }}
      </button>
    </section>
    <p role="status">{{ pending ? CONFIRMING : message }}</p>
  </dialog>
</template>

<style scoped>
.yard {
  pointer-events: auto;
  box-sizing: border-box;
  width: min(38rem, var(--safe-width) * 0.95);
  max-height: calc(var(--safe-height) * 0.9);
  padding: 1.3em;
  background: #10212afa;
  color: var(--hud-ink);
  border: 1px solid var(--hud-border);
  line-height: 1.5;
}
.yard::backdrop {
  background: #041019aa;
}
header,
section {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65em;
}
section {
  padding: 0.75em 0;
  border-top: 1px solid #b996617f;
}
strong,
h2 {
  color: var(--hud-gold);
  margin: 0;
}
button {
  min-height: 40px;
  flex-shrink: 0;
  max-width: 40%;
}
p {
  margin: 0.55em 0;
}
</style>
