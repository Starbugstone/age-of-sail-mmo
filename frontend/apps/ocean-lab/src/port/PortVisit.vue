<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';
import { patrol } from '@aos/trade-lab';
import type { LabState } from '../state';
import type { LabHandle } from '../lab';
import { hasHudModal } from '../state';
import { nearbyStop, type PortService } from './paths';
import type { CaptainLook } from './appearance';
import CaptainEditor from './CaptainEditor.vue';
import WalkablePort from './WalkablePort.vue';
import InventoryDialog from '../InventoryDialog.vue';
import MarketDialog from '../MarketDialog.vue';
import ShipyardDialog from '../ShipyardDialog.vue';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;
const tavern = ref<HTMLDialogElement | null>(null);
const gossip = ref(false);
const draft = ref<CaptainLook | null>(null);
const blocked = computed(() => hasHudModal(s.ui) || gossip.value || !!draft.value);
function service(which: PortService) {
  if (blocked.value || !s.ui.ashore || nearbyStop(s.ui.ashore)?.id !== which) return;
  if (which === 'board') props.lab()?.walk(null);
  else if (which === 'tavern') gossip.value = true;
  else if (which === 'market') s.ui.marketOpen = true;
  else if (which === 'inventory') s.ui.inventoryOpen = true;
  else s.ui.shipyardOpen = true;
}
watchPostEffect(() => {
  if (gossip.value && !tavern.value?.open) tavern.value?.showModal();
});
function saveLook() {
  if (draft.value) props.lab()?.dress(draft.value);
  draft.value = null;
}
</script>
<template>
  <template v-if="s.trade?.docked">
    <WalkablePort
      :position="s.ui.ashore"
      :name="s.trade.docked.name"
      :torre="s.trade.docked.settlementId === 'torre-grigia'"
      :muted="s.audio.muted"
      :blocked="blocked"
      :reduced-motion="s.reducedMotion"
      :hull-id="s.trade.captain.hull"
      :damage-fraction="1 - s.trade.patrol.hull / patrol.hull"
      :quality="s.quality"
      :environment="s.environment"
      :look="draft ?? s.look"
      :editing="!!draft"
      @mute="lab()?.setMuted(!s.audio.muted)"
      @return-aboard="lab()?.walk(null)"
      @move="s.ui.ashore && lab()?.walk($event)"
      @service="service"
      @customise="draft = { ...s.look }"
    />
    <CaptainEditor v-if="draft" v-model="draft" @save="saveLook" @cancel="draft = null" />
    <InventoryDialog v-if="s.ui.inventoryOpen" v-model="s.ui.inventoryOpen" at-store :snapshot="s.trade" :lab="lab" />
    <ShipyardDialog v-model="s.ui.shipyardOpen" :snapshot="s.trade" :lab="lab" />
    <MarketDialog v-model="s.ui.marketOpen" :snapshot="s.trade" :lab="lab" />
    <dialog ref="tavern" class="tavern" aria-labelledby="tavern-title" @close="gossip = false">
      <h2 id="tavern-title">
        {{ s.trade.docked.settlementId === 'torre-grigia' ? 'The Salt Bell' : 'The Copper Gull' }}
      </h2>
      <p v-if="s.trade.docked.settlementId === 'torre-grigia'">
        “Heading back to Velastra? Check the grain stalls before you sail. The bakers there buy by the sack.”
      </p>
      <p v-else>
        “Heading to Torre Grigia? The quay merchants there buy our oil. Mind the pennant southeast of here. The Red
        Kestrel patrols those waters.”
      </p>
      <p>“Leaving something behind? Ask at the entrepôt on the waterfront. You can collect it in either port.”</p>
      <button type="button" autofocus @click="tavern?.close()">Back to the square</button>
    </dialog>
  </template>
</template>
<style scoped>
.tavern {
  pointer-events: auto;
  max-width: min(26em, 80vw);
  padding: 1.35em;
  background: var(--hud-paper);
  color: var(--hud-ink);
  border: 1px solid var(--hud-border);
  border-radius: 0.55em;
  font:
    1.12em/1.5 Georgia,
    serif;
}
.tavern h2 {
  color: var(--hud-gold);
  margin: 0;
}
.tavern::backdrop {
  background: #03111a88;
}
</style>
