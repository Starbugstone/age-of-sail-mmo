import { reactive } from 'vue';
import {
  knotsToMs,
  type ChartData,
  type EnvironmentState,
  type QualityPreset,
  type SailPlan,
  type Vec2,
} from '@aos/contracts';

export interface LabState {
  ready: boolean;
  error: string | null;
  quality: QualityPreset;
  reducedMotion: boolean;
  loadFraction: number;
  environment: EnvironmentState;
  chart: ChartData | null;
  ship: {
    pos: Vec2;
    headingRad: number;
    speedMs: number;
    sails: SailPlan;
    grounded: boolean;
    waypoint: Vec2 | null;
    autopilot: { distanceM: number; mustTack: boolean } | null;
    /** Terrain elevation 80 m ahead; > -4 means shoal water ahead. */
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
  ui: { chartOpen: boolean; diagnosticsOpen: boolean };
  /** Incremented at HUD refresh rate (10 Hz) to repaint canvases. */
  tick: number;
}

function initialQuality(): QualityPreset {
  const q = new URLSearchParams(location.search).get('quality');
  return q === 'low' || q === 'high' ? q : 'medium';
}

export function createLabState(): LabState {
  return reactive<LabState>({
    ready: false,
    error: null,
    quality: initialQuality(),
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    loadFraction: 0.5,
    environment: {
      seaState: 'breeze',
      // Concept art reference: "Wind NW (4 Bft)", late-afternoon light.
      wind: { fromRad: (315 * Math.PI) / 180, speedMs: knotsToMs(13) },
      timeOfDayHours: 17.5,
    },
    chart: null,
    ship: {
      pos: { x: 0, z: 0 },
      headingRad: 0,
      speedMs: 0,
      sails: 'reefed',
      grounded: false,
      waypoint: null,
      autopilot: null,
      elevationAhead: -50,
    },
    stats: { fps: 0, p50: 0, p95: 0, p99: 0, longFrames: 0, samples: 0, drawCalls: 0, meshes: 0 },
    ui: { chartOpen: false, diagnosticsOpen: false },
    tick: 0,
  });
}
