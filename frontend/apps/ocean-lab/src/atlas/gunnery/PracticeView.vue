<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { SeaAudio } from '@aos/audio';
import type { OnlineAccount } from '../../gameBoot';
import { initialGraphics, recommendGraphics } from '../graphics';
import { sail } from '../sailing';
import { memoryStore, browserStore } from '../soloStore';
import { useSound } from '../useSound';
import { battery, targets, type Aim, type RangeReading } from './drill';
import { practiceScene, type PracticeKind } from './practice';
import type { BattleReading, Order } from '../kraken/battle';
import BattleDeck from '../kraken/BattleDeck.vue';
import krakenRules from '@shared/data/pve/kraken.json';

const props = defineProps<{ kind: PracticeKind; account: OnlineAccount | null }>();
const params = new URLSearchParams(location.search);
const capturing = import.meta.env.DEV && params.get('shot') === '1';
const hidden = ref(import.meta.env.DEV && params.get('hud') === '0');
const guns = props.kind === 'guns';
const battle = props.kind === 'kraken';
const title = guns ? 'Gunnery practice' : battle ? 'Fight the Kraken' : 'Kraken sighting';
const combat = shallowRef<BattleReading>();
const mark = ref<HTMLElement>();
const help = ref<HTMLDialogElement>();
const paused = ref(false);
const helpOpen = ref(false);
const ready = ref(false);
const error = ref('');
const phase = ref('');
const status = shallowRef<RangeReading>();
const zones: Aim[] = ['hull', 'sail'];
const lightGun = battery[0]!.gun;
const heavyGun = battery[1]!.gun;
const zoneNames = { hull: 'Hull', sail: 'Sail' };
const end = computed(() => status.value?.state === 'empty' || status.value?.state === 'cleared');
const firing = computed(() => status.value?.state === 'firing');
const defeated = computed(() => status.value?.broken && !firing.value);
const { sound, bindAudio } = useSound(props.account, props.account ? undefined : browserStore());
const muted = ref(sound.value.muted);
const soundButton = ref<HTMLButtonElement>();
const running = ref(false);
const silent = computed(() => muted.value || !running.value);
const abort = new AbortController();
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
const noMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let game: Awaited<ReturnType<typeof sail>> | undefined;
let audio: SeaAudio | undefined;
const current = computed(() => status.value && status.value[status.value.side]);
const instruction = computed(() => {
  const s = status.value;
  if (!s) return '';
  if (firing.value) return 'Shots away';
  if (defeated.value) return s.sail === 0 ? 'Canvas down' : s.justLanded ? 'Sinking' : 'Hulk sunk';
  if (s.lastMark === s.id && s.justLanded)
    return s.lastHits ? s.lastHits + ' of ' + s.lastCount + ' hit' : 'Miss · shot fell wide';
  if (!s.bears) return 'Turn ' + (s.error > 0 ? 'right' : 'left') + ' ' + Math.round(Math.abs(s.error)) + '°';
  if (s.mark.distanceM > lightGun.rangeM) return '6-pounder only';
  return s.side === 'port' ? 'Port guns bear' : 'Starboard guns bear';
});
const fireLabel = computed(() => {
  const s = status.value;
  if (!s || !current.value) return '';
  if (end.value) return 'Start again';
  if (defeated.value) return 'Next target';
  if (firing.value) return 'Firing…';
  if (!current.value.ready) return 'Reloading · ' + current.value.wait + ' s';
  return s.bears ? 'Fire ' + s.side : 'Fire wide';
});

