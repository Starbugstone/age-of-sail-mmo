<script setup lang="ts">
/**
 * Minimal lab trading and fishing HUD (docs/decisions.md 2026-12-09): purse and hold, Dock/Undock,
 * the market dialog, and Cast nets/Haul with a countdown. Every action goes through the lab authority
 * (trade.ts); this component only renders its snapshot. Sol polishes the look later.
 */
import { computed, reactive, ref, watchPostEffect } from 'vue';
import { formatMoney, type TradeSide } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import type { LabState } from './state';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
// The shared reactive lab state, as LabHud uses it (the HUD owns its `ui` flags).
const s = props.state;
const t = computed(() => s.trade);
const money = (minor: number): string => {
  const currency = props.lab()?.tradeData.currency;
  return currency ? formatMoney(minor, currency) : String(minor);
};
const kg = (n: number): string => `${Math.round(n).toLocaleString('en-GB')} kg`;

// Results and refusals reach the HUD through the authority's `lastMessage`, whichever path acted.
const dock = (): void => void props.lab()?.dock();
const undock = (): void => {
  s.ui.marketOpen = false;
  props.lab()?.undock();
};
const cast = (): void => void props.lab()?.castNets();
const haul = (): void => void props.lab()?.haulNets();

const fishingLine = computed(() => {
  const f = t.value?.fishing;
  if (!f) return '';
  const c = f.cast;
  if (c) {
    const where = `Nets out at ${c.groundName}`;
    if (c.readyInSec > 0) return `${where} · haul in ${Math.ceil(c.readyInSec)} s`;
    if (c.fullInSec > 0) return `${where} · ready to haul · full in ${Math.ceil(c.fullInSec)} s`;
    return `${where} · nets full, haul now`;
  }
  if (!f.ground) return '';
  const cue = f.bout ? ' · birds working, tuna breaking' : '';
  if (f.cooldownSec > 0) return `${f.ground.name} · fish scattered, cast again in ${f.cooldownSec} s${cue}`;
  return `On ${f.ground.name} fishing ground${cue}`;
});

// Market dialog
const dialog = ref<HTMLDialogElement | null>(null);
const receipt = ref('');
const quantities = reactive<Record<string, number>>({});
const quantity = (id: string): number => quantities[id] ?? 1;
watchPostEffect(() => {
  const el = dialog.value;
  const open = s.ui.marketOpen && !!t.value?.docked;
  if (open && el && !el.open) {
    receipt.value = '';
    for (const row of t.value?.market ?? []) quantities[row.commodityId] ??= 1;
    el.showModal();
  }
  if (!open && el?.open) el.close();
});
const closeMarket = (): void => {
  s.ui.marketOpen = false;
};
const quoteText = (side: TradeSide, id: string): string => {
  void t.value?.wallet.minor; // re-evaluate after every trade
  const q = props.lab()?.quote({ side, commodityId: id, quantity: quantity(id) });
  if (!q) return '';
  return q.ok ? money(q.totalMinor) : '—';
};
const trade = (side: TradeSide, id: string): void => {
  const r = props.lab()?.trade({ side, commodityId: id, quantity: quantity(id) });
  if (!r) return;
  receipt.value = r.ok ? r.message : r.reason;
};
</script>

