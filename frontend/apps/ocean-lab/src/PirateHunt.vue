<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount } from 'vue';
import { orders, shortcuts, patrol, type Order } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { hasHudModal, type LabState } from './state';
import { isFormControl } from './input';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;
const info = computed(() => s.trade?.patrol);
const battle = computed(() => info.value?.battle);
const names = { fire: 'Fire', deck: 'Deck', brace: 'Brace', patch: 'Patch', board: 'Board' };
const tactics = {
  pursuit: 'Intercepting',
  press: 'Closing in',
  circle: 'Circling',
  withdraw: 'Pulling away',
  grappled: 'Grappled',
  staggered: 'Staggered',
};
const bearing = computed(() => {
  const b = battle.value;
  if (!b) return '';
  const angle = Math.atan2(b.pos.x - s.ship.pos.x, b.pos.z - s.ship.pos.z) - s.ship.headingRad;
  if (Math.abs(Math.sin(angle)) < 0.32) return Math.cos(angle) > 0 ? 'Ahead' : 'Astern';
  return Math.sin(angle) > 0 ? 'Starboard' : 'Port';
});
const phase = computed(() => {
  const b = battle.value;
  if (!b?.boardAt) return '';
  const remaining = b.boardAt - b.elapsed;
  return remaining > patrol.boardSec - patrol.haulSec
    ? 'Haul alongside'
    : remaining > 2.5
      ? 'Cross the rails'
      : 'Fight for the deck';
});
const message = computed(() => {
  const b = battle.value;
  if (!b) return '';
  if (b.outcome === 'victory')
    return b.captured
      ? 'Prize taken · ' +
          (b.grapple ? b.grapple.roll + ' ≤ ' + b.grapple.chance + '% · ' : '') +
          '+' +
          info.value?.capturePay +
          ' and ' +
          patrol.prize.units +
          ' casks of wine'
      : 'Raider sunk · +' + info.value?.bounty;
  if (b.outcome === 'defeat') return 'Plundered · Lost a fifth of each good. Sail home for repairs.';
  if (b.outcome === 'escaped') return 'Pursuit ended · No bounty';
  if (b.boardAt) return 'Boarding · ' + phase.value + ' · ' + (b.boardAt - b.elapsed).toFixed(1) + ' s';
  if (b.event && b.elapsed - b.eventAt < 2.8)
    return {
      deck: 'Deck cannon · −' + b.amount + ' pirate hull',
      fire: (b.firedFrom ?? 'Hit') + ' · −' + b.amount + ' pirate hull',
      hit: 'Hit · −' + b.amount + ' hull',
      block: 'Braced · −' + b.amount + ' hull',
      brace: 'Crew braced',
      patch: 'Patched · +' + b.amount + ' hull',
      ram: 'Collision · −' + (b.impact?.taken ?? 0) + ' hull · −' + b.amount + ' pirate hull',
      scrape: 'Hull scrape · No damage',
      repelled: 'Repelled · Roll ' + b.grapple?.roll + ' > ' + b.grapple?.chance + '% · −' + b.amount + ' hull',
      board: 'Boarding',
      lost: 'Grapples slipped',
      miss: 'Pirates missed',
      captured: 'Prize taken',
    }[b.event];
  if (b.reason.board === 'Slow approach') return 'Closing fast · Brace for impact or turn away';
  if (b.range > patrol.rangeM) return 'Sail clear or close to 75 m · ' + info.value?.bounty;
  if (!b.reason.board) return 'Board for wine · Repelled costs 12 hull and crew';
  if (!b.battery) return 'Target astern · Use the deck cannon';
  return b.broadside ? 'Broadside lined up · Bonus damage' : 'Turn side-on for a stronger broadside';
});
function preview(order: Order) {
  const b = battle.value;
  if (!b) return '';
  return (
    b.reason[order] ||
    {
      fire: (b.battery === 'Starboard' ? 'Stbd' : b.battery) + ' −' + b.fireDamage,
      deck: '−' + patrol.deckDamage,
      brace: '2.5 s',
      patch: '+' + b.patch,
      board: b.odds.chance + '% chance',
    }[order]
  );
}
function act(action: Order) {
  const b = battle.value;
  if (!b || b.outcome || b.reason[action]) return;
  props.lab()?.battle({ action, id: b.id, revision: b.revision });
}
function shortcut(e: KeyboardEvent) {
  const order = orders.find((o) => shortcuts[o] === e.key);
  if (!order || e.repeat || e.ctrlKey || e.altKey || e.metaKey || hasHudModal(s.ui) || isFormControl(e.target)) return;
  e.preventDefault();
  act(order);
}
onMounted(() => window.addEventListener('keydown', shortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut));
</script>
<template>
  <section v-if="battle && info" class="combat panel" aria-label="Pirate pursuit">
    <div class="line">
      <strong>{{ patrol.name }}</strong><span
        >{{ bearing }} · {{ Math.round(battle.range) }} m<span v-if="battle.range < 40 && !battle.outcome">
          · Gap {{ battle.gap.toFixed(1) }} m</span
        ></span
      >
    </div>
    <div class="hulls">
      <label
        >Your hull · {{ info.hull }}<progress aria-label="Your hull" :value="info.hull" :max="patrol.hull"
      /></label>
      <label
        >Pirate · {{ battle.enemy }}<progress aria-label="Pirate hull" :value="battle.enemy" :max="patrol.enemyHull"
      /></label>
    </div>
    <div v-if="!battle.outcome" class="crew">
      <span>You · {{ battle.odds.yours.hands }} · Lv {{ battle.odds.yours.level }} · {{ battle.odds.yours.arms }}</span>
      <b title="Boarding chance">Board {{ battle.boardAt ? battle.grapple?.chance : battle.odds.chance }}%</b>
      <span
        >Foe · {{ battle.odds.theirs.hands }} · Lv {{ battle.odds.theirs.level }} · {{ battle.odds.theirs.arms }}</span
      >
    </div>
    <div
      v-if="!battle.outcome && !battle.boardAt"
      class="line"
      :class="{ danger: battle.incoming <= 2.5 && !battle.braced }"
    >
      {{ tactics[battle.tactic] }}
      <b v-if="battle.braced">Braced</b>
      <b v-else-if="battle.range <= patrol.rangeM">Incoming · {{ battle.incoming.toFixed(1) }} s</b>
      <span v-else>Out of range</span>
    </div>
    <div class="message" role="status">{{ message }}</div>
    <progress
      v-if="battle.boardAt && !battle.outcome"
      aria-label="Boarding progress"
      :value="patrol.boardSec - battle.boardAt + battle.elapsed"
      :max="patrol.boardSec"
    />
    <div v-else-if="!battle.outcome" class="orders">
      <button
        v-for="order in orders"
        :key="order"
        :disabled="!!battle.reason[order]"
        :title="order === 'deck' ? 'Deck cannon · all directions · separate reload' : undefined"
        :aria-keyshortcuts="shortcuts[order]"
        @click="act(order)"
      >
        <kbd aria-hidden="true">{{ shortcuts[order] }}</kbd>{{ names[order] }}
        <small>{{ preview(order) }}</small>
      </button>
    </div>
    <span v-else>Hull {{ info.hull }}/{{ patrol.hull }} · {{ info.repairs }} at the shipyard</span>
  </section>
