import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/core/Culling/ray';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { RenderingGroup } from '@babylonjs/core/Rendering/renderingGroup';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import {
  knotsToMs,
  angleDelta,
  msToKnots,
  sweepsOrdered,
  type QualityPreset,
  type Vec2,
  type WorldQuery,
  type FrameContext,
  type SailPlan,
  type ShipRowing,
} from '@aos/contracts';
import { createSeaAudio } from '@aos/audio';
import { createEnvironment, createOcean, createBuoyancy } from '@aos/ocean';
import {
  FIXED_STEP_SEC,
  HULLS,
  LocalShipSimulator,
  apparentWind,
  windHeel,
  stepShip,
  shallowest,
  currentDraft,
} from '@aos/sailing-model';
import { turnHelm, waitForShipDraw } from '@aos/ships';
import { loadLabShip } from '../modelAssets';
import { CameraRig, cameraFollowsHeading } from '../cameraRig';
import { adjacentSailPlan, HelmKeyboard } from '../input';
import { bindWaterInput } from '../waterInput';
import { bestUpwindAngle, polarNoGoHalfAngle, TackPlanner } from '../autopilot';
import { loadMultiplayer } from '../mode';
import type { NameplateFilter } from '../multiplayer/nameplates';
import { WorldWaypoint, type WorldWaypointInfo } from '../worldWaypoint';
import type { VoyageRoute } from '../route';
import { activeLeg, nextLeg, plotCourse, remainingStops } from './course';
import { loadCoast, bounds, inChart, spawn, ports, distance, nearestPort } from './geography';
import { RemoteFleet } from '../multiplayer/remoteFleet';
import { escapeCourse } from './recovery';
import { shippingLanes, trafficSample, escortMark, type Contact, type Lane } from './traffic';
import { Navigator } from './navigator';
import { clearance, editCourse } from './navigation';
import { createCoastline } from './coastline';
import { savedCargoKg, cargoCapacityKg } from './markets';
import type { SoloStore } from './soloStore';

import { resolveLook, starterLook, type CaptainLook } from '../port/appearance';
import { townSound } from '../port/paths';
import { sunlight, skyPhase } from './sun';
import type { Passage } from './arrival';

export interface Reading extends Passage {
  contacts: Contact[];
  following: number | null;
  canRecover: boolean;
  recovering: boolean;
  phase: string;
  epoch?: number;
  sails: SailPlan;
  rowing: boolean;
  rowingPhase: ShipRowing['phase'];
  noGoHalfAngleRad: number;
  source: string;
  stale: boolean;
  /** The stop the pilot is steering for. */
  target: Vec2 | null;
  /** Every stop still ahead, active stop first. */
  legs: readonly Vec2[];
  message: string;
  ready: boolean;
  nearby: ReturnType<typeof nearestPort>;
  range: number;
  anchored: boolean;
  /**
   * Online only: the voyage the server sails for this ship, which carries on while offline.
   * remainingSeconds times its last stop, the course's destination when toDestination.
   */
  voyage: { status: string; remainingSeconds: number | null; toDestination: boolean } | null;
  /** "While you were away" note, until dismissed. */
  awayNote: string | null;
}
interface Callbacks {
  graphics(renderer: string): QualityPreset;
  report(value: Reading): void;
  course(legs: readonly Vec2[], message: string): void;
  chart(): void;
  selectShip(id: number): void;
  atHelm(): boolean;
  covered(): boolean;
  /** The player hid the HUD: keep the sea clear of navigation aids too. */
  hidden(): boolean;
  fail(message: string): void;
  retryingJoin(retrying: boolean): void;
  /** "Names over ships" on the shared sea, or 'off' while the HUD is hidden. */
  nameplates(): NameplateFilter;
}

