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
  type ShipAnchor,
} from '@aos/contracts';
import type { SeaState, RosterEntry } from '@aos/net-sync';
import { createSeaAudio } from '@aos/audio';
import { createEnvironment, createOcean, createBuoyancy } from '@aos/ocean';
import {
  FIXED_STEP_SEC,
  HULLS,
  LocalShipSimulator,
  apparentWind,
  sailingWind,
  sailingWindMs,
  windHeel,
  stepShip,
  shallowest,
  currentDraft,
} from '@aos/sailing-model';
import { createBower, createFishingNet, turnHelm, waitForShipDraw } from '@aos/ships';
import { createGroundFish, type GroundFishState } from '@aos/wildlife-view';
import { loadLabShip } from '../modelAssets';
import { CameraRig, cameraFollowsHeading } from '../cameraRig';
import { adjacentSailPlan, HelmKeyboard } from '../input';
import { bindWaterInput } from '../waterInput';
import { bestUpwindAngle, polarNoGoHalfAngle, TackPlanner } from '../autopilot';
import { loadMultiplayer } from '../mode';
import type { NameplateFilter } from '../multiplayer/nameplates';
import { WorldWaypoint, type WorldWaypointInfo } from '../worldWaypoint';
import limits from '@shared/data/sailing/navigation.json';
import movement from '@shared/data/sailing/movement.json';
import type { VoyageRoute } from '../route';
import { activeLeg, nextLeg, plotCourse, remainingStops, sameStops } from './course';
import { loadCoast, bounds, inChart, spawn, ports, distance, nearestPort } from './geography';
import { RemoteFleet } from '../multiplayer/remoteFleet';
import { escapeCourse } from './recovery';
import { soloTraffic, validMerchant, trafficSample, escortMark, type Contact } from './traffic';
import { Navigator } from './navigator';
import { clearance, editCourse } from './navigation';
import { createCoastline } from './coastline';
import { fishingOrder, orderAnchor } from './harbour';
import { nearestBank, nearbyFishGrounds, netState, catchSize, dryingMs } from './fishing';
import { landFish, mass, savedCargoKg, cargoCapacityKg } from './markets';
import type { SoloStore } from './soloStore';

