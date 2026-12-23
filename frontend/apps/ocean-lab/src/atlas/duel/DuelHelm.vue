<script setup lang="ts">
import { computed } from 'vue';
import type { Duel, Volley } from '@aos/net-sync';
import rules from '@shared/data/pve/duel.json';
import { outcome, seconds, scoreboard, type sight } from './helm';
import type { DuelAction } from './useDuel';
import DuelLog from './DuelLog.vue';
import { afterAction, maxHull } from '../repairs';

const props = defineProps<{
  d: Duel;
  hud?: ReturnType<typeof sight>;
  log: Volley[];
  ratings: ReadonlyMap<number, boolean>;
  impacts: ReadonlyMap<number, number>;
  now: number;
  confirmed: number;
  compact: boolean;
  tracking: boolean;
  pending?: DuelAction;
  failure: string;
}>();
defineEmits<{
  order: [action: Exclude<DuelAction, 'invite'>];
  dismiss: [];
  camera: [];
  rate: [seq: number, fair: boolean];
}>();
const left = computed(() => seconds(props.d.expiresMs, props.now));
const clock = computed(() => {
  const secs = props.hud?.timer ?? 0;
  return Math.floor(secs / 60) + '∶' + String(secs % 60).padStart(2, '0');
});
const board = computed(() => scoreboard(props.d, props.confirmed, props.now, props.impacts));
const survey = computed(() => afterAction(props.d.npc?.startHull, props.d.hull));
const reports = computed(() => {
  const shots = board.value.recent;
  return props.d.npc
    ? [...shots].sort((a, b) => Number(b.incoming) - Number(a.incoming) || b.seq - a.seq).slice(0, 2)
    : shots;
});
const unarmed = computed(() => props.d.npc && (!props.d.maxRangeM || !props.hud?.ammo));
</script>