const saveKey = 'maestrale.mediterranean.solo.v1';
const hullId = 'hero-merchant';
/** In-world course arrows reach this far ahead; the label then points the way to a farther mark. */
const ARROW_REACH_M = 1500;
/** Read-only state for verification recipes (`window.__maestrale.inspect()`). */
export interface SailingInspection {
  pos: Vec2;
  headingRad: number;
  speedKn: number;
  target: Vec2 | null;
  legs: Vec2[];
  arrow: WorldWaypointInfo;
}
const harbours = ports.map((p) => ({ name: p.town.name, pos: p.town.approach }));
const hull = HULLS[hullId]!;
const noGoHalfAngleRad = polarNoGoHalfAngle(hull.polar);
function navigable(world: WorldQuery, pos: Vec2, headingRad: number) {
  return (
    Number.isFinite(pos.x) &&
    Number.isFinite(pos.z) &&
    Number.isFinite(headingRad) &&
    inChart(pos.x, pos.z) &&
    shallowest(world, hull, pos, headingRad).depth >= currentDraft(hull, 0)
  );
}
function startPosition(online: boolean, world: WorldQuery, store: SoloStore) {
  if (online) return spawn;
  const url = new URL(location.href);
  const port = ports.find((p) => p.town.id === url.searchParams.get('port'));
  if (port) {
    url.searchParams.delete('port');
    history.replaceState(null, '', url);
    return { pos: port.town.approach, headingRad: port.headingRad };
  }
  try {
    const saved = JSON.parse(store.getItem(saveKey) ?? 'null') as typeof spawn | null;
    if (saved?.pos && navigable(world, saved.pos, saved.headingRad)) return saved;
  } catch {
    /* Storage is optional for solo voyages. */
  }
  return spawn;
}

/** `store` keeps a solo voyage (position, purse, hold): localStorage, or the page only for a guest. */
/**
 * `voyages`: plotted courses become server voyages that sail on while the tab is closed
 * (registered captains on the shared sea; never a guest, docs/movement-sync.md#offline-voyages).
 */
