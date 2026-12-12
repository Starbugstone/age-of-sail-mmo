/**
 * Composition root of the ocean laboratory. Wires the packages through their contracts:
 *   environment + ocean (@aos/ocean) · world (@aos/world) · ship visual (@aos/ships)
 *   horizontal motion (@aos/sailing-model) · HUD (@aos/ui via LabHud.vue)
 * The future game app reuses the same packages and swaps LocalShipSimulator for a
 * follower of server-approved path segments (ShipMotionSource).
 */
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import {
  angleDelta,
  sweepsOrdered,
  STOWED_SWEEPS,
  clamp,
  msToKnots,
  type Bounds2,
  type RegionalWeatherSnapshot,
  type BuoyancyLayout,
  type EnvironmentState,
  type FrameContext,
  type QualityPreset,
  type SailPlan,
  type ShipMotionState,
  type ShipPose,
  type Vec2,
  type WakeSource,
} from '@aos/contracts';
import { createSeaAudio, createSplashGate, type AudioBus, type SoundConditions } from '@aos/audio';
import { createAnchorSpray, createBuoyancy, createEnvironment, createOcean } from '@aos/ocean';
import {
  FIXED_STEP_SEC,
  VOYAGE_SCALE,
  HULLS,
  LocalShipSimulator,
  apparentWind,
  currentDraft,
  effectiveWind,
  stepShip,
  shallowest,
  windHeel,
} from '@aos/sailing-model';
import {
  createBower,
  createFishingNet,
  haulingOrder,
  loadShip,
  strokePeriodSec,
  turnHelm,
  type BowerState,
} from '@aos/ships';
import { createWorld } from '@aos/world';
import { arrivalRadiusM, bestUpwindAngle, polarNoGoHalfAngle, TackPlanner } from './autopilot';
import voyage from '@shared/data/sailing/voyage.json';
import weatherDefaults from '@shared/data/ocean/weather.json';
import { windCues } from './windCues';
import { CameraRig } from './cameraRig';
import { FrameStats, type FrameSummary, type SessionSummary } from './frameStats';
import { HelmKeyboard } from './input';
import { bindWaterInput } from './waterInput';
import { inspectShipVisual, type LabInspection } from './inspect';
import { currentTack } from './navigationPresentation';
import {
  MAX_ROUTE_STOPS,
  ROUTE_DEPTH_NOTICE,
  ROUTE_LIMIT_NOTICE,
  activateDestination,
  arriveAtDestination,
  pauseRoute,
  removeRouteStop,
  resumeRoute,
  routeCourse,
  routeDistance,
  routeWarningLegs,
  startRoute,
  type RoutePauseReason,
  type RouteSnapshot,
  type VoyageRoute,
} from './route';
import { hasHudModal, type LabState } from './state';
import { createLabWildlife } from './wildlife';
import { createLabTrade, fishingChartPlaces, readNets } from './trade';
import type {
  CatchReceipt,
  FishingCast,
  LabResult,
  Quote,
  Refusal,
  TradeLabData,
  TradeLabSnapshot,
  TradeReceipt,
  TradeRequest,
} from '@aos/trade-lab';
import { TrafficFleet } from './traffic';
import { degToRad, type LabStartParams } from './testParams';
import { pickMeanSeaLevel, WorldWaypoint } from './worldWaypoint';

const REGION_ID = 'lab-region';
/** Wall-clock HUD refresh interval. Wall time, so the HUD still updates while the simulation is paused. */
const HUD_INTERVAL_MS = 100;

export interface ShipPoseRequest {
  readonly pos: Vec2;
  readonly headingRad: number;
  readonly speedMs?: number;
}

export interface RenderInfo {
  readonly webglVersion: number;
  readonly gpuVendor: string;
  readonly gpuRenderer: string;
  readonly renderWidth: number;
  readonly renderHeight: number;
  readonly hardwareScaling: number;
}

export interface CameraInfo {
  readonly zoom: number;
  readonly orbitRad: number;
  readonly reducedMotion: boolean;
  readonly radiusM: number;
  readonly betaRad: number;
  /** Height of the camera's look-at point: lift for the zoom plus the damped share of the ship's heave. */
  readonly targetY: number;
}

export interface SceneResources {
  readonly meshes: number;
  readonly materials: number;
  readonly textures: number;
  readonly lights: number;
}

export interface LabHandle {
  setWindAssist(on: boolean): void;
  setGustOverride(factor: number | null): void;
  setEnvironment(patch: Partial<EnvironmentState>): void;
  setQuality(q: QualityPreset): void;
  setBuoyancyLayout(layout: BuoyancyLayout): void;
  setWaypoint(p: Vec2 | null): void;
  pickWaypoint(p: Vec2, append?: boolean): void;
  setRoute(stops: readonly Vec2[] | null): void;
  route(): RouteSnapshot | null;
  moveRouteStop(index: number, pos: Vec2): void;
  removeRouteStop(index: number): void;
  resumeRoute(): void;
  setSails(sails: SailPlan): void;
  setRowing(on: boolean): void;
  setAnchor(down: boolean): void;
  setHelmRudder(rudder: -1 | 0 | 1): void;
  /** A manual load fraction for tests and diagnostics; null follows the cargo in the lab hold again. */
  setLoad(fraction: number | null): void;
  setReducedMotion(on: boolean): void;
  setZoom(zoom: number): void;
  resetShip(): void;
  setVolume(volume01: number): void;
  setMuted(muted: boolean): void;
  setBusVolume(bus: AudioBus, volume01: number): void;
  dispose(): void;

