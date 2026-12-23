<script setup lang="ts">
import { computed } from 'vue';
import type { KrakenAction, KrakenReport, MovementPlan } from '@aos/net-sync';
import { helmReading, outcome } from './helm';

const props = defineProps<{
  report: KrakenReport;
  plan: MovementPlan;
  now: number;
  stamped: number;
  compact: boolean;
  pending?: KrakenAction;
  failure: string;
}>();
defineEmits<{ order: [action: KrakenAction]; dismiss: [] }>();
const b = computed(() => props.report.battle);
const hud = computed(() => b.value && helmReading(b.value, props.report.window, props.plan, props.now, props.stamped));
const stale = computed(() => props.now - props.stamped > 3500);
const done = computed(() => !!b.value && (!!b.value.result || b.value.status !== 'fighting'));
const sunk = computed(() => b.value?.ships.filter((s) => s.status === 'sunk').length ?? 0);
</script>

<template>
  <section class="hunt" :class="{ compact }" aria-label="Kraken hunt" data-testid="kraken-helm">
    <div v-if="report.waiting" class="status plaque" role="status">
      <strong>Hunt full · {{ report.window.maxParticipants }} ships</strong>
      <span>Wait here for a place or sail clear. No damage while waiting.</span>
    </div>
    <template v-else-if="b && hud">
      <div v-if="done" class="status result plaque" data-testid="kraken-result">
        <strong role="status">{{ outcome(b) }}</strong>
        <span
          >{{ b.hits }} hits · {{ b.fired }} rounds fired<span v-if="b.status === 'sunk'"> · Crew rescued</span></span
        >
        <button type="button" @click="$emit('dismiss')">Dismiss</button>
      </div>
      <template v-else>
        <div class="status plaque" :class="{ urgent: hud.urgent }" data-testid="kraken-status">
          <div class="numbers">
            <strong>Kraken {{ hud.left }}%</strong>
            <span>Hull {{ b.hull }}</span>
            <span data-testid="kraken-ships"
              >{{ b.ships.length }} {{ b.ships.length === 1 ? 'ship' : 'ships'
              }}<template v-if="sunk"> · {{ sunk }} sunk</template></span
            >
          </div>
          <div class="gauge" aria-hidden="true"><div :style="{ width: hud.left + '%' }"></div></div>
          <b role="status" data-testid="kraken-warning">{{ hud.status }}</b>
          <span><span class="escape-label">Escape · </span>Sail or row {{ hud.escape }}</span>
        </div>
        <div class="commands plaque" data-testid="kraken-orders">
          <div class="aim">
            <span data-testid="kraken-aim" :data-heading="hud.heading"
              >{{ hud.advice }}<span class="range"> · {{ hud.range }} m</span></span
            >
            <span>{{ hud.ammo }} rounds</span>
          </div>
          <div class="keys">
            <button
              type="button"
              data-testid="kraken-fire"
              :disabled="!!pending || stale || !hud.canFire"
              aria-describedby="kraken-cost"
              @click="$emit('order', 'fire')"
            >
              Fire {{ b.ready || '' }}
            </button>
            <button
              type="button"
              data-testid="kraken-brace"
              :disabled="!!pending || stale || !hud.brace"
              @click="$emit('order', 'brace')"
            >
              Brace
            </button>
            <button
              type="button"
              data-testid="kraken-repair"
              :disabled="!!pending || stale || !hud.remaining || !b.canRepair"
              @click="$emit('order', 'repair')"
            >
              <template v-if="hud.repair">Patching {{ hud.repair }} s</template>
              <template v-else
                >Patch<span class="kits"> ×{{ b.kits }}</span></template
              >
            </button>
          </div>
          <span id="kraken-cost" data-testid="kraken-cost">
            <template v-if="!b.reserve || b.reserve < b.ready"
              >Open 1 powder keg + 1 shot crate for {{ b.roundsPerPair }} rounds.</template
            >
            <template v-else>{{ b.reserve }} open · {{ b.pairs }} keg and crate sets left.</template>
            <span>Unused open rounds expire<span class="expiry"> after the hunt</span>.</span>
          </span>
          <span v-if="failure || stale" class="failure" role="alert">{{
            stale ? 'Waiting for the shared sea…' : failure
          }}</span>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.hunt {
  display: contents;
  pointer-events: none;
  z-index: 3;
  color: var(--m-text);
  font: 14px/1.3 var(--m-sans);
  font-variant-numeric: tabular-nums;
}
.plaque {
  box-sizing: border-box;
  display: grid;
  gap: 4px;
  padding: 8px 11px;
  border: 1px solid var(--m-brass);
  border-radius: 9px;
  background: var(--m-panel);
  box-shadow:
    0 3px 12px var(--m-shade),
    inset 0 0 0 2px var(--m-shade);
  width: min(390px, 100% - 16px);
  text-align: center;
}
.status {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  top: 36px;
}
.numbers,
.aim {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px;
}
strong {
  color: var(--m-title);
  font: 600 18px/1.1 var(--m-serif);
}
.status b {
  color: var(--m-good);
}
.urgent {
  background: var(--m-wax-face);
  border-color: var(--m-title);
}
.urgent b,
.failure {
  color: var(--m-title);
}
.gauge {
  background: var(--m-deep);
  border-radius: 2px;
  height: 4px;
  overflow: hidden;
}
.gauge div {
  height: 100%;
  background: var(--m-gold);
}
.commands {
  grid-row: 2;
  width: min(390px, 100%);
  gap: 5px;
}
.keys {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
button {
  pointer-events: auto;
  min-height: 44px;
  background: var(--m-gold);
  color: var(--m-ink);
  border: 1px solid var(--m-title);
  border-radius: 6px;
  padding: 3px 6px;
  font-weight: 650;
  touch-action: manipulation;
}
button:disabled {
  color: var(--m-dim);
  background: var(--m-raised);
  border-color: #8a8b7c;
  opacity: 1;
  cursor: default;
}
#kraken-cost {
  color: var(--m-dim);
  font-size: 13px;
}
#kraken-cost > span {
  display: block;
}
.compact .plaque {
  width: 100%;
  font-size: 13px;
  padding: 6px 9px;
  gap: 3px;
}
.compact strong {
  font-size: 16px;
}
@media (max-width: 366px) {
  .compact .escape-label {
    display: none;
  }
}
@media (max-width: 935px) {
  .hunt:not(.compact) .status {
    width: min(330px, 100% - 448px);
    left: calc(50% + 50px);
  }
}
@media (orientation: portrait), (max-width: 539px) {
  .compact .status {
    top: 8px;
    left: auto;
    right: 0;
    transform: none;
    width: min(350px, 100vw - 96px);
  }
}
@media (orientation: landscape) and (min-width: 540px) {
  .compact .status {
    top: 6px;
    width: min(340px, 100% - 184px);
  }
  .compact .commands {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    bottom: 6px;
    width: min(352px, 100% - 392px);
  }
}
@media (orientation: landscape) and (min-width: 540px) and (max-width: 700px) {
  .compact .commands {
    left: calc(50% - 6px);
    width: calc(100% - 384px);
    padding: 4px;
    font-size: 12px;
    line-height: 1.15;
  }
  .compact .keys {
    gap: 3px;
  }
  .compact button {
    min-width: 0;
    font: inherit;
    font-weight: 650;
    padding: 2px;
  }
  .compact #kraken-cost {
    font-size: 12px;
  }
  .compact .range,
  .compact .expiry {
    display: none;
  }
}
</style>
