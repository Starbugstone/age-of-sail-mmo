/**
 * `window.__aosLab.control`: the lab's explicit test and dev control surface.
 *
 * Used by Playwright recipes (frontend/e2e, .claude/skills/ocean-lab-verify) to set a
 * deterministic scene and read results. It is client-only and the lab has no backend, so it
 * grants nothing; it must never be copied into the game app as a gameplay path (the server will
 * own position, weather and time there). Public units are degrees, knots and seconds.
 * Every argument is validated: wrong types throw TypeError, out-of-range values throw RangeError.
 */
import { msToKnots, knotsToMs, wrapAngle, type ChartPlace, type EnvironmentState, type Bounds2 } from '@aos/contracts';
import type { CameraInfo, LabHandle, SceneResources } from './lab';
import type { LabInspection } from './inspect';
import { buildProfile, type LabProfile } from './profile';
import type { LabState } from './state';
import { readRouteStops, type RouteSnapshot } from './route';
import type { FrameSummary, SessionSummary } from './frameStats';
import type {
  CatchReceipt,
  FishingCast,
  LabCommand,
  LabResult,
  Quote,
  Refusal,
  TradeLabSnapshot,
  TradeReceipt,
  TradeRequest,
} from '@aos/trade-lab';
import {
  GUST_MODES,
  QUALITY_PRESETS,
  SAIL_PLANS,
  SEA_STATES,
  degToRad,
  radToDeg,
  requireBoolean,
  requireNumber,
  requireObject,
  requireOneOf,
} from './testParams';

export interface LabPoseSnapshot {
  readonly x: number;
  readonly z: number;
  readonly headingDeg: number;
  readonly speedKn: number;
  readonly grounded: boolean;
  readonly sails: string;
  /** Terrain elevation under the ship, metres (negative = water depth). */
  readonly elevationM: number;
  readonly simTimeSec: number;
}

export interface LabFrameStats {
  /** Last ~600 frames. */
  readonly window: FrameSummary & { drawCalls: number; meshes: number };
  /** Every frame since start or resetFrameStats(). */
  readonly session: SessionSummary;
}

export interface LabRegionInfo {
  readonly bounds: Bounds2;
  /** Current draft; the ship grounds where elevation > -draftM. */
  readonly draftM: number;
  readonly places: ReadonlyArray<ChartPlace>;
}

export interface LabEnvironmentRequest {
  sea?: string;
  hour?: number;
  windFromDeg?: number;
  windKn?: number;
  /** Observed sky as the shared sea delivers it; `cloud: null` returns to the sea-state preset. */
  cloud?: number | null;
  rainMm?: number;
}

export interface LabControl {
  readonly version: 1;
  setGustMode(mode: string): void;
  setGustOverride(factor: number | null): void;
  setZoom(zoom: number): void;
  setOrbit(deg: number): void;
  setEnvironment(env: LabEnvironmentRequest): void;
  setQuality(quality: string): void;
  setBuoyancyLayout(layout: string): void;
  /** Manual load fraction 0–1; null follows the cargo in the lab hold again (the default without `?load=`). */
  setLoad(fraction: number | null): void;
  setReducedMotion(on: boolean): void;
  setWaypoint(p: { x: number; z: number } | null): void;
  setRoute(stops: ReadonlyArray<{ x: number; z: number }> | null): void;
  route(): RouteSnapshot | null;
  setPose(p: { x: number; z: number; headingDeg: number; speedKn?: number }): LabPoseSnapshot;
  resetShip(): LabPoseSnapshot;
  row(on: boolean): void;
  setAnchor(down: boolean): void;
  setHelm(h: { sails?: string; rudder?: number | null }): void;
  openChart(open?: boolean): void;
  openDiagnostics(open?: boolean): void;
  showHud(visible?: boolean): void;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  step(seconds: number): LabPoseSnapshot;
  pose(): LabPoseSnapshot;
  elevationAt(x: number, z: number): number;
  region(): LabRegionInfo;
  camera(): CameraInfo & { orbitDeg: number };
  frameStats(): LabFrameStats;
  resetFrameStats(): void;
  sceneResources(): SceneResources;
  nextFrames(n?: number): Promise<void>;
  profile(): LabProfile;
  /** Read-only render state: blended weather, rendered ship attitude and LOD, cloth, particles, wake, traffic. */
  inspect(): LabInspection;

