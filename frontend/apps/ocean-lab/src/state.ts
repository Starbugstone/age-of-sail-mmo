import { starterLook, type CaptainLook } from './port/appearance';
import type { VoyageRoute } from './route';
import { reactive } from 'vue';
import type { TrafficShipInfo } from './traffic';
import type { Tack } from './navigationPresentation';
import type { WindCues } from './windCues';
import {
  knotsToMs,
  wrapAngle,
  type ChartData,
  type ShipRowing,
  type ShipAnchor,
  type EnvironmentState,
  type QualityPreset,
  type SailPlan,
  type Vec2,
  type WindAssistMode,
} from '@aos/contracts';
import type { TradeLabSnapshot } from '@aos/trade-lab';
import type { SessionSummary } from './frameStats';
import { degToRad, type GustMode, type LabStartParams } from './testParams';
import { openingWeather } from './weatherCycle';

export interface ContactEvent {
  sequence: number;
  timeSec: number;
  kind: 'grounding' | 'scrape' | 'refloat' | 'collision';
  pierContact?: boolean;
  otherId?: string;
  side?: number;
  strength?: number;
}

export interface LabState {
  lastContact: ContactEvent | null;
  ready: boolean;
  look: CaptainLook;
  saveNotice: string;
  error: string | null;
  quality: QualityPreset;
  reducedMotion: boolean;
  gusts: GustMode;
  windAssist: WindAssistMode;
  /** trueMs is the observed (gusted) wind; sailingMs is what the sails drive with (sailingWindMs). */
  windReadings: { trueMs: number; sailingMs: number; gust: number; apparentMs: number; apparentRelRad: number };
  windCues: WindCues;
  loadFraction: number;
  /** 'cargo': the lab hold's mass drives `loadFraction`; 'manual': `?load=`, setLoad or the diagnostics slider. */
  loadSource: 'cargo' | 'manual';
  /** Lab trading and fishing (lab authority, untrusted), refreshed at HUD rate and after each action. */
  trade: TradeLabSnapshot | null;
  readonly fixedFishing: boolean;
  noGoHalfAngleRad: number;
  closeHauledAngleRad: number;
  dayCycle: boolean;
  weatherCycle: boolean;
  environment: EnvironmentState;
  chart: ChartData | null;
  ship: {
    /** The model at sea and alongside. A hull preview does not change the captain's fleet. */
    visualHullId: string | null;
    pos: Vec2;
    headingRad: number;
    heaveM: number;
    speedMs: number;
    sails: SailPlan;
    manualSails: boolean;
    rowing: boolean;
    rowingPhase: ShipRowing['phase'];
    anchor: ShipAnchor['phase'] | null;
    grounded: boolean;
    clearanceM: number | null;
    scraping: boolean;
    waypoint: Vec2 | null;
    followingMerchant: string | null;
    route: VoyageRoute | null;
    routeWarningLegs: readonly number[];
    tack: Tack | null;
    autopilot: { distanceM: number; mustTack: boolean; tack: number } | null;
    /** Highest terrain along the projected bow track; > -4 means shoal water ahead. */
    elevationAhead: number;
  };
  stats: {
    fps: number;
    p50: number;
    p95: number;
    p99: number;
    longFrames: number;
    samples: number;
    drawCalls: number;
    meshes: number;
  };
  /** Whole-session frame statistics (profile export). */
  session: SessionSummary;
  ui: {
    ashore: Vec2 | null;
    chartOpen: boolean;
    atlasOpen: boolean;
    diagnosticsOpen: boolean;
    helpOpen: boolean;
    creditsOpen: boolean;
    inventoryOpen: boolean;
    marketOpen: boolean;
    shipyardOpen: boolean;
    contractsOpen: boolean;
    trackBoat: boolean;
    trackPirate: boolean;
    contact: { id: string; x: number; y: number } | null;

    hudVisible: boolean;
    /** Fraction of the view below the top of the compact instruments, including system controls. */
    helmInset: number;
    waypointNotice: string;
  };
  /** NPC vessels, refreshed at HUD rate for the minimap and chart. */
  traffic: TrafficShipInfo[];
  audio: {
    volume: number;
    muted: boolean;
    /** Bus volumes under the master volume: loops and one-shots. */
    ambient: number;
    effects: number;
    /** Recorded sounds: loading progress, or 'off' before the first gesture (synth fallback otherwise). */
    recordings: 'off' | 'loading' | 'ready' | 'partial' | 'failed';
    loaded: number;
    total: number;
  };
  /** Simulation clock: continuous seconds since the lab epoch, frozen while paused. */
  sim: { timeSec: number; paused: boolean };
  /** Problems with the URL parameters (ignored or clamped values). */
  paramWarnings: string[];
}

