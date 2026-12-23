<script setup lang="ts">
import { computed } from 'vue';
import tuning from '@shared/data/pve/kraken.json';
import type { BattleReading, Order } from './battle';

const props = defineProps<{ s: BattleReading }>();
const emit = defineEmits<{
  order: [action: Order];
  trim: [step: number];
  steer: [direction: number];
  row: [];
  leave: [];
  again: [];
}>();
const title = { escaped: 'Clear of the Kraken', victory: 'The Kraken yields', sunk: 'Brig lost at sea' };
const threat = { slam: 'Hull slam', grab: 'Tentacle grab', dive: 'Diving surge' };
const stamp = computed(
  () => Math.floor(props.s.elapsed / 60) + '∶' + String(Math.floor(props.s.elapsed) % 60).padStart(2, '0'),
);
const bank = computed(() => props.s[props.s.side]);
const lining = computed(() => {
  const s = props.s;
  if (!s.shot) return 'Magazine empty · Sail clear';
  if (s.firing) return 'Shots away';
  if (s.broken && s.warning) return 'Grip broken';
  if (!s.exposed) return s.range > 200 ? 'Beyond the arms' : 'Watch the water';
  if (!bank.value.pieces.some((gun) => gun.reach)) return 'Out of range';
  if (!s.bears) return 'Turn ' + (s.error > 0 ? 'right ' : 'left ') + Math.round(Math.abs(s.error)) + '°';
  if (!bank.value.ready) return 'Reloading · ' + bank.value.wait + ' s';
  return s.side === 'port' ? 'Port guns bear' : 'Starboard guns bear';
});
const signal = computed(() => {
  const s = props.s;
  if (s.grip) return s.canFire ? 'Caught · Fire to break free' : 'Caught · ' + s.grip + ' s left';
  if (s.warning && !s.broken) {
    const advice = !s.threatened
      ? 'Clear'
      : s.brace
        ? 'Braced'
        : s.repair
          ? 'Repairing'
          : s.warning === 'grab' && s.canFire
            ? 'Fire now'
            : s.impactSec < tuning.ship.braceSec && s.canBrace
              ? 'Brace now'
              : 'Steer clear';
    return threat[s.warning] + ' in ' + Math.ceil(s.impactSec) + ' s · ' + advice;
  }
  if (s.repair) return 'Patching the hull · ' + s.repair + ' s';
  if (s.notice) return s.notice;
  if (!s.shot) return 'Set sail beyond the hunting ground';
  if (s.elapsed < 8) return 'Bring the guns to bear or sail clear';
  if (s.sails !== 'furled' && s.speedKn < 0.7 && s.heading > 64 && s.heading < 136) return 'Head to wind · Turn or row';
  if (s.speedKn > 1.5) return 'Open water · ' + s.outward + '° · ' + s.edge + ' m';
  if (s.furious) return 'Kraken enraged · Watch for a faster strike';
  return 'Pass ' + s.wave + ' · ' + Math.round(s.range) + ' m · ' + stamp.value;
});
function turn(e: PointerEvent, direction: number) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  emit('steer', direction);
}
</script>