  // Test and dev surface (wrapped and validated by control.ts).
  setOrbit(rad: number): void;
  /** Teleports the ship; throws when the position is not navigable water. */
  setPose(p: ShipPoseRequest): void;
  /** Held rudder for tests (-1 port … +1 starboard); null releases it. Manual steering wins. */
  setRudderOverride(rudder: number | null): void;
  setPaused(on: boolean): void;
  /** Advances the simulation by whole fixed steps, independent of rendering. */
  step(seconds: number): void;
  nextFrames(n: number): Promise<void>;
  resetFrameStats(): void;
  /** Live frame statistics (the HUD copy in state refreshes at 10 Hz). */
  frameStats(): { window: FrameSummary & { drawCalls: number; meshes: number }; session: SessionSummary };
  /** Babylon objects alive in the scene: a leak shows as counts that grow under unchanged settings. */
  sceneResources(): SceneResources;
  elevationAt(x: number, z: number): number;
  authoritative(): ShipMotionState;
  simTimeSec(): number;
  readonly bounds: Bounds2;
  readonly draftM: number;
  camera(): CameraInfo;
  renderInfo(): RenderInfo;
  /** Read-only render state for the verification recipes (see inspect.ts). */
  inspect(): LabInspection;

  // Lab trading and fishing: the in-browser lab authority (trade.ts), untrusted by anything.
  dock(settlementId?: string): LabResult<{ settlementId: string }>;
  undock(): LabResult<{ settlementId: string | null }>;
  quote(req: TradeRequest): Quote | Refusal;
  trade(req: TradeRequest): LabResult<TradeReceipt>;
  castNets(): LabResult<FishingCast>;
  haulNets(): LabResult<CatchReceipt>;
  tradeSnapshot(): TradeLabSnapshot;
  resetTradeSave(): void;
  readonly tradeData: TradeLabData;
}