</template>
<style scoped>
.combat {
  padding: 0.65em 0.8em;
  pointer-events: auto;
  font-variant-numeric: tabular-nums;
  max-height: 100%;
  overflow: auto;
  box-sizing: border-box;
  line-height: 1.35;
}
.line,
.hulls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.8em;
}
strong {
  font:
    600 1.3em Georgia,
    serif;
  color: var(--hud-gold);
}
.hulls {
  margin: 0.35em 0 0.5em;
}
.hulls label {
  flex: 1;
  min-width: 0;
}
.hulls label + label {
  text-align: right;
}
progress {
  display: block;
  width: 100%;
  height: 0.65em;
  accent-color: #7cdad1;
}
.hulls label + label progress {
  accent-color: #ed976f;
}
.message {
  margin: 0.25em 0;
  color: var(--hud-gold);
}
.danger {
  color: #ffb597;
}
.crew {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.86em;
  gap: 0.22em;
}
.crew b {
  color: var(--hud-gold);
  font-size: 1.15em;
}
.crew span:last-child {
  text-align: right;
}
.orders {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.3em;
  margin-top: 0.45em;
}
.combat .orders button {
  padding: 0.35em 0.1em;
  line-height: 1.2;
  min-height: 4.25em;
  font-size: 0.94em;
}
button:first-child:enabled {
  background: #ffda98;
  color: #17242c;
}
button:disabled {
  opacity: 0.72;
}
small {
  display: block;
  font-size: 0.8em;
}
kbd {
  font-size: 0.77em;
  margin-right: 0.32em;
  opacity: 0.76;
}
@media (max-width: 750px) {
  kbd {
    display: none;
  }
  .combat {
    font-size: 0.94em;
    padding: 0.5em;
  }
  .orders {
    gap: 0.15em;
  }
}
</style>
