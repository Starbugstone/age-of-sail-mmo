<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue';
import { patrol } from '@aos/trade-lab';
import type { LabState } from '../state';
import type { LabHandle } from '../lab';
import { hasHudModal } from '../state';
import { nearbyStop, type PortService } from './paths';
import type { CaptainLook } from './appearance';
import type { CaptainPreview } from './portCamera';
import CaptainEditor from './CaptainEditor.vue';
import WalkablePort from './WalkablePort.vue';
import InventoryDialog from '../InventoryDialog.vue';
import MarketDialog from '../MarketDialog.vue';
import ShipyardDialog from '../ShipyardDialog.vue';
import { useCommand } from '../command';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;
const tavern = ref<HTMLDialogElement | null>(null);
const gossip = ref(false);
const draft = ref<CaptainLook | null>(null);
const preview = ref<CaptainPreview | null>(null);
const lookRefusal = ref('');
const { pending: savingLook, run } = useCommand();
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
  const look = draft.value;
  const lab = props.lab();
  if (!look || !lab) {
    draft.value = null;
    return;
  }
  run(
    () => lab.dress(look),
    (result) => {
      lookRefusal.value = result.ok ? '' : result.reason;
      if (result.ok) draft.value = null;
    },
  );
}
function editLook(look: CaptainLook | null) {
  if (savingLook.value) return;
  lookRefusal.value = '';
  draft.value = look;
}
</script>
<template>
  <div v-if="s.trade?.docked && s.ship.visualHullId" class="port-visit">
    <WalkablePort
      :position="s.ui.ashore"
      :name="s.trade.docked.name"
      :owner="s.trade.docked.owner"
      :torre="s.trade.docked.settlementId === 'torre-grigia'"
      :muted="s.audio.muted"
      :blocked="blocked"
      :reduced-motion="s.reducedMotion"
      :hull-id="s.ship.visualHullId"
      :damage-fraction="1 - s.trade.patrol.hull / patrol.hull"
      :quality="s.quality"
      :environment="s.environment"
      :look="draft ?? s.look"
      :preview="draft && preview"
      @mute="lab()?.setMuted(!s.audio.muted)"
      @return-aboard="lab()?.walk(null)"
      @move="s.ui.ashore && lab()?.walk($event)"
      @service="service"
      @customise="editLook({ ...s.look })"
      @cancel-edit="editLook(null)"
    />
    <CaptainEditor
      v-if="draft"
      v-model="draft"
      :pending="savingLook"
      :refusal="lookRefusal"
      @preview="preview = $event"
      @save="saveLook"
      @cancel="editLook(null)"
    />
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
      <button
        type="button"
        class="jobs"
        @click="
          tavern?.close();
          s.ui.contractsOpen = true;
        "
      >
        View contracts
      </button>
      <button type="button" autofocus @click="tavern?.close()">Back to the square</button>
    </dialog>
  </div>
</template>
<style scoped>
.port-visit {
  position: fixed;
  inset: var(--safe-top, 0px) var(--safe-right, 0px) var(--safe-bottom, 0px) var(--safe-left, 0px);
}
/* Cover the sea scene behind the system bars as well as the quay. */
.port-visit::before {
  content: '';
  position: fixed;
  inset: 0;
  pointer-events: auto;
  background: #132f3f;
}
.tavern {
  pointer-events: auto;
  box-sizing: border-box;
  max-width: min(28.7em + 2px, var(--safe-width, 100dvw) - 1rem);
  max-height: calc(var(--safe-height, 100dvh) - 1rem);
  overflow: auto;
  overscroll-behavior: contain;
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
.tavern button {
  min-height: 42px;
  margin: 0.25em 0.5em 0.25em 0;
}
.tavern button.jobs {
  background: var(--hud-gold);
  color: #163442;
}
.tavern::backdrop {
  background: #03111a88;
}
</style>
