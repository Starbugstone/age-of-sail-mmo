<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount } from 'vue';
import { orders, shortcuts, patrol, type Order } from '@aos/trade-lab';
import type { LabHandle } from './lab';
import { hasHudModal, type LabState } from './state';
import { defeatRecap } from './defeatRecap';
import { isFormControl } from './input';
import { OFFLINE_ONLY } from './command';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null }>();
const s = props.state;
const info = computed(() => s.trade?.patrol);
const battle = computed(() => info.value?.battle);
const names = { fire: 'Fire', deck: 'Deck', brace: 'Brace', patch: 'Patch', board: 'Board', cut: 'Cut lines' };
// Keep the familiar orders under the same fingers when the line-cutting prompt appears.
const usual = orders.filter((o) => o !== 'cut');
const latched = computed(() => battle.value?.rush?.stage === 'latched');
const pressure = computed(() => {
  const b = battle.value;
  if (!b || b.outcome || b.boardAt) return null;
  if (b.rush) return b.rush.remaining / (latched.value ? patrol.rush.latchSec : patrol.rush.approachSec);
  return b.range > patrol.rangeM ? null : Math.min(1, b.incoming / 7);
});
const tactics = {
  pursuit: 'Intercepting',
  press: 'Closing in',
  circle: 'Circling',
  withdraw: 'Pulling away',
  grappled: 'Grappled',
  staggered: 'Staggered',
  rush: 'Boarders approaching',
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
  const label = { ram: 'Collision', hit: 'Shot', block: 'Braced', repelled: 'Repelled', overrun: 'Overrun' };
  return label[b.lastLoss.cause] + ' −' + b.lastLoss.amount;
});
const danger = computed(() => {
  const b = battle.value;
  return b && (b.rush || b.collisionRisk || (b.range <= patrol.rangeM && b.incoming < patrol.braceSec));
});
const guidance = computed(() => {
  const hint = (text: string, ...highlight: Order[]) => ({ text, highlight });
  const b = battle.value;
  if (!b || b.outcome || b.boardAt) return hint('');
  if (latched.value) return b.reason.board ? hint('Cut free', 'cut') : hint('Cut or counter-board', 'cut', 'board');
  if (b.rush) return hint('Turn clear of her bow');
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
  if (latched.value)
    return (
      (b.reason.board ? 'Cut free' : 'Cut free or board at ' + b.odds.chance + '%') +
      ' · Overrun costs up to ' +
      patrol.rush.hullCost +
      ' hull and a hand'
    );
  if (b.rush) return 'Break away before they grapple, or stay close to counter-board.';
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
      cut: 'Lines cut · The raider is turning away',
      evaded: 'Boarders shaken off · The raider is turning away',
      overrun: 'Overrun · −' + b.amount + ' hull · A hand is out of the fight',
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
      cut: 'Break free',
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
      <strong class="name"
        ><svg viewBox="0 0 34 29" aria-hidden="true">
          <path d="M4 28 8 1" stroke="currentColor" stroke-width="2" />
          <path d="m8 2 24 6-10 5 8 8-24-5z" fill="#b24732" stroke="#f1b18a" />
          <path d="m11 7 6 2 2-2 2 2 5 1-7 1-2 4-2-4z" fill="#ffefce" /></svg
        >{{ patrol.name }}</strong
      ><span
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
    <p v-if="!s.trade?.features.patrol" class="line">{{ OFFLINE_ONLY }}</p>
    <div v-else class="commands">
      <div v-if="!battle.outcome && !battle.boardAt" class="line threat" :class="{ danger, latched }">
        <b v-if="battle.rush"
          >{{ latched ? 'Lines fast' : 'Boarding rush' }} · {{ battle.rush.remaining.toFixed(1) }} s</b
        >
        <b v-else-if="battle.range <= patrol.rangeM">Pirate shot in {{ battle.incoming.toFixed(1) }} s</b>
        <span v-else>{{ tactics[battle.tactic] }} · Out of range</span>
        <button
          v-if="latched"
          type="button"
          class="suggested cut"
          :disabled="!!battle.reason.cut"
          aria-keyshortcuts="4"
          @click="act('cut')"
        >
          <kbd aria-hidden="true">4</kbd>Cut lines
        </button>
        <b v-else role="status">{{ guidance.text }}</b>
        <i
          v-if="pressure !== null"
          class="pressure"
          :style="{ transform: 'scaleX(' + pressure + ')' }"
          aria-hidden="true"
        ></i>
      </div>
      <progress
        v-if="battle.boardAt && !battle.outcome"
        aria-label="Boarding progress"
        :value="patrol.boardSec - battle.boardAt + battle.elapsed"
        :max="patrol.boardSec"
      />
      <div v-else-if="!battle.outcome" class="orders">
        <button
          v-for="order in usual"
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
    <div v-if="!battle.outcome && !battle.boardAt && !battle.rush" class="goal">
      Sink or board · Escape beyond {{ patrol.breakOffM }} m or survive
      {{ Math.max(0, Math.ceil(patrol.pursuitSec - battle.elapsed)) }} s
    </div>
    <p v-if="battle.outcome && s.trade?.contracts.active?.kind === 'warrant' && s.trade.contracts.ready" class="notice">
      Warrant fulfilled · Dock at Velastra to collect
    </p>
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
.combat.panel {
  background: linear-gradient(110deg, #102634fa, #0d1e2af2 72%, #29262afa);
  border-top: 2px solid #d98459;
}
.name {
  display: inline-flex;
  align-items: center;
  gap: 0.32em;
}
.name svg {
  width: 1.5em;
}
.notice {
  color: #a4e7d2;
  font-weight: 650;
  margin: 0.15em 0;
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
.commands {
  display: contents;
}
.threat {
  border-block: 1px solid var(--hud-border);
  padding: 0.32em 0 0.45em;
  position: relative;
}
.pressure {
  position: absolute;
  inset: auto 0 -1px;
  height: 3px;
  transform-origin: left;
  background: var(--hud-gold);
}
.danger .pressure {
  background: #ff8863;
}
.threat.latched {
  background: linear-gradient(90deg, #802d2080, #7a291700);
  padding-left: 0.5em;
}
.combat .cut {
  min-height: 42px;
  min-width: 10em;
  font-weight: 700;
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
.combat button.suggested:enabled {
  background: #ffda98;
  color: #17242c;
}
.combat button.suggested kbd {
  color: inherit;
}
.combat button.suggested:enabled:hover {
  background: #ffedc5;
  color: #142530;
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
@media (max-width: 720px), (max-width: 1000px) and (max-height: 500px) {
  .combat {
    min-width: 0;
    padding: 4px 6px;
    font-size: calc(12px * var(--lab-ui-scale, 1));
    line-height: 1.2;
  }
  kbd {
    display: none;
  }
  .line,
  .hulls {
    gap: 6px;
  }
  .name {
    flex: none;
    font-size: 1.15em;
  }
  .name svg {
    width: 1.2em;
  }
  .name + span,
  .threat [role='status'] {
    text-align: right;
  }
  .name + span span {
    display: inline-block;
    margin-left: 0.25em;
  }
  .hulls {
    margin: 2px 0 3px;
  }
  /* Divide the space left by the two readings evenly between the gauges. */
  .combat .hulls label {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: 1 1 auto;
  }
  .hulls label + label {
    flex-direction: row-reverse;
  }
  .hulls progress {
    flex: 1;
    min-width: 2em;
    width: 0;
  }
  .threat {
    padding: 2px 0 4px;
  }
  .combat .cut {
    min-width: 7em;
    min-height: 44px;
  }
  .orders {
    margin-top: 4px;
    gap: 3px;
  }
  .combat .orders button {
    min-width: 0;
    min-height: 44px;
    padding: 2px 0;
    font-size: 1em;
    font-weight: 600;
    line-height: 1.1;
    overflow-wrap: anywhere;
  }
  .orders small {
    font-size: 0.875em;
    font-weight: 400;
  }
  .message {
    margin: 3px 0 0;
  }
  .goal {
    margin-top: 1px;
  }
}
@media (max-width: 1000px) and (max-height: 500px),
  (orientation: portrait) and (max-width: 479px) and (max-height: 650px) {
  /* At large text sizes the bearing and hull readings can each wrap to two lines.
     Put the timed controls first and reserve the Cut lines height before it appears. */
  .combat:has(.orders) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: max-content;
  }
  .commands,
  .threat,
  .orders {
    order: -2;
  }
  .hulls {
    order: -1;
  }
  .combat .threat {
    min-height: 44px;
    position: sticky;
    top: -4px;
    z-index: 1;
    background-color: #102634;
  }
  .orders button {
    /* Leave room for the sticky countdown when focus returns from below. */
    scroll-margin-top: 52px;
  }
}
@media (orientation: portrait) and (max-width: 479px) and (max-height: 650px) {
  /* Scroll the readings together beneath both rows of controls. */
  .combat:has(.orders) {
    height: clamp(144px, 30dvh, 174px);
    scrollbar-width: thin;
  }
  .combat:has(.orders) .commands {
    display: block;
    position: sticky;
    top: -4px;
    z-index: 1;
    background: #102634;
    padding-bottom: 2px;
  }
  .combat .threat {
    position: relative;
    top: auto;
    padding-block: 0 2px;
  }
  .orders {
    margin-top: 3px;
  }
  .combat:has(.orders) .hulls progress {
    min-width: 0;
  }
  /* Phone scrollbars can be hidden until the first swipe. */
  .combat:has(.orders) .hulls::after {
    content: '↕' / '';
    color: var(--hud-gold);
  }
}
</style>
