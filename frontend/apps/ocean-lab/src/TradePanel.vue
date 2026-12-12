<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { berth } from './port/paths';
import { isTradeShortcut } from './input';
import type { LabHandle } from './lab';
import { patrol, formatMoney, shipPrices } from '@aos/trade-lab';
import ShipyardDialog from './ShipyardDialog.vue';
import InventoryDialog from './InventoryDialog.vue';
import MarketDialog from './MarketDialog.vue';
import { hasHudModal, type LabState } from './state';
import { dockPresentation, fishingPresentation, holdMassLabel } from './tradePresentation';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;
const t = computed(() => s.trade);
const dock = computed(() => t.value && dockPresentation(t.value));
const fishing = computed(() => t.value && fishingPresentation(t.value.fishing));
const marketButton = ref<HTMLButtonElement | null>(null);

const delivery = computed(() => {
  const snap = t.value;
  const data = props.lab()?.tradeData;
  if (!snap?.captain.guide || !data) return null;
  const { profitMinor, oilUnits } = snap.captain;
  if (profitMinor) {
    const suggestion =
      !snap.captain.owned.includes('sweeps') && snap.wallet.minor >= shipPrices.sweeps
        ? 'Try long sweeps at the shipyard for ' + formatMoney(shipPrices.sweeps, data.currency) + '.'
        : 'Check grain prices for the return voyage.';
    return { text: 'Delivered · ' + formatMoney(profitMinor, data.currency) + ' profit. ' + suggestion };
  }
  if (!oilUnits && snap.storedOilUnits && snap.docked)
    return { text: 'Open Inventory to withdraw your olive oil from the entrepôt.' };
  const port = data.settlement(oilUnits || snap.storedOilUnits ? 'torre-grigia' : 'velastra')!;
  if (snap.docked?.settlementId === port.id)
    return {
      text: oilUnits
        ? 'Sell your olive oil in the market.'
        : 'Buy olive oil in the market. Try 100 units for your first run.',
    };
  if (snap.dock?.settlementId === port.id)
    return { text: (snap.dockRefusal ? 'Slow below 1 kn and dock at ' : 'Dock at ') + port.name + '.' };
  if (s.ship.anchor) return { text: 'Weigh anchor to sail to ' + port.name + '.' };
  const target = s.ship.route?.paused ? null : s.ship.waypoint;
  const marked = target && Math.hypot(target.x - port.harbour.x, target.z - port.harbour.z) <= port.dockRadiusM;
  return {
    text:
      (snap.docked && marked ? 'Undock. ' : '') +
      (oilUnits
        ? 'Deliver olive oil to Torre Grigia.'
        : snap.storedOilUnits
          ? 'Collect your oil from the entrepôt at Torre Grigia.'
          : 'Collect olive oil at Velastra.'),
    port: marked || target ? null : port,
  };
});
function tradeShortcut(event: KeyboardEvent): void {
  if (!s.ready || !s.ui.hudVisible || !t.value || t.value.patrol.battle || hasHudModal(s.ui)) return;
  if (isTradeShortcut(event, 'KeyI')) s.ui.inventoryOpen = true;
  else if (t.value.docked && isTradeShortcut(event, 'KeyB')) s.ui.marketOpen = true;
  else return;
  event.preventDefault();
}

