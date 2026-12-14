<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { berth } from './port/paths';
import { isTradeShortcut } from './input';
import type { LabHandle } from './lab';
import { patrol, formatMoney, shipPrices } from '@aos/trade-lab';
import InventoryDialog from './InventoryDialog.vue';
import { hasHudModal, type LabState } from './state';
import { dockPresentation, fishingPresentation, holdMassLabel } from './tradePresentation';
import { CONFIRMING, OFFLINE_ONLY, useCommand } from './command';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null; brief?: boolean }>();
const emit = defineEmits<{ selected: [] }>();
const s = props.state;
const t = computed(() => s.trade);
const messageUntil = ref(-1);
const { pending: berthing, run: runBerth } = useCommand();
const { pending: guiding, run: runGuide } = useCommand();
watch(t, (now, before) => {
  if (!now || now.lastMessage === before?.lastMessage) return;
  const job = now.contracts.active,
    previous = before?.contracts.active;
  // The objective and progress bar already announce acceptance, fastening and recovery.
  const pickup =
    job?.kind === 'rescue' &&
    previous?.kind === 'rescue' &&
    (job.lineAt !== null || job.aboardAt !== previous.aboardAt);
  const confirmedDock = now.docked && now.lastMessage === `Docked at ${now.docked.name}.`;
  messageUntil.value = pickup || (job && !previous) || confirmedDock ? -1 : now.clockSec + 8;
});
const dock = computed(() => t.value && dockPresentation(t.value));
const fishing = computed(() => {
  const snap = t.value;
  if (!snap) return null;
  const { fishing, contracts } = snap;
  // Give the haul receipt and return course the space of the resting ground. Menu keeps the countdown.
  if (props.brief && !fishing.cast && fishing.cooldownSec && contracts.active?.kind === 'catch' && contracts.ready)
    return null;
  return fishingPresentation(fishing);
});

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
    return { text: 'Visit the entrepôt ashore to withdraw your olive oil.' };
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
  if (isTradeShortcut(event)) s.ui.inventoryOpen = true;
  else return;
  event.preventDefault();
}

onMounted(() => window.addEventListener('keydown', tradeShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', tradeShortcut));

function land() {
  const lab = props.lab();
  runBerth(
    () => lab?.dock(),
    (result) => {
      if (result.ok) lab?.walk(berth);
    },
  );
}

function markDelivery() {
  const port = delivery.value?.port;
  if (port) props.lab()?.pickWaypoint(port.harbour);
  emit('selected');
}

function fish(): void {
  const lab = props.lab();
  if (!fishing.value?.enabled || !lab) return;
  if (fishing.value.action === 'haul') lab.haulNets();
  else lab.castNets();
  // A second attempt can receive the same refusal long after its first message faded.
  if (t.value) messageUntil.value = t.value.clockSec + 8;
  emit('selected');
}
</script>

<template>
  <div v-if="t" class="trade" :class="{ brief }" role="group" aria-label="Trade and fishing" data-testid="hud-trade">
    <div v-if="!brief" class="ledger">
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

    <p v-if="!brief && t.patrol.costMinor" class="hint">
      Hull {{ t.patrol.hull }}/{{ patrol.hull
      }}<template v-if="t.patrol.speedPercent < 100"> · Top speed {{ t.patrol.speedPercent }}%</template> · Shipyard
      repairs {{ t.patrol.repairs }}
    </p>
    <div v-if="t.docked || dock?.action" class="trade-actions">
      <template v-if="t.docked">
        <strong class="docked" data-testid="hud-docked">Docked at {{ t.docked.name }} · {{ t.docked.owner }}</strong>
        <button type="button" @click="lab()?.walk(berth)">Go ashore</button>
        <button
          type="button"
          :disabled="berthing"
          @click="
            runBerth(
              () => lab()?.undock(),
              () => {},
            );
            emit('selected');
          "
        >
          {{ berthing ? CONFIRMING : 'Undock' }}
        </button>
      </template>
      <template v-else>
        <button type="button" :disabled="berthing" @click="land">{{ berthing ? CONFIRMING : dock?.action }}</button>
        <span v-if="!brief && t.dock" class="hint">Held by {{ t.dock.owner }}</span>
      </template>
    </div>
    <p v-else-if="t.dock && dock?.reason" class="hint" data-testid="hud-dock-reason">{{ dock.reason }}</p>

    <div v-if="fishing" class="fishing">
      <div data-testid="hud-fishing" class="fishing-name">
        <strong>{{ fishing.name }}</strong>
        <span v-if="!brief && fishing.cue" class="hint">{{ fishing.cue }}</span>
      </div>
      <p v-if="!t.features.fishing" class="hint">{{ OFFLINE_ONLY }}</p>
      <div v-else-if="!brief || fishing.action === 'haul' || !t.fishing.cooldownSec" class="trade-actions">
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
    <button
      v-if="
        brief &&
        delivery?.port &&
        !fishing &&
        !t.contracts.active &&
        !t.dock &&
        !t.docked &&
        !s.ship.waypoint &&
        !s.ship.followingMerchant
      "
      type="button"
      class="quick-delivery"
      data-testid="delivery"
      @click="markDelivery"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M5 22V2m0 2c5-4 9 2 16-1l-4 5 4 5c-7 3-11-3-16 1" />
        <path d="M2 22h7" />
      </svg>
      <span
        ><span aria-hidden="true">First delivery</span><strong>Mark {{ delivery.port.name }}</strong></span
      >
    </button>
    <div v-if="!brief && delivery && !fishing && !t.contracts.active" data-testid="delivery" class="delivery">
      <p><strong>First delivery</strong> · {{ delivery.text }}</p>
      <div class="trade-actions">
        <button v-if="delivery.port" type="button" @click="markDelivery">Mark {{ delivery.port.name }}</button>
        <button
          type="button"
          :disabled="guiding"
          @click="
            runGuide(
              () => lab()?.showGuide(false),
              () => {},
            );
            emit('selected');
          "
        >
          {{ guiding ? CONFIRMING : t.captain.profitMinor ? 'Done' : 'Free sail' }}
        </button>
      </div>
    </div>
    <p v-if="!t.persisted || s.saveNotice" class="hint" role="status">
      {{ !t.persisted ? 'Local saves unavailable. Progress may be lost.' : s.saveNotice }}
    </p>
    <p class="hint" role="status" data-testid="hud-trade-message">
      {{ t.clockSec <= messageUntil ? t.lastMessage : '' }}
    </p>
  </div>

  <InventoryDialog v-if="t && s.ui.inventoryOpen" v-model="s.ui.inventoryOpen" :snapshot="t" :lab="lab" />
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
.trade.brief {
  display: contents;
}
.brief .trade-actions {
  margin: 0;
  gap: 5px;
}
.brief .docked {
  color: var(--hud-gold);
}
.trade .quick-delivery {
  display: flex;
  align-items: center;
  text-align: left;
  gap: 0.6em;
  min-height: 48px;
  padding: 4px 10px;
  background: linear-gradient(130deg, #224858f5, #112632f5);
  box-shadow:
    inset 0 1px #fff1cd26,
    0 2px 6px #091c2766;
}
.quick-delivery svg {
  flex: none;
  width: 1.65em;
  color: var(--hud-gold);
}
.quick-delivery strong {
  display: block;
  line-height: 1.2;
  color: var(--hud-gold);
  font-size: 1.1em;
}
.brief .fishing {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}
.brief .fishing-name {
  font-weight: 600;
}
</style>