  // Lab trading and fishing (lab authority, saved in localStorage; nothing is trusted). Refusals return
  // { ok: false, reason }; malformed arguments throw like every other hook.
  /** Dock at the settlement in reach (or the one named): inside its radius under 1 kn, or anchored there. */
  dock(settlementId?: string): LabResult<{ settlementId: string }>;
  undock(): LabResult<{ settlementId: string | null }>;
  /** Unit price and total at the docked settlement, without trading. */
  quote(req: { side: string; commodityId: string; quantity: number }): Quote | Refusal;
  trade(req: { side: string; commodityId: string; quantity: number }): LabResult<TradeReceipt>;
  /** Cast nets on the charted ground under the ship: under 1 kn or anchored, nothing docked. */
  cast(): LabResult<FishingCast>;
  /** Haul after 60 s of game time; the catch grows until 120 s. */
  haul(): LabResult<CatchReceipt>;
  wallet(): TradeLabSnapshot['wallet'];
  hold(): TradeLabSnapshot['hold'];
  /** Forget the lab save: a fresh purse, an empty hold, undocked. */
  resetSave(): TradeLabSnapshot;
}

/** The recipes read results inline, which holds for the lab authority: its commands answer synchronously. */
function offline<R>(result: LabCommand<R>): LabResult<R> {
  if (result instanceof Promise) throw new Error('Trade commands on window.__aosLab.control need the offline lab');
  return result;
}

function tradeRequest(h: LabHandle, req: unknown): TradeRequest {
  const o = requireObject('trade', req);
  const quantity = requireNumber('quantity', o.quantity, 'tradeUnits');
  if (!Number.isInteger(quantity)) throw new RangeError(`quantity=${quantity} must be a whole number of units`);
  return {
    side: requireOneOf('side', o.side, ['buy', 'sell'] as const),
    commodityId: requireOneOf(
      'commodityId',
      o.commodityId,
      h.tradeData.commodities.map((c) => c.id),
    ),
    quantity,
  };
}