<template>
  <div class="condition card" aria-label="Condition">
    <strong>Kraken</strong
    ><span class="meter"><i :style="{ width: (s.strength / tuning.strength) * 100 + '%' }"></i></span
    ><b>{{ s.strength }}</b> <strong>Hull</strong
    ><span class="meter hull"><i :style="{ width: (s.hull / tuning.ship.hull) * 100 + '%' }"></i></span
    ><b>{{ s.hull }}</b>
  </div>
  <section v-if="s.outcome && s.showResult" class="card result" aria-label="Encounter result">
    <small>Practice at sea · {{ stamp }}</small>
    <h2>{{ title[s.outcome] }}</h2>
    <p v-if="s.outcome === 'escaped'">You sailed beyond its hunting ground.</p>
    <p v-else-if="s.outcome === 'sunk'">The crew made it to the boats. A fresh practice brig is ready.</p>
    <p v-else>Prize of {{ s.prize }} silver for this drill. Your captain’s purse is unchanged.</p>
    <span>{{ s.wave }} {{ s.wave === 1 ? 'pass' : 'passes' }} · {{ s.hits }} hits · {{ s.hull }} hull left</span>
    <footer>
      <button class="gold" @click="emit('again')">Fight again</button
      ><button @click="emit('leave')">Leave practice</button>
    </footer>
  </section>
  <template v-else-if="!s.outcome">
    <div class="card signal" :class="{ danger: (s.warning && s.threatened && !s.broken) || s.grip }" role="status">
      {{ signal }}
    </div>
    <section class="console card" aria-label="Battle stations">
      <div class="helm">
        <div class="readout">
          <strong>{{ s.heading }}°</strong><span>{{ s.speedKn.toFixed(1) }} kn · {{ s.sails }}</span
          ><span class="distance">Clear {{ s.outward }}° · {{ s.edge }} m</span>
        </div>
        <div class="wheel">
          <button
            v-for="direction in [-1, 1]"
            :key="direction"
            class="turn"
            :class="{ right: direction === 1 }"
            :aria-label="direction < 0 ? 'Turn left' : 'Turn right'"
            :title="direction < 0 ? 'Turn left · A' : 'Turn right · D'"
            @pointerdown="turn($event, direction)"
            @lostpointercapture="emit('steer', 0)"
            @keydown.space.prevent="emit('steer', direction)"
            @keydown.enter.prevent="emit('steer', direction)"
            @keyup="emit('steer', 0)"
            @blur="emit('steer', 0)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11h7a7 7 0 0 1 7 7v2M10 5l-6 6 6 6" /></svg>
          </button>
          <button
            aria-label="Reduce sail"
            title="Reduce sail · S"
            :disabled="s.sails === 'furled'"
            @click="emit('trim', -1)"
          >
            −<svg viewBox="0 0 22 22" aria-hidden="true"><path class="cloth" d="M2 19h12V2Zm15 0h4l-4-10Z" /></svg>
          </button>
          <button
            aria-label="Increase sail"
            title="Increase sail · W"
            :disabled="s.sails === 'full'"
            @click="emit('trim', 1)"
          >
            +<svg viewBox="0 0 22 22" aria-hidden="true"><path class="cloth" d="M2 19h12V2Zm15 0h4l-4-10Z" /></svg>
          </button>
          <button title="Oars · O" :aria-pressed="s.rowing" @click="emit('row')">Oars</button>
        </div>
      </div>
      <div class="ordnance">
        <div class="readout">
          <span>Port {{ s.port.ready }}/3</span><strong>{{ s.shot }} shot</strong
          ><span>Stbd {{ s.starboard.ready }}/3</span>
        </div>
        <div class="actions">
          <button :disabled="!s.canBrace" aria-label="Brace" title="Brace · B" @click="emit('order', 'brace')">
            {{ s.brace ? 'Braced' : 'Brace' }}<small v-if="s.brace">{{ s.brace }} s</small
            ><small v-else-if="s.braceIn && !s.broken">in {{ s.braceIn }} s</small>
          </button>
          <button
            :disabled="!s.canFire"
            class="fire"
            :class="{ gold: s.canFire }"
            :aria-label="'Fire ' + s.side"
            title="Fire · F"
            @click="emit('order', 'fire')"
          >
            <b>Fire {{ s.side }}</b
            ><small>{{ lining }}</small>
          </button>
          <button :disabled="!s.canRepair" aria-label="Repair" title="Repair · R" @click="emit('order', 'repair')">
            Repair<small>{{ s.repair ? s.repair + ' s' : s.repairs + ' left' }}</small>
          </button>
        </div>
      </div>
    </section>
  </template>
</template>