function refresh() {
  status.value = game?.gunnery?.read();
  if (battle) {
    combat.value = game?.fight?.read();
    return;
  }
  const creature = game?.kraken?.inspect();
  if (creature) phase.value = creature.label;
}
// Preview and combat can start before the browser permits playback. If
// the speaker is the first gesture, its click should enable sound once.
function unlock(event?: Event) {
  if (!audio || running.value || muted.value) return;
  if (event instanceof KeyboardEvent) {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (['Tab', 'Escape', 'Shift', 'Alt', 'Control', 'Meta'].includes(event.key)) return;
  }
  if (event?.target instanceof Node && soundButton.value?.contains(event.target)) return;
  audio.start();
}
function toggleSound() {
  muted.value = !silent.value;
  if (!muted.value) unlock();
  audio?.setMuted(muted.value);
}
function showHelp() {
  game?.steer(0);
  helpOpen.value = true;
  help.value?.showModal();
}
function choose(zone: Aim) {
  game?.gunnery?.aim(zone);
  refresh();
}
function move(delta: -1 | 1) {
  game?.gunnery?.move(delta);
  refresh();
}
function reset() {
  game?.resetDrill();
  refresh();
}
function order() {
  if (!game?.gunnery || !status.value || helpOpen.value || !ready.value || firing.value) return;
  if (end.value) reset();
  else if (defeated.value) move(1);
  else game.gunnery.fire(status.value.side);
  refresh();
}
function turn(e: PointerEvent, direction: number) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  game?.steer(direction);
}
function toggleHud() {
  game?.steer(0);
  hidden.value = !hidden.value;
}
function fight(action: Order) {
  if (helpOpen.value || !ready.value || !game?.fight) return;
  game.fight.order(action);
  refresh();
}
function again() {
  location.reload();
}
function key(e: KeyboardEvent) {
  if (e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || helpOpen.value || e.repeat) return;
  if (e.code === 'KeyH') toggleHud();
  if (!ready.value || (hidden.value && !battle)) return;
  if (e.key === '?') showHelp();
  if (battle) {
    if (e.code === 'KeyF') fight('fire');
    if (e.code === 'KeyB') fight('brace');
    if (e.code === 'KeyR') fight('repair');
    return;
  }
  if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    if (guns) order();
    else paused.value = !paused.value;
  }
  if (!guns) return;
  if (e.code === 'KeyQ') move(-1);
  if (e.code === 'KeyE') move(1);
  if (e.code === 'Digit1') choose('hull');
  if (e.code === 'Digit2') choose('sail');
  if (e.code === 'KeyF') order();
}
function leave() {
  if (history.length === 1) window.close();
  location.replace(location.pathname);
}
function lostHelm() {
  game?.steer(0);
}