export async function sail(
  canvas: HTMLCanvasElement,
  online: boolean,
  ui: Callbacks,
  store: SoloStore,
  voyages = online,
) {
  const world = await loadCoast();
  const start = startPosition(online, world, store);
  let epoch: number | undefined;
  let skipper = resolveLook(starterLook);
  let walking: Vec2 | null = null;
  let loadFraction = 0;
  function cargo(kg: number) {
    loadFraction = Number.isFinite(kg) ? Math.max(0, Math.min(1, kg / cargoCapacityKg)) : 0;
  }
  if (!online) cargo(savedCargoKg(store));
  const sim = new LocalShipSimulator({
    ...start,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'furled',
    sailFill: 0,
    grounded: false,
  });
  const engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, false);
  if (engine.webGLVersion < 2) throw new Error('Sailing requires WebGL 2.');
  let quality = ui.graphics(engine.getGlInfo().renderer || '');
  const scene = new Scene(engine);
  const origin = { ...start.pos };
  const localWorld: WorldQuery = {
    get bounds() {
      return {
        minX: bounds.minX - origin.x,
        maxX: bounds.maxX - origin.x,
        minZ: bounds.minZ - origin.z,
        maxZ: bounds.maxZ - origin.z,
      };
    },
    elevationAt: (x, z) => world.elevationAt(x + origin.x, z + origin.z),
  };
  const rig = new CameraRig(scene, canvas);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  rig.reducedMotion = reducedMotion;
  rig.zoom = 0.19;
  rig.orbitOffset = 0.14;
  scene.activeCamera = rig.camera;
  let sun = sunlight(Date.now(), start.pos);
  const environment = createEnvironment(scene, {
    sun,
    initial: { wind: { fromRad: start.headingRad + 1.7, speedMs: 6.5 }, seaState: 'breeze', timeOfDayHours: sun.hour },
  });
  const ocean = createOcean(scene, { environment });
  const coast = createCoastline(scene, ocean, origin, (text) => ui.fail(text));
  if (!online) coast.update(start.pos);
  const assetBaseUrl = import.meta.env.BASE_URL + 'assets/';
  const ship = await loadLabShip(scene, { id: hullId, assetBaseUrl, quality, sweepWater: ocean.sampler });
  const buoyancy = createBuoyancy(ship.spec, ocean.sampler, hull, localWorld);
  const audio = createSeaAudio({ assetBaseUrl: assetBaseUrl + 'audio/' });
  const listeners = new AbortController();
  const unlock = () => audio.start();
  for (const name of ['keydown', 'pointerdown'])
    window.addEventListener(name, unlock, { once: true, signal: listeners.signal });
  function order(mesh: AbstractMesh) {
    if (mesh === ocean.surface) return 3;
    if (mesh === environment.dome) return 2;
    return mesh.isDescendantOf(ship.root) ? 0 : 1;
  }
  scene.setRenderingOrder(
    0,
    (a, b) => order(a.getMesh()) - order(b.getMesh()) || RenderingGroup.PainterSortCompare(a, b),
  );
  ocean.setFocusShip(ship.root, environment.key);
  let local = { x: 0, z: 0 };
  const wake = {
    get pose() {
      return ship.pose;
    },
    position: () => local,
    headingRad: () => sim.current().headingRad,
    speedMs: () => sim.current().speedMs,
    lengthM: ship.spec.lengthM,
    beamM: ship.spec.beamM,
  };
  ocean.addWakeSource(wake);
  const waypoint = new WorldWaypoint(scene, canvas, localWorld, ocean.sampler, ARROW_REACH_M);
  const merchants = new RemoteFleet({
    scene,
    canvas,
    ocean,
    sampler: ocean.sampler,
    world: localWorld,
    quality: 'low',
    assetBaseUrl,
  });
  let lanes: Lane[] = [],
    fleetCenter: Vec2 | undefined,
    serial = 0;
  let contacts: Contact[] = [],
    following: number | null = null,
    nextEscort = 0;
  let recovery: { heading: number; until: number; start: Vec2 } | undefined;
  let route: VoyageRoute | null = null,
    course: number | null = null,
    planner = new TackPlanner(bestUpwindAngle(hull));
  let ready = false,
    live = !online,
    joined = !online,
    source = 'fallback',
    stale = false,
    forceSnap = false,
    message = '',
    voyage: Reading['voyage'] = null,
    away: string | null = null,
    /** Stops beyond the voyage the server sails now: sent as the next voyage once it arrives. */
    later: Vec2[] = [],
    hud: Reading | null = null;
  const target = () => (route ? activeLeg(route).stop : null);
  const navigation = new Navigator();
  /**
   * Voyage news reaches the HUD at once: the frame loop publishes readings only
   * when it renders, which can stall for seconds on slow software renderers.
   */
  function republish() {
    if (hud)
      ui.report((hud = { ...hud, voyage, awayNote: away, target: target(), legs: remainingStops(route), message }));
  }
  /** Forget the local course only; a server voyage keeps sailing. */
  function clearCourse() {
    route = null;
    later = [];
    course = null;
    message = '';
  }
  /** The captain takes the helm back: the server voyage ends too. */
  function cancel() {
    if (recovery || following !== null) {
      helm.sails = 'furled';
      sim.setRowing(false);
    }
    recovery = undefined;
    following = null;
    navigation.cancel();
    clearCourse();
    if (session?.voyageActive) session.cancelVoyage();
  }
  /** Online, the course becomes a voyage the server sails even after this tab closes. */
  function sendVoyage(stops: readonly Vec2[]) {
    if (!session || !multiplayer || !voyages) return;
    const split = multiplayer.voyageStops(stops);
    later = split.later;
    session.setVoyage(split.now, helm.sails === 'reefed' ? 'reefed' : 'full');
  }
  function recover() {
    if (!live || !ui.atHelm()) return;
    const state = sim.authoritative();
    if (state.anchor) {
      notify('Weigh anchor before rowing clear.');
      return;
    }
    const heading = escapeCourse(world, state.pos, state.headingRad);
    cancel();
    helm.sails = 'furled';
    sim.setRowing(false);
    if (heading === undefined) {
      notify('No clear exit. Turn with the sails furled and try again.');
      return;
    }
    recovery = { heading, start: { ...state.pos }, until: timeSec + 60 };
    course = heading;
    notify('Turning away from shore…');
  }
  function escort(id: number) {
    if (!live || !ui.atHelm() || !contacts.some((c) => c.id === id)) return;
    if (sim.authoritative().anchor) {
      notify('Weigh anchor to follow.');
      return;
    }
    cancel();
    following = id;
    nextEscort = 0;
  }
  function steerEscort() {
    if (following === null || timeSec < nextEscort) return;
    nextEscort = timeSec + 1.5;
    const other = contacts.find((c) => c.id === following);
    const own = sim.authoritative().pos;
    const mark = other && escortMark(world, own, other);
    if (!other || mark === undefined) {
      cancel();
      notify(other ? 'Coast blocks pursuit. Plot a safe course.' : 'Ship out of sight.');
    } else if (mark === null) {
      clearCourse();
      helm.sails = 'furled';
      sim.setRowing(false);
      notify('Standing by ' + other.name);
    } else {
      if (!route) planner = new TackPlanner(bestUpwindAngle(hull));
      route = plotCourse(own, [mark]);
      notify('Following ' + other.name);
    }
  }
  function sails(value: SailPlan) {
    if (sim.authoritative().anchor) {
      message = 'Weigh anchor to sail.';
      return;
    }
    cancel();
    helm.sails = value;
  }
  function row() {
    cancel();
    sim.setRowing(!sweepsOrdered(sim.authoritative().rowing));
  }
  function anchor() {
    cancel();
    if (online) {
      helm.sails = 'furled';
      sim.setRowing(false);
      return;
    }
    const state = sim.authoritative();
    sim.setAnchor(!state.anchor, hull, world);
    if (sim.authoritative().anchor) helm.sails = 'furled';
    else if (!state.anchor) message = 'Unable to anchor here. Slow down in shallow water.';
  }
  const helm = new HelmKeyboard(
    window,
    (action) => {
      if (action === 'chart') ui.chart();
      if (action === 'escape') cancel();
      if (action === 'row') row();
      if (action === 'anchor') anchor();
    },
    () => live && ui.atHelm() && !ui.covered(),
    sails,
    cancel,
  );
  helm.sails = 'furled';
  const plotting = 'Plotting a safe course…';
  function notify(text: string) {
    message = text;
    ui.course(remainingStops(route), message);
  }
  function follow(stops: Vec2[]) {
    planner = new TackPlanner(bestUpwindAngle(hull));
    route = plotCourse(sim.authoritative().pos, stops);
    notify('');
    sendVoyage(stops);
  }
  async function plot(p: Vec2) {
    if (!live) {
      notify('Waiting for the shared sea.');
      return false;
    }
    cancel();
    if (sim.authoritative().anchor) {
      notify('Weigh anchor before plotting a course.');
      return false;
    }
    const from = { ...sim.authoritative().pos };
    notify(plotting);
    const result = await navigation.plot(world, from, p);
    if (!result) return false;
    if ('error' in result) {
      notify(result.error);
      return false;
    }
    const pos = sim.authoritative().pos;
    if (!live || (distance(pos, from) > 0 && !world.clearLeg(pos, result.stops[0]!, clearance))) {
      notify('Ship position changed. Plot again.');
      return false;
    }
    follow(result.stops);
    return true;
  }
  function edit(index: number, original: Vec2, p: Vec2 | null) {
    const stops = remainingStops(route);
    if (!live || stops[index] !== original) {
      notify('The course changed. Select the waypoint again.');
      return;
    }
    const result = editCourse(world, sim.authoritative().pos, stops, index, p);
    if ('error' in result) notify(result.error);
    else follow(result.stops);
  }
  const release = bindWaterInput(
    canvas,
    rig,
    (x, y) => {
      if (!ui.atHelm() || ui.covered()) return;
      const ray = scene.createPickingRay(x, y, Matrix.Identity(), rig.camera);
      const t = -ray.origin.y / ray.direction.y;
      if (t > 0 && t < 12000)
        void plot({
          x: origin.x + ray.origin.x + ray.direction.x * t,
          z: origin.z + ray.origin.z + ray.direction.z * t,
        });
    },
    (x, y, touch) => {
      if (!ui.atHelm() || ui.covered()) return false;
      const id = session?.pick(x, y, touch) ?? merchants.pick(x, y, touch);
      if (id === undefined) return false;
      ui.selectShip(id);
      return true;
    },
  );
  // The shared-sea client is never in the demo build (GitHub Pages has no backend), see mode.ts.
  const multiplayer = online && loadMultiplayer ? await loadMultiplayer() : null;
  const session = multiplayer
    ? multiplayer.startMultiplayer({
        scene,
        canvas,
        ocean,
        origin,
        sampler: ocean.sampler,
        world: localWorld,
        quality,
        assetBaseUrl,
        sceneId: 'sea:mediterranean',
        hullId,
        motion: () => sim.authoritative(),
        onState(state) {
          live = state === 'live';
          if (!joined) ui.retryingJoin(state === 'reconnecting');
          if (!joined && state === 'signed_out') ui.fail('Sign in to sail the shared Mediterranean.');
          if (!joined && state === 'stopped') ui.fail('Unable to join the shared sea. Reload to reconnect.');
        },
        onGuestVoyageEnded: (end) => ui.fail(`Guest voyage ended. ${end.message}`),
        onJoin(plan) {
          epoch = plan.epoch;
          const { x, z, h, v } = plan.start;
          helm.sails = plan.intent?.sails ?? 'furled';
          sim.reset({
            pos: { x, z },
            headingRad: h,
            speedMs: v,
            yawRateRadS: 0,
            grounded: false,
            sails: helm.sails,
            sailFill: 0,
          });
          sim.setRowing(plan.intent?.rowing ?? false);
          joined = true;
          forceSnap = true;
        },
        onVoyage(report, from) {
          if (from === 'join') away = multiplayer.awayNote(report);
          const ahead = report ? report.waypoints.slice(report.currentIndex) : [];
          const last = ahead.at(-1);
          if (report?.status === 'sailing' && last) {
            // Steer the local prediction along the voyage the server sails, unless this
            // course already leads there (it may run on past the voyage's last stop).
            if (!remainingStops(route).some((p) => distance(p, last) <= 1)) {
              planner = new TackPlanner(bestUpwindAngle(hull));
              route = plotCourse(sim.authoritative().pos, ahead);
              later = [];
              notify(message);
            }
          } else if (report?.status === 'arrived' && later.length) {
            // The course is longer than one voyage carries: send its next stops.
            sendVoyage(later);
          } else if (report?.status === 'arrived' || report?.status === 'stopped') {
            clearCourse();
            helm.sails = 'furled';
            notify(report.status === 'arrived' ? 'At destination' : 'Voyage stopped short. Plot a new waypoint.');
          }
          voyage =
            report && report.status !== 'cancelled'
              ? { status: report.status, remainingSeconds: report.remainingSeconds, toDestination: !later.length }
              : null;
          republish();
        },
        onError(error) {
          if (error.request !== 'voyage') return;
          message = multiplayer.voyageRefusal(error);
          republish();
        },
        onWind({ source: provider, stale: old, kn, fromDeg, sea }) {
          if (sea !== 'storm' && sea !== 'rough' && sea !== 'breeze' && sea !== 'calm') return;
          source = provider ?? 'unknown';
          stale = old ?? false;
          environment.setEnvironment(
            {
              ...environment.environment,
              seaState: sea,
              wind: { fromRad: (fromDeg * Math.PI) / 180, speedMs: knotsToMs(kn) },
            },
            !ready,
          );
        },
        applyOwner(next, snapped) {
          if (snapped) {
            sim.reset(next);
            forceSnap = true;
          } else sim.applyContact(next);
        },
        helm: () => ({
          headingRad: sim.authoritative().headingRad,
          // A stopped ship must be able to request a turn even if the predicted
          // hull already touches a shoal and cannot pivot locally.
          autopilotCourseRad:
            course ??
            (helm.rudder() && sim.authoritative().speedMs < 0.1
              ? sim.authoritative().headingRad + (helm.rudder() * Math.PI) / 3
              : null),
          sails: helm.sails,
          rowing: sweepsOrdered(sim.authoritative().rowing),
          held: false,
        }),
      })
    : null;
  const utcNow = () => session?.serverNowMs() ?? Date.now();
  let nextSun = 0;
  function setQuality(q: QualityPreset) {
    if (q !== quality) {
      quality = q;
      fleetCenter = undefined;
    }
    engine.setHardwareScalingLevel(q === 'low' ? 1.5 : q === 'medium' ? 1 : 1 / Math.min(2, devicePixelRatio));
    rig.setDeckView(ship.spec, q);
    buoyancy.setQuality?.(q);
    for (const s of [environment, ocean, ship, session]) s?.setQuality(q);
  }
  setQuality(quality);
  function save() {
    if (online) return;
    const { pos, headingRad } = sim.authoritative();
    try {
      if (navigable(world, pos, headingRad)) store.setItem(saveKey, JSON.stringify({ pos, headingRad }));
    } catch {
      /* Private browsing. */
    }
  }
  window.addEventListener('pagehide', save, { signal: listeners.signal });
  window.addEventListener(
    'resize',
    () => {
      engine.resize();
      waypoint.resize(canvas);
      session?.resize();
      merchants.resize();
    },
    { signal: listeners.signal },
  );
  let last = performance.now(),
    lastHud = 0,
    lastSave = 0,
    timeSec = 0,
    rudder = 0;
  engine.runRenderLoop(() => {
    const now = performance.now(),
      dtSec = Math.min(0.2, (now - last) / 1000);
    last = now;
    if (!joined || (!online && ui.covered() && !walking) || document.hidden) {
      waypoint.project(false);
      return;
    }
    const { wind, seaState } = environment.environment;
    const cond = { wind, seaState, hull, world, loadFraction };
    if (live) steerEscort();
    if (live && (online || !walking))
      sim.advanceTicks(dtSec, (before) => {
        let input = helm.rudder(),
          rowing: boolean | undefined;
        if (recovery) {
          const delta = angleDelta(before.headingRad, recovery.heading);
          input = Math.max(-1, Math.min(1, delta * 4));
          rowing = Math.abs(delta) < 0.24;
          const clear =
            world.signedDistance(before.pos.x, before.pos.z) < -100 || distance(recovery.start, before.pos) > 115;
          message = rowing ? 'Rowing clear of shore…' : 'Turning away from shore…';
          if (clear || timeSec > recovery.until) {
            recovery = undefined;
            course = null;
            input = 0;
            rowing = false;
            message = clear
              ? 'Clear of shore. Set sail or plot a course.'
              : 'Still near shore. Try rowing clear again.';
          }
        } else if (route) {
          const leg = activeLeg(route);
          const cmd = planner.sailLeg({ ...before, sails: helm.sails }, leg.stop, cond, timeSec, leg.final);
          if (cmd.arrived && !leg.final) {
            // As in the island lab: a fresh tack plan for each leg, keeping the sail plan.
            route = nextLeg(route);
            planner = new TackPlanner(bestUpwindAngle(hull));
            input = cmd.rudder;
            rowing = cmd.rowing;
            course = cmd.courseRad;
            helm.sails = cmd.sails;
          } else if (cmd.unreachable || cmd.arrived) {
            // The server decides when a voyage arrives; locally only the course ends.
            if (cmd.unreachable) following = null;
            clearCourse();
            message = cmd.arrived ? 'At destination' : 'Course blocked. Plot a closer waypoint.';
            helm.sails = 'furled';
            rowing = false;
          } else {
            input = cmd.rudder;
            rowing = cmd.rowing;
            course = cmd.courseRad;
            helm.sails = cmd.sails;
          }
        }
        rudder = turnHelm(rudder, input, FIXED_STEP_SEC);
        return stepShip(
          before,
          { rudder: input, sails: helm.sails, rowing },
          recovery ? { ...cond, backOars: !rowing } : cond,
          FIXED_STEP_SEC,
        );
      });
    timeSec += dtSec;
    const m = sim.current();
    const rebase = forceSnap || distance(m.pos, origin) > 8192;
    if (rebase) {
      forceSnap = false;
      origin.x = m.pos.x;
      origin.z = m.pos.z;
      ship.resetMotion();
      rig.snap();
      ocean.resetWakes();
      buoyancy.reset();
    }
    const terrainReady = coast.update(m.pos, rebase);
    local = { x: m.pos.x - origin.x, z: m.pos.z - origin.z };
    ocean.advance(timeSec, local);
    const apparent = apparentWind(wind, m.headingRad, m.speedMs);
    const pose = buoyancy.step(dtSec, timeSec, {
      grounded: m.grounded,
      squatM: m.squatM,
      pos: local,
      headingRad: m.headingRad,
      speedMs: m.speedMs,
      yawRateRadS: m.yawRateRadS,
      windHeelRad: windHeel(apparent, m.sailFill),
      loadFraction,
    });
    rig.advanceZoom(dtSec);
    rig.followHeading = cameraFollowsHeading({
      manualHelm: route === null,
      autopilotActive: course !== null,
      waypointActive: route !== null,
      distanceM: rig.distanceM,
    });
    rig.update(dtSec, local.x, local.z, m.headingRad, pose.heaveM);
    const ctx: FrameContext = {
      dtSec,
      timeSec,
      camera: rig.camera,
      lampLevel: environment.lampLevel,
      wind,
      focus: rig.focus,
      reducedMotion,
    };
    if (rebase || now >= nextSun) {
      sun = sunlight(utcNow(), m.pos);
      environment.setSun(sun);
      nextSun = now + 1000;
    }
    environment.update(ctx);
    ship.applyPose(pose);
    ship.updateRig(ctx, {
      damageFraction: 0,
      skipper,
      rowing: m.rowing,
      rudder,
      reducedMotion,
      apparentWindRelRad: apparent.relRad,
      apparentWindSpeedMs: apparent.speedMs,
      sails: m.sails,
      sailFill: m.sailFill,
      speedMs: m.speedMs,
      lightsOn: environment.isDark,
    });
    session?.update(ctx, wind, environment.isDark, ui.covered() ? 'off' : ui.nameplates());
    if (!fleetCenter || distance(fleetCenter, m.pos) > 2100) {
      fleetCenter = { ...m.pos };
      lanes = shippingLanes(world, fleetCenter, quality === 'low' ? 4 : quality === 'medium' ? 6 : 8, serial++);
      merchants.reconcile(lanes.map((lane) => trafficSample(lane, origin, timeSec)));
    }
    const traffic = lanes.map((lane) => trafficSample(lane, origin, timeSec));
    merchants.update(ctx, traffic, wind, environment.isDark, ui.covered() || ui.hidden() ? 'off' : ui.nameplates());
    ocean.update(ctx, wake);
    if (rebase || now - lastHud > 200) {
      const mark = ui.hidden() ? null : target();
      waypoint.update(local, mark && { x: mark.x - origin.x, z: mark.z - origin.z }, timeSec, harbours);
    }
    if (!ui.covered()) scene.render();
    waypoint.project(!ui.covered() && !ui.hidden());
    if (now - lastSave > 10000) {
      save();
      lastSave = now;
    }
    if (now - lastHud > 200) {
      lastHud = now;
      const nearby = nearestPort(m.pos);
      contacts = [...merchants.inspect(), ...(session?.inspect().remotes ?? [])]
        .filter((c) => c.visible && c.opacity > 0.5)
        .map((c): Contact => {
          const pos = { x: c.x + origin.x, z: c.z + origin.z };
          return {
            ...pos,
            id: c.actorId,
            name: c.name.replace(/^NPC · /, ''),
            kind: c.kind === 'npc' ? 'NPC' : c.kind === 'guest' ? 'Guest' : 'Captain',
            hullId: c.hullId,
            speed: msToKnots(c.speedMs),
            range: distance(m.pos, pos),
            away: c.away,
            hailing: !!session?.hailing(c.actorId),
          };
        })
        .sort((a, b) => a.range - b.range);
      ui.report(
        (hud = {
          contacts,
          following,
          recovering: !!recovery,
          canRecover: !recovery && !m.anchor && m.speedMs < 0.8 && world.signedDistance(m.pos.x, m.pos.z) > -95,
          phase: skyPhase(sun.elevationDeg),
          seaState,
          loadFraction,
          epoch,
          pos: m.pos,
          headingRad: m.headingRad,
          speed: msToKnots(m.speedMs),
          sails: helm.sails,
          rowing: sweepsOrdered(m.rowing),
          anchored: !!m.anchor,
          rowingPhase: m.rowing?.phase ?? 'stowed',
          windFromRad: wind.fromRad,
          windSpeedMs: wind.speedMs,
          noGoHalfAngleRad,
          source,
          stale,
          target: target(),
          legs: remainingStops(route),
          message: message || (m.grounded ? 'Aground' : ''),
          ready: ready && terrainReady,
          nearby,
          range: distance(m.pos, nearby),
          voyage,
          awayNote: away,
        }),
      );
      if (audio.started)
        audio.update({
          town: walking ? townSound(walking, sun.hour) : null,
          apparentWindMs: apparent.speedMs,
          speedMs: m.speedMs,
          sailFill: m.sailFill,
          seaState,
          shoreProximity: Math.max(0, 1 + world.signedDistance(m.pos.x, m.pos.z) / 350),
          closeness: 1 - rig.zoom,
          boilDistanceM: Infinity,
          boilStrength: 0,
          gullCount: 0,
          gullDistanceM: Infinity,
          gullBearing: 0,
          reducedMotion,
        });
    }
  });
  void Promise.all([ocean.firstDraw, waitForShipDraw(ship)]).then(() => {
    ready = true;
  });
  function inspect(): SailingInspection {
    const m = sim.current();
    const arrow = waypoint.inspect();
    const stop = target();
    const shift = (p: Vec2 | null) => p && { x: p.x + origin.x, z: p.z + origin.z };
    return {
      pos: { ...m.pos },
      headingRad: m.headingRad,
      speedKn: msToKnots(m.speedMs),
      target: stop && { ...stop },
      legs: remainingStops(route).map((p) => ({ ...p })),
      arrow: { ...arrow, ring: shift(arrow.ring) },
    };
  }
  (window as unknown as { __maestrale?: { inspect(): SailingInspection } }).__maestrale = { inspect };
  return {
    utcNow,
    recover,
    escort,
    dress(look: CaptainLook) {
      skipper = resolveLook(look);
    },
    walk(pos: Vec2 | null) {
      walking = pos;
    },
    moor() {
      cancel();
      helm.buttonRudder = 0;
      const state = sim.authoritative();
      sim.reset({ ...state, speedMs: 0, yawRateRadS: 0, anchor: undefined });
    },
    plot,
    edit,
    abortPlot() {
      if (message === plotting) {
        cancel();
        notify('');
      }
    },
    cancel,
    dismissAway() {
      away = null;
      republish();
    },
    depart(id: string) {
      if (online) return;
      const port = ports.find((p) => p.town.id === id);
      if (!port) return;
      cancel();
      helm.sails = 'furled';
      helm.buttonRudder = 0;
      rudder = 0;
      sim.reset({
        pos: { ...port.town.approach },
        headingRad: port.headingRad,
        speedMs: 0,
        yawRateRadS: 0,
        sails: 'furled',
        sailFill: 0,
        grounded: false,
      });
      forceSnap = true;
      lastHud = -Infinity;
      save();
    },
    row,
    cargo,
    anchor,
    setQuality,
    mute: (value: boolean) => audio.setMuted(value),
    trim: (amount: number) => sails(adjacentSailPlan(helm.sails, amount)),
    steer(value: number) {
      if (value) cancel();
      helm.buttonRudder = value;
    },
    dispose() {
      save();
      navigation.dispose();
      listeners.abort();
      release();
      helm.dispose();
      delete (window as unknown as { __maestrale?: unknown }).__maestrale;
      waypoint.dispose();
      engine.stopRenderLoop();
      coast.dispose();
      session?.dispose();
      merchants.dispose();
      audio.dispose();
      ship.dispose();
      ocean.dispose();
      environment.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
