<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount } from 'vue';
import { orders, shortcuts, patrol, type Order } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { hasHudModal, type LabState } from './state';
import { defeatRecap } from './defeatRecap';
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
const recentDamage = computed(() => {
  const b = battle.value;
  if (!b?.lastLoss || b.outcome || b.elapsed - b.lastLoss.at > 4) return '';
  const label = { ram: 'Collision', hit: 'Shot', block: 'Braced', repelled: 'Repelled' };
  return label[b.lastLoss.cause] + ' −' + b.lastLoss.amount;
});
const danger = computed(() => {
  const b = battle.value;
  return b && (b.collisionRisk || (b.range <= patrol.rangeM && b.incoming < patrol.braceSec));
});
const guidance = computed(() => {
  const hint = (text: string, ...highlight: Order[]) => ({ text, highlight });
  const b = battle.value;
  if (!b || b.outcome || b.boardAt) return hint('');
  if (b.range > patrol.rangeM) return hint('Close to ' + patrol.rangeM + ' m to fire');
  if (b.collisionRisk) {
    if (!b.reason.brace) return hint('Turn away or Brace now', 'brace');
    return hint(b.braced ? 'Braced · Turn away' : 'Turn away');
  }
  if (b.braced && b.braceAt + patrol.braceSec > b.attackAt) return hint('Braced for shot');
  if (danger.value) {
    if (!b.reason.brace) return hint('Brace now', 'brace');
    if (b.braceAt + patrol.braceRecoverySec < b.attackAt) return hint('Brace when ready');
    return !b.reason.patch ? hint('Patch now', 'patch') : hint('Sail beyond ' + patrol.rangeM + ' m');
  }
  if (!b.reason.fire && !b.reason.deck) return hint('Fire + Deck now', 'fire', 'deck');
  if (!b.reason.fire) return hint('Fire now', 'fire');
  if (!b.reason.deck) return hint('Use Deck now', 'deck');
  if (!b.battery) return hint('Turn side-on to fire');
  return hint('Reloading');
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
  if (b.outcome === 'defeat') return defeatRecap(b);
  if (b.outcome === 'escaped') return 'Pursuit ended · No bounty';
  if (b.boardAt) return 'Boarding · ' + phase.value + ' · ' + (b.boardAt - b.elapsed).toFixed(1) + ' s';
  if (b.event && b.elapsed - b.eventAt < 2.8)
    return {
      deck: 'Deck cannon · −' + b.amount + ' pirate hull',
      fire: (b.firedFrom ?? 'Hit') + ' · −' + b.amount + ' pirate hull',
      hit: 'Pirate shot · −' + b.amount + ' hull',
      block: 'Pirate shot reduced · −' + b.amount + ' hull',
      brace: b.braced ? 'Braced · Reduced damage' : 'Brace ended',
      patch: 'Patched · +' + b.amount + ' hull',
      ram: 'Collision · −' + (b.impact?.taken ?? 0) + ' hull · −' + b.amount + ' pirate hull',
      scrape: 'Hull scrape · No damage',
      repelled: 'Repelled · Roll ' + b.grapple?.roll + ' > ' + b.grapple?.chance + '% · −' + b.amount + ' hull',
      board: 'Boarding',
      lost: 'Grapples slipped',
      miss: 'Pirates missed',
      captured: 'Prize taken',
    }[b.event];
  if (b.range > patrol.rangeM) return 'Neither ship can fire · Keep clear to escape';
  if (!b.reason.board) return 'Failed boarding costs up to ' + patrol.repelCost + ' hull and crew';
  if (!b.reason.patch && info.value!.hull <= patrol.hull / 3) return 'Low hull · Patch once or turn away';
  if (!b.reason.brace && !danger.value) return 'Brace below ' + patrol.braceSec + ' s to reduce the hit';
  if (!b.battery) return 'Target astern · Deck fires in any direction';
  return 'Fire and Deck reload separately';
});
function preview(order: Order) {
  const b = battle.value;
  if (!b) return '';
  if (order === 'brace' && b.braced) return 'Active ' + (b.braceAt + patrol.braceSec - b.elapsed).toFixed(1) + ' s';
  return (
    b.reason[order] ||
    {
      fire: (b.battery === 'Starboard' ? 'Stbd' : b.battery) + ' −' + b.fireDamage,
      deck: '−' + patrol.deckDamage,
      brace: patrol.braceSec + ' s',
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
        >{{ bearing }} · {{ Math.ceil(battle.range) }} m<span v-if="battle.range < 40 && !battle.outcome">
          · Gap {{ battle.gap.toFixed(1) }} m</span
        ></span
      >
    </div>
    <div class="hulls">
      <label
        >Your hull · {{ battle.outcome === 'defeat' ? 0 : info.hull }}
        <b v-if="recentDamage" class="danger">{{ recentDamage }}</b><progress
          aria-label="Your hull"
          :value="battle.outcome === 'defeat' ? 0 : info.hull"
          :max="patrol.hull"
      /></label>
      <label
        >Pirate · {{ battle.enemy }}<progress aria-label="Pirate hull" :value="battle.enemy" :max="patrol.enemyHull"
      /></label>
    </div>
    <div v-if="!battle.outcome && !battle.boardAt" class="line threat" :class="{ danger }">
      <b v-if="battle.range <= patrol.rangeM">Pirate shot in {{ battle.incoming.toFixed(1) }} s</b>
      <span v-else>{{ tactics[battle.tactic] }} · Out of range</span>
      <b role="status">{{ guidance.text }}</b>
    </div>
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
        :class="{ suggested: guidance.highlight.includes(order) }"
        :disabled="!!battle.reason[order]"
        :title="order === 'deck' ? 'Deck cannon · all directions · separate reload' : undefined"
        :aria-keyshortcuts="shortcuts[order]"
        @click="act(order)"
      >
        <kbd aria-hidden="true">{{ shortcuts[order] }}</kbd>{{ names[order] }}
        <small>{{ preview(order) }}</small>
      </button>
    </div>
    <b v-if="battle.collisionRisk && !battle.outcome && !battle.boardAt" class="danger" role="alert"
      >Collision risk · Slow down</b
    >
    <div class="message" role="status">{{ message }}</div>
    <div v-if="!battle.outcome && (battle.gap <= 12 || battle.boardAt)" class="crew">
      <span>You · {{ battle.odds.yours.hands }} · Lv {{ battle.odds.yours.level }} · {{ battle.odds.yours.arms }}</span>
      <b title="Boarding chance">Board {{ battle.boardAt ? battle.grapple?.chance : battle.odds.chance }}%</b>
      <span
        >Foe · {{ battle.odds.theirs.hands }} · Lv {{ battle.odds.theirs.level }} · {{ battle.odds.theirs.arms }}</span
      >
    </div>
    <div v-if="!battle.outcome && !battle.boardAt" class="goal">
      Sink or board · Escape beyond {{ patrol.breakOffM }} m or survive
      {{ Math.max(0, Math.ceil(patrol.pursuitSec - battle.elapsed)) }} s
    </div>
    <span v-if="battle.outcome === 'victory'">Merchant reputation {{ s.trade?.piracy.reputation }} · </span>
    <span v-if="battle.outcome">Hull {{ info.hull }}/{{ patrol.hull }} · {{ info.repairs }} at the shipyard</span>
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
.hulls label:first-child {
  flex: 1.5;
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
.threat {
  border-block: 1px solid var(--hud-border);
  padding: 0.22em 0;
}
.goal {
  text-align: center;
  font-size: 0.94em;
  margin-top: 0.35em;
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
button.suggested:enabled {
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