import { resolveLook, starterLook, type CaptainLook } from '../port/appearance';
import { berth, townSound, walkRoute } from '../port/paths';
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
  /** Wind the sails drive with: windSpeedMs lifted by sailingWindMs. */
  sailingWindMs: number;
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
  bank: ReturnType<typeof nearestBank>;
  utcMs: number;
  canFish: boolean;
  netsOut: boolean;
  netLabel: string;
  paused: boolean;
  manual: boolean;
  anchored: boolean;
  weighing: boolean;
  /**
   * Online only: the voyage the server sails for this ship, which carries on while offline.
   * remainingSeconds times its last stop.
   */
  voyage: { status: string; remainingSeconds: number | null } | null;
  /** "While you were away" note, until dismissed. */
  awayNote: string | null;
}
interface Callbacks {
  graphics(renderer: string): QualityPreset;
  report(value: Reading): void;
  visitors(players: RosterEntry[]): void;
  course(legs: readonly Vec2[], message: string): void;
  chart(): void;
  selectShip(id: number): void;
  atHelm(): boolean;
  covered(): boolean;
  /** The player hid the HUD: keep the sea clear of navigation aids too. */
  hidden(): boolean;
  fail(message: string): void;
  joinStatus(status: 'retrying' | 'catching_up' | null): void;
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
  merchants: { id: number; x: number; z: number; speed: number; name: string }[];
  utcMs: number;
  arrow: WorldWaypointInfo;
  groundFish: readonly Readonly<GroundFishState>[];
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
  let dockedTown: string | undefined;
  let confirmed: Vec2 = berth;
  let facing = 0;
  let outfit = starterLook;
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
  const bower = createBower(ship, ocean.sampler);
  const net = createFishingNet(ship, ocean.sampler);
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
  const groundFish = createGroundFish(scene, {
    sampler: ocean.sampler,
    world: localWorld,
    quality,
    ship: () => ({ pos: local, headingRad: sim.current().headingRad }),
    environment: () => environment.environment,
  });
  let fishDay = -1;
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
  let lanes: ReturnType<typeof soloTraffic> = [];
  let nextFleet = 0;
  function dispatch(plans: typeof lanes, now: number) {
    lanes = plans.filter(validMerchant);
    merchants.reconcile(lanes.map((lane) => trafficSample(lane, origin, now)));
  }
  let contacts: Contact[] = [],
    following: number | null = null,
    nextEscort = 0;
  let recovery: { heading: number; until: number; start: Vec2 } | undefined;
  let paused = false;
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
    hud: Reading | null = null;
  const target = () => (route ? activeLeg(route).stop : null);
  const navigation = new Navigator();
  /**
   * Voyage news reaches the HUD at once: the frame loop publishes readings only
   * when it renders, which can stall for seconds on slow software renderers.
   */
  function republish() {
    if (hud)
      ui.report(
        (hud = { ...hud, paused, voyage, awayNote: away, target: target(), legs: remainingStops(route), message }),
      );
  }
  /** Forget the local course only; a server voyage keeps sailing. */
  function clearCourse() {
    paused = false;
    route = null;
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
    if (session?.voyageActive || voyage?.status === 'stopped') session?.cancelVoyage();
    voyage = null;
  }
  /** Online, the course becomes a voyage the server sails even after this tab closes. */
  function sendVoyage(stops: readonly Vec2[]) {
    if (!session || !multiplayer || !voyages || paused || planner.propulsion === 'manual') return;
    voyage = { status: 'saving', remainingSeconds: null };
    session.setVoyage(multiplayer.voyageStops(stops), helm.sails === 'reefed' ? 'reefed' : 'full');
    republish();
  }
  function recover() {
    if (!live || !ui.atHelm()) return;
    const state = sim.authoritative();
    if (anchored()) {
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
    if (anchored()) {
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
  function handover() {
    if (session?.voyageActive) session.cancelVoyage();
    voyage = null;
  }
  function pause() {
    if (!route) return;
    if (paused) {
      if (anchored()) return notify('Weigh anchor to resume.');
      if (!world.clearLeg(sim.authoritative().pos, activeLeg(route).stop, clearance))
        return notify('Coast blocks this leg. Edit the course.');
      paused = false;
      automatic();
      return;
    }
    paused = true;
    course = null;
    handover();
    helm.sails = 'furled';
    sim.setRowing(false);
    notify('Course paused.');
  }
  function automatic() {
    if (!route || paused) return;
    planner = new TackPlanner(bestUpwindAngle(hull));
    notify('');
    sendVoyage(remainingStops(route));
  }
  function manual() {
    if (recovery) cancel();
    if (route) {
      planner.propulsion = 'manual';
      handover();
    }
  }
  function sails(value: SailPlan) {
    if (anchored()) return notify('Weigh anchor to sail.');
    manual();
    helm.sails = value;
  }
  function row() {
    if (anchored()) return notify('Weigh anchor to row.');
    manual();
    sim.setRowing(!sweepsOrdered(sim.authoritative().rowing));
  }
  let held = false,
    busy = false,
    lastOrder = 0;
  let hauled: { id: number; at: number; units: number } | undefined;
  let cast: number | null = null,
    readyAt: number | null = null;
  const weighing = () => sim.authoritative().anchor?.phase === 'weighing';
  const anchored = () => (online ? held : !!sim.authoritative().anchor);
  function setHeld(down: boolean) {
    held = down;
    if (down) {
      if (following !== null || recovery) cancel();
      if (route && !paused) pause();
      helm.sails = 'furled';
      sim.setRowing(false);
      const state = sim.authoritative();
      sim.reset({ ...state, sails: 'furled', speedMs: 0, yawRateRadS: 0 });
    } else cast = null;
  }
  function syncGear(sea: SeaState, at: number) {
    if (busy || at < lastOrder) return;
    if (held !== sea.anchored) setHeld(sea.anchored);
    if (voyages) {
      cast = sea.castMs;
      readyAt = sea.readyMs;
    }
  }
  async function anchor() {
    if (!live || busy || weighing()) return;
    const state = sim.authoritative(),
      down = !anchored();
    if (down && (following !== null || recovery)) cancel();
    if (down && msToKnots(state.speedMs) >= 1) {
      if (route && !paused) pause();
      helm.sails = 'furled';
      sim.setRowing(false);
      return notify('Slowing down. Drop anchor below 1 kn.');
    }
    busy = true;
    try {
      if (online) {
        if (!epoch) return;
        lastOrder = await orderAnchor(down, epoch);
        setHeld(down);
      } else {
        const result = sim.setAnchor(down, hull, world);
        if (result.refusedDepthM !== undefined)
          return notify('Too deep. Anchor in 40 m or less, near a fishing ground.');
        if (down) {
          if (following !== null || recovery) cancel();
          if (route && !paused) pause();
          helm.sails = 'furled';
        } else cast = null;
      }
      notify(down ? 'At anchor.' : weighing() ? 'Weighing anchor…' : 'Anchor weighed.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Check the anchor.');
    } finally {
      busy = false;
      publishGear();
    }
  }
  function gearReading(pos: Vec2, utc: number) {
    const nets = netState(cast, readyAt, utc);
    const bank = nearestBank(pos, cast ?? utc);
    const out = nets.kind === 'out';
    const netLabel = out
      ? nets.readyInSec > 0
        ? 'Nets soaking · ' + Math.ceil(nets.readyInSec) + ' s'
        : 'Haul ' +
          catchSize(nets.elapsedSec) +
          ' fish' +
          (nets.fullInSec > 0 ? ' · full in ' + Math.ceil(nets.fullInSec) + ' s' : '')
      : nets.kind === 'cooldown'
        ? 'Nets drying · ' + Math.ceil(((readyAt ?? 0) - utc) / 1000) + ' s'
        : bank.range > 100
          ? 'Fish within 100 m of the mark'
          : 'Cast nets';
    return {
      bank,
      netLabel,
      netsOut: out,
      weighing: weighing(),
      canFish: !weighing() && live && !busy && bank.range <= 100 && (out ? nets.readyInSec <= 0 : nets.kind === 'idle'),
      anchored: anchored(),
    };
  }
  // Orders can finish between slow WebGL frames. Retire the old action immediately.
  function publishGear() {
    if (hud) ui.report((hud = { ...hud, ...gearReading(sim.authoritative().pos, utcNow()), message }));
  }
  async function fish() {
    if (!live || busy || !anchored() || weighing()) return;
    const now = utcNow(),
      bank = nearestBank(sim.authoritative().pos, cast ?? now);
    if (bank.range > 100 || (readyAt ?? 0) > now) return;
    const previous = cast;
    const setting = cast === null;
    let units = setting ? 0 : catchSize((now - cast!) / 1000);
    if (!setting && !units) return;
    busy = true;
    try {
      if (voyages) {
        if (!epoch) return;
        const { receipt, board } = await fishingOrder(bank.port, epoch, setting);
        lastOrder = receipt.appliedAtMs;
        units = receipt.units;
        cast = setting ? lastOrder : null;
        readyAt = receipt.readyMs;
        cargo(mass(board.hold));
      } else {
        if (!setting) {
          const kg = landFish(store, units);
          if (!online) cargo(kg);
        }
        cast = setting ? now : null;
        readyAt = setting ? null : now + dryingMs;
      }
      if (previous !== null) hauled = { id: previous, at: utcNow(), units };
      notify(setting ? 'Nets out.' : 'Hauled ' + units + ' fresh fish.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Check the nets.');
    } finally {
      busy = false;
      publishGear();
    }
  }
  let drawnAnchor: ShipAnchor | undefined;
  function drawGear(utc: number, rebase: boolean) {
    const state = sim.authoritative();
    const bow = hull.lengthM / 2;
    const anchor: ShipAnchor | undefined = held
      ? {
          phase: 'holding',
          weighRemainingSec: 0,
          point: {
            x: state.pos.x + bow * Math.sin(state.headingRad),
            z: state.pos.z + bow * Math.cos(state.headingRad),
          },
        }
      : state.anchor;
    const next = anchor && { ...anchor, point: { x: anchor.point.x - origin.x, z: anchor.point.z - origin.z } };
    if (next && (rebase || !drawnAnchor || (next.phase === 'weighing' && drawnAnchor.phase !== 'weighing'))) {
      bower.order(drawnAnchor, next, timeSec, localWorld.elevationAt(next.point.x, next.point.z));
    }
    drawnAnchor = next;
    const pose = bower.update(next, timeSec, quality);
    audio.setAnchorSound('anchor-run', pose.runAge);
    audio.setAnchorSound('anchor-splash', pose.impactAge);
    audio.setAnchorSound('windlass', pose.weighAge);
    if (hauled && utc - hauled.at < 8000) {
      return {
        kind: 'haul' as const,
        id: hauled.id,
        elapsedSec: Math.max(0, utc - hauled.at) / 1000,
        soakSec: (hauled.at - hauled.id) / 1000,
        units: hauled.units,
        bout: false,
        cooling: true,
      };
    }
    return netState(cast, readyAt, utc);
  }
  const helm = new HelmKeyboard(
    window,
    (action) => {
      if (action === 'chart') ui.chart();
      if (action === 'escape') cancel();
      if (action === 'row') row();
      if (action === 'anchor') void anchor();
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
  function follow(stops: Vec2[], preserve = true) {
    if (following !== null || recovery) cancel();
    if (!preserve) paused = false;
    planner = new TackPlanner(bestUpwindAngle(hull), false, preserve && route ? planner.propulsion : 'auto');
    route = plotCourse(sim.authoritative().pos, stops);
    notify('');
    sendVoyage(stops);
  }
  async function plot(p: Vec2, append = false) {
    if (!live) {
      notify('Waiting for the shared sea.');
      return false;
    }
    if (anchored()) {
      notify('Weigh anchor before plotting a course.');
      return false;
    }
    const tail = append && following === null ? remainingStops(route).at(-1) : undefined;
    const from = tail ?? { ...sim.authoritative().pos };
    notify(plotting);
    const result = await navigation.plot(world, from, p);
    if (!result) return false;
    if ('error' in result) {
      notify(result.error);
      return false;
    }
    const pos = sim.authoritative().pos;
    const prefix = tail ? remainingStops(route) : [];
    if (prefix.length + result.stops.length > limits.maxStops) {
      notify('Too many waypoints. Remove a stop first.');
      return false;
    }
    if (
      !live ||
      (tail ? tail !== prefix.at(-1) : distance(pos, from) > 0 && !world.clearLeg(pos, result.stops[0]!, clearance))
    ) {
      notify('Ship position changed. Plot again.');
      return false;
    }
    follow([...prefix, ...result.stops], !!tail);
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
    (x, y, append) => {
      if (!ui.atHelm() || ui.covered()) return;
      const ray = scene.createPickingRay(x, y, Matrix.Identity(), rig.camera);
      const t = -ray.origin.y / ray.direction.y;
      if (t > 0 && t < 12000)
        void plot(
          {
            x: origin.x + ray.origin.x + ray.direction.x * t,
            z: origin.z + ray.origin.z + ray.direction.z * t,
          },
          append,
        );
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
          if (state === 'catching_up') joined = false;
          ui.joinStatus(
            state === 'catching_up' ? 'catching_up' : !joined && state === 'reconnecting' ? 'retrying' : null,
          );
          if (!joined && state === 'signed_out') ui.fail('Sign in to sail the shared Mediterranean.');
          if (!joined && state === 'stopped') ui.fail('Unable to join the shared sea. Reload to reconnect.');
        },
        onGuestVoyageEnded: (end) => ui.fail(`Guest voyage ended. ${end.message}`),
        town() {
          if (!dockedTown || !walking) return;
          const path = walkRoute(confirmed, { x: walking.x, z: walking.z }).slice(0, 24);
          return { port: dockedTown, heading: facing, look: outfit, path };
        },
        onTown(own, entries) {
          if (!dockedTown || own?.port !== dockedTown) return;
          confirmed = own;
          ui.visitors(entries.filter((e) => e.town?.port === dockedTown));
        },
        onSea(sea, at) {
          dispatch(sea.merchants, at);
          syncGear(sea, at);
        },
        onJoin(plan, current) {
          epoch = plan.epoch;
          const { x, z, h, v } = current;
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
          if (route && (paused || planner.propulsion === 'manual') && from !== 'join') return;
          if (from === 'join') away = multiplayer.awayNote(report);
          const ahead = report ? report.waypoints.slice(report.currentIndex) : [];
          if (report?.status === 'sailing' && ahead.length) {
            // Several marks may have passed while rendering was suspended.
            if (!sameStops(remainingStops(route), ahead)) {
              planner = new TackPlanner(bestUpwindAngle(hull));
              course = null;
              route = plotCourse(sim.authoritative().pos, ahead);
              notify(message);
            }
          } else if (report?.status === 'stopped' && ahead.length) {
            clearCourse();
            route = plotCourse(sim.authoritative().pos, ahead);
            paused = true;
            helm.sails = 'furled';
            sim.setRowing(false);
            notify('Voyage stopped short. Check the course before resuming.');
          } else if (report?.status === 'arrived' || report?.status === 'stopped') {
            clearCourse();
            helm.sails = 'furled';
            sim.setRowing(false);
            notify(report.status === 'arrived' ? 'At destination' : 'Voyage stopped short. Plot a new waypoint.');
          }
          voyage =
            report && report.status !== 'cancelled'
              ? { status: report.status, remainingSeconds: report.remainingSeconds }
              : null;
          republish();
        },
        onError(error) {
          if (error.request !== 'voyage' || voyage?.status !== 'saving') return;
          if (error.status < 400 || error.status >= 500 || error.status === 429 || error.status === 408) return;
          if (error.code === 'lease_expired' || error.code === 'not_joined') return;
          // A refused replacement leaves the old voyage sailing. Give the local pilot control.
          handover();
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
        holdingCourse: () => paused && voyage?.status === 'stopped',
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
          held,
          ...(route && !paused && following === null ? { stopAt: activeLeg(route).stop } : {}),
        }),
      })
    : null;
  const utcNow = () => session?.serverNowMs() ?? Date.now();
  let nextSun = 0;
  function setQuality(q: QualityPreset) {
    if (q !== quality) {
      quality = q;
      merchants.setQuality(q);
    }
    engine.setHardwareScalingLevel(q === 'low' ? 1.5 : q === 'medium' ? 1 : 1 / Math.min(2, devicePixelRatio));
    rig.setDeckView(ship.spec, q);
    buoyancy.setQuality?.(q);
    for (const s of [environment, ocean, ship, session, groundFish]) s?.setQuality(q);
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
    // Resolve a sleeping pilot's arrival before steering from the previous frame's position.
    if (live && route && !paused && following === null) {
      const arrived = session?.reachedStop(activeLeg(route).stop);
      if (arrived) {
        const pos = { x: arrived.x, z: arrived.z };
        if (distance(sim.authoritative().pos, pos) > movement.ownerSnapM) forceSnap = true;
        sim.reset({ ...sim.authoritative(), pos, headingRad: arrived.h, speedMs: 0, yawRateRadS: 0 });
        route = nextLeg(route);
        course = null;
        if (route) {
          planner = new TackPlanner(bestUpwindAngle(hull), false, planner.propulsion);
          notify('');
        } else {
          clearCourse();
          helm.sails = 'furled';
          sim.setRowing(false);
          notify('At destination');
        }
      }
    }
    const lifting = weighing();
    if (live && !held && (online || !walking))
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
        } else if (route && !paused) {
          const leg = activeLeg(route);
          const cmd = planner.sailLeg({ ...before, sails: helm.sails }, leg.stop, cond, timeSec, leg.final);
          // Only a voyage report can advance or finish a server-controlled course.
          if (!session?.voyageActive && cmd.arrived && !leg.final) {
            // As in the island lab: a fresh tack plan for each leg, keeping the sail plan.
            route = nextLeg(route);
            planner = new TackPlanner(bestUpwindAngle(hull), false, planner.propulsion);
            input = cmd.rudder;
            rowing = cmd.rowing;
            course = cmd.courseRad;
            helm.sails = cmd.sails;
          } else if (!session?.voyageActive && (cmd.unreachable || cmd.arrived)) {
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
    if (lifting && !weighing()) notify('Anchor weighed.');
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
    const apparent = apparentWind(sailingWind(wind), m.headingRad, m.speedMs);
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
    const utc = utcNow();
    const nets = drawGear(utc, rebase);
    net.update(ctx, quality, m.headingRad, nets);
    audio.setNetSound('net-haul', nets.kind === 'haul' ? nets.elapsedSec - 2.8 : null);
    ship.updateRig(ctx, {
      netSide: net.workingSide(),
      weighRemainingSec: m.anchor?.phase === 'weighing' ? m.anchor.weighRemainingSec : undefined,
      damageFraction: 0,
      skipper,
      rowing: m.rowing,
      rudder,
      reducedMotion,
      apparentWindRelRad: apparent.relRad,
      apparentWindSpeedMs: apparent.speedMs,
      flagWind: apparentWind(wind, m.headingRad, m.speedMs),
      sails: m.sails,
      sailFill: m.sailFill,
      speedMs: m.speedMs,
      lightsOn: environment.isDark,
    });
    session?.update(ctx, wind, environment.isDark, ui.covered() ? 'off' : ui.nameplates());
    audio.setNetSound('net-splash', nets.kind === 'out' ? nets.elapsedSec - 0.4 : null);
    if (!online && (rebase || now >= nextFleet)) {
      nextFleet = now + 3000;
      dispatch(soloTraffic(m.pos, utc), utc);
    }
    const traffic = lanes.map((lane) => trafficSample(lane, origin, utc));
    merchants.update(ctx, traffic, wind, environment.isDark, ui.covered() || ui.hidden() ? 'off' : ui.nameplates());
    ocean.update(ctx, wake);
    if (rebase || now - lastHud > 200) {
      const mark = ui.hidden() ? null : target();
      waypoint.update(local, mark && { x: mark.x - origin.x, z: mark.z - origin.z }, timeSec, harbours);
    }
    const groundMs = cast ?? utc;
    const today = Math.floor(groundMs / 86400000);
    if (rebase || today !== fishDay) {
      fishDay = today;
      groundFish.setGrounds(nearbyFishGrounds(origin, groundMs));
    }
    if (!ui.covered()) {
      groundFish.update(ctx, (((utc % 86400000) + 86400000) % 86400000) / 1000);
      scene.render();
    }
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
            passage: traffic.find((s) => s.actorId === c.actorId)?.passage,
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
          utcMs: utc,
          ...gearReading(m.pos, utc),
          contacts,
          following,
          recovering: !!recovery,
          canRecover: !recovery && !anchored() && m.speedMs < 0.8 && world.signedDistance(m.pos.x, m.pos.z) > -95,
          phase: skyPhase(sun.elevationDeg),
          seaState,
          loadFraction,
          epoch,
          pos: m.pos,
          headingRad: m.headingRad,
          speed: msToKnots(m.speedMs),
          sails: helm.sails,
          rowing: sweepsOrdered(m.rowing),
          paused,
          manual: planner.propulsion === 'manual',
          rowingPhase: m.rowing?.phase ?? 'stowed',
          windFromRad: wind.fromRad,
          windSpeedMs: wind.speedMs,
          sailingWindMs: sailingWindMs(wind.speedMs),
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
      utcMs: hud?.utcMs ?? 0,
      merchants: contacts
        .filter((c) => c.kind === 'NPC')
        .map(({ id, x, z, speed, name }) => ({ id, x, z, speed, name })),
      arrow: { ...arrow, ring: shift(arrow.ring) },
      groundFish: groundFish.inspect(),
    };
  }
  (window as unknown as { __maestrale?: { inspect(): SailingInspection } }).__maestrale = { inspect };
  return {
    utcNow,
    recover,
    escort,
    dress(look: CaptainLook) {
      outfit = look;
      skipper = resolveLook(look);
    },
    visit(port?: string) {
      dockedTown = port;
      confirmed = berth;
      walking = port ? berth : null;
      facing = 0;
      ui.visitors([]);
    },
    walk(pos: Vec2, heading = 0) {
      walking = pos;
      facing = heading % (Math.PI * 2);
    },
    moor() {
      cancel();
      helm.buttonRudder = 0;
      const state = sim.authoritative();
      sim.reset({ ...state, speedMs: 0, yawRateRadS: 0, anchor: undefined });
    },
    plot,
    pause,
    automatic,
    edit,
    abortPlot() {
      if (message === plotting) {
        navigation.cancel();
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
    fish,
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
      bower.dispose();
      net.dispose();
      groundFish.dispose();
      audio.dispose();
      ship.dispose();
      ocean.dispose();
      environment.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