<template>
  <div v-if="t" class="trade" role="group" aria-label="Trade and fishing" data-testid="hud-trade">
    <p class="ledger">
      <span data-testid="hud-wallet">Purse {{ t.wallet.text }}</span>
      <span data-testid="hud-hold">Hold {{ kg(t.hold.usedKg) }} of {{ kg(t.hold.capacityKg) }}</span>
    </p>
    <p v-if="t.docked" class="docked" data-testid="hud-docked">Docked at {{ t.docked.name }}</p>
    <div class="trade-actions">
      <button v-if="!t.docked && t.dock" type="button" :disabled="!!t.dockRefusal" @click="dock">
        Dock at {{ t.dock.name }}
      </button>
      <template v-if="t.docked">
        <button type="button" @click="s.ui.marketOpen = true">Market</button>
        <button type="button" @click="undock">Undock</button>
      </template>
      <template v-if="t.fishing.cast">
        <button type="button" :disabled="t.fishing.cast.readyInSec > 0" @click="haul">Haul</button>
      </template>
      <button v-else-if="t.fishing.ground" type="button" :disabled="t.fishing.cooldownSec > 0" @click="cast">
        Cast nets
      </button>
    </div>
    <p v-if="!t.docked && t.dockRefusal" class="hint">{{ t.dockRefusal }}</p>
    <p class="hint" role="status" data-testid="hud-fishing">{{ fishingLine }}</p>
    <p class="hint" role="status" data-testid="hud-trade-message">{{ t.lastMessage }}</p>
  </div>

  <dialog
    ref="dialog"
    class="market"
    data-testid="market"
    aria-labelledby="market-title"
    @cancel="closeMarket"
    @close="closeMarket"
  >
    <template v-if="t?.docked">
      <header class="market-head">
        <h2 id="market-title">Market at {{ t.docked.name }}</h2>
        <button type="button" autofocus @click="closeMarket">Close <kbd>Esc</kbd></button>
      </header>
      <p>
        Purse {{ t.wallet.text }} · Hold {{ kg(t.hold.usedKg) }} of {{ kg(t.hold.capacityKg) }}. Fixed lab prices per
        unit; you buy at the first price and sell at the second.
      </p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Goods</th>
              <th scope="col">In hold</th>
              <th scope="col">Buy at</th>
              <th scope="col">Sell at</th>
              <th scope="col">Quantity</th>
              <th scope="col">Trade</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in t.market" :key="row.commodityId" :data-testid="`market-${row.commodityId}`">
              <th scope="row">
                {{ row.name }}
                <span class="unit">{{ row.unit }}, {{ row.unitMassKg }} kg</span>
              </th>
              <td class="num">{{ row.held }}</td>
              <td class="num">{{ money(row.buyMinor) }}</td>
              <td class="num">{{ money(row.sellMinor) }}</td>
              <td>
                <input
                  v-model.number="quantities[row.commodityId]"
                  type="number"
                  min="1"
                  max="10000"
                  step="1"
                  :aria-label="`Quantity of ${row.name.toLowerCase()} in ${row.unitPlural}`"
                />
              </td>
              <td class="buttons">
                <button
                  type="button"
                  :aria-label="`Buy ${quantity(row.commodityId)} ${row.name.toLowerCase()} for ${quoteText('buy', row.commodityId)}`"
                  @click="trade('buy', row.commodityId)"
                >
                  Buy · {{ quoteText('buy', row.commodityId) }}
                </button>
                <button
                  type="button"
                  :disabled="row.held === 0"
                  :aria-label="`Sell ${quantity(row.commodityId)} ${row.name.toLowerCase()} for ${quoteText('sell', row.commodityId)}`"
                  @click="trade('sell', row.commodityId)"
                >
                  Sell · {{ quoteText('sell', row.commodityId) }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="receipt" role="status" data-testid="market-receipt">{{ receipt }}</p>
    </template>
  </dialog>
</template>

<style scoped>
.trade {
  margin-top: 0.45em;
  padding-top: 0.4em;
  border-top: 1px solid #b9966166;
}
.ledger {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2em 0.9em;
  font-variant-numeric: tabular-nums;
}
.docked {
  font-weight: 650;
}
.trade-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35em;
  margin-top: 0.35em;
}
.trade-actions:empty {
  display: none;
}
.trade-actions button {
  min-height: max(36px, 2.2em);
}
.hint {
  color: #ffda98;
}
.market {
  pointer-events: auto;
  box-sizing: border-box;
  width: min(96vw, 46em);
  max-height: calc(100dvh - 1em);
  overflow: auto;
  padding: 0.85em;
  color: #f7ebd8;
  background: #1c2831;
  border: 1px solid #b99661;
  border-radius: 0.45em;
  font:
    calc(14px * var(--lab-ui-scale, 1)) / 1.35 system-ui,
    sans-serif;
}
.market::backdrop {
  background: #050e16b8;
}
.market-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
}
.market h2 {
  margin: 0;
  color: #ffda98;
  font:
    600 1.24em/1.2 Georgia,
    serif;
}
.market button {
  min-height: 36px;
  padding: 0.25em 0.6em;
  color: #f7ebd8;
  background: #2b3b47;
  border: 1px solid #b99661;
  border-radius: 0.35em;
  font: inherit;
  cursor: pointer;
}
.market button:disabled {
  opacity: 0.55;
  cursor: default;
}
.market button:focus-visible,
.market input:focus-visible {
  outline: 2px solid #ffdf97;
  outline-offset: 2px;
}
.market kbd {
  font:
    600 0.83em ui-monospace,
    monospace;
  color: #ffda98;
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th,
td {
  padding: 0.3em 0.4em;
  text-align: left;
  border-bottom: 1px solid #b9966140;
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.unit {
  display: block;
  font-weight: 400;
  font-size: 0.85em;
  opacity: 0.8;
}
input {
  width: 5em;
  min-height: 32px;
  color: #f7ebd8;
  background: #10181e;
  border: 1px solid #b99661;
  border-radius: 0.3em;
  font: inherit;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3em;
}
.receipt {
  min-height: 1.35em;
  color: #ffda98;
  font-weight: 650;
}
</style>