export function hasHudModal(ui: LabState['ui']): boolean {
  return (
    ui.hudVisible &&
    (ui.chartOpen ||
      ui.helpOpen ||
      ui.creditsOpen ||
      ui.inventoryOpen ||
      ui.marketOpen ||
      ui.shipyardOpen ||
      ui.contractsOpen)
  );
}

/** Initial state. `params` come from the URL (testParams.ts) and are already validated and bounded. */
export function createLabState(params: LabStartParams = {}, paramWarnings: readonly string[] = []): LabState {
  const reducedMotion = params.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gusts = params.gusts ?? 'cosmetic';
  let lines = false;
  try {
    // Keep existing dismissals. Only an explicit opt-in enables the trails.
    lines = localStorage.getItem('aos.windLinesDismissed') === '0';
  } catch {
    /* Storage is optional on a first voyage. */
  }
  return reactive<LabState>({
    gusts,
    windAssist: lines ? (reducedMotion ? 'static' : 'animated') : 'off',
    windReadings: { trueMs: 0, sailingMs: 0, gust: 1, apparentMs: 0, apparentRelRad: 0 },
    windCues: { gale: false, galeMode: gusts, irons: false, luffing: false },
    ready: false,
    look: { ...starterLook },
    saveNotice: '',
    lastContact: null,
    error: null,
    quality: params.quality ?? 'medium',
    reducedMotion,
    loadFraction: params.load ?? 0,
    loadSource: params.load === undefined ? 'cargo' : 'manual',
    trade: null,
    fixedFishing: params.fishing === 'fixture',
    noGoHalfAngleRad: 0,
    closeHauledAngleRad: 0,
    dayCycle: params.hour === undefined,
    weatherCycle: params.sea === undefined && params.windFromDeg === undefined && params.windKn === undefined,
    environment: {
      seaState: params.sea ?? openingWeather.seaState,
      wind: {
        fromRad:
          params.windFromDeg === undefined ? openingWeather.wind.fromRad : wrapAngle(degToRad(params.windFromDeg)),
        speedMs: params.windKn === undefined ? openingWeather.wind.speedMs : knotsToMs(params.windKn),
      },
      timeOfDayHours: params.hour ?? 17.5,
    },
    chart: null,
    ship: {
      visualHullId: null,
      pos: { x: 0, z: 0 },
      headingRad: 0,
      heaveM: 0,
      speedMs: 0,
      sails: 'reefed',
      manualSails: false,
      rowing: false,
      rowingPhase: 'stowed',
      anchor: null,
      grounded: false,
      clearanceM: null,
      scraping: false,
      waypoint: null,
      followingMerchant: null,
      route: null,
      routeWarningLegs: [],
      tack: null,
      autopilot: null,
      elevationAhead: -50,
    },
    stats: { fps: 0, p50: 0, p95: 0, p99: 0, longFrames: 0, samples: 0, drawCalls: 0, meshes: 0 },
    session: { fps: 0, p50: 0, p95: 0, p99: 0, longFrames: 0, samples: 0, maxMs: 0, durationSec: 0 },
    ui: {
      ashore: null,
      chartOpen: params.chart ?? false,
      atlasOpen: false,
      diagnosticsOpen: params.diagnostics ?? false,
      helpOpen: false,
      creditsOpen: false,
      inventoryOpen: false,
      marketOpen: false,
      shipyardOpen: false,
      contractsOpen: false,
      trackBoat: false,
      trackPirate: false,
      contact: null,

      hudVisible: params.hud ?? true,
      helmInset: 0,
      waypointNotice: '',
    },
    traffic: [],
    audio: { volume: 0.6, muted: false, ambient: 1, effects: 1, recordings: 'off', loaded: 0, total: 0 },
    sim: { timeSec: params.timeSec ?? 0, paused: params.paused ?? false },
    paramWarnings: [...paramWarnings],
  });
}