onMounted(async () => {
  for (const name of ['pointerdown', 'pointerup', 'keydown'])
    window.addEventListener(name, unlock, { capture: true, signal: abort.signal });
  window.addEventListener('keydown', key, { signal: abort.signal });
  window.addEventListener('blur', lostHelm, { signal: abort.signal });
  const practice = practiceScene(props.kind, mark.value!, () => paused.value);
  const preset = initialGraphics(params.get('quality'));
  document.title = title + ' · Maestrale';
  try {
    game = await sail(
      canvas,
      false,
      {
        graphics: (renderer) => (preset === 'auto' ? recommendGraphics(renderer) : preset),
        bindAudio(mixer) {
          audio = mixer;
          bindAudio(mixer);
        },
        audioRunning(value) {
          running.value = value;
        },
        report(r) {
          ready.value = r.ready;
          refresh();
        },
        atHelm: () => ((guns && !hidden.value) || (battle && !combat.value?.outcome)) && ready.value && !helpOpen.value,
        lookOut: () => false,
        covered: () => helpOpen.value,
        hidden: () => true,
        nameplates: () => 'off',
        fail(message) {
          error.value = message;
        },
        chart() {},
        course() {},
        selectShip() {},
        visitors() {},
        standing() {},
        joinStatus() {},
      },
      memoryStore(),
      false,
      capturing ? practice.scene : null,
      practice,
    );
    if (abort.signal.aborted) game.dispose();
    else canvas.focus();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
});
onBeforeUnmount(() => {
  abort.abort();
  game?.dispose();
});
</script>

<template>
  <main class="practice" :aria-label="title">
    <div v-show="guns && ready && !hidden && !end" class="aim-overlay">
      <div ref="mark" class="range-mark" hidden aria-hidden="true">
        {{ status?.mark.name }} · {{ status?.mark.distanceM }} m
      </div>
    </div>
    <div v-if="!ready" class="curtain"></div>
    <div v-if="error" class="panel stage" role="alert">{{ error }}<button @click="leave">Leave</button></div>
    <div v-else-if="!ready" class="panel stage" role="status">Preparing {{ guns ? 'the range' : 'the sea' }}…</div>
    <template v-else-if="!hidden">
      <header v-if="!battle" class="panel">
        <svg v-if="guns" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="13" />
          <circle cx="18" cy="18" r="8" />
          <path d="M18 1v7m0 20v7M1 18h7m20 0h7" />
          <circle cx="18" cy="18" r="2" fill="currentColor" />
        </svg>
        <div>
          <h1>{{ title }}</h1>
          <small v-if="guns">{{ status?.down }} of {{ targets.length }} struck</small>
          <small v-else>{{ paused ? 'Paused' : phase }} · {{ noMotion ? 'Reduced motion' : 'Preview' }}</small>
        </div>
      </header>
      <nav class="panel" aria-label="Practice controls">
        <button type="button" aria-label="Instructions" title="Instructions" @click="showHelp">?</button>
        <button
          ref="soundButton"
          type="button"
          :aria-label="silent ? 'Enable sound' : 'Mute sound'"
          :title="silent ? 'Enable sound' : 'Mute sound'"
          @click="toggleSound"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 9h4l5-4v14l-5-4H3Z" />
            <path v-if="silent" d="m16 9 6 6m0-6-6 6" />
            <path v-else d="M16 8q4 4 0 8m3-11q7 7 0 14" />
          </svg>
        </button>
        <button type="button" aria-label="Hide controls" title="Hide controls · H" @click="toggleHud">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
            <circle cx="12" cy="12" r="4" />
            <path d="M3 21 21 3" />
          </svg>
        </button>
        <button v-if="!battle" type="button" aria-label="Leave practice" title="Leave practice" @click="leave">
          ×
        </button>
      </nav>
      <BattleDeck
        v-if="combat"
        :s="combat"
        @order="fight"
        @steer="game?.steer($event)"
        @trim="game?.trim($event)"
        @row="game?.row()"
        @leave="leave"
        @again="again"
      />
      <section v-else-if="guns && status && end" class="panel stage" aria-label="Drill result">
        <h2>{{ status.state === 'cleared' ? 'All targets struck' : 'Magazine empty' }}</h2>
        <p>{{ status.down }} of {{ targets.length }} struck · {{ status.hits }} hits from {{ status.fired }} shots</p>
        <button class="primary" @click="reset">Start again</button>
        <button @click="leave">Leave practice</button>
      </section>
      <section v-else-if="status" class="deck" aria-label="Gun deck">
        <div class="cue" role="status">{{ instruction }}</div>
        <div class="panel tray">
          <div class="top">
            <div class="select">
              <button aria-label="Previous target" title="Previous target · Q" :disabled="firing" @click="move(-1)">
                ‹
              </button>
              <button
                class="target"
                aria-label="Centre target"
                :title="status.mark.name + ' · Centre target'"
                @click="game?.gunnery?.center()"
              >
                <strong>{{ status.mark.name }}</strong><small>{{ status.mark.distanceM }} m</small>
              </button>
              <button aria-label="Next target" title="Next target · E" :disabled="firing" @click="move(1)">›</button>
            </div>
            <div class="zones" role="group" aria-label="Aim">
              <button
                v-for="zone of zones"
                :key="zone"
                :aria-pressed="status.aim === zone"
                :aria-label="'Aim at ' + zone"
                :disabled="firing || defeated"
                @click="choose(zone)"
              >
                {{ zoneNames[zone] }} <span>{{ status[zone] }}</span>
              </button>
            </div>
          </div>
          <div class="orders">
            <button
              type="button"
              aria-label="Turn left"
              title="Turn left · A"
              @pointerdown="turn($event, -1)"
              @lostpointercapture="lostHelm"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10h10q7 0 7 8M9 4l-6 6 6 6" /></svg>
            </button>
            <button
              class="primary"
              :disabled="firing || (!defeated && !current?.ready)"
              :title="fireLabel + ' · F'"
              @click="order"
            >
              {{ fireLabel }}
            </button>
            <button
              type="button"
              aria-label="Turn right"
              title="Turn right · D"
              @pointerdown="turn($event, 1)"
              @lostpointercapture="lostHelm"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 10H11q-7 0-7 8m11-14 6 6-6 6" /></svg>
            </button>
          </div>
          <div class="stores">
            <span
              v-for="side of ['port', 'starboard'] as const"
              :key="side"
              class="battery"
              :class="{ aligned: side === status.side }"
              :aria-label="side + ' · ' + status[side].ready + ' guns ready'"
            >
              {{ side }}
              <i
                v-for="(piece, i) in status[side].pieces"
                :key="i"
                :class="{ short: !piece.reach, loaded: piece.reach && !piece.wait }"
              ></i>
            </span>
            <span>{{ status.shot }} shot · {{ status.charges }} charges</span>
          </div>
        </div>
      </section>
      <div v-else-if="!guns && !battle" class="deck tools panel">
        <button @click="paused = !paused">{{ paused ? 'Resume' : 'Pause' }}</button>
        <span>{{ !running && !muted ? 'Tap the sea for sound' : 'Drag to orbit · Zoom to inspect' }}</span>
      </div>
    </template>
    <button v-else-if="!capturing" type="button" class="restore panel" aria-label="Show controls" @click="toggleHud">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
        <circle cx="12" cy="12" r="4" />
      </svg>
    </button>
    <dialog ref="help" class="panel" aria-labelledby="drill-help" @close="helpOpen = false">
      <h2 id="drill-help">{{ title }}</h2>
      <template v-if="guns">
        <p>Sink each hulk or shoot down its sail. The brig carries two 4-pounders and one 6-pounder on each side.</p>
        <p>
          Choose a target with the arrows or Q and E. Aim at the hull or sail. The numbers show the damage each can
          still take.
        </p>
        <p>
          Hold a curved arrow or A and D to turn. When the guns bear, tap Fire or press F. A wide shot can miss. Tap the
          target name to centre it.
        </p>
        <p>
          Each gun spends one shot and one charge. The light guns reach {{ lightGun.rangeM }} m and reload in
          {{ lightGun.reloadSec }} s. The heavy gun reaches {{ heavyGun.rangeM }} m and takes
          {{ heavyGun.reloadSec }} s. Switch sides while the crew reloads.
        </p>
      </template>
      <template v-else-if="battle">
        <p>
          Turn left or right with the curved arrows or A and D. When the broadside bears, tap Fire or press F. Turn the
          other side towards the Kraken while the guns reload.
        </p>
        <p>
          <strong>To escape, sail out of its hunting ground.</strong> Raise sail twice with + or W, or use Oars (O).
          Watch the distance to clear water. If it rises, turn away. Wind comes from 100°.
        </p>
        <p>
          Move out of a strike or brace (B) in the final {{ krakenRules.ship.braceSec }} seconds. Fire during a grab to
          break the grip. Repair (R) needs {{ krakenRules.ship.repairSec }} seconds without a hit and restores
          {{ krakenRules.ship.patch }} hull.
        </p>
        <a href="?practice=sighting" target="_blank" rel="noopener">Watch the Kraken without fighting ↗</a>
      </template>
      <p v-else>
        Watch the Kraken rise, strike and dive. Drag to orbit and pinch or scroll to zoom. This sighting is a preview
        with no damage or rewards.
      </p>
      <p>The practice ship has its own supplies. Your captain’s hold, purse and voyage are separate.</p>
      <form method="dialog">
        <button class="primary">Resume</button>
        <button v-if="guns" @click="reset">Restart drill</button>
      </form>
    </dialog>
  </main>
</template>
<style scoped src="./practice.css"></style>