<template>
  <section
    class="duel"
    :class="{ compact }"
    :aria-label="d.npc ? 'Naval engagement' : 'Practice duel'"
    data-testid="duel-helm"
    :data-phase="d.phase"
    :data-opponent="d.npc?.role"
  >
    <div v-if="d.phase === 'invited'" class="panel status note" data-testid="duel-offer">
      <strong role="status">{{ d.outgoing ? 'Waiting for ' : 'Duel offered by ' }}{{ d.opponentName }}</strong>
      <span v-if="!d.outgoing"
        >Each {{ rules.roundsPerPair }} rounds cost 1 powder keg and 1 shot crate. Unused open rounds expire. No prizes
        or lasting damage.</span
      >
      <span v-else>Keep the helm. Guns stay silent until both agree.</span>
      <div class="actions">
        <button v-if="d.outgoing" :disabled="!!pending || !left" @click="$emit('order', 'cancel')">
          Withdraw offer
        </button>
        <template v-else>
          <button :disabled="!!pending || !left" @click="$emit('order', 'decline')">Decline</button>
          <button
            class="brass"
            data-testid="duel-accept"
            :disabled="!!pending || !left"
            @click="$emit('order', 'accept')"
          >
            Accept duel
          </button>
        </template>
        <b>{{ left }} s</b>
      </div>
      <span v-if="failure" role="alert">{{ failure }}</span>
    </div>

    <div v-else-if="d.result" class="panel status note" data-testid="duel-result">
      <strong role="status"
        >{{ d.npc && d.result === 'interrupted' ? 'Pursuit ended' : outcome[d.result] }} · {{ d.opponentName }}</strong
      >
      <template v-if="d.startMs">
        <span
          >{{ d.fired ? 'Your hits ' + d.hits + ' / ' + d.fired : 'You fired no shots'
          }}<template v-if="!survey"> · No lasting damage</template></span
        >
        <span v-if="survey" data-testid="hull-result">
          Hull {{ survey.before }} → {{ d.hull
          }}<template v-if="survey.patched"> · Crew patched to {{ survey.after }}</template>
          <template v-if="survey.after < maxHull"> · Repair at a shipyard</template>
        </span>
      </template>
      <div class="actions">
        <DuelLog
          v-if="d.startMs"
          :duel="d"
          :log="log"
          :scores="ratings"
          @rate="(seq, fair) => $emit('rate', seq, fair)"
        />
        <button class="brass" @click="$emit('dismiss')">Dismiss</button>
      </div>
    </div>

    <template v-else-if="hud">
      <div class="panel status" data-testid="duel-status">
        <div class="hulls">
          <div class="own">
            <span>You</span><strong data-testid="duel-own">{{ board.own }}</strong>
            <i aria-hidden="true"><i :style="{ width: (100 * board.own) / rules.hull + '%' }"></i></i>
          </div>
          <div class="clock">
            <svg viewBox="0 0 42 21" aria-hidden="true">
              <g fill="currentColor">
                <path d="M20 2h2v18h-2zM18 1h6v2h-6zM17 18h8v2h-8z" />
                <path d="M18 4Q13 1 8 4L1 3l5 4-5 4 8 1q4-3 9 0Z" fill="#80d8ca" />
                <path d="M24 4q5-3 10 0l7-1-5 4 5 4-8 1q-4-3-9 0Z" fill="#f28f74" />
              </g>
            </svg>
            <span>{{ d.phase === 'countdown' ? hud.timer + ' s' : clock }}</span>
          </div>
          <div class="foe">
            <strong data-testid="duel-foe">{{ board.other }}</strong><span :title="d.opponentName">{{
              d.npc ? (d.npc.role === 'pirate' ? 'Pirate' : 'Escort') : d.opponentName
            }}</span>
            <i aria-hidden="true"><i :style="{ width: (100 * board.other) / rules.hull + '%' }"></i></i>
          </div>
        </div>
        <div class="report" role="status" data-testid="duel-report">
          <b
            v-if="hud.patrol && (hud.patrol.aiming || !reports.length)"
            class="tactic"
            :data-incoming="hud.patrol.aiming"
            >{{ hud.patrol.tactic }}</b
          >
          <b v-if="!hud.patrol && d.phase === 'countdown'">Prepare for battle</b>
          <template v-else-if="reports.length">
            <b
              v-for="shot in reports"
              :key="shot.seq"
              :data-volley="shot.seq"
              :data-incoming="shot.incoming"
              :data-landed="shot.landed"
              >{{ shot.label }}</b
            >
          </template>
          <span v-else-if="!hud.patrol"
            >Break contact at {{ rules.escapeRangeM }} m<template v-if="hud.escape">
              · Steer {{ hud.escape }}</template
            ></span
          >
        </div>
        <div v-if="hud.patrol" class="way-out" data-testid="patrol-escape">
          <span v-if="hud.patrol.stale">Checking position…</span>
          <span v-else-if="d.npc?.tactic === 'retreat'">Contact ends in {{ hud.timer }} s</span>
          <span v-else-if="hud.patrol.metres"
            >{{ hud.patrol.oars ? 'Row clear' : 'Sail clear' }} · {{ hud.patrol.metres }} m ·
            {{ hud.patrol.heading }}</span
          >
          <span v-else>Pulling clear…</span>
          <span v-if="hud.patrol.escort" class="ally" :title="d.npc?.escort?.name"
            >Ally {{ hud.patrol.escort.heading
            }}<span class="ally-range"> · {{ hud.patrol.escort.metres }} m</span></span
          >
        </div>
      </div>
      <div class="panel guns" data-testid="duel-orders">
        <div class="range">
          <span>{{ hud.side === 'port' ? 'Port' : 'Starboard' }} · {{ hud.range }} m</span>
          <strong data-testid="duel-aim" :data-aligned="hud.safeAim">{{ hud.advice }}</strong>
        </div>
        <div class="battery" :class="{ unarmed }">
          <button
            type="button"
            class="view"
            :aria-label="d.npc ? 'Track the attacking ship' : 'Duel view · Keep both ships in view'"
            :aria-pressed="tracking"
            @click="$emit('camera')"
          >
            <svg viewBox="0 0 32 19" aria-hidden="true">
              <path
                d="M1 9.5Q16-6 31 9.5Q16 25 1 9.5ZM10 9.5a6 6 0 1 1 12 0 6 6 0 1 1-12 0Z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
              />
              <circle cx="16" cy="9.5" r="2.5" fill="currentColor" />
            </svg>
            {{ d.npc ? 'Track' : 'Duel' }}
          </button>
          <strong v-if="unarmed">{{
            hud.patrol?.oars ? 'Headwind · Use oars' : 'Make sail or take to the oars'
          }}</strong>
          <button
            v-else
            type="button"
            data-testid="duel-fire"
            class="brass fire"
            :class="{ risk: hud.canFire && !hud.safeAim }"
            :disabled="!!pending || !hud.canFire"
            aria-describedby="duel-cost"
            aria-keyshortcuts="F"
            @click="$emit('order', 'fire')"
          >
            <svg viewBox="0 0 42 24" aria-hidden="true">
              <g fill="currentColor">
                <path d="M3 9 7 6l24-4 1 6-24 6-5-1ZM31 1h3l2 7-3 1zM2 14h25l4 4H2Z" />
                <circle cx="9" cy="19" r="4" />
                <circle cx="23" cy="19" r="4" />
              </g>
            </svg>
            {{ pending === 'fire' ? 'Firing…' : hud.canFire && !hud.safeAim ? 'Risk shot' : 'Fire' }}
            <template v-if="hud.loaded && !pending"> ×{{ hud.loaded }}</template>
            <kbd v-if="!compact">F</kbd>
          </button>
          <div v-if="!unarmed" class="ammo">
            <b>{{ hud.ammo }}</b> rounds
          </div>
        </div>
        <span v-if="failure" role="alert">{{ failure }}</span>
        <span v-if="!unarmed" id="duel-cost">
          <template v-if="hud.ammo && d.reserve < Math.max(1, hud.loaded)">Opens 1 powder keg + 1 shot crate</template>
          <template v-else>{{ d.reserve }} open · {{ d.pairs }} powder &amp; shot sets</template>
        </span>
      </div>
    </template>
  </section>