<style scoped>
* {
  box-sizing: border-box;
}
.card {
  position: absolute;
  background: var(--m-panel);
  border: 1px solid var(--line);
  border-radius: 15px;
  box-shadow:
    inset 0 0 0 2px var(--m-shade),
    0 5px 16px var(--m-shade);
  font-variant-numeric: tabular-nums;
}
.condition {
  top: 14px;
  left: 15px;
  display: grid;
  grid-template-columns: auto 1fr 3ch;
  gap: 6px 10px;
  width: min(280px, 100% - 190px);
  align-items: center;
  padding: 11px 15px;
  font-size: 14px;
}
.condition b {
  text-align: right;
}
.meter {
  height: 8px;
  background: var(--m-deep);
  border-radius: 4px;
  box-shadow: 0 1px 0 #c6b2934d;
  overflow: hidden;
}
.meter i {
  display: block;
  height: 100%;
  background: linear-gradient(#ffbd8b, #e36c48);
}
.hull i {
  background: linear-gradient(#9dedda, #38acac);
}
.signal,
.result,
.console {
  left: 50%;
  transform: translateX(-50%);
  text-align: center;
}
.signal {
  top: 22px;
  max-width: calc(100% - 609px);
  width: max-content;
  padding: 10px 20px;
  font-weight: 650;
  font-size: 16px;
  text-shadow: 0 1px 2px #0a0604;
}
.danger {
  color: var(--m-title);
  /* Drawing a new gradient stalled the first attack warning in Edge. */
  background: var(--m-wax-face);
  border-color: var(--m-brass);
}
.console {
  bottom: 17px;
  width: min(810px, 100% - 20px);
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 10px 13px 13px;
  gap: 20px;
  pointer-events: auto;
}
.readout,
.wheel,
.actions,
footer {
  display: grid;
  gap: 6px;
  align-items: stretch;
}
.readout {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  color: var(--m-dim);
  font-size: 14px;
  margin: 0 3px 7px;
}
.readout strong {
  font-size: 16px;
  color: var(--gold);
}
.actions {
  grid-template-columns: 1fr 2.3fr 1fr;
}
.wheel {
  grid-template-columns: 1fr 1fr 1fr 1.15fr 1fr;
}
.right {
  order: 1;
}
.right svg {
  transform: scaleX(-1);
}
button {
  appearance: none;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  min-width: 44px;
  min-height: 53px;
  padding: 3px 6px;
  cursor: pointer;
  background: var(--m-raised);
  border: 1px solid var(--m-line);
  color: var(--m-text);
  border-radius: 10px;
  font: inherit;
  font-weight: 600;
  touch-action: manipulation;
}
button small {
  font-weight: 500;
  line-height: 1.2;
  font-size: 12px;
}
button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 1px;
}
button:hover:enabled {
  filter: brightness(1.14);
}
button:disabled {
  background: var(--m-raised);
  color: var(--m-dim);
  cursor: default;
}
button.fire:disabled {
  color: var(--m-dim);
}
.fire:disabled small {
  color: var(--m-title);
}
.gold,
button[aria-pressed='true'] {
  background: var(--m-gold);
  border-color: var(--m-title);
  color: var(--ink);
}
.wheel button {
  flex-direction: row;
  font-size: 18px;
}
.wheel button[aria-pressed] {
  font-size: 15px;
}
.turn {
  touch-action: none;
  color: var(--gold);
  background: var(--m-raised);
}
.turn:active {
  background: var(--m-raised);
}
svg {
  width: 24px;
  height: 24px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.cloth {
  stroke: none;
  fill: currentColor;
}
.result {
  pointer-events: auto;
  bottom: max(14px, env(safe-area-inset-bottom));
  padding: 18px;
  max-width: min(420px, 100% - 22px);
  width: 100%;
  max-height: calc(100% - 86px);
  overflow: auto;
}
.result small,
.result span {
  color: var(--m-dim);
}
h2 {
  font: 600 27px var(--m-serif);
  color: var(--gold);
  margin: 7px 0;
}
.result p {
  margin: 8px 0;
}
footer {
  grid-template-columns: 1fr 1fr;
  margin-top: 18px;
}
@media (min-aspect-ratio: 6/5) {
  .result {
    left: auto;
    right: max(16px, env(safe-area-inset-right));
    max-width: min(400px, 47%);
    transform: none;
  }
}
@media (max-height: 610px) {
  .result {
    padding: 10px 12px;
    font-size: 14px;
  }
  .result p {
    margin: 4px 0;
  }
  .result h2 {
    margin: 4px 0;
    font-size: 23px;
  }
  .result footer {
    margin-top: 10px;
  }
}
@media (max-width: 960px) {
  .signal {
    top: 87px;
    max-width: calc(100% - 18px);
    font-size: 14px;
    padding: 7px 14px;
  }
}
@media (max-width: 720px), (max-height: 520px) {
  .console {
    bottom: 6px;
    width: min(750px, 100% - 12px);
    padding: 7px;
    gap: 10px;
  }
  .condition {
    top: 6px;
    left: 6px;
    width: min(218px, 100% - 154px);
    padding: 6px 9px;
    gap: 4px 6px;
    font-size: 12px;
    border-radius: 12px;
  }
  .meter {
    height: 6px;
  }
  .signal {
    top: 66px;
  }
  .readout {
    font-size: 12px;
    margin: 0 2px 4px;
  }
  .readout strong {
    font-size: 14px;
  }
  .actions,
  .wheel {
    gap: 4px;
  }
  button {
    font-size: 14px;
    min-height: 46px;
    padding: 2px;
  }
  .fire b {
    font-size: 14px;
  }
  .wheel svg {
    width: 21px;
  }
}
@media (max-width: 719px) and (min-height: 521px) {
  .console {
    grid-template-columns: 1fr;
    width: min(460px, 100% - 12px);
    gap: 7px;
  }
}
@media (max-height: 520px) {
  .signal {
    top: 7px;
    max-width: calc(100% - 444px);
    font-size: 13px;
    border-radius: 10px;
    padding: 6px 9px;
    left: calc(50% + 36px);
  }
  .condition {
    width: 180px;
  }
  .console {
    gap: 7px;
  }
  .wheel button[aria-pressed] {
    font-size: 13px;
  }
  .readout {
    font-size: 12px;
  }
}
@media (max-width: 690px) and (max-height: 520px) {
  .signal {
    max-width: calc(100% - 332px);
    left: calc(50% + 8px);
    padding: 6px;
    font-size: 12px;
  }
  .condition {
    width: 153px;
  }
  .actions button,
  .actions b {
    font-size: 12px;
  }
  .actions small {
    font-size: 11px;
  }
  .actions {
    grid-template-columns: 1fr 2.1fr 1fr;
  }
  .wheel svg {
    width: 17px;
  }
  .wheel button {
    min-width: 38px;
  }
  .wheel button[aria-pressed] {
    font-size: 12px;
  }
  .readout strong,
  .readout {
    font-size: 11px;
  }
}
</style>