export async function startLab(
  canvas: HTMLCanvasElement,
  state: LabState,
  params: LabStartParams = {},
): Promise<LabHandle> {
  const engine = new Engine(
    canvas,
    true,
    { stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
    false,
  );
  if (engine.webGLVersion < 2) throw new Error('WebGL 2 is required for the ocean laboratory.');
  const scene = new Scene(engine);
  // Babylon only resets its draw-call counter per frame when SceneInstrumentation exists; without
  // this, frameStats().window.drawCalls was a running total since engine creation.
  scene.onBeforeRenderObservable.add(() => engine._drawCalls?.fetchNewFrame());
  const assetBaseUrl = `${import.meta.env.BASE_URL}assets/`;

  const rig = new CameraRig(scene, canvas);
  if (params.zoom !== undefined) rig.zoom = params.zoom;
  if (params.orbitDeg !== undefined) rig.orbitOffset = degToRad(params.orbitDeg);
  scene.activeCamera = rig.camera;

  const environment = createEnvironment(scene, { initial: state.environment });
  const ocean = createOcean(scene, { environment });
  const world = await createWorld(scene, { regionId: REGION_ID, quality: state.quality, assetBaseUrl, environment });
  if (world.shore) ocean.setShore(world.shore);
  else ocean.setFallbackShore(world.query);
  const hullId = params.hull ?? 'hero-merchant';
  const ship = await loadShip(scene, { id: hullId, quality: state.quality, assetBaseUrl, sweepWater: ocean.sampler });
  ocean.setFocusShip(ship.root, environment.key);
  const net = createFishingNet(ship, ocean.sampler);
  const bower = createBower(ship, ocean.sampler);
  const anchorSpray = createAnchorSpray(scene);
  let bowerState: BowerState = 'stowed';
  const hull = HULLS[hullId];
  if (!hull) throw new Error(`Unknown hull ${hullId}`);
  const closeHauledAngleRad = bestUpwindAngle(hull);
  state.noGoHalfAngleRad = polarNoGoHalfAngle(hull.polar);
  state.closeHauledAngleRad = closeHauledAngleRad;
  const worldWaypoint = new WorldWaypoint(scene, canvas, world.query, ocean.sampler);
  const traffic = await TrafficFleet.create(scene, {
    world: world.query,
    ocean,
    sampler: ocean.sampler,
    centre: world.spawn.pos,
    loadFraction: params.trafficLoad,
    quality: state.quality,
    assetBaseUrl,
  });

  // Sound starts on the first user gesture (browser autoplay policy); recordings load lazily then.
  const audio = createSeaAudio({ assetBaseUrl: `${assetBaseUrl}audio/` });
  audio.setVolume(state.audio.volume);
  audio.setMuted(state.audio.muted);
  audio.setBusVolume('ambient', state.audio.ambient);
  audio.setBusVolume('effects', state.audio.effects);
  const startAudio = (): void => audio.start();
  window.addEventListener('pointerdown', startAudio, { once: true });
  window.addEventListener('keydown', startAudio, { once: true });

  const buoyancy = createBuoyancy(ship.spec, ocean.sampler, hull, world.query);
  const draftM = (): number => currentDraft(hull, state.loadFraction);
  const navigable = (p: Vec2, heading: number): boolean => {
    const b = world.query.bounds;
    return (
      p.x >= b.minX &&
      p.x <= b.maxX &&
      p.z >= b.minZ &&
      p.z <= b.maxZ &&
      shallowest(world.query, hull, p, heading).depth >= draftM()
    );
  };

  const spawnState = (): ShipMotionState => ({
    pos: world.spawn.pos,
    headingRad: world.spawn.headingRad,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'reefed',
    sailFill: 0,
    grounded: false,
  });

  const initial = ((): ShipMotionState => {
    const spawn: { -readonly [K in keyof ShipMotionState]: ShipMotionState[K] } = spawnState();
    const headingRad = params.headingDeg !== undefined ? degToRad(params.headingDeg) : spawn.headingRad;
    if (params.sails) spawn.sails = params.sails;
    if (params.shipX === undefined && params.shipZ === undefined) return { ...spawn, headingRad };
    const pos = { x: params.shipX ?? spawn.pos.x, z: params.shipZ ?? spawn.pos.z };
    if (navigable(pos, headingRad)) return { ...spawn, pos, headingRad };
    state.paramWarnings.push(`ship position ${pos.x}, ${pos.z} is not navigable water; using the spawn point`);
    return { ...spawn, headingRad };
  })();

  const sim = new LocalShipSimulator(initial);
  let gustOverride: number | null = null;
  let snapshot: RegionalWeatherSnapshot = {
    regionId: REGION_ID,
    revision: 1,
    waveSeed: weatherDefaults.seed,
    effectiveAtMs: 0,
    seaState: state.environment.seaState,
    wind: state.environment.wind,
  };
  // Lab seconds stand in for server UTC and stop when the lab is paused.
  const visualWind = (seconds = timeSec) => {
    if (gustOverride === null) return effectiveWind(snapshot, seconds);
    return { fromRad: snapshot.wind.fromRad, speedMs: snapshot.wind.speedMs * gustOverride, gust: gustOverride };
  };
  let planner = new TackPlanner(closeHauledAngleRad);
  let waypoint: Vec2 | null = null;
  let route: VoyageRoute | null = null;
  const destination = () => route?.stops[route.currentIndex] ?? waypoint;
  const routeSnapshot = (): RouteSnapshot | null => {
    if (!route) return null;
    const { origin: _origin, ...snapshot } = route;
    return { ...snapshot, stops: snapshot.stops.map((stop) => ({ ...stop })) };
  };
  let rudderOverride: number | null = null;
  let visualRudder = 0;
  let haulUntilSec = -Infinity;
  let autopilotInfo: LabState['ship']['autopilot'] = null;
  let noticeTimeout: number | undefined;
  const showWaypointNotice = (message: string): void => {
    window.clearTimeout(noticeTimeout);
    state.ui.waypointNotice = message;
    if (message) {
      noticeTimeout = window.setTimeout(() => (state.ui.waypointNotice = ''), 6000);
    }
  };

  const resetPlanner = (): void => {
    planner = new TackPlanner(closeHauledAngleRad);
    autopilotInfo = state.ship.autopilot = null;
  };
  const publishNavigation = (): void => {
    state.ship.route = route;
    state.ship.waypoint = destination();
  };
  const updateRouteWarnings = (): void => {
    state.ship.routeWarningLegs = route ? routeWarningLegs(route, hull.beamM / 2, navigable) : [];
  };
  const changeRoute = (next: VoyageRoute | null, activate = false): void => {
    const target = destination();
    route = next;
    waypoint = null;
    if (target !== destination()) resetPlanner();
    if (activate && next && !next.paused) applySailPlan(activateDestination(helm.sails, sim.authoritative()));
    updateRouteWarnings();
    publishNavigation();
    showWaypointNotice('');
  };
  const suspendNavigation = (reason: RoutePauseReason): void => {
    if (route) {
      if (route.paused && reason === 'Manual helm') return;
      route = pauseRoute(route, reason);
    } else {
      waypoint = null;
    }
    resetPlanner();
    publishNavigation();
    showWaypointNotice('');
  };

  let contactSequence = 0;
  let lastContact: LabState['lastContact'] = null;
  let previousShips: string[] = [];
  let previousGrounded = false,
    previousScraping = false;
  const resetShipVisuals = () => {
    visualRudder = 0;
    haulUntilSec = -Infinity;
    const reset = sim.current();
    lastPose = { pos: reset.pos, headingRad: reset.headingRad, heaveM: 0, pitchRad: 0, rollRad: 0 };
    ship.applyPose(lastPose);
    updateBower();
    buoyancy.reset();
    ocean.resetWakes();
    lastContact = null;
    previousShips = [];
    previousGrounded = false;
    previousScraping = false;
  };

  let wakeMotion = initial;
  const playerWake: WakeSource = {
    position: () => wakeMotion.pos,
    headingRad: () => wakeMotion.headingRad,
    speedMs: () => wakeMotion.speedMs,
    lengthM: ship.spec.lengthM,
    beamM: ship.spec.beamM,
  };
  const unregisterWake = ocean.addWakeSource(playerWake);

  const helm = new HelmKeyboard(
    window,
    (action) => {
      if (state.ui.hudVisible && (state.ui.creditsOpen || state.ui.marketOpen)) return;
      if (action === 'chart') {
        if (!state.ui.hudVisible || !state.chart) return;
        state.ui.helpOpen = false;
        state.ui.chartOpen = !state.ui.chartOpen;
      }
      if (action === 'help') {
        if (!state.ui.hudVisible) return;
        state.ui.chartOpen = false;
        state.ui.helpOpen = !state.ui.helpOpen;
      }
      if (action === 'diagnostics') {
        if (!state.ui.hudVisible || hasHudModal(state.ui)) return;
        state.ui.diagnosticsOpen = !state.ui.diagnosticsOpen;
      }
      if (action === 'row') handle.setRowing(!sweepsOrdered(sim.authoritative().rowing));
      if (action === 'anchor') handle.setAnchor(!sim.authoritative().anchor);
      if (action === 'reset') handle.resetShip();
      if (action === 'escape') handle.setWaypoint(null);
    },
    () => !hasHudModal(state.ui),
    (sails) => handle.setSails(sails),
    () => suspendNavigation('Manual helm'),
  );
  if (params.sails) helm.sails = params.sails;

  function applySailPlan(sails: SailPlan): void {
    helm.sails = sails;
    state.ship.sails = sails;
  }

  const stats = new FrameStats();
  let lastFrame = performance.now();
  let lastHud = 0;
  let lastPose: ShipPose | null = null;
  /** Simulation clock, mirrored into state.sim.timeSec at HUD rate (not a reactive write per frame). */
  let timeSec = state.sim.timeSec;
  const updateBower = (): void => {
    const pose = bower.update(sim.authoritative().anchor, timeSec, state.quality);
    bowerState = pose.state;
    anchorSpray.update(
      state.reducedMotion ? null : pose.spray,
      rig.camera.globalPosition,
      ship.spec.beamM / 8,
      environment.isDark ? 0.4 : 1,
      state.quality === 'low',
    );
    audio.setAnchorSound('anchor-run', state.sim.paused ? null : pose.runAge);
    audio.setAnchorSound('anchor-splash', state.sim.paused ? null : pose.impactAge);
    audio.setAnchorSound('windlass', state.sim.paused ? null : pose.weighAge);
  };
  const wildlife = await createLabWildlife(scene, params, {
    sampler: ocean.sampler,
    world: world.query,
    quality: state.quality,
    ship: () => wakeMotion,
    environment: () => state.environment,
    churn: (slot, x, z, radiusM, strength) => ocean.setChurn?.(slot, x, z, radiusM, strength),
  });
  const trade = createLabTrade({
    motion: () => sim.authoritative(),
    timeSec: () => timeSec,
    capacityKg: hull.cargoCapacityKg,
    calendar: () => wildlife.calendar(),
    feedingBout: (centre, radiusM, species, utc) => wildlife.feedingBout(centre, radiusM, species, utc),
  });
  /** Mirrors the lab hold into the HUD state and, unless overridden, into the sailing load. */
  const publishTrade = (): void => {
    if (state.loadSource === 'cargo') {
      const load = trade.loadFraction();
      if (load !== state.loadFraction) {
        state.loadFraction = load;
        updateRouteWarnings();
      }
    }
    state.trade = trade.snapshot();
  };
  function takeBerth(id: string) {
    const port = trade.data.settlement(id)!;
    sim.moor(id, port.berth);
    helm.sails = 'furled';
    rudderOverride = null;
    handle.setWaypoint(null);
    resetShipVisuals();
    rig.snap();
    refreshHud();
  }
  const tradeAction = <R>(result: R): R => {
    publishTrade();
    return result;
  };
  publishTrade();
  const frameWaiters: Array<{ remaining: number; resolve: () => void }> = [];

  const applyQuality = (q: QualityPreset): void => {
    wildlife.setQuality(q);
    buoyancy.setQuality?.(q);
    const dpr = window.devicePixelRatio || 1;
    engine.setHardwareScalingLevel(q === 'low' ? 1.5 : q === 'medium' ? 1 : 1 / Math.min(dpr, 2));
    for (const s of [environment, ocean, world, ship, traffic]) s.setQuality(q);
  };
  applyQuality(state.quality);

  /** Horizontal motion and cosmetic buoyancy for one slice of simulated time. */
  const simulate = (dtSec: number): ShipPose => {
    const env = environment.environment;
    let tickTime = timeSec - sim.interpolation * FIXED_STEP_SEC;
    let wind = env.wind;
    sim.advanceTicks(
      dtSec,
      (before) => {
        wind = state.gusts === 'gameplay' ? visualWind(tickTime) : env.wind;
        const cond = { hull, wind, seaState: env.seaState, loadFraction: state.loadFraction, world: world.query };
        let rudder = helm.rudder() || rudderOverride || 0;
        const previousTack = autopilotInfo?.tack ?? 0;
        autopilotInfo = null;
        const target = destination();
        if (target && !route?.paused && !before.anchor && !before.mooredAt && !rudder && rudderOverride === null) {
          const cmd = planner.steer({ ...before, sails: helm.sails }, target, cond, tickTime);
          if (cmd.arrived) {
            const arrival = arriveAtDestination(route, helm.sails);
            route = arrival.route;
            waypoint = null;
            if (!route) updateRouteWarnings();
            applySailPlan(arrival.sails);
            resetPlanner();
            publishNavigation();
            showWaypointNotice(arrival.notice);
          } else if (cmd.unreachable) {
            suspendNavigation('Waypoint unreachable');
            applySailPlan('furled');
            if (!route) showWaypointNotice('Waypoint unreachable. Sails furled.');
          } else {
            rudder = cmd.rudder;
            autopilotInfo = { distanceM: cmd.distanceM, mustTack: cmd.mustTack, tack: cmd.tack };
          }
        }
        const next = stepShip(before, { rudder, sails: helm.sails }, cond, FIXED_STEP_SEC);
        if (haulingOrder(before.sails, next.sails, previousTack, autopilotInfo?.tack ?? 0)) haulUntilSec = tickTime + 4;
        visualRudder = turnHelm(visualRudder, rudder, FIXED_STEP_SEC);
        return next;
      },
      () => {
        const ships = traffic.step(sim, hull, state.loadFraction, wind, env.seaState, tickTime);
        tickTime += FIXED_STEP_SEC;
        const m = sim.authoritative();
        const kind =
          m.grounded && !previousGrounded
            ? 'grounding'
            : !m.grounded && previousGrounded
              ? 'refloat'
              : m.scraping && !previousScraping
                ? 'scrape'
                : null;
        if (kind) lastContact = { sequence: ++contactSequence, timeSec: tickTime, kind };
        for (const otherId of ships)
          if (!previousShips.includes(otherId))
            lastContact = { sequence: ++contactSequence, timeSec: tickTime, kind: 'collision', otherId };
        previousShips = ships;
        // Fouls nets left out under way and undocks a ship that sails out of the harbour.
        if (trade.observe()) publishTrade();
        previousGrounded = m.grounded;
        previousScraping = !!m.scraping;
      },
    );
    timeSec += dtSec;
    const motion = sim.current();
    wakeMotion = motion;
    ocean.advance(timeSec);
    const apparent = apparentWind(visualWind(), motion.headingRad, motion.speedMs);
    return buoyancy.step(dtSec, timeSec, {
      grounded: motion.grounded,
      squatM: motion.squatM,
      pos: motion.pos,
      headingRad: motion.headingRad,
      speedMs: motion.speedMs,
      windHeelRad: windHeel(apparent, motion.sailFill),
      loadFraction: state.loadFraction,
    });
  };

  const frameStats = (): ReturnType<LabHandle['frameStats']> => ({
    window: { ...stats.summary(), drawCalls: engine._drawCalls?.current ?? 0, meshes: scene.getActiveMeshes().length },
    session: stats.session(),
  });

  /** 0 = open sea, 1 = surf line: share of a 250 m ring around the ship that is land or surf. */
  const shoreProximity = (p: Vec2): number => {
    let near = 0;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (const r of [80, 250]) {
        if (world.query.elevationAt(p.x + Math.sin(a) * r, p.z + Math.cos(a) * r) > -1.5) near += r === 80 ? 2 : 1;
      }
    }
    return clamp(near / 12, 0, 1);
  };

  // Reused every HUD tick: the audio update path allocates nothing of its own.
  const soundConditions: { -readonly [K in keyof SoundConditions]: SoundConditions[K] } = {
    apparentWindMs: 0,
    speedMs: 0,
    seaState: 'calm',
    sailFill: 0,
    shoreProximity: 0,
    closeness: 0,
    boilDistanceM: Infinity,
    boilStrength: 0,
    gullCount: 0,
    gullDistanceM: Infinity,
    gullBearing: 0,
    reducedMotion: false,
  };
  const splashGate = createSplashGate();
  const updateAudio = (motion: ShipMotionState): void => {
    const status = audio.status();
    state.audio.recordings = status.recordings;
    state.audio.loaded = status.loaded;
    state.audio.total = status.total;
    if (!audio.started) return;
    const env = environment.environment;
    soundConditions.apparentWindMs = apparentWind(visualWind(), motion.headingRad, motion.speedMs).speedMs;
    soundConditions.speedMs = motion.speedMs;
    soundConditions.seaState = env.seaState;
    soundConditions.sailFill = motion.sailFill;
    soundConditions.shoreProximity = shoreProximity(motion.pos);
    soundConditions.closeness = 1 - rig.zoom;
    // The boil is heard only while it is drawn: the level follows the slots the wildlife posed.
    const boil = wildlife.hearBoil(motion.pos);
    soundConditions.boilDistanceM = boil.distanceM;
    soundConditions.boilStrength = boil.strength;
    // So are the ship's own gulls: they call only while drawn, from where the nearest is in the view.
    const gulls = wildlife.hearGulls();
    soundConditions.gullCount = gulls.count;
    soundConditions.gullDistanceM = gulls.nearestM;
    if (gulls.count > 0) {
      const eye = rig.camera.globalPosition,
        right = rig.camera.getWorldMatrix().m;
      soundConditions.gullBearing =
        ((gulls.x - eye.x) * right[0]! + (gulls.y - eye.y) * right[1]! + (gulls.z - eye.z) * right[2]!) /
        Math.max(1, gulls.nearestM);
    } else soundConditions.gullBearing = 0;
    soundConditions.reducedMotion = state.reducedMotion;
    audio.update(soundConditions);
  };

  const refreshHud = (): void => {
    publishTrade();
    const motion = sim.current();
    const wind = visualWind();
    const meanWind = environment.environment.wind;
    const windAngle = angleDelta(motion.headingRad, wind.fromRad);
    const apparent = apparentWind(wind, motion.headingRad, motion.speedMs);
    state.windReadings = {
      trueMs: wind.speedMs,
      gust: wind.gust ?? 1,
      apparentMs: apparent.speedMs,
      apparentRelRad: apparent.relRad,
    };
    state.windCues = windCues(
      state.windCues,
      { mode: state.gusts, meanMs: meanWind.speedMs, effectiveMs: wind.speedMs },
      Math.abs(windAngle),
      state.noGoHalfAngleRad,
      motion.sailFill,
      helm.sails,
    );
    state.ship.pos = motion.pos;
    state.ship.headingRad = motion.headingRad;
    state.ship.speedMs = motion.speedMs;
    state.ship.rowing = sweepsOrdered(motion.rowing);
    state.ship.rowingPhase = motion.rowing?.phase ?? 'stowed';
    state.ship.anchor = motion.anchor?.phase ?? null;
    state.ship.sails = helm.sails; // commanded plan: shows immediately, even while paused
    state.ship.heaveM = ship.root.position.y;
    state.ship.grounded = motion.grounded;
    state.ship.scraping = !!motion.scraping;
    state.ship.clearanceM = motion.clearanceM ?? null;
    state.lastContact = lastContact;
    state.ship.tack = meanWind.speedMs > 0 ? currentTack(state.ship.tack, windAngle, state.windCues.irons) : null;
    state.ship.autopilot = autopilotInfo;
    const bow = hull.lengthM / 2;
    const ahead = Math.max(80, bow + 15 * motion.speedMs * VOYAGE_SCALE);
    const samples = Math.ceil((ahead - bow) / hull.beamM);
    const dx = Math.sin(motion.headingRad);
    const dz = Math.cos(motion.headingRad);
    let highest = -Infinity;
    for (let i = 0; i <= samples; i++) {
      const distance = bow + ((ahead - bow) * i) / samples;
      highest = Math.max(highest, world.query.elevationAt(motion.pos.x + dx * distance, motion.pos.z + dz * distance));
    }
    state.ship.elevationAhead = highest;
    const f = frameStats();
    state.stats = f.window;
    state.session = f.session;
    state.sim.timeSec = timeSec;
    state.traffic = traffic.info();
    worldWaypoint.update(motion.pos, state.ui.hudVisible ? destination() : null, timeSec, world.chart.places);
    updateAudio(motion);
  };

  engine.runRenderLoop(() => {
    const now = performance.now();
    stats.push(now - lastFrame);
    lastFrame = now;
    const dtSec = state.sim.paused ? 0 : clamp(engine.getDeltaTime() / 1000, 0, 0.1);

    const pose = simulate(dtSec);
    lastPose = pose;
    const motion = sim.current();
    const wind = visualWind();
    const apparent = apparentWind(wind, motion.headingRad, motion.speedMs);
    ship.applyPose(pose);
    rig.update(dtSec, motion.pos.x, motion.pos.z, motion.headingRad, pose.heaveM);

    const ctx: FrameContext = {
      dtSec,
      timeSec,
      camera: rig.camera,
      wind,
      focus: rig.focus,
      reducedMotion: state.reducedMotion,
    };
    const anchor = sim.authoritative().anchor;
    const nets = readNets(trade, motion.pos);
    net.update(ctx, state.quality, motion.headingRad, nets);
    audio.setNetSound('net-splash', !state.sim.paused && nets.kind === 'out' ? nets.elapsedSec - 0.4 : null);
    audio.setNetSound('net-haul', !state.sim.paused && nets.kind === 'haul' ? nets.elapsedSec - 2.8 : null);
    ship.updateRig(ctx, {
      rowing: motion.rowing,
      netSide: net.workingSide(),
      rudder: visualRudder,
      haulUntilSec,
      weighRemainingSec: anchor?.phase === 'weighing' ? anchor.weighRemainingSec : undefined,
      reducedMotion: state.reducedMotion,
      apparentWindRelRad: apparent.relRad,
      apparentWindSpeedMs: apparent.speedMs,
      sails: motion.sails,
      sailFill: motion.sailFill,
      speedMs: motion.speedMs,
      lightsOn: environment.isDark,
    });
    audio.setOarSound(
      (motion.rowing?.deployment ?? 0) > voyage.firstSweepCatch && !state.sim.paused
        ? timeSec % strokePeriodSec(state.reducedMotion)
        : null,
    );
    updateBower();
    traffic.update(ctx, wind, environment.isDark, sim.interpolation);
    environment.update(ctx);
    ocean.update(ctx, playerWake);
    world.update(ctx);
    wildlife.update(ctx);
    // A splash for a drawn fish falling back in: the gate plays each fall once and spaces them out.
    if (!state.sim.paused && audio.started) {
      const boil = wildlife.hearBoil(motion.pos);
      if (boil.strength > 0 && splashGate.offer(boil.entryId, boil.entryAgeSec, now / 1000))
        audio.fishSplash(boil.entrySlash);
    }
    scene.render();
    worldWaypoint.project(state.ui.hudVisible && !hasHudModal(state.ui));

    if (now - lastHud > HUD_INTERVAL_MS) {
      lastHud = now;
      refreshHud();
    }
    for (let i = frameWaiters.length - 1; i >= 0; i--) {
      const w = frameWaiters[i]!;
      if (--w.remaining <= 0) {
        frameWaiters.splice(i, 1);
        w.resolve();
      }
    }
  });

  const onResize = (): void => {
    engine.resize();
    worldWaypoint.resize(canvas);
  };
  window.addEventListener('resize', onResize);

  const unbindWaterInput = bindWaterInput(canvas, rig, (x, y, append) => {
    if (!state.ui.hudVisible || hasHudModal(state.ui)) return;
    const target = pickMeanSeaLevel(
      scene,
      rig.camera,
      x,
      y,
      world,
      (mesh) => mesh.isDescendantOf(ship.root) || traffic.ownsMesh(mesh),
    );
    if (target === 'obstructed') showWaypointNotice('Choose open water clear of land and ships.');
    else if (target) handle.pickWaypoint(target, append);
    else showWaypointNotice('Choose open water below the horizon.');
  });

  const handle: LabHandle = {
    setGustOverride(factor) {
      gustOverride = factor;
    },
    setEnvironment(patch) {
      const next = { ...environment.environment, ...patch };
      if (
        next.wind.speedMs !== snapshot.wind.speedMs ||
        next.wind.fromRad !== snapshot.wind.fromRad ||
        next.seaState !== snapshot.seaState
      ) {
        snapshot = {
          ...snapshot,
          revision: snapshot.revision + 1,
          effectiveAtMs: Math.round(timeSec * 1000),
          wind: next.wind,
          seaState: next.seaState,
        };
      }
      wildlife.environmentChanged(next, timeSec);
      environment.setEnvironment(next, state.sim.paused);
      ocean.setEnvironment(next);
      state.environment = next;
    },
    setBuoyancyLayout(layout) {
      buoyancy.setLayout?.(layout);
    },
    setQuality(q) {
      state.quality = q;
      applyQuality(q);
    },
    setWaypoint(p) {
      if (p && sim.authoritative().anchor) {
        showWaypointNotice('Weigh anchor before setting a waypoint.');
        return;
      }
      route = null;
      waypoint = p;
      if (p) applySailPlan(activateDestination(helm.sails, sim.authoritative()));
      resetPlanner();
      updateRouteWarnings();
      publishNavigation();
      showWaypointNotice('');
    },
    pickWaypoint(p, append = false) {
      const current = sim.current();
      const last = append ? (route?.stops.at(-1) ?? waypoint) : null;
      const from = last ?? current.pos;
      if (append && route?.stops.length === MAX_ROUTE_STOPS) {
        showWaypointNotice(ROUTE_LIMIT_NOTICE);
      } else if (!navigable(p, routeCourse(from, p))) {
        showWaypointNotice(ROUTE_DEPTH_NOTICE);
      } else if (!last && routeDistance(from, p) < arrivalRadiusM(hull, current.speedMs)) {
        showWaypointNotice('Choose a waypoint farther from the ship.');
      } else if (!append) {
        handle.setWaypoint(p);
      } else {
        const next = route
          ? { ...route, stops: [...route.stops, p] }
          : startRoute(current.pos, waypoint ? [waypoint, p] : [p]);
        changeRoute(current.anchor ? pauseRoute(next, 'Anchor dropped') : next, last === null);
      }
    },
    setRoute(stops) {
      if (!stops) {
        handle.setWaypoint(null);
        return;
      }
      const current = sim.current();
      const next = startRoute(current.pos, stops);
      if (stops.some((stop, i) => !navigable(stop, routeCourse(stops[i - 1] ?? next.origin, stop)))) {
        throw new RangeError(ROUTE_DEPTH_NOTICE);
      }
      changeRoute(current.anchor ? pauseRoute(next, 'Anchor dropped') : next, true);
    },
    route: routeSnapshot,
    moveRouteStop(index, pos) {
      if (!route || !route.stops[index]) return;
      const from = route.stops[index - 1] ?? route.origin;
      const next = route.stops[index + 1];
      if (!navigable(pos, routeCourse(from, pos)) || (next && !navigable(next, routeCourse(pos, next)))) {
        showWaypointNotice(ROUTE_DEPTH_NOTICE);
        return;
      }
      changeRoute({ ...route, stops: route.stops.map((stop, i) => (index === i ? pos : stop)) });
    },
    removeRouteStop(index) {
      if (!route) {
        if (index === 0) handle.setWaypoint(null);
        return;
      }
      if (route.stops[index]) changeRoute(removeRouteStop(route, index));
    },
    resumeRoute() {
      if (!route?.paused || sim.authoritative().anchor || helm.rudder() || rudderOverride !== null) return;
      resetPlanner();
      changeRoute(resumeRoute(route), true);
    },
    setLoad(f) {
      if (f === null) {
        state.loadSource = 'cargo';
        publishTrade();
        return;
      }
      state.loadSource = 'manual';
      state.loadFraction = clamp(f, 0, 1);
      updateRouteWarnings();
    },
    dock(settlementId) {
      const result = trade.dock(settlementId);
      if (result.ok) takeBerth(result.receipt.settlementId);
      return tradeAction(result);
    },
    undock() {
      const result = trade.undock();
      if (result.ok) sim.castOff();
      return tradeAction(result);
    },
    quote: (req) => trade.quote(req),
    trade: (req) => tradeAction(trade.trade(req)),
    castNets: () => tradeAction(trade.cast()),
    haulNets: () => tradeAction(trade.haul()),
    tradeSnapshot: () => trade.snapshot(),
    tradeData: trade.data,
    resetTradeSave() {
      trade.resetSave();
      sim.castOff();
      publishTrade();
    },
    setWindAssist(on) {
      state.windAssist = on ? (state.reducedMotion ? 'static' : 'animated') : 'off';
      ocean.setWindAssist?.(state.windAssist);
      if (!on)
        try {
          localStorage.setItem('aos.windLinesDismissed', '1');
        } catch {
          /* Session toggle still works. */
        }
    },
    setReducedMotion(on) {
      state.reducedMotion = on;
      rig.reducedMotion = on;
      if (state.windAssist !== 'off') handle.setWindAssist(true);
    },
    setZoom(z) {
      rig.zoom = clamp(z, 0, 1);
    },
    resetShip() {
      if (sim.authoritative().mooredAt) trade.undock();
      sim.reset(spawnState());
      helm.sails = 'reefed';
      state.ship.tack = null;
      resetShipVisuals();
      handle.setWaypoint(null);
      rig.snap();
      refreshHud();
    },
    setVolume(v) {
      state.audio.volume = clamp(v, 0, 1);
      audio.setVolume(state.audio.volume);
    },
    setMuted(m) {
      state.audio.muted = m;
      audio.setMuted(m);
    },
    setBusVolume(bus, v) {
      state.audio[bus] = clamp(v, 0, 1);
      audio.setBusVolume(bus, state.audio[bus]);
    },
    dispose() {
      window.clearTimeout(noticeTimeout);
      unregisterWake();
      unbindWaterInput();
      helm.dispose();
      worldWaypoint.dispose();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerdown', startAudio);
      window.removeEventListener('keydown', startAudio);
      wildlife.dispose();
      anchorSpray.dispose();
      net.dispose();
      bower.dispose();
      audio.dispose();
      for (const s of [traffic, ship, world, ocean, environment]) s.dispose();
      engine.dispose();
    },

    setOrbit(rad) {
      rig.orbitOffset = rad;
    },
    setPose(p) {
      if (!navigable(p.pos, p.headingRad)) {
        throw new RangeError(`(${p.pos.x}, ${p.pos.z}) is outside the region or not navigable water`);
      }
      if (sim.authoritative().mooredAt) trade.undock();
      sim.reset({
        pos: p.pos,
        headingRad: p.headingRad,
        speedMs: p.speedMs ?? 0,
        yawRateRadS: 0,
        sails: helm.sails,
        sailFill: 0,
        grounded: false,
      });
      resetShipVisuals();
      rig.snap();
      refreshHud();
    },
    setRowing(on) {
      if (on && (state.trade?.docked || sim.authoritative().anchor)) return;
      if (on && destination()) suspendNavigation('Manual helm');
      sim.setRowing(on);
      refreshHud();
    },
    setAnchor(down) {
      const current = sim.authoritative();
      const order = sim.setAnchor(down, hull, world.query);
      if (current.mooredAt) {
        showWaypointNotice('Moored alongside. Undock before dropping anchor.');
        return;
      }
      if (order.refusedSwing) {
        showWaypointNotice('Too close to the pier to swing at anchor. Use the charted anchorage.');
        return;
      }
      if (order.refusedDepthM !== undefined) {
        showWaypointNotice(`Too deep to anchor (${Math.round(order.refusedDepthM)} m)`);
        return;
      }
      if (order.state === current || !order.state.anchor) return;
      const anchor = order.state.anchor;
      bower.order(current.anchor, anchor, timeSec, world.query.elevationAt(anchor.point.x, anchor.point.z));
      updateBower();
      if (down) suspendNavigation('Anchor dropped');
      else showWaypointNotice('');
      helm.sails = 'furled';
      rudderOverride = null;
      refreshHud();
    },
    setSails(sails) {
      if (sim.authoritative().anchor || sim.authoritative().mooredAt) return;
      if (destination()) suspendNavigation('Manual helm');
      applySailPlan(sails);
    },
    setHelmRudder(rudder) {
      if (rudder && destination()) suspendNavigation('Manual helm');
      helm.buttonRudder = rudder;
    },
    setRudderOverride(rudder) {
      if (rudder !== null && destination()) suspendNavigation('Manual helm');
      rudderOverride = rudder === null ? null : clamp(rudder, -1, 1);
    },
    setPaused(on) {
      state.sim.paused = on;
    },
    step(seconds) {
      const steps = Math.round(seconds / FIXED_STEP_SEC);
      for (let i = 0; i < steps; i++) lastPose = simulate(FIXED_STEP_SEC);
      if (lastPose) ship.applyPose(lastPose);
      updateBower();
      rig.snap();
      refreshHud();
    },
    nextFrames(n) {
      return new Promise<void>((resolve) => frameWaiters.push({ remaining: Math.max(1, Math.round(n)), resolve }));
    },
    resetFrameStats() {
      stats.reset();
      refreshHud();
    },
    frameStats,
    sceneResources() {
      return {
        meshes: scene.meshes.length,
        materials: scene.materials.length,
        textures: scene.textures.length,
        lights: scene.lights.length,
      };
    },
    elevationAt(x, z) {
      return world.query.elevationAt(x, z);
    },
    authoritative() {
      return sim.authoritative();
    },
    simTimeSec() {
      return timeSec;
    },
    get bounds() {
      return world.query.bounds;
    },
    get draftM() {
      return draftM();
    },
    camera() {
      return {
        zoom: rig.zoom,
        orbitRad: rig.orbitOffset,
        reducedMotion: rig.reducedMotion,
        radiusM: rig.camera.radius,
        betaRad: rig.camera.beta,
        targetY: rig.camera.target.y,
      };
    },
    inspect() {
      const climate = environment.optics.climate;
      const cam = rig.camera.globalPosition,
        root = ship.root.position;
      const rain = scene.getMeshByName('rain');
      return {
        weather: {
          ...climate.weather,
          windFromDeg: (climate.windFromRad * 180) / Math.PI,
          windKn: msToKnots(climate.windSpeedMs),
        },
        ship: {
          ...inspectShipVisual(ship),
          rowing: { ...(sim.authoritative().rowing ?? STOWED_SWEEPS) },
          net: net.inspect(),
          anchorVisual: bowerState,
          anchor: sim.authoritative().anchor?.phase ?? null,
          route: routeSnapshot(),
          heaveM: lastPose?.heaveM ?? 0,
          pitchDeg: ((lastPose?.pitchRad ?? 0) * 180) / Math.PI,
          rollDeg: ((lastPose?.rollRad ?? 0) * 180) / Math.PI,
          cameraDistanceM: Math.hypot(cam.x - root.x, cam.y - root.y, cam.z - root.z),
        },
        effects: {
          rain: rain ? rain.isEnabled(false) : null,
          spray: scene.meshes.filter((m) => m.name === 'spray' && m.isEnabled(false)).length,
        },
        wake: ocean.wakeStats(timeSec, playerWake),
        wildlife: wildlife.inspect(),
        audio: (updateAudio(sim.current()), audio.inspect()),
        traffic: traffic.inspect(),
        economy: trade.snapshot(),
      };
    },
    renderInfo() {
      const gl = engine.getGlInfo();
      return {
        webglVersion: engine.webGLVersion,
        gpuVendor: gl.vendor,
        gpuRenderer: gl.renderer,
        renderWidth: engine.getRenderWidth(),
        renderHeight: engine.getRenderHeight(),
        hardwareScaling: engine.getHardwareScalingLevel(),
      };
    },
  };
  rig.reducedMotion = state.reducedMotion;
  ocean.setWindAssist?.(state.windAssist);
  state.chart = { ...world.chart, places: [...world.chart.places, ...fishingChartPlaces(trade.data)] };
  refreshHud();
  const savedBerth = trade.state().dockedAt;
  if (savedBerth) takeBerth(savedBerth);
  state.ready = true;
  return handle;
}
