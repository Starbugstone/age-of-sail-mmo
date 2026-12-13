<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch, watchPostEffect } from 'vue';
import { soundCredits, type AudioBus } from '@aos/audio';
import { clamp, msToKnots, vectorToHeading, type QualityPreset, type SeaStateId, type Vec2 } from '@aos/contracts';
import {
  bearingLabel,
  boundedChartCentre,
  ChartCanvas,
  CompassRose,
  transformChart,
  type AnchoredZoom,
  type ChartMarker,
  type ChartRoute,
} from '@aos/ui';
import { closeHauledCourse, shouldTack } from './autopilot';
import ChartPanel from './ChartPanel.vue';
import ContractBook from './ContractBook.vue';
import ContractWatch from './ContractWatch.vue';
import { pirateDestination } from './contractView';
import HelmControls from './HelmControls.vue';
import MerchantRaids from './MerchantRaids.vue';
import ShipOrders from './ShipOrders.vue';
import PirateHunt from './PirateHunt.vue';
// Pages can replace hashed chunks during a voyage. Only mount the harbour scene when ashore.
import PortVisit from './port/PortVisit.vue';
import TradePanel from './TradePanel.vue';
import { contracts, contractPay, formatMoney, patrol, piracy } from '@aos/trade-lab';
import { isFormControl } from './input';
import { useSailingMenu } from './useSailingMenu';
import type { LabHandle } from './lab';
import { nauticalDistance, waypointTitle } from './navigationPresentation';
import { defeatRecap } from './defeatRecap';
import { remainingRouteDistance, routeDistance } from './route';
import { buildProfile } from './profile';
import type { LabState } from './state';
import type { OnlineAccount } from './gameBoot';
import { loadCaptainMenu } from './mode';
import { CONFIRMING, useCommand } from './command';

const props = defineProps<{ state: LabState; lab: () => LabHandle | null; account?: OnlineAccount | null }>();
const s = props.state;
// Online build only: the demo bundle never loads account code.
const CaptainMenu = loadCaptainMenu && defineAsyncComponent(loadCaptainMenu);
const guest = computed(() => props.account?.identity.kind === 'guest');
const logoUrl = `${import.meta.env.BASE_URL}assets/brand/maestrale.webp`;

const { compact, menuOpen, brief, toggle, dismiss, bottomHud, instrumentsOpen, raidsOpen, showPiracy } =
  useSailingMenu(s);

const eventReplay = computed(() => {
  const day = s.trade?.regionalDay;
  if (!day) return '?events=fixture';
  return `?events=${day.utcDay}-${day.seed}${s.fixedFishing ? '&fishing=fixture' : ''}`;
});
const payment = ref('');
let paymentTimer: number | undefined;
onBeforeUnmount(() => window.clearTimeout(paymentTimer));
watch(
  () => s.trade?.contracts.last?.id,
  (id, previous) => {
    const receipt = s.trade?.contracts.last;
    const lab = props.lab();
    if (!receipt || !lab || !s.ready || id === previous) {
      payment.value = '';
      return;
    }
    const silver = formatMoney(contractPay(receipt.kind, receipt.bonus, receipt.premium), lab.tradeData.currency);
    payment.value =
      contracts[receipt.kind].title +
      ' · +' +
      silver +
      (receipt.bonus ? ' with bonus' : '') +
      (receipt.reputation ? ' · +' + receipt.reputation + ' reputation' : '');
    window.clearTimeout(paymentTimer);
    paymentTimer = window.setTimeout(() => (payment.value = ''), 12500);
  },
);
watch(
  () => s.ui.contractsOpen,
  (open) => {
    if (open) raidsOpen.value = false;
  },
);
watch(
  () => s.trade?.patrol.battle?.id,
  (id) => {
    if (s.ui.contact?.id === 'red-kestrel' || id) s.ui.contact = null;
    if (!id) return;
    raidsOpen.value = false;
    s.ui.chartOpen = s.ui.helpOpen = s.ui.creditsOpen = s.ui.contractsOpen = false;
  },
);
function hunt() {
  raidsOpen.value = false;
  menuOpen.value = false;
  props.lab()?.plotContract(pirateDestination);
}
function parley(event: MouseEvent) {
  if (!(event.currentTarget instanceof HTMLButtonElement)) return;
  const { left, bottom } = event.currentTarget.getBoundingClientRect();
  s.ui.contact = { id: 'red-kestrel', x: left, y: bottom };
}
const patrolAhead = computed(() => {
  const t = s.trade;
  if (!t || t.patrol.battle || t.patrol.cooldownSec || t.patrol.hull < patrol.minimumHull || t.fishing.cast)
    return false;
  const target = s.ship.route?.stops.at(-1) ?? s.ship.waypoint;
  return (
    t.patrol.distanceM < patrol.radiusM + 150 || (!!target && routeDistance(target, patrol.centre) <= patrol.radiusM)
  );
});
const pursuitNotice = computed(() => {
  const b = s.trade?.patrol.battle;
  return b && !b.outcome ? 'Pirates are attacking. Close this panel to return to the helm.' : '';
});
const dismissed = ref<number | null>(null);
const defeat = computed(() => s.trade?.patrol.lastDefeat);
watch(defeat, (result) => {
  if (!result) dismissed.value = null;
});
function markRepairs() {
  const lab = props.lab();
  const port = lab?.tradeData.settlement('velastra');
  if (port) lab?.pickWaypoint(port.harbour);
}
const knots = computed(() => msToKnots(s.ship.speedMs).toFixed(1));
const sailLabel = computed(() => ({ furled: 'Sails furled', reefed: 'Sails reefed', full: 'Full sail' })[s.ship.sails]);
const sailingStatus = computed(() => {
  if (s.ship.anchor || s.trade?.docked) return '';
  if (s.ship.rowingPhase !== 'stowed') return s.ship.autopilot ? 'Autopilot' : '';
  const tack = s.ship.tack && { port: 'Port tack', starboard: 'Starboard tack' }[s.ship.tack];
  const pilot = s.ship.autopilot && (s.ship.autopilot.mustTack ? 'Auto-tacking' : 'Autopilot');
  return [tack, pilot].filter(Boolean).join(' · ');
});
const waypoint = computed(() => {
  const pos = s.ship.waypoint;
  if (!pos) return null;
  const dx = pos.x - s.ship.pos.x;
  const dz = pos.z - s.ship.pos.z;
  return {
    pos,
    name: waypointTitle(pos, s.chart?.places ?? []),
    bearingRad: vectorToHeading(dx, dz),
    distance: nauticalDistance(Math.hypot(dx, dz)),
  };
});
const arrived = computed(() => s.ship.route?.pauseReason === 'Arrived');
// The local action identifies the stop. Keep the mark and its clear button in Menu.
const hasArrivalAction = computed(() => {
  const t = s.trade;
  if (!t) return false;
  const atBoat = t.contracts.active?.kind === 'rescue' && t.contracts.distanceM <= contracts.rescue.rangeM;
  return !!(t.dock || t.docked || t.fishing.ground || t.fishing.cast || atBoat);
});
const tackCourses = computed(() => {
  const w = waypoint.value;
  const from = s.environment.wind.fromRad;
  const angle = s.closeHauledAngleRad;
  if (!w || (s.ship.sails === 'furled' && s.ship.autopilot) || !shouldTack(w.bearingRad, from, angle)) return null;
  return {
    port: bearingLabel(closeHauledCourse(from, angle, 1)),
    starboard: bearingLabel(closeHauledCourse(from, angle, -1)),
  };
});
const trafficMarkers = computed<ChartMarker[]>(() =>
  s.traffic.map((t) => ({ pos: t.pos, headingRad: t.headingRad, kind: 'ship' })),
);
const markers = computed<ChartMarker[]>(() => [
  ...trafficMarkers.value,
  ...(s.trade?.patrol.raider
    ? [
        {
          kind: 'ship' as const,
          pos: s.trade.patrol.raider.pos,
          headingRad: s.trade.patrol.raider.heading,
          label: patrol.name,
        },
      ]
    : []),
  { pos: s.ship.pos, headingRad: s.ship.headingRad, kind: 'player' },
  ...(waypoint.value && !s.ship.route
    ? [
        {
          pos: waypoint.value.pos,
          headingRad: waypoint.value.bearingRad,
          kind: 'waypoint' as const,
          label: waypoint.value.name,
        },
      ]
    : []),
]);
const route = computed<ChartRoute | undefined>(() => {
  const plan = s.ship.route;
  return plan ? { ...plan, warningLegs: s.ship.routeWarningLegs } : undefined;
});
const waypointLine = computed(() => (waypoint.value && !route.value ? [s.ship.pos, waypoint.value.pos] : undefined));
const remaining = computed(() => s.ship.route && nauticalDistance(remainingRouteDistance(s.ship.route, s.ship.pos)));
const MINIMAP_MIN_SPAN = 800;
const MINIMAP_MAX_SPAN = 12800;
const minimapSpanM = ref(3200);
const minimapOffset = ref<Vec2>({ x: 0, z: 0 });
const minimapView = computed(() => {
  const center = { x: s.ship.pos.x + minimapOffset.value.x, z: s.ship.pos.z + minimapOffset.value.z };
  return {
    center: s.chart ? boundedChartCentre(center, s.chart.bounds) : center,
    spanM: minimapSpanM.value,
    rotationRad: 0,
  };
});

