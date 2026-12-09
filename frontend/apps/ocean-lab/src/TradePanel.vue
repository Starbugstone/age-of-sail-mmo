<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { isMarketShortcut } from './input';
import type { LabHandle } from './lab';
import MarketDialog from './MarketDialog.vue';
import { hasHudModal, type LabState } from './state';
import { dockPresentation, fishingPresentation, holdMassLabel } from './tradePresentation';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;
const t = computed(() => s.trade);
const dock = computed(() => t.value && dockPresentation(t.value));
const fishing = computed(() => t.value && fishingPresentation(t.value.fishing));
const marketButton = ref<HTMLButtonElement | null>(null);

function openMarketWithKeyboard(event: KeyboardEvent): void {
  if (!t.value?.docked || hasHudModal(s.ui) || !isMarketShortcut(event)) return;
  event.preventDefault();
  s.ui.marketOpen = true;
}

onMounted(() => window.addEventListener('keydown', openMarketWithKeyboard));
onBeforeUnmount(() => window.removeEventListener('keydown', openMarketWithKeyboard));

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
      <span class="hold">
        <meter min="0" max="1" :value="t.hold.loadFraction" aria-hidden="true"></meter>
        <span data-testid="hud-hold">Hold {{ holdMassLabel(t.hold.usedKg, t.hold.capacityKg) }}</span>
      </span>
    </div>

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
    <p class="hint" role="status" data-testid="hud-trade-message">{{ t.lastMessage }}</p>
  </div>

  <MarketDialog v-model="s.ui.marketOpen" :snapshot="t" :lab="lab" @closed="restoreMarketFocus" />
</template>

<style scoped>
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
  flex-wrap: nowrap;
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