</template>

<style scoped>
.duel {
  display: contents;
  color: var(--m-text);
  font: 14px/1.26 var(--m-sans);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.panel {
  position: relative;
  z-index: 3;
  box-sizing: border-box;
  width: min(368px, 100% - 16px);
  display: grid;
  padding: 8px 13px;
  gap: 5px;
  text-align: center;
  background: var(--m-panel);
  border: 1px solid var(--m-brass);
  border-radius: 12px;
  box-shadow:
    inset 0 0 0 3px var(--m-shade),
    inset 0 0 0 4px var(--m-line),
    0 4px 14px var(--m-shade);
}
.status {
  position: absolute;
  top: 36px;
  left: 50%;
  transform: translateX(-50%);
}
.note {
  gap: 8px;
  padding: 12px;
  overflow-wrap: anywhere;
  max-height: calc(100dvh - 116px);
  overflow: auto;
  pointer-events: auto;
}
strong {
  font: 600 18px/1.15 var(--m-serif);
  color: var(--m-title);
}
.hulls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 46px minmax(0, 1fr);
  align-items: center;
  gap: 7px;
}
.own,
.foe {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 4px;
  text-align: left;
}
.own > span,
.foe > span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-weight: 600;
}
.foe {
  grid-template-columns: auto minmax(0, 1fr);
  text-align: right;
}
.own i,
.foe i {
  display: block;
  grid-column: 1/-1;
  background: var(--m-deep);
  height: 5px;
  border-radius: 4px;
  overflow: hidden;
}
.own i i {
  background: #80d8ca;
  margin-left: auto;
}
.foe i i {
  background: #f28f74;
}
.clock {
  display: grid;
  justify-items: center;
  gap: 1px;
  color: var(--m-title);
  font-weight: 600;
  font-size: 13px;
}
.clock svg {
  width: 32px;
}
.report,
.actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}
.report {
  font-size: 13px;
  color: var(--m-sea);
}
.report b {
  color: var(--m-sea);
}
.way-out {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--m-title);
  font-size: 13px;
  line-height: 1.15;
}
.ally {
  border-left: 1px solid var(--m-line);
  padding-left: 8px;
  color: var(--m-sea);
}
.compact .way-out {
  font-size: 12px;
  gap: 4px;
}
.compact .ally {
  padding-left: 4px;
}
.compact .ally-range {
  display: none;
}
.battery.unarmed {
  grid-template-columns: 54px 1fr;
}
.battery.unarmed strong {
  font-size: 15px;
  color: var(--m-dim);
}
.report .tactic {
  flex-basis: 100%;
}
.report [data-volley] + [data-volley] {
  border-left: 1px solid var(--m-line);
  padding-left: 6px;
}
.report [data-incoming='true'],
[role='alert'] {
  color: var(--m-bad);
}
.actions b {
  min-width: 32px;
}
button {
  background: var(--m-raised);
  border: 1px solid var(--m-brass);
  color: var(--m-text);
  padding: 4px 11px;
  border-radius: 7px;
  cursor: pointer;
  pointer-events: auto;
  min-height: 44px;
  font: 600 14px/1.15 var(--m-sans);
  touch-action: manipulation;
}
button.brass {
  background: var(--m-gold);
  color: var(--m-ink);
  border-color: var(--m-title);
}
button.risk {
  background: #ffc0a1;
}
button:disabled {
  background: var(--m-raised);
  color: var(--m-dim);
  border-color: var(--m-brass);
  cursor: default;
}
button:focus-visible,
button:hover:enabled {
  outline: 2px solid var(--m-title);
  outline-offset: 1px;
}
.guns {
  grid-row: 2;
}
.range,
.fire {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
}
.range strong {
  font-size: 17px;
}
.range [data-aligned='true'] {
  color: var(--m-good);
}
.battery {
  display: grid;
  grid-template-columns: 54px 1fr 54px;
  align-items: center;
  gap: 8px;
}
.view {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 1px;
  font-size: 12px;
  padding: 2px;
}
.view[aria-pressed='true'] {
  color: var(--m-title);
  background: var(--m-panel);
}
.view svg {
  width: 24px;
}
.fire {
  justify-content: center;
  font-size: 16px;
  padding: 3px;
}
.fire svg {
  width: 35px;
}
kbd {
  font: 600 12px/1.2 var(--m-sans);
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 1px 5px;
  margin-left: 4px;
}
.ammo {
  display: grid;
  font-size: 12px;
  line-height: 1.1;
}
.ammo b {
  font: 600 21px/1.05 var(--m-serif);
  color: var(--m-title);
}
#duel-cost {
  font-size: 12px;
  color: var(--m-dim);
}
.compact .panel {
  width: 100%;
  font-size: 13px;
  gap: 4px;
  padding: 7px 10px;
}
.compact strong {
  font-size: 16px;
}
.compact .report {
  font-size: 12px;
  gap: 4px;
}
@media (max-width: 935px) {
  .duel:not(.compact) .status {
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
    width: min(350px, 100% - 82px);
  }
  .compact .note {
    right: 6px;
    width: min(350px, 100% - 88px);
    max-height: calc(100dvh - 248px);
  }
  .compact .actions {
    gap: 4px;
  }
  .compact .actions button {
    padding: 4px 7px;
    font-size: 13px;
  }
}
@media (max-width: 385px) {
  .compact .hulls {
    gap: 3px;
    grid-template-columns: minmax(0, 1fr) 36px minmax(0, 1fr);
  }
  .compact .own,
  .compact .foe {
    gap: 3px;
  }
  .compact .report {
    font-size: 11.5px;
  }
  .compact .actions button {
    padding: 4px 5px;
  }
}
@media (orientation: landscape) and (min-width: 540px) {
  .compact .status {
    top: 6px;
    width: min(370px, 100% - 184px);
  }
  .compact .report .tactic {
    flex-basis: auto;
  }
  .compact .tactic + [data-volley] {
    border-left: 1px solid var(--m-line);
    padding-left: 6px;
  }
  .compact .note {
    width: min(370px, 100% - 220px);
    left: calc(50% - 17px);
  }
  .compact .guns {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    bottom: 6px;
    width: min(348px, 100% - 392px);
  }
}
@media (orientation: landscape) and (min-width: 540px) and (max-height: 390px) {
  .compact[data-opponent] .status:not(.note) {
    padding-block: 6px;
    gap: 2px;
    line-height: 1.08;
  }
  .compact[data-opponent] .clock {
    align-self: center;
  }
  .compact[data-opponent] .clock svg {
    display: none;
  }
}
@media (orientation: landscape) and (min-width: 540px) and (max-width: 690px) {
  .compact .guns {
    left: calc(50% - 6px);
    width: calc(100% - 384px);
    padding: 6px;
    gap: 2px;
  }
  .compact .battery {
    grid-template-columns: 44px minmax(0, 1fr);
    gap: 3px;
  }
  .compact .ammo,
  .compact .fire svg {
    display: none;
  }
  .compact .range {
    display: grid;
    justify-content: center;
    gap: 0;
  }
  .compact .range strong,
  .compact .fire {
    font-size: 14px;
  }
  .compact #duel-cost {
    line-height: 1.1;
  }
}
</style>