function zoomMinimap(factor: number): void {
  minimapSpanM.value = clamp(minimapSpanM.value * factor, MINIMAP_MIN_SPAN, MINIMAP_MAX_SPAN);
}

function zoomMinimapAt(anchor: AnchoredZoom, width: number, height: number): void {
  if (!s.chart) return;
  const next = transformChart(minimapView.value, anchor, width, height, MINIMAP_MIN_SPAN, MINIMAP_MAX_SPAN);
  const center = boundedChartCentre(next.center, s.chart.bounds);
  minimapOffset.value = { x: center.x - s.ship.pos.x, z: center.z - s.ship.pos.z };
  minimapSpanM.value = next.spanM;
}

const warning = computed(() => {
  if (s.ship.grounded) return 'Aground — turn away from the shore';
  const event = s.lastContact;
  if (event && s.sim.timeSec - event.timeSec < 4) {
    if (event.kind === 'collision') return 'Contact with another ship';
    if (event.kind === 'scrape') return event.pierContact ? 'Hull against the jetty' : 'Keel scraping in shallow water';
    if (event.kind === 'refloat') return 'Afloat again';
  }
  if (s.ship.elevationAhead > -4) return 'Shoal water ahead';
  return '';
});
const helpDialog = ref<HTMLDialogElement | null>(null);
const creditsDialog = ref<HTMLDialogElement | null>(null);
const uiScale = ref(100);
watch(uiScale, (percent) => document.documentElement.style.setProperty('--lab-ui-scale', String(percent / 100)));
watchPostEffect(() => {
  const el = helpDialog.value;
  if (s.ui.helpOpen && el && !el.open) el.showModal();
  if (!s.ui.helpOpen && el?.open) el.close();
});
watchPostEffect(() => {
  const el = creditsDialog.value;
  if (s.ui.creditsOpen && el && !el.open) el.showModal();
  if (!s.ui.creditsOpen && el?.open) el.close();
});
watch(
  () => s.ui.chartOpen,
  (open) => {
    if (!open) s.ui.waypointNotice = '';
  },
  { flush: 'sync' },
);

function onHelpCancel(event: Event): void {
  if (isFormControl(document.activeElement)) event.preventDefault();
  else s.ui.helpOpen = false;
}

const pick = (p: Vec2, append: boolean): void => props.lab()?.pickWaypoint(p, append);
const setSea = (e: Event): void =>
  props.lab()?.setEnvironment({ seaState: (e.target as HTMLSelectElement).value as SeaStateId });
const setQuality = (e: Event): void => props.lab()?.setQuality((e.target as HTMLSelectElement).value as QualityPreset);
const setHour = (e: Event): void =>
  props.lab()?.setEnvironment({ timeOfDayHours: Number((e.target as HTMLInputElement).value) });
const setWindDir = (e: Event): void =>
  props.lab()?.setEnvironment({
    wind: { ...s.environment.wind, fromRad: (Number((e.target as HTMLInputElement).value) * Math.PI) / 180 },
  });
const setWindSpeed = (e: Event): void =>
  props
    .lab()
    ?.setEnvironment({ wind: { ...s.environment.wind, speedMs: Number((e.target as HTMLInputElement).value) } });
const setLoad = (e: Event): void => props.lab()?.setLoad(Number((e.target as HTMLInputElement).value));
const followCargo = (e: Event): void =>
  props.lab()?.setLoad((e.target as HTMLInputElement).checked ? null : s.loadFraction);
const setVolume = (e: Event): void => props.lab()?.setVolume(Number((e.target as HTMLInputElement).value));
const toggleMute = (): void => props.lab()?.setMuted(!s.audio.muted);
const setBus =
  (bus: AudioBus) =>
  (e: Event): void =>
    props.lab()?.setBusVolume(bus, Number((e.target as HTMLInputElement).value));
