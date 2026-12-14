<script setup lang="ts">
import { computed, reactive, ref, watchPostEffect } from 'vue';
import { formatMoney, quoteTrade, type TradeLabSnapshot, type TradeSide } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { comparePortPrices, holdMassLabel, maxTradeQuantities } from './tradePresentation';
import { CONFIRMING, useCommand } from './command';

const props = defineProps<{ snapshot: TradeLabSnapshot | null; lab: () => LabHandle | null }>();
const open = defineModel<boolean>({ required: true });
const dialog = ref<HTMLDialogElement | null>(null);
const receipt = ref('');
const { pending, run } = useCommand();
const quantities = reactive<Partial<Record<string, number | string>>>({});
const quantity = (id: string): number | string => quantities[id] ?? 1;
const t = computed(() => props.snapshot);
function money(minor: number): string {
  const currency = props.lab()?.tradeData.currency;
  return currency ? formatMoney(minor, currency) : String(minor);
}

const sides: readonly TradeSide[] = ['buy', 'sell'];
const sideLabel = { buy: 'Buy', sell: 'Sell' } as const;

const rows = computed(() => {
  const snapshot = t.value;
  if (!open.value || !snapshot?.docked) return [];
  const book = props.lab()?.tradeData;
  if (!book) return [];
  const { settlementId } = snapshot.docked;
  const { usedKg, capacityKg } = snapshot.hold;

  return snapshot.market.map((row) => {
    const qty = quantity(row.commodityId);
    const max = maxTradeQuantities(row, snapshot.wallet.minor);
    const comparison = comparePortPrices(book, settlementId, row);
    const orders = sides.map((side) => {
      const quote =
        typeof qty === 'number' &&
        quoteTrade(book, settlementId, { side, commodityId: row.commodityId, quantity: qty });
      const total = quote && quote.ok ? money(quote.totalMinor) : '—';
      const enabled = typeof qty === 'number' && !!quote && quote.ok && qty <= max[side];
      const after = enabled ? holdMassLabel(usedKg + (side === 'buy' ? 1 : -1) * qty * row.unitMassKg, capacityKg) : '';
      return { side, label: sideLabel[side], total, enabled, after };
    });
    const limit = Math.max(max.buy, max.sell);
    const margin = comparison.margin;
    return {
      ...row,
      qty,
      max,
      comparison,
      orders,
      limit,
      marginText: margin
        ? `${margin.minor > 0 ? '+' : margin.minor < 0 ? '−' : ''}${money(Math.abs(margin.minor))}`
        : '',
    };
  });
});

watchPostEffect(() => {
  const el = dialog.value;
  const active = open.value && !!t.value?.docked;
  if (active && el && !el.open) {
    receipt.value = '';
    el.showModal();
  }
  if (!active && el?.open) el.close();
});

function close(): void {
  open.value = false;
}

function readQuantity(id: string, event: Event): void {
  const input = event.target;
  if (input instanceof HTMLInputElement) quantities[id] = Number.isNaN(input.valueAsNumber) ? '' : input.valueAsNumber;
}

function stepQuantity(id: string, delta: number, limit: number): void {
  const current = quantity(id);
  const step = typeof current === 'number' ? Math.trunc(current) + delta : 1;
  quantities[id] = Math.min(limit, Math.max(1, step));
}

function trade(side: TradeSide, id: string): void {
  const qty = quantity(id);
  if (typeof qty !== 'number') return;
  run(
    () => props.lab()?.trade({ side, commodityId: id, quantity: qty }),
    (result) => {
      receipt.value = result.ok ? result.message : result.reason;
    },
  );
}
</script>

<template>
  <dialog
    ref="dialog"
    class="market"
    data-testid="market"
    aria-labelledby="market-title"
    @cancel="open = false"
    @close="close"
  >
    <template v-if="t?.docked">
      <header class="market-head">
        <h2 id="market-title">Market at {{ t.docked.name }}</h2>
        <button type="button" autofocus @click="open = false">Close <kbd>Esc</kbd></button>
        <div class="summary">
          <span
            >Purse <strong>{{ t.wallet.text }}</strong></span
          >
          <span
            >Hold <strong>{{ holdMassLabel(t.hold.usedKg, t.hold.capacityKg) }}</strong></span
          >
          <span class="subtle">Fixed prices per unit</span>
        </div>
      </header>

      <div class="goods">
        <article
          v-for="row in rows"
          :key="row.commodityId"
          class="good"
          :data-testid="`market-${row.commodityId}`"
          :aria-labelledby="`market-name-${row.commodityId}`"
        >
          <div class="commodity">
            <h3 :id="`market-name-${row.commodityId}`">{{ row.name }}</h3>
            <span class="subtle">{{ row.unit }} · {{ row.unitMassKg }} kg</span>
            <span class="in-hold">{{ row.held }} in hold</span>
          </div>
          <div class="prices">
            <strong class="price-rating">{{ row.comparison.label }}</strong>
            <span>Buy {{ money(row.buyMinor) }} · Sell {{ money(row.sellMinor) }}</span>
            <span v-if="row.comparison.margin" class="subtle">
              {{ row.comparison.margin.port }} resale · {{ row.marginText }}
            </span>
          </div>
          <div class="order-size">
            <div class="stepper">
              <button
                type="button"
                :aria-label="`Decrease quantity of ${row.name.toLowerCase()}`"
                :disabled="!row.limit || row.qty === 1"
                @click="stepQuantity(row.commodityId, -1, row.limit)"
              >
                −
              </button>
              <input
                :value="row.qty"
                type="number"
                min="1"
                :max="row.limit || 1"
                step="1"
                inputmode="numeric"
                :aria-label="`Quantity of ${row.name.toLowerCase()} in ${row.unitPlural}`"
                @input="readQuantity(row.commodityId, $event)"
                @keydown.up.prevent="row.limit && stepQuantity(row.commodityId, 1, row.limit)"
                @keydown.down.prevent="row.limit && stepQuantity(row.commodityId, -1, row.limit)"
              />
              <button
                type="button"
                :aria-label="`Increase quantity of ${row.name.toLowerCase()}`"
                :disabled="!row.limit || (typeof row.qty === 'number' && row.qty >= row.limit)"
                @click="stepQuantity(row.commodityId, 1, row.limit)"
              >
                +
              </button>
            </div>
            <div class="max-actions">
              <button
                v-for="side in sides"
                :key="side"
                type="button"
                :disabled="row.max[side] === 0"
                @click="quantities[row.commodityId] = row.max[side]"
              >
                Max {{ side }}
              </button>
            </div>
          </div>

          <div class="orders">
            <div v-for="order in row.orders" :key="order.side" class="order">
              <button
                type="button"
                :disabled="!order.enabled || pending"
                :aria-label="`${order.label} ${row.qty} ${row.name.toLowerCase()} for ${order.total}`"
                :aria-describedby="`market-after-${order.side}-${row.commodityId}`"
                @click="trade(order.side, row.commodityId)"
              >
                <span>{{ order.label }}</span>
                <strong>{{ order.total }}</strong>
              </button>
              <span :id="`market-after-${order.side}-${row.commodityId}`" class="subtle">
                {{ order.after ? `Hold after ${order.after}` : `Limit ${row.max[order.side]}` }}
              </span>
            </div>
          </div>
        </article>
      </div>

      <footer class="receipt">
        <strong>Receipt</strong>
        <p role="status" data-testid="market-receipt">{{ pending ? CONFIRMING : receipt }}</p>
      </footer>
    </template>
  </dialog>
</template>

<style scoped src="./market.css"></style>
