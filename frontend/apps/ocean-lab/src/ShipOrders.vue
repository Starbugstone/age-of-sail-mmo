<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { patrol, type ParleyAction } from '@aos/trade-lab';
import { routeDistance } from './route';
import { hasHudModal, type LabState } from './state';
import type { LabHandle } from './lab';
import MerchantRaids from './MerchantRaids.vue';
import { OFFLINE_ONLY } from './command';

const props = defineProps<{
  contact: NonNullable<LabState['ui']['contact']>;
  state: LabState;
  lab: () => LabHandle | null;
}>();
const emit = defineEmits<{ hunt: [] }>();
const s = props.state;
const menu = ref<HTMLElement>();
const hunt = computed(() => s.trade!.patrol);
const battle = computed(() => hunt.value.battle);
const range = computed(() => {
  const pos = hunt.value.raider?.pos;
  return pos && Math.ceil(routeDistance(pos, s.ship.pos));
});
const selected = ref<ParleyAction>();
const offer = computed(() => hunt.value.parley.find((p) => p.action === selected.value));
const notice = ref('');
function close() {
  s.ui.contact = null;
  document.getElementById('renderCanvas')?.focus({ preventScroll: true });
}
function outside(event: PointerEvent) {
  const target = event.target;
  // Water input handles dismissal so the first tap doesn't also change course.
  if (target instanceof Element && target.id !== 'renderCanvas' && !menu.value?.contains(target)) s.ui.contact = null;
}
function focus() {
  selected.value = undefined;
  notice.value = '';
  menu.value?.focus({ preventScroll: true });
}
onMounted(() => {
  focus();
  window.addEventListener('pointerdown', outside, true);
});
onUnmounted(() => {
  window.removeEventListener('pointerdown', outside, true);
  s.ui.contact = null;
});
watch(() => props.contact, focus, { flush: 'post' });
watch(
  () => hasHudModal(s.ui),
  (modal) => {
    if (modal) s.ui.contact = null;
  },
);
function challenge() {
  if (!s.trade?.features.patrol) return;
  if (!hunt.value.inRange) emit('hunt');
  else {
    const response = props.lab()?.battle({ action: 'engage', id: hunt.value.nextId });
    if (!response?.ok) {
      notice.value = response?.reason ?? '';
      return;
    }
  }
  close();
}
function order(action: ParleyAction | 'fire') {
  const b = battle.value;
  if (!b || b.outcome) return;
  const response = props.lab()?.battle({ action, id: b.id, revision: b.revision });
  if (response?.ok) close();
  else notice.value = response?.reason ?? '';
}
function track() {
  s.ui.trackPirate = true;
  close();
}
</script>

<template>
  <div
    ref="menu"
    class="contact-menu"
    role="dialog"
    aria-label="Ship orders"
    tabindex="-1"
    :style="{ '--pick-x': contact.x + 'px', '--pick-y': contact.y + 'px' }"
    @contextmenu.prevent
    @keydown.esc.stop.prevent="close"
  >
    <MerchantRaids
      v-if="contact.id !== 'red-kestrel'"
      :key="contact.id"
      :state="s"
      :lab="lab"
      :target-id="contact.id"
      @close="close"
    />
    <section v-else class="raider">
      <header>
        <h2>{{ patrol.name }}</h2>
        <button type="button" aria-label="Close ship orders" @click="close">×</button>
      </header>
      <p>Pirate patrol · {{ range }} m</p>
      <template v-if="battle">
        <p v-if="battle.outcome">Pursuit ended.</p>
        <template v-else-if="offer">
          <p>{{ offer.terms }}</p>
          <p v-if="offer.reason">{{ offer.reason }}</p>
          <div class="actions">
            <button type="button" @click="selected = undefined">Cancel</button>
            <button type="button" :disabled="!!offer.reason" @click="order(offer.action)">
              Confirm {{ offer.action }}
            </button>
          </div>
        </template>
        <template v-else>
          <div class="actions">
            <button type="button" class="attack" :disabled="!!battle.reason.fire" @click="order('fire')">Attack</button>
            <button v-for="choice in hunt.parley" :key="choice.action" type="button" @click="selected = choice.action">
              {{ choice.label }}
            </button>
          </div>
          <p v-if="battle.reason.fire">Attack · {{ battle.reason.fire }}</p>
          <button type="button" class="track" @click="track">Track pirate</button>
        </template>
      </template>
      <template v-else>
        <p v-if="!s.trade?.features.patrol">{{ OFFLINE_ONLY }}</p>
        <p v-else-if="s.ship.anchor || s.trade?.fishing.cast || s.trade?.docked">
          Cast off, weigh anchor and stow the nets first.
        </p>
        <p v-else-if="hunt.hull < patrol.minimumHull">Repair your hull first.</p>
        <template v-else>
          <p v-if="!hunt.inRange">Set a course for the patrol. Entering the circle starts a pursuit.</p>
          <button type="button" @click="challenge">{{ hunt.inRange ? 'Attack' : 'Intercept pirate' }}</button>
        </template>
      </template>
      <p v-if="notice" role="status">{{ notice }}</p>
    </section>
  </div>
</template>
<style scoped>
.contact-menu {
  position: fixed;
  z-index: 4;
  box-sizing: border-box;
  width: min(21em, var(--safe-width) - 1.2em);
  max-height: min(25em, var(--safe-height) - 1.2em);
  overflow: auto;
  left: clamp(var(--safe-left) + 0.6em, var(--pick-x) + 0.75em, 100dvw - var(--safe-right) - 21.6em);
  top: clamp(var(--safe-top) + 0.6em, var(--pick-y) - 2em, 100dvh - var(--safe-bottom) - 25.6em);
  pointer-events: auto;
  padding: 0.6em 0.8em 0.8em;
  border-top: 3px solid var(--hud-border);
}
.contact-menu:focus {
  outline: none;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6em;
}
h2 {
  font:
    600 1.24em/1.2 Georgia,
    serif;
  margin: 0;
  color: var(--hud-gold);
}
button {
  min-width: 38px;
  min-height: 38px;
}
.actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.4em;
}
.attack:enabled {
  color: #ffd2be;
  border-color: #df896c;
}
.track {
  width: 100%;
  margin-top: 0.4em;
}
p {
  margin: 0.5em 0;
}
</style>