const setAmbient = setBus('ambient');
const setEffects = setBus('effects');
const recordingsLabel = computed(() => {
  const a = s.audio;
  switch (a.recordings) {
    case 'off':
      return 'starts with your first click or key';
    case 'loading':
      return `loading ${a.loaded}/${a.total}`;
    case 'ready':
      return `${a.loaded} recordings`;
    case 'partial':
      return `${a.loaded}/${a.total} recordings, synthesised fallback for the rest`;
    case 'failed':
      return 'recordings unavailable, synthesised fallback';
  }
  return '';
});
// One data file (packages/audio/src/sounds.ts) feeds this list, the prepare script and the docs check.
const credits = soundCredits();
// The purse, hold and dock live in this browser only (lab authority); this starts them afresh.
const resetLabSave = (): void => {
  s.ui.marketOpen = false;
  props.lab()?.resetTradeSave();
};
const { pending: guiding, run: runGuide } = useCommand();
const setReduced = (e: Event): void => props.lab()?.setReducedMotion((e.target as HTMLInputElement).checked);
const ms = (v: number): string => v.toFixed(1);

// Profile export for real-hardware runs (recipe: .claude/skills/ocean-lab-verify/journeys/profile-real-hardware.md).
const profileStatus = ref('');
const profileJson = (): string | null => {
  const h = props.lab();
  return h ? JSON.stringify(buildProfile(s, h), null, 2) : null;
};
const downloadProfile = (): void => {
  const json = profileJson();
  if (!json) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = `aos-lab-profile-${s.quality}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  profileStatus.value = 'Profile downloaded';
};
const copyProfile = async (): Promise<void> => {
  const json = profileJson();
  if (!json) return;
  try {
    // The Clipboard API needs a secure context (https or localhost); a LAN http URL is not one.
    await navigator.clipboard.writeText(json);
    profileStatus.value = 'Profile copied to the clipboard';
  } catch {
    profileStatus.value = 'Clipboard unavailable here: use Download';
  }
};
const resetStats = (): void => {
  props.lab()?.resetFrameStats();
  profileStatus.value = 'Frame statistics reset';
};
</script>

<template>
  <div class="hud" :class="{ reduced: s.reducedMotion }">
    <div v-if="s.error" class="error" role="alert">Ocean laboratory failed to start: {{ s.error }}</div>
    <div v-if="!s.ready && !s.error" class="launch" role="status">
      <img :src="logoUrl" width="960" height="640" alt="Maestrale" />
      Raising sail…
    </div>

    <ContractBook
      v-if="s.ui.contractsOpen && s.trade && s.ready"
      :state="s"
      :trade="s.trade"
      :lab="lab"
      @close="s.ui.contractsOpen = false"
    />
    <PortVisit v-if="s.ui.ashore && s.ready" :state="s" :lab="lab" />
    <template v-else-if="s.ui.hudVisible">
      <div v-if="menuOpen" class="menu-shade" aria-hidden="true" @click="dismiss"></div>
      <div
        id="sailing-tools"
        class="top-hud"
        :class="{ fighting: s.trade?.patrol.battle, expanded: menuOpen, brief, panel: menuOpen }"
      >
        <PirateHunt v-if="s.trade?.patrol.battle" :state="s" :lab="lab" />
        <MerchantRaids
          v-if="raidsOpen && s.trade && !s.trade.patrol.battle"
          class="panel tracker"
          :state="s"
          :lab="lab"
          @close="dismiss"
        >
          <p v-if="patrolAhead" class="warning">Pirate waters · Entering the circle starts combat.</p>
          <p class="warning" role="status">{{ warning || s.ui.waypointNotice }}</p>
        </MerchantRaids>
        <section
          v-show="!s.trade?.patrol.battle && !raidsOpen"
          class="panel tracker voyage"
          aria-label="Exploration and waypoint"
        >
          <div v-if="defeat && dismissed !== defeat.id" class="report">
            <div class="waypoint-line">
              <h1>Battle report</h1>
              <button type="button" aria-label="Dismiss battle report" @click="dismissed = defeat.id">×</button>
            </div>
            <p role="status">{{ defeatRecap(defeat) }}</p>
            <button type="button" class="resume-route" @click="markRepairs">Plot repairs at Velastra</button>
          </div>
          <h1 v-else-if="!brief && s.trade?.contracts.active">{{ contracts[s.trade.contracts.active.kind].title }}</h1>
          <h1 v-else-if="!brief && patrolAhead">Pirate waters</h1>
          <h1 v-else-if="!brief">Explore the coastline</h1>
          <ContractWatch
            v-if="s.trade?.contracts.active"
            :job="s.trade.contracts.active"
            :brief="brief"
            :trade="s.trade"
            :state="s"
            :lab="lab"
            @plotted="menuOpen = false"
          />
          <div v-if="waypoint && !(brief && arrived)" class="waypoint-line">
            <div v-if="s.ship.route && s.ship.route.stops.length > 1">
              <p data-testid="hud-route-stop">
                <strong>Stop {{ s.ship.route.currentIndex + 1 }} of {{ s.ship.route.stops.length }}</strong>
                · {{ waypoint.distance }}
              </p>
              <p data-testid="hud-route-remaining">
                {{ remaining }} remaining · {{ bearingLabel(waypoint.bearingRad) }}
              </p>
            </div>
            <div v-else>
              <strong>{{ waypoint.name }}</strong>
              <div data-testid="hud-waypoint">{{ waypoint.distance }} · {{ bearingLabel(waypoint.bearingRad) }}</div>
            </div>
            <button
              type="button"
              :aria-label="s.ship.route && s.ship.route.stops.length > 1 ? 'Clear route' : 'Clear waypoint'"
              @click="lab()?.setWaypoint(null)"
            >
              ×
            </button>
          </div>
          <p v-if="arrived" class="tack" :class="{ 'arrival-announcement': brief && hasArrivalAction }" role="status">
            Arrived<template v-if="brief && waypoint"> · {{ waypoint.name }}</template>
          </p>
          <template v-else-if="s.ship.route?.paused">
            <p class="tack" role="status">Route paused · {{ s.ship.route.pauseReason }}</p>
            <button type="button" class="resume-route" :disabled="s.ship.anchor !== null" @click="lab()?.resumeRoute()">
              Resume route
            </button>
          </template>
          <button v-else-if="s.ship.manualSails" type="button" class="resume-route" @click="lab()?.resumeAutoSails()">
            Auto sails
          </button>
          <p v-if="s.ship.anchor" role="status" data-testid="hud-anchor">
            {{
              s.ship.anchor === 'weighing'
                ? 'Weighing anchor'
                : s.ship.anchor === 'setting'
                  ? 'Dropping anchor'
                  : 'Anchored'
            }}
          </p>
          <p v-else-if="!brief && !waypoint && !s.trade?.contracts.active">Mark a waypoint on the water or chart.</p>
          <p v-if="s.ship.followingMerchant">
            Following {{ s.trade?.piracy.targets.find((m) => m.id === s.ship.followingMerchant)?.name }}
          </p>
          <p v-show="!brief" class="sailing-status" data-testid="hud-tack" role="status">{{ sailingStatus }}</p>
          <p v-if="!brief" class="tack" role="status">
            {{
              tackCourses && !s.ship.route?.paused
                ? `Waypoint upwind. Tack between ${tackCourses.port} and ${tackCourses.starboard}.`
                : ''
            }}
          </p>
          <p class="tack" role="status">{{ s.ui.waypointNotice }}</p>
          <p class="warning" role="status">{{ warning }}</p>
          <p class="warning" role="status">{{ s.windCues.gale ? 'Gale · consider reefing' : '' }}</p>
          <p v-if="s.windCues.luffing" class="warning">Luffing</p>
          <p v-if="brief && patrolAhead" class="warning" role="status">
            Pirate waters · Entering the circle starts combat.
          </p>
          <div v-else-if="patrolAhead" class="report" role="status">
            <p class="warning">
              Entering the circle starts combat. At zero hull, pirates take a fifth of each good, rounded up.
            </p>
            <p>Fire within {{ patrol.rangeM }} m. Brace just before a hit. Turn away to avoid a collision.</p>
          </div>
          <TradePanel :state="s" :lab="lab" :brief="brief" @selected="menuOpen = false" />
          <div v-if="$slots.money || $slots.cargo || $slots.crew" class="vessel-status">
            <slot name="money" />
            <slot name="cargo" />
            <slot name="crew" />
          </div>
        </section>

        <div class="hud-actions">
          <button type="button" class="chart-toggle" :disabled="!s.chart" @click="s.ui.chartOpen = true">
            <svg v-if="brief && !s.trade?.patrol.battle" viewBox="0 0 24 24" class="quick-icon" aria-hidden="true">
              <path d="M2 5 9 2.5 15 5l7-2.5V19l-7 2.5-6-2.5-7 2.5ZM9 2.5V19M15 5v16.5" />
              <path d="M4.6 15.5Q6 10 11 12T19 8" stroke-dasharray="1 3" />
            </svg>
            Chart <kbd>M</kbd>
          </button>
          <button
            v-if="!brief || s.trade?.patrol.battle"
            type="button"
            class="help-toggle"
            @click="s.ui.helpOpen = true"
          >
            Help <kbd>?</kbd>
          </button>
          <button
            v-if="compact && !s.trade?.patrol.battle"
            ref="toggle"
            type="button"
            class="menu-toggle"
            aria-controls="sailing-tools"
            :aria-expanded="menuOpen"
            @click="menuOpen = !menuOpen"
          >
            <svg v-if="!menuOpen" viewBox="0 0 24 24" class="quick-icon" aria-hidden="true">
              <path d="M3 5h18M3 12h18M3 19h18" />
            </svg>
            {{ menuOpen ? 'Close' : 'Menu' }}
          </button>
          <button
            v-if="!brief && s.trade && !s.trade.patrol.battle"
            type="button"
            class="hunt book-toggle"
            :class="{ assigned: s.trade.contracts.active }"
            aria-haspopup="dialog"
            aria-keyshortcuts="J"
            @click="s.ui.contractsOpen = true"
          >
            <svg
              viewBox="0 0 24 22"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path
                d="M12 5Q8 2 2 3V18Q7 17 12 20Q16 17 22 18V3Q16 2 12 5V20M4 7 9 8M4 10 9 11M4 13 9 14M15 8 20 7M15 11 20 10M15 14 19 13"
              />
            </svg>
            Contracts <kbd>J</kbd>
          </button>
          <button
            v-if="s.trade?.patrol.battle"
            class="hunt"
            type="button"
            :aria-pressed="s.ui.trackPirate"
            @click="s.ui.trackPirate = !s.ui.trackPirate"
          >
            {{ s.ui.trackPirate ? 'Release view' : 'Track pirate' }}
          </button>
          <button
            v-if="s.trade?.patrol.battle && !s.trade.patrol.battle.outcome"
            class="hunt"
            type="button"
            aria-haspopup="dialog"
            @click="parley"
          >
            Parley
          </button>
          <button
            v-if="!brief && !s.trade?.patrol.battle"
            class="hunt"
            type="button"
            :disabled="
              !s.ready ||
              !!s.ship.anchor ||
              !!s.trade?.fishing.cast ||
              (s.trade?.patrol.hull ?? 0) < patrol.minimumHull ||
              !!s.trade?.patrol.cooldownSec
            "
            @click="hunt"
          >
            {{
              s.trade?.patrol.cooldownSec
                ? 'Patrol in ' + s.trade.patrol.cooldownSec + ' s'
                : (s.trade?.patrol.hull ?? patrol.hull) < patrol.minimumHull
                  ? 'Repairs needed'
                  : 'Mark pirate patrol'
            }}
          </button>
          <button
            v-if="!brief && s.trade && !s.trade.patrol.battle"
            type="button"
            class="hunt"
            :aria-expanded="raidsOpen"
            @click="showPiracy"
          >
            Piracy · {{ s.trade.piracy.standing }}
          </button>
        </div>
      </div>

      <div
        ref="bottomHud"
        class="bottom-hud"
        :class="{
          folded: compact && !instrumentsOpen,
          manoeuvring: s.ship.rowingPhase !== 'stowed' || s.windCues.irons,
        }"
        @pointerdown="menuOpen = false"
      >
        <section class="navigation panel" aria-label="Navigation">
          <button
            v-if="compact"
            class="instrument-toggle"
            type="button"
            aria-label="Sailing details"
            :aria-expanded="instrumentsOpen"
            @click="instrumentsOpen = !instrumentsOpen"
          >
            <svg aria-hidden="true" viewBox="0 0 12 7"><path d="M1 6 6 1 11 6" /></svg>
          </button>
          <CompassRose
            :brief="compact && !instrumentsOpen"
            :heading-rad="s.ship.headingRad"
            :wind-from-rad="s.environment.wind.fromRad"
            :wind-speed-ms="s.windReadings.trueMs"
            :moored="!!s.trade?.docked"
            :rowing="s.ship.rowingPhase"
            :in-irons="s.windCues.irons"
            :at-anchor="s.ship.anchor !== null"
            :no-go-half-angle-rad="s.noGoHalfAngleRad"
            :waypoint-bearing-rad="waypoint?.bearingRad ?? null"
          >
            <div class="speed" data-testid="hud-speed" role="group" :aria-label="`Speed ${knots} knots`">
              <span aria-hidden="true"
                ><strong class="num">{{ knots }}</strong> kn</span
              >
            </div>
            <div class="sail-plan">{{ sailLabel }}</div>
            <div class="weather">
              <span data-testid="hud-weather">{{
                { calm: 'Calm', breeze: 'Breeze', rough: 'Rough sea', storm: 'Storm' }[s.environment.seaState]
              }}</span>
              ·
              <span data-testid="hud-gust">{{
                s.windReadings.gust > 1.025 ? 'Gust' : s.windReadings.gust < 0.975 ? 'Lull' : 'Steady'
              }}</span>
            </div>
          </CompassRose>
        </section>

        <div class="helm-frame">
          <HelmControls
            class="panel helm"
            :rowing="s.ship.rowingPhase"
            :docked="!!s.trade?.docked"
            :anchor="s.ship.anchor"
            :sails="s.ship.sails"
            :ready="s.ready"
            @row="lab()?.setRowing($event)"
            @anchor="lab()?.setAnchor($event)"
            @sails="lab()?.setSails($event)"
            @steer="lab()?.setHelmRudder($event)"
          />
        </div>

        <section class="minimap" data-testid="minimap" aria-label="Minimap">
          <div class="minimap-disc">
            <ChartCanvas
              v-if="s.chart"
              :chart="s.chart"
              :view="minimapView"
              :markers="markers"
              :route="route"
              :waypoint-line="waypointLine"
              :labels="false"
              label="North-up minimap. Arrow keys move the target. Enter marks a waypoint. Shift Enter adds a stop."
              @pick="pick"
              @zoom="zoomMinimapAt"
            />
            <span class="minimap-north" aria-hidden="true">N</span>
          </div>
          <div class="minimap-zoom" role="group" aria-label="Minimap zoom">
            <button
              type="button"
              aria-label="Zoom minimap in"
              :disabled="minimapSpanM <= MINIMAP_MIN_SPAN"
              @click="zoomMinimap(0.5)"
            >
              +
            </button>
            <button
              type="button"
              aria-label="Zoom minimap out"
              :disabled="minimapSpanM >= MINIMAP_MAX_SPAN"
              @click="zoomMinimap(2)"
            >
              −
            </button>
          </div>
        </section>
      </div>

      <ChartPanel
        v-if="s.chart"
        v-model="s.ui.chartOpen"
        v-model:atlas="s.ui.atlasOpen"
        :chart="s.chart"
        :markers="markers"
        :route="route"
        :waypoint-line="waypointLine"
        :ship-position="s.ship.pos"
        :notice="pursuitNotice || s.ui.waypointNotice"
        @pick="pick"
        @clear="lab()?.setWaypoint(null)"
        @remove-stop="lab()?.removeRouteStop($event)"
        @move-stop="(index, pos) => lab()?.moveRouteStop(index, pos)"
      />

      <ShipOrders
        v-if="s.ui.contact && s.trade"
        class="panel"
        :contact="s.ui.contact"
        :state="s"
        :lab="lab"
        @hunt="hunt"
      />

      <dialog
        ref="helpDialog"
        class="panel help"
        aria-label="Sailing help and settings"
        @cancel="onHelpCancel"
        @close="s.ui.helpOpen = false"
      >
        <header class="help-head">
          <h2>Sailing help</h2>
          <strong v-if="pursuitNotice" class="warning">{{ pursuitNotice }}</strong>
          <button type="button" autofocus @click="s.ui.helpOpen = false">Close <kbd>Esc</kbd></button>
        </header>
        <CaptainMenu v-if="CaptainMenu && account" :account="account" />
        <dl class="bindings">
          <template v-if="compact">
            <dt>Menu</dt>
            <dd>
              Check your voyage, inventory and contracts. Tap the compass for sailing details and map zoom controls.
            </dd>
          </template>
          <dt><kbd>A</kbd> / <kbd>D</kbd> or <kbd>←</kbd> / <kbd>→</kbd></dt>
          <dd>Hold to steer port or starboard</dd>
          <dt><kbd>W</kbd> / <kbd>S</kbd> or <kbd>↑</kbd> / <kbd>↓</kbd></dt>
          <dd>Raise or lower sails one step</dd>
          <dt><kbd>O</kbd></dt>
          <dd>Put out or ship the sweeps. Row to gather way into the wind.</dd>
          <dt><kbd>X</kbd></dt>
          <dd>Drop or weigh anchor in water up to 40 m deep. Raise sail after weighing.</dd>
          <dt><kbd>M</kbd> · <kbd>Esc</kbd></dt>
          <dd>Open chart · close panel or clear waypoint</dd>
          <dt><kbd>J</kbd> · Contracts</dt>
          <dd>
            Pick up a rescue, fishing order or warrant aboard or at a tavern. Accept &amp; plot course starts a route.
            The harbour pays on arrival. For a rescue, match the quartered flag on the chart to the boat and hold steady
            after throwing the line.
          </dd>
          <dt><kbd>?</kbd> · <kbd>F3</kbd> · <kbd>R</kbd></dt>
          <dd>Help · diagnostics · reset ship</dd>
          <dt>Wheel · drag sea</dt>
          <dd>Zoom camera · orbit ship. On Medium and High, zoom in further to watch the crew on deck.</dd>
          <dt>Pinch · two-finger drag</dt>
          <dd>Zoom the sea view and maps · pan the maps</dd>
          <dt>Click sea or maps</dt>
          <dd>
            Mark a waypoint. Hold Shift while clicking or pressing Enter to add a stop. The chart also has Add stop.
          </dd>
          <dt>Dock · Cast nets</dt>
          <dd>
            Stop within reach of Velastra or Torre Grigia, slower than 1 kn or anchored, to go ashore. Anchor or heave
            to on a charted fishing ground to cast nets. Haul after a minute. Fishing grounds move at midnight UTC. Nets
            already out can still be hauled where you cast them. Visit the market and shipyard on foot.
            <template v-if="s.trade?.authority === 'server'">
              Your purse, cargo, entrepôt and fleet are kept on the game server.
            </template>
            <template v-else-if="guest">
              This guest voyage lives in this page only: nothing is saved when you leave.
            </template>
            <template v-else
              >The voyage, inventories and fleet save in this browser only. Reset lab save clears them.</template
            >
          </dd>
          <dt>Inventory <kbd>I</kbd></dt>
          <dd>
            Inspect the hold aboard. Visit the entrepôt in either town to deposit or withdraw cargo from your personal
            entrepôt. Select a stack to see its limit and move some or all of it.
          </dd>
          <dt>Walk ashore</dt>
          <dd>
            Dock to go ashore. Walk with WASD, tap a destination or select a service to walk there. Press E to interact.
            Choose Board ship to return to the helm.
          </dd>
          <dt>Piracy and reputation</dt>
          <dd>
            Right-click a merchant ship or tap it on a touchscreen. You can also choose Piracy and follow a ship by
            name. Within {{ piracy.rangeM }} m, trade wine, menace the crew for tribute, pay a bribe or confirm an
            attack. Attacks damage your hull. Both threats and attacks cost reputation. Below zero you become a pirate.
            Defeat the Red Kestrel to regain up to {{ piracy.recovery }} reputation. Both ports still welcome you.
          </dd>
          <dt>Pirate hunt</dt>
          <dd>
            If the pirate crew makes a boarding rush, sail clear. When their lines catch you, press 4 to cut free or 5
            to counter-board with better odds. Entering the circle starts a real-time pursuit. Right-click or tap the
            Red Kestrel, or choose Parley, to offer wine or silver for passage or threaten a weakened ship. A deal ends
            the pursuit without a bounty. Autopilot steers, but you give the combat orders. Open a gap of more than
            {{ patrol.breakOffM }} m to escape. Use 1 to fire within {{ patrol.rangeM }} m, 2 to brace for
            {{ patrol.braceSec }} seconds, 3 to patch once and 6 for the deck cannon. Broadsides hit harder up close. A
            fast hull collision damages both ships. Approach slowly to within 6 m of her hull, then press 5 to board.
            Compare crew size, level and arms. Damage reduces strength, and each victory trains your crew. Roll at or
            below the displayed chance to win half the 45 silver bounty and 16 casks of wine. Repelled costs 12 hull and
            a quarter of your crew for this fight. At zero hull you lose a fifth of each good aboard, rounded up. Rescue
            leaves {{ patrol.rescueHull }} hull. Dock for a free patch to at least {{ patrol.harbourPatch }} hull, then
            visit the shipyard for full repairs.
          </dd>
          <dt>Waypoint steering</dt>
          <dd>
            The pilot adjusts sail and stops at the last mark. Change sails or row to take over until the next mark.
            Choose Auto sails to hand control back sooner. Steering, × or Escape clears the route. Anchoring pauses it.
          </dd>
        </dl>
        <p>
          North stays at the top as the camera orbits. The pale needle is your heading, the blue arrow shows wind flow
          from its source, and the gold diamond marks the waypoint bearing.
        </p>
        <p>
          The striped sector shows the {{ Math.round((s.noGoHalfAngleRad * 180) / Math.PI) }}° on either side of the
          wind where your sails lose drive. The route marks the direct bearing. Watch the chart for shoals and land.
        </p>
        <div class="help-options">
          <label>
            Interface scale
            <select v-model.number="uiScale">
              <option :value="90">90%</option>
              <option :value="100">100%</option>
              <option :value="115">115%</option>
              <option :value="130">130%</option>
            </select>
          </label>
          <button
            type="button"
            :aria-pressed="s.windAssist !== 'off'"
            @click="lab()?.setWindAssist(s.windAssist === 'off')"
          >
            Wind lines · {{ s.windAssist }}
          </button>
          <button type="button" :aria-pressed="s.audio.muted" @click="toggleMute">
            {{ s.audio.muted ? 'Sound off' : 'Sound on' }}
          </button>
          <button type="button" data-testid="sound-credits-open" @click="s.ui.creditsOpen = true">Sound credits</button>
          <button
            type="button"
            :aria-pressed="s.trade?.captain.guide"
            :disabled="guiding"
            @click="
              runGuide(
                () => lab()?.showGuide(!s.trade?.captain.guide),
                () => {},
              )
            "
          >
            {{ guiding ? CONFIRMING : 'First delivery guide' }}
          </button>
          <button
            v-if="s.trade?.authority !== 'server' && !guest"
            type="button"
            data-testid="reset-lab-save"
            @click="resetLabSave"
          >
            Reset lab save
          </button>
          <button
            type="button"
            @click="
              s.ui.diagnosticsOpen = !s.ui.diagnosticsOpen;
              s.ui.helpOpen = false;
            "
          >
            Diagnostics
          </button>
        </div>
        <dialog
          ref="creditsDialog"
          class="panel credits"
          data-testid="sound-credits"
          aria-labelledby="sound-credits-title"
          @cancel="s.ui.creditsOpen = false"
          @close="s.ui.creditsOpen = false"
        >
          <div class="credits-head">
            <h2 id="sound-credits-title">Sound credits</h2>
            <button type="button" autofocus @click="s.ui.creditsOpen = false">Close</button>
          </div>
          <p>
            Field recordings from Freesound and music from OpenGameArt. Each credit lists the source, licence and edits.
          </p>
          <ul>
            <li v-for="c in credits" :key="c.source.page">
              <a :href="c.source.page" target="_blank" rel="noopener">“{{ c.source.title }}”</a> by
              {{ c.source.author }} ·
              <a :href="c.source.licenceUrl" target="_blank" rel="noopener">{{ c.source.licence }}</a>
              <ul class="credit-files">
                <li v-for="f in c.files" :key="f.file">
                  <code>{{ f.file }}</code> — {{ f.edits }}
                </li>
              </ul>
            </li>
          </ul>
        </dialog>
      </dialog>

      <aside v-if="s.ui.diagnosticsOpen && !s.trade?.patrol.battle" class="diag panel" aria-label="Diagnostics">
        <h2>Diagnostics</h2>
        <dl>
          <dt>Frame</dt>
          <dd>
            {{ s.stats.fps.toFixed(0) }} fps · p50 {{ ms(s.stats.p50) }} · p95 {{ ms(s.stats.p95) }} · p99
            {{ ms(s.stats.p99) }} ms
          </dd>
          <dt>Long frames</dt>
          <dd>{{ s.stats.longFrames }} (&gt;50 ms)</dd>
          <dt>Session</dt>
          <dd data-testid="diag-session">
            {{ s.session.durationSec.toFixed(0) }} s · p95 {{ ms(s.session.p95) }} · p99 {{ ms(s.session.p99) }} ms ·
            {{ s.session.longFrames }} long
          </dd>
          <dt>Draw calls</dt>
          <dd>{{ s.stats.drawCalls }} · meshes {{ s.stats.meshes }}</dd>
          <dt>True wind</dt>
          <dd>
            {{ bearingLabel(s.environment.wind.fromRad) }} · {{ ms(s.windReadings.trueMs) }} m/s · ×{{
              s.windReadings.gust.toFixed(2)
            }}
          </dd>
          <dt>Apparent wind</dt>
          <dd>
            {{ Math.round((s.windReadings.apparentRelRad * 180) / Math.PI) }}° from bow (+ starboard) ·
            {{ ms(s.windReadings.apparentMs) }} m/s
          </dd>
          <dt>Position</dt>
          <dd>{{ s.ship.pos.x.toFixed(0) }}, {{ s.ship.pos.z.toFixed(0) }} m</dd>
          <dt>Sim time</dt>
          <dd>{{ s.sim.timeSec.toFixed(1) }} s{{ s.sim.paused ? ' (paused)' : '' }}</dd>
          <dt>Event replay</dt>
          <dd data-testid="diag-events">
            <code>{{ eventReplay }}</code>
          </dd>
        </dl>
        <p v-for="w in s.paramWarnings" :key="w" class="param-warning" role="status">URL: {{ w }}</p>
        <label
          >Quality
          <select data-testid="diag-quality" :value="s.quality" @change="setQuality">
            <option>low</option>
            <option>medium</option>
            <option>high</option>
          </select></label
        >
        <label>
          <input
            type="checkbox"
            data-testid="diag-weather-cycle"
            :checked="s.weatherCycle"
            @change="lab()?.setWeatherCycle(($event.target as HTMLInputElement).checked)"
          />
          Weather cycle
        </label>
        <label
          >Sea state
          <select data-testid="diag-sea" :value="s.environment.seaState" @change="setSea">
            <option>calm</option>
            <option>breeze</option>
            <option>rough</option>
            <option>storm</option>
          </select></label
        >
        <label><input v-model="s.dayCycle" type="checkbox" data-testid="diag-cycle" /> Day and night cycle</label>
        <label
          >Time of day {{ s.environment.timeOfDayHours.toFixed(1) }} h
          <input
            data-testid="diag-hour"
            type="range"
            min="0"
            max="24"
            step="0.25"
            :value="s.environment.timeOfDayHours"
            @input="setHour"
        /></label>
        <label
          >Wind from {{ Math.round((s.environment.wind.fromRad * 180) / Math.PI) }}°
          <input
            data-testid="diag-wind-from"
            type="range"
            min="0"
            max="359"
            step="1"
            :value="Math.round((s.environment.wind.fromRad * 180) / Math.PI)"
            @input="setWindDir"
        /></label>
        <label
          >Wind speed {{ s.environment.wind.speedMs.toFixed(1) }} m/s
          <input
            data-testid="diag-wind-speed"
            type="range"
            min="0"
            max="25"
            step="0.5"
            :value="s.environment.wind.speedMs"
            @input="setWindSpeed"
        /></label>
        <label
          >Cargo load {{ Math.round(s.loadFraction * 100) }}%
          <input
            data-testid="diag-load"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="s.loadFraction"
            @input="setLoad"
        /></label>
        <label class="check"
          ><input
            data-testid="diag-load-cargo"
            type="checkbox"
            :checked="s.loadSource === 'cargo'"
            @change="followCargo"
          />
          Load follows the hold's cargo</label
        >
        <label class="check"
          ><input data-testid="diag-reduced-motion" type="checkbox" :checked="s.reducedMotion" @change="setReduced" />
          Reduced motion</label
        >
        <label
          >Sound volume {{ Math.round(s.audio.volume * 100) }}%
          <input type="range" min="0" max="1" step="0.05" :value="s.audio.volume" @input="setVolume"
        /></label>
        <label
          >Ambience {{ Math.round(s.audio.ambient * 100) }}%
          <input
            data-testid="diag-ambient"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="s.audio.ambient"
            @input="setAmbient"
        /></label>
        <label
          >Effects {{ Math.round(s.audio.effects * 100) }}%
          <input
            data-testid="diag-effects"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="s.audio.effects"
            @input="setEffects"
        /></label>
        <p class="audio-status" data-testid="diag-audio" role="status">Sound: {{ recordingsLabel }}</p>
        <button type="button" @click="lab()?.resetShip()">Reset ship (R)</button>
        <div class="profile-actions">
          <button type="button" data-testid="profile-reset" @click="resetStats">Reset frame stats</button>
          <button type="button" data-testid="profile-download" @click="downloadProfile">Download profile JSON</button>
          <button type="button" data-testid="profile-copy" @click="copyProfile">Copy profile JSON</button>
        </div>
        <p class="profile-status" role="status">{{ profileStatus }}</p>
      </aside>
    </template>
    <aside v-if="payment && s.ui.hudVisible" class="receipt" role="status">
      <div>
        <b>Contract paid</b>
        <div>{{ payment }}</div>
      </div>
      <button type="button" aria-label="Dismiss payment" @click="payment = ''">×</button>
    </aside>
  </div>
</template>

<style scoped>
.hud {
  --hud-ink: #f7ebd8;
  --hud-gold: #ffda98;
  --hud-border: #b99661;
  --hud-paper: #1c2831f5;
  position: fixed;
  inset: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.6em;
  padding: 0.9em;
  pointer-events: none;
  font:
    calc(14px * var(--lab-ui-scale, 1)) / 1.35 system-ui,
    sans-serif;
  color: var(--hud-ink);
}
.panel {
  background: linear-gradient(124deg, #193341f5, #112632f2 65%, #10202af5);
  border: 1px solid #dcb277bd;
  border-radius: 0.42em;
  box-shadow:
    inset 0 0 0 2px #0819207d,
    0 3px 12px #08142175;
}
.receipt {
  position: absolute;
  pointer-events: auto;
  z-index: 4;
  top: 12%;
  inset-inline: 0;
  margin: auto;
  width: fit-content;
  max-width: min(90vw, var(--safe-width) - 1em, 32em);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 0.95em;
  padding: 0.85em;
  border-inline: 3px double var(--hud-gold);
  border-block: 1px solid var(--hud-border);
  background: linear-gradient(90deg, #163d41, #122d38);
  color: #fff3d4;
  box-shadow: 0 6px 24px #08142175;
}
.receipt b {
  color: #ffd697;
  font:
    600 1.24em/1.4 Georgia,
    serif;
}
.hud .receipt button {
  min-width: 36px;
  min-height: 36px;
}
.hud-actions .book-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.36em;
  background: linear-gradient(180deg, #244957, #193642);
  border-color: #deb77b;
}
.hud-actions .book-toggle svg {
  width: 1.32em;
  height: 1.32em;
  flex: none;
}
.hud-actions .assigned {
  box-shadow: inset 3px 0 #f6a14a;
}
.hud .hud-actions button {
  box-shadow:
    inset 0 1px #ffffff12,
    0 2px 5px #0e1e2850;
}
.top-hud,
.bottom-hud {
  display: grid;
  align-items: start;
  gap: 0.6em;
}
.top-hud {
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(0, 20em) auto;
  justify-content: space-between;
}
.top-hud.fighting {
  grid-template-columns: minmax(0, 31em) auto;
}
@media (max-width: 650px) {
  .top-hud.fighting {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, auto) auto;
    align-content: start;
  }
  .fighting .hud-actions {
    justify-self: end;
  }
}
.helm-frame {
  display: contents;
}
.bottom-hud {
  container: helm-space / inline-size;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: end;
}
.tracker,
.navigation,
.hud-actions,
.helm,
.minimap,
.help,
.credits {
  pointer-events: auto;
}
.tracker {
  box-sizing: border-box;
  max-height: 100%;
  overflow-y: auto;
  padding: 0.55em 0.75em;
  border-left: 3px solid var(--hud-border);
}
.report {
  padding-bottom: 0.55em;
  margin-bottom: 0.55em;
  border-bottom: 1px solid var(--hud-border);
}
.report .waypoint-line {
  margin-top: 0;
}
.tracker h1,
.help h2 {
  margin: 0;
  color: var(--hud-gold);
  font:
    600 1.24em/1.2 Georgia,
    serif;
}
.tracker p {
  margin: 0.3em 0 0;
}
.tracker p:empty {
  margin: 0;
}
.vessel-status {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4em;
  margin-top: 0.4em;
}
.waypoint-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
  margin-top: 0.4em;
  font-variant-numeric: tabular-nums;
}
.waypoint-line button {
  min-width: max(36px, 2em);
  min-height: max(36px, 2em);
}
.resume-route {
  margin-top: 0.35em;
  min-height: 36px;
}
.sailing-status {
  font-weight: 650;
}
.warning,
.tack {
  color: var(--hud-gold);
}
.warning {
  font-weight: 650;
}
.hud-actions .hunt {
  grid-column: span 2;
  color: var(--hud-gold);
}
.hud-actions {
  display: grid;
  grid-template-columns: auto auto;
  gap: 0.35em;
}
.hud-actions button {
  min-height: max(42px, 2.65em);
}
.navigation {
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  justify-self: start;
  padding: 0.38em 0.63em 0.38em 0.42em;
}
.speed {
  font-size: 0.95em;
  line-height: 1.1;
}
.speed .num {
  font:
    700 1.75em/1 Georgia,
    serif;
  font-variant-numeric: tabular-nums;
  color: var(--hud-gold);
}
.sail-plan {
  margin-bottom: 0.12em;
  font-weight: 650;
}
.minimap {
  --map-size: 11em;
  position: relative;
  justify-self: end;
  width: var(--map-size);
  height: var(--map-size);
}
.minimap-disc {
  --chart-radius: 50%;
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 50%;
  border: 2px solid #d5ab70;
  background: #d9cdae;
  box-shadow:
    0 0 0 1px #182936,
    0 2px 8px #0814218c;
}
.minimap-north {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 0.25em;
  border-radius: 0 0 0.25em 0.25em;
  pointer-events: none;
  background: #172936;
  color: var(--hud-gold);
  font:
    bold 0.9em Georgia,
    serif;
}
.minimap-zoom {
  display: grid;
  gap: 0.2em;
  position: absolute;
  right: -0.15em;
  bottom: 0;
}
.minimap-zoom button {
  width: max(32px, 2em);
  height: max(32px, 2em);
  padding: 0;
  font-weight: 650;
}
.hud :deep(button),
.hud select,
.hud input {
  font: inherit;
}
.hud :deep(button),
.hud select {
  color: var(--hud-ink);
  background: #263d4c;
  border: 1px solid var(--hud-border);
  border-radius: 0.35em;
  padding: 0.26em 0.56em;
  cursor: pointer;
}
.hud :deep(button:not(:disabled):hover),
.hud :deep(button[aria-pressed='true']) {
  color: #ffedc5;
  background: #46505a;
}
.hud :deep(button:disabled) {
  color: #d0c0a5;
  border-color: #9c8b70;
  background: #23313b;
  cursor: default;
}
.hud :deep(button:focus-visible),
.hud select:focus-visible,
.hud input:focus-visible {
  outline: 2px solid #ffdf97;
  outline-offset: 2px;
}
.hud :deep(kbd) {
  font:
    600 0.83em ui-monospace,
    monospace;
  color: var(--hud-gold);
  white-space: nowrap;
}
.help {
  box-sizing: border-box;
  width: min(94vw, var(--safe-width) - 1em, 37em);
  max-height: calc(var(--safe-height) - 1em);
  overflow: auto;
  padding: 0.85em;
  color: var(--hud-ink);
  background: #1c2831;
}
.help::backdrop {
  background: #050e16b8;
}
.help-head,
.help-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5em;
  justify-content: space-between;
}
.help-options {
  justify-content: start;
}
.help-options label {
  display: flex;
  align-items: center;
  gap: 0.35em;
}
.bindings {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.4em 0.7em;
}
.bindings dd {
  margin: 0;
}
.diag {
  position: absolute;
  top: 4.1em;
  right: 0.9em;
  bottom: auto;
  z-index: 1;
  width: min(92vw, var(--safe-width) - 1.8em, 24em);
  max-height: calc(var(--safe-height) - 5em);
  overflow: auto;
  box-sizing: border-box;
  padding: 0.75em 0.85em;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: auto;
  font-size: 0.93em;
}
.diag h2 {
  margin: 0;
  font-size: 15px;
  color: #dab075;
}
.diag dl {
  margin: 0;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 8px;
}
.diag dt {
  opacity: 0.75;
}
.diag dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.diag label {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.diag .profile-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.diag .param-warning,
.diag .profile-status {
  margin: 0;
  font-size: 12px;
  color: #dab075;
}
.diag label.check {
  flex-direction: row;
  align-items: center;
  gap: 6px;
}
.diag .audio-status {
  margin: 0;
  font-size: 12px;
  opacity: 0.85;
}
.credits {
  box-sizing: border-box;
  width: min(94vw, var(--safe-width) - 1em, 37em);
  max-height: min(80dvh, var(--safe-height) - 1em, 37em);
  overflow: auto;
  padding: 0.85em;
  color: var(--hud-ink);
  background: #1c2831;
}
.credits::backdrop {
  background: #050e16b8;
}
.credits-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.credits h2 {
  margin: 0;
  font-size: 16px;
  color: #dab075;
}
.credits a {
  color: #f0d29c;
}
.credits ul {
  margin: 6px 0;
  padding-left: 18px;
}
.credits .credit-files {
  font-size: 12px;
  opacity: 0.85;
}
.diag .profile-status:empty {
  position: absolute;
}
.error {
  position: absolute;
  top: 45%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 12px 18px;
  background: rgb(0 0 0 / 70%);
  border-radius: 6px;
}
.launch {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 1rem;
  background: #0d1b26;
  color: var(--hud-gold);
}
.launch img {
  width: min(80vw, 80vh, 30rem);
  height: auto;
}
.error {
  color: #ffd7c2;
}
@media (max-width: 1180px) {
  .bottom-hud {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: 'navigation minimap' 'helm helm';
  }
  .navigation {
    grid-area: navigation;
  }
  .minimap {
    grid-area: minimap;
  }
  .helm {
    grid-area: helm;
    justify-self: center;
  }
}
</style>

<style scoped src="./mobileHud.css"></style>