onMounted(() => window.addEventListener('keydown', tradeShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', tradeShortcut));

function undock(): void {
  s.ui.marketOpen = false;
  props.lab()?.undock();
}

function fish(): void {
  if (!fishing.value?.enabled) return;
  if (fishing.value.action === 'haul') props.lab()?.haulNets();
  else props.lab()?.castNets();
}

function restoreMarketFocus(): void {
  if (document.activeElement === document.body) marketButton.value?.focus();
}
</script>

<template>
  <div v-if="t" class="trade" role="group" aria-label="Trade and fishing" data-testid="hud-trade">
    <div class="ledger">
      <span data-testid="hud-wallet">Purse {{ t.wallet.text }}</span>
      <button
        :disabled="!s.ready"
        class="hold"
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts="I"
        @click="s.ui.inventoryOpen = true"
      >
        Inventory <kbd>I</kbd>
        <meter min="0" max="1" :value="t.hold.loadFraction" aria-hidden="true"></meter>
        <span data-testid="hud-hold">Hold {{ holdMassLabel(t.hold.usedKg, t.hold.capacityKg) }}</span>
      </button>
    </div>

    <p v-if="t.patrol.costMinor" class="hint">
      Hull {{ t.patrol.hull }}/{{ patrol.hull
      }}<template v-if="t.patrol.speedPercent < 100"> · Top speed {{ t.patrol.speedPercent }}%</template> · Shipyard
      repairs {{ t.patrol.repairs }}
    </p>
    <div v-if="t.docked || dock?.action" class="trade-actions">
      <template v-if="t.docked">
        <strong class="docked" data-testid="hud-docked">Docked at {{ t.docked.name }}</strong>
        <button
          ref="marketButton"
          type="button"
          aria-haspopup="dialog"
          aria-keyshortcuts="B"
          @click="s.ui.marketOpen = true"
        >
          Market <kbd>B</kbd>
        </button>
        <button type="button" aria-haspopup="dialog" @click="s.ui.shipyardOpen = true">Shipyard</button>
        <button v-if="t.docked.settlementId === 'velastra'" type="button" @click="lab()?.walk(berth)">Go ashore</button>
        <button type="button" @click="undock">Undock</button>
      </template>
      <button v-else type="button" @click="lab()?.dock()">{{ dock?.action }}</button>
    </div>
    <p v-else-if="dock?.reason" class="hint" data-testid="hud-dock-reason">{{ dock.reason }}</p>

    <div v-if="fishing" class="fishing">
      <div data-testid="hud-fishing" class="fishing-name">
        <strong>{{ fishing.name }}</strong>
        <span v-if="fishing.cue" class="hint">{{ fishing.cue }}</span>
      </div>
      <div class="trade-actions">
        <button
          type="button"
          class="fishing-action"
          :data-testid="fishing.action === 'haul' ? 'hud-haul' : undefined"
          :disabled="!fishing.enabled"
          @click="fish"
        >
          {{ fishing.button }}
        </button>
        <span v-if="fishing.status" class="hint" role="status">{{ fishing.status }}</span>
      </div>
    </div>
    <div v-if="delivery && !fishing" data-testid="delivery" class="delivery">
      <p><strong>First delivery</strong> · {{ delivery.text }}</p>
      <div class="trade-actions">
        <button v-if="delivery.port" type="button" @click="lab()?.pickWaypoint(delivery.port.harbour)">
          Mark {{ delivery.port.name }}
        </button>
        <button type="button" @click="lab()?.showGuide(false)">
          {{ t.captain.profitMinor ? 'Done' : 'Free sail' }}
        </button>
      </div>
    </div>
    <p v-if="!t.persisted || s.saveNotice" class="hint" role="status">
      {{ !t.persisted ? 'Local saves unavailable. Progress may be lost.' : s.saveNotice }}
    </p>
    <p class="hint" role="status" data-testid="hud-trade-message">{{ t.lastMessage }}</p>
  </div>

  <InventoryDialog v-if="t && s.ui.inventoryOpen" v-model="s.ui.inventoryOpen" :snapshot="t" :lab="lab" />
  <ShipyardDialog v-model="s.ui.shipyardOpen" :snapshot="t" :lab="lab" />
  <MarketDialog v-model="s.ui.marketOpen" :snapshot="t" :lab="lab" @closed="restoreMarketFocus" />
</template>

<style scoped>
.delivery {
  font-size: 0.92em;
  line-height: 1.35;
}
.delivery strong {
  color: var(--hud-gold);
}
.trade {
  margin-top: 0.45em;
  padding-top: 0.45em;
  border-top: 1px solid #b996617f;
}
.ledger,
.hold,
.trade-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25em 0.55em;
}
.ledger {
  font-size: 0.92em;
  column-gap: 0.45em;
}
.ledger,
.fishing-action {
  font-variant-numeric: tabular-nums;
}
.hold {
  min-height: 36px;
}
.hold meter {
  appearance: none;
  width: 1.55em;
  height: 0.45em;
}
.hold meter::-webkit-meter-bar {
  height: 100%;
  border: 1px solid #b99661;
  border-radius: 0.15em;
  background: #101d25;
}
.hold meter::-webkit-meter-optimum-value {
  background: #ffd893;
}
.hold meter::-moz-meter-bar {
  background: #ffd893;
}
.trade-actions {
  margin-top: 0.35em;
}
.trade-actions button {
  min-height: max(36px, 2.2em);
}
.docked {
  flex-basis: 100%;
}
.fishing {
  margin-top: 0.5em;
}
.fishing-name {
  display: grid;
  gap: 0.15em;
}
.trade .fishing-action:disabled {
  color: #b7c1c6;
  background: #17242c;
  border-style: dashed;
  border-color: #8398a4;
}
.trade .fishing-action:not(:disabled) {
  color: #17242c;
  background: #ffda98;
}
.trade p {
  margin: 0.3em 0 0;
}
.trade p:empty {
  margin: 0;
}
.hint {
  color: #ffda98;
}
</style>
