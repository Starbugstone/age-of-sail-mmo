/**
 * Frame-time profile export (diagnostics panel "Download profile JSON", `control.profile()`).
 * The maintainer records these on the reference Windows machines (docs/decisions.md). Fields the
 * browser cannot report reliably (CPU model, exact browser build, OS, power plan) go in `manual`.
 */
import { msToKnots } from '@aos/contracts';
import type { SessionSummary, FrameSummary } from './frameStats';
import { LONG_FRAME_MS } from './frameStats';
import type { LabHandle, SceneResources } from './lab';
import type { LabState } from './state';
import { radToDeg } from './testParams';

declare const __AOS_LAB_BUILD__: { checkout: string; sha: string } | undefined;

export interface LabProfile {
  readonly schema: 'aos-lab-profile/1';
  readonly recordedAtUtc: string;
  readonly build: { readonly mode: string; readonly checkout: string; readonly startedAtSha: string };
  readonly browser: {
    readonly userAgent: string;
    readonly language: string;
    readonly hardwareConcurrency: number;
    readonly deviceMemoryGb: number | null;
  };
  readonly display: {
    readonly viewportCss: { readonly width: number; readonly height: number };
    readonly devicePixelRatio: number;
    readonly renderWidth: number;
    readonly renderHeight: number;
    readonly hardwareScaling: number;
  };
  readonly gpu: { readonly webglVersion: number; readonly vendor: string; readonly renderer: string };
  readonly settings: {
    readonly quality: string;
    readonly reducedMotion: boolean;
    readonly seaState: string;
    readonly hour: number;
    readonly windFromDeg: number;
    readonly windKn: number;
    readonly loadFraction: number;
    readonly sails: string;
    readonly zoom: number;
  };
  readonly frames: {
    readonly longFrameThresholdMs: number;
    readonly window: FrameSummary;
    readonly session: SessionSummary;
    readonly drawCalls: number;
    readonly activeMeshes: number;
  };
  readonly scene: SceneResources;
  readonly memory: { readonly usedJsHeapMb: number; readonly totalJsHeapMb: number } | null;
  readonly sim: { readonly timeSec: number; readonly paused: boolean };
  readonly manual: { cpu: string; gpu: string; os: string; browserVersion: string; notes: string };
  readonly caveat: string;
}

export function buildInfo(): { checkout: string; sha: string } {
  return typeof __AOS_LAB_BUILD__ === 'undefined' ? { checkout: '', sha: '' } : __AOS_LAB_BUILD__;
}

export function buildProfile(state: LabState, lab: LabHandle): LabProfile {
  const r = lab.renderInfo();
  const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const build = buildInfo();
  const live = lab.frameStats();
  const { drawCalls, meshes, ...window_ } = live.window;
  return {
    schema: 'aos-lab-profile/1',
    recordedAtUtc: new Date().toISOString(),
    build: { mode: import.meta.env.MODE, checkout: build.checkout, startedAtSha: build.sha },
    browser: {
      userAgent: navigator.userAgent,
      language: navigator.language,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemoryGb: nav.deviceMemory ?? null,
    },
    display: {
      viewportCss: { width: window.innerWidth, height: window.innerHeight },
      devicePixelRatio: window.devicePixelRatio,
      renderWidth: r.renderWidth,
      renderHeight: r.renderHeight,
      hardwareScaling: r.hardwareScaling,
    },
    gpu: { webglVersion: r.webglVersion, vendor: r.gpuVendor, renderer: r.gpuRenderer },
    settings: {
      quality: state.quality,
      reducedMotion: state.reducedMotion,
      seaState: state.environment.seaState,
      hour: state.environment.timeOfDayHours,
      windFromDeg: Math.round(radToDeg(state.environment.wind.fromRad)),
      windKn: Math.round(msToKnots(state.environment.wind.speedMs) * 10) / 10,
      loadFraction: state.loadFraction,
      sails: state.ship.sails,
      zoom: lab.camera().zoom,
    },
    frames: {
      longFrameThresholdMs: LONG_FRAME_MS,
      window: window_,
      session: live.session,
      drawCalls,
      activeMeshes: meshes,
    },
    scene: lab.sceneResources(),
    memory: mem ? { usedJsHeapMb: mem.usedJSHeapSize / 1048576, totalJsHeapMb: mem.totalJSHeapSize / 1048576 } : null,
    sim: { timeSec: lab.simTimeSec(), paused: state.sim.paused },
    manual: { cpu: '', gpu: '', os: '', browserVersion: '', notes: '' },
    caveat:
      'Render-loop CPU-side frame intervals, not GPU time. Software WebGL (headless, SwiftShader) is never ' +
      'performance evidence. Record CPU, GPU, OS and browser version in "manual".',
  };
}