export function createControl(state: LabState, lab: () => LabHandle | null): LabControl {
  const need = (): LabHandle => {
    const h = lab();
    if (!h || !state.ready) throw new Error('ocean lab is not ready yet: wait for window.__aosLab.ready');
    return h;
  };

  const pose = (): LabPoseSnapshot => {
    const h = need();
    const m = h.authoritative();
    return {
      x: m.pos.x,
      z: m.pos.z,
      headingDeg: radToDeg(m.headingRad),
      speedKn: msToKnots(m.speedMs),
      grounded: m.grounded,
      sails: m.sails,
      elevationM: h.elevationAt(m.pos.x, m.pos.z),
      simTimeSec: h.simTimeSec(),
    };
  };

  const coord = (name: string, v: unknown): number => requireNumber(name, v, 'coordM');

  return {
    version: 1,
    setGustMode(mode) {
      need();
      state.gusts = requireOneOf('gusts', mode, GUST_MODES);
    },
    setGustOverride(factor) {
      need().setGustOverride(factor === null ? null : requireNumber('gust override', factor, 'gustFactor'));
    },
    setZoom(zoom) {
      need().setZoom(requireNumber('zoom', zoom, 'zoom'));
    },
    setOrbit(deg) {
      need().setOrbit(degToRad(requireNumber('orbit', deg, 'orbitDeg')));
    },
    setEnvironment(env) {
      const e = requireObject('environment', env);
      const h = need();
      const patch: { -readonly [K in keyof EnvironmentState]?: EnvironmentState[K] } = {};
      if (e.sea !== undefined) patch.seaState = requireOneOf('sea', e.sea, SEA_STATES);
      if (e.hour !== undefined) patch.timeOfDayHours = requireNumber('hour', e.hour, 'hour');
      if (e.windFromDeg !== undefined || e.windKn !== undefined) {
        const w = state.environment.wind;
        patch.wind = {
          fromRad:
            e.windFromDeg !== undefined
              ? wrapAngle(degToRad(requireNumber('windFromDeg', e.windFromDeg, 'windFromDeg')))
              : w.fromRad,
          speedMs: e.windKn !== undefined ? knotsToMs(requireNumber('windKn', e.windKn, 'windKn')) : w.speedMs,
        };
      }
      if (e.cloud === null) patch.sky = undefined;
      else if (e.cloud !== undefined || e.rainMm !== undefined) {
        patch.sky = {
          cloud: requireNumber('cloud', e.cloud ?? state.environment.sky?.cloud, 'cloud'),
          rainMm:
            e.rainMm === undefined ? (state.environment.sky?.rainMm ?? 0) : requireNumber('rainMm', e.rainMm, 'rainMm'),
        };
      }
      h.setEnvironment(patch);
    },
    setBuoyancyLayout(layout) {
      need().setBuoyancyLayout(requireOneOf('buoyancy layout', layout, ['tripod', 'waterplane'] as const));
    },
    setQuality(quality) {
      need().setQuality(requireOneOf('quality', quality, QUALITY_PRESETS));
    },
    setLoad(fraction) {
      need().setLoad(fraction === null ? null : requireNumber('load', fraction, 'load'));
    },
    setReducedMotion(on) {
      need().setReducedMotion(requireBoolean('reducedMotion', on));
    },
    setWaypoint(p) {
      const h = need();
      if (p === null) return h.setWaypoint(null);
      const o = requireObject('waypoint', p);
      h.setWaypoint({ x: coord('waypoint.x', o.x), z: coord('waypoint.z', o.z) });
    },
    setRoute(stops) {
      need().setRoute(readRouteStops(stops));
    },
    route() {
      return need().route();
    },
    setPose(p) {
      const o = requireObject('pose', p);
      const h = need();
      h.setPose({
        pos: { x: coord('x', o.x), z: coord('z', o.z) },
        headingRad: wrapAngle(degToRad(requireNumber('headingDeg', o.headingDeg, 'headingDeg'))),
        speedMs: o.speedKn === undefined ? 0 : knotsToMs(requireNumber('speedKn', o.speedKn, 'speedKn')),
      });
      return pose();
    },
    resetShip() {
      need().resetShip();
      return pose();
    },
    row(on) {
      need().setRowing(requireBoolean('rowing', on));
    },
    setAnchor(down) {
      need().setAnchor(requireBoolean('anchor', down));
    },
    setHelm(helm) {
      const o = requireObject('helm', helm);
      const h = need();
      if (o.sails !== undefined) h.setSails(requireOneOf('sails', o.sails, SAIL_PLANS));
      if (o.rudder !== undefined) {
        h.setRudderOverride(o.rudder === null ? null : requireNumber('rudder', o.rudder, 'rudder'));
      }
    },
    openChart(open = true) {
      need();
      state.ui.chartOpen = requireBoolean('open', open);
      if (open) {
        state.ui.creditsOpen = false;
        state.ui.helpOpen = false;
      }
    },
    openDiagnostics(open = true) {
      need();
      state.ui.diagnosticsOpen = requireBoolean('open', open);
    },
    showHud(visible = true) {
      need();
      state.ui.hudVisible = requireBoolean('visible', visible);
      if (!visible) {
        state.ui.creditsOpen = false;
        state.ui.helpOpen = false;
        state.ui.chartOpen = false;
      }
    },
    pause() {
      need().setPaused(true);
    },
    resume() {
      need().setPaused(false);
    },
    isPaused() {
      return state.sim.paused;
    },
    step(seconds) {
      need().step(requireNumber('seconds', seconds, 'stepSec'));
      return pose();
    },
    pose,
    elevationAt(x, z) {
      return need().elevationAt(coord('x', x), coord('z', z));
    },
    region() {
      const h = need();
      return { bounds: h.bounds, draftM: h.draftM, places: state.chart?.places ?? [] };
    },
    camera() {
      const c = need().camera();
      return { ...c, orbitDeg: radToDeg(c.orbitRad) };
    },
    frameStats() {
      return need().frameStats();
    },
    resetFrameStats() {
      need().resetFrameStats();
    },
    sceneResources() {
      return need().sceneResources();
    },
    nextFrames(n = 2) {
      return need().nextFrames(requireNumber('frames', n, 'frames'));
    },
    profile() {
      return buildProfile(state, need());
    },
    inspect() {
      return need().inspect();
    },
    dock(settlementId) {
      const h = need();
      if (settlementId === undefined) return offline(h.dock());
      return offline(
        h.dock(
          requireOneOf(
            'settlementId',
            settlementId,
            h.tradeData.settlements.map((s) => s.id),
          ),
        ),
      );
    },
    undock() {
      return offline(need().undock());
    },
    quote(req) {
      const h = need();
      return h.quote(tradeRequest(h, req));
    },
    trade(req) {
      const h = need();
      return offline(h.testTrade(tradeRequest(h, req)));
    },
    cast() {
      return need().castNets();
    },
    haul() {
      return need().haulNets();
    },
    wallet() {
      return need().tradeSnapshot().wallet;
    },
    hold() {
      return need().tradeSnapshot().hold;
    },
    resetSave() {
      const h = need();
      h.resetTradeSave();
      return h.tradeSnapshot();
    },
  };
}
