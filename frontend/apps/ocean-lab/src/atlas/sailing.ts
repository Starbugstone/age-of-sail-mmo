import { fishingActorBase } from '../multiplayer/rosterView';
import { fishingSample, nearbyFishingTrips } from './fishingBoats';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import '@babylonjs/core/Culling/ray';
import './shaders';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { RenderingGroup } from '@babylonjs/core/Rendering/renderingGroup';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import {
  knotsToMs,
  msToKnots,
  STOWED_SWEEPS,
  sweepsOrdered,
  type QualityPreset,
  type Vec2,
  type WorldQuery,
  type FrameContext,
  type SailPlan,
  type ShipRowing,
  type ShipAnchor,
  type SkyObservation,
  type ShipPose,
  type CrewInspection,
} from '@aos/contracts';
import type {
  SeaState,
  RosterEntry,
  KrakenOrder,
  KrakenReport,
  KrakenReceipt,
  MovementPlan,
  Duel,
  HullCondition,
} from '@aos/net-sync';
import { heldMotion, sharedSea } from './onlineKraken/scene';
import { soloKraken } from './soloKraken';
import { duelScene } from './duel/scene';
import { PatrolFleet } from './duel/patrol';
import { createSeaAudio, type SeaAudio } from '@aos/audio';
import { createEnvironment, createOcean, createBuoyancy, SurfacePulses } from '@aos/ocean';
import type { CelestialState } from '@aos/ocean';
import {
  FIXED_STEP_SEC,
  LocalShipSimulator,
  stoppingDistanceM,
  apparentWind,
  sailingWind,
  windHeel,
  stepShip,
  shallowest,
  currentDraft,
} from '@aos/sailing-model';
import { HelmFeel } from './helmFeel';
import { frameMoment } from './seaFraming';
import { createBower, createFishingNet, netPose, turnHelm, waitForShipDraw, type NetInspection } from '@aos/ships';
import { createWildlife, type GroundFishState, type WildlifeInspection } from '@aos/wildlife-view';
import { decodeOffThread } from '../assetLoading';
import { loadLabShip } from '../modelAssets';
import { CameraRig, cameraFollowsHeading } from '../cameraRig';
import { adjacentSailPlan, HelmKeyboard } from '../input';
import { bindWaterInput } from '../waterInput';
import { bestUpwindAngle, polarNoGoHalfAngle, TackPlanner } from '../autopilot';
import { loadMultiplayer } from '../mode';
import { passNews } from './captainLog/serverLog';
import type { NameplateFilter } from '../multiplayer/nameplates';
import type { Marked, SeaMark } from './story/seaMark';
import type { StoryScene } from './story/scenes/storyScene';
import type { Tale } from './story/tale';
import type { QuestMark } from './quest/questMark';
import { turnOut } from './story/turnOut';
import { onDemand } from './later';
import { WorldWaypoint, type WorldWaypointInfo } from '../worldWaypoint';
import limits from '@shared/data/sailing/navigation.json';
import movement from '@shared/data/sailing/movement.json';
import type { VoyageRoute } from '../route';
import { activeLeg, editedPicks, nextLeg, plotCourse, remainingStops, sameStops } from './course';
import { loadCoast, bounds, inChart, spawn, ports, distance, nearestPort } from './geography';
import { RemoteFleet, type RemoteSample } from '../multiplayer/remoteFleet';
import { MerchantPilots, alongside, fendOff, soloContact, spaceFleet } from './shipContacts';
import { clearingOrder, escapeCourse, handOrder, roomToSail } from './recovery';
import { nearbyContacts, soloTraffic, validMerchant, trafficSample, escortMark, type Contact } from './traffic';
import { Navigator } from './navigator';
import { clearDeparture, editCourse } from './navigation';
import { createCoastline, terrainWorker } from './coastline';
import type { Trouble } from './crisis/crisisRules';
import { PortNameplates } from './portNameplates';
import { catches } from './fishCatch';
import { fishingOrder, orderAnchor } from './harbour';
import {
  TROLL_MIN_SPEED_KN,
  anchorElevation,
  catchSize,
  dryingMs,
  feedingBout,
  groundAt,
  isLampOpen,
  nearbyFishGrounds,
  nearestBank,
  nearestOffshoreGround,
  netState,
  seaBasinAt,
  type Bank,
  type BankWithRange,
} from './fishing';
import {
  createSeaSightings,
  gullsOverNets,
  mediterraneanWildlifeEvents,
  wildlifeConditions,
  type SeaSighting,
  type WildlifeNotice,
} from './medWildlife';
import {
  asleep,
  creaturesPercent,
  darkBelowDeg,
  emptyCompany,
  handsOf,
  haul,
  lookoutHands,
  makeSail,
  spaceKg,
  workedHull,
  type Company,
} from './company/companyRules';
import { readSoloCompany } from './company/soloCompany';
import { createSeaFinds } from './seaFinds';
import { createSeaSound } from './seaSound';
import { forgetCourse } from './courseMemory';
import { landFish, mass, savedCargoKg, cargoCapacityKg } from './markets';
import { gunPairs, armamentKg } from './armament';
import { fittedBrig, savedRefits, type Refit } from './shipyard';
import { maxHull, observeHull } from './repairs';
import type { SoloStore } from './soloStore';

import { resolveLook, starterLook, type CaptainLook } from '../port/appearance';
import { berth, townSound, walkRoute } from '../port/paths';
import { districtFor, type District } from '../port/district';
import { coordinates, sunlight, skyPhase } from './sun';
import type { Passage } from './arrival';
import type { CaptureShot } from './captureShot';
import { pixelSize, ResolutionPacer } from './resolution';
import type { CaptureControl } from './capture';
import type { BattleReading } from './kraken/battle';
import type { KrakenInspection } from './kraken';
import type { RangeReading } from './gunnery/drill';
import type { Practice } from './gunnery/practice';

export interface Reading extends Passage {
  /** Cargo aboard, beside guns and the officers' gear. */
  laden: boolean | undefined;
  condition?: HullCondition;
  /** Observed sky over the ship; absent while the sky follows the sea state. */
  sky?: SkyObservation;
  contacts: Contact[];
  following: number | null;
  canRecover: boolean;
  recovering: boolean;
  phase: string;
  epoch?: number;
  sails: SailPlan;
  rowing: boolean;
  /** The captain asked to see through his own eyes. */
  captainView: boolean;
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
  /** The stops the captain chose, among `legs` or already passed (course.ts, isChosen). */
  picks?: readonly Vec2[];
  message: string;
  ready: boolean;
  nearby: ReturnType<typeof nearestPort>;
  range: number;
  seaBasin: string;
  bank: BankWithRange;
  offshoreBank: BankWithRange;
  activeGround: Bank | null;
  fishBout: boolean;
  fishHint: string;
  /** The nets could go out here now if she lay still. */
  fishOnceStopped?: boolean;
  utcMs: number;
  canFish: boolean;
  netsOut: boolean;
  netLabel: string;
  wildlifeNotice: WildlifeNotice | null;
  sightings: readonly SeaSighting[];
  paused: boolean;
  manual: boolean;
  anchored: boolean;
  weighing: boolean;
  /**
   * Online only: the voyage the server sails for this ship, which carries on while offline.
   * remainingSeconds times its last stop.
   */
  voyage: { offlineRefusal?: string; status: string; remainingSeconds: number | null } | null;
  /** "While you were away" note, until dismissed. */
  awayNote: string | null;
}
interface Callbacks {
  graphics(renderer: string): QualityPreset;
  /** Automatic graphics may soften the 3D view to keep the frame rate. */
  adaptive?(): boolean;
  bindAudio(audio: SeaAudio): void;
  readonly audioRunning?: (running: boolean) => void;
  report(value: Reading): void;
  standing(value: unknown, toll?: unknown): void;
  /** The captain's log wants the server's lookout on the next poll. */
  look?(): boolean;
  /** Which state of the town crisis the page holds, on the polls that should bring a newer one (crisis/useCrisis.ts). */
  crisis?(): string | undefined;
  /** The town in trouble, as the coast draws it. */
  trouble?(): Trouble | undefined;
  /** Whether there is any cargo in the captain's hold, once that is known. */
  laden?(): boolean | undefined;
  /** Without it a solo voyage meets no Kraken. */
  kraken?(report: KrakenReport | undefined, at: number, plan: MovementPlan): void;
  krakenPlan?(plan: MovementPlan): void;
  duel?(duel: Duel | undefined, at: number, plan: MovementPlan, opponent?: MovementPlan): void;
  duelPlan?(plan: MovementPlan): void;
  duelImpact?(duelId: number, seq: number, dueMs: number): void;
  visitors(players: RosterEntry[]): void;
  course(legs: readonly Vec2[], message: string, picks: readonly Vec2[]): void;
  chart(): void;
  selectShip(id: number): void;
  atHelm(): boolean;
  /** The captain's view is offered: he has the helm and no fight is on the page. */
  lookOut(): boolean;
  covered(): boolean;
  /** What the captain has open that the camera may turn to: the quay alongside, a ship's card. */
  looking?(): { quay?: Vec2; ship?: number };
  /** Where a story waits on the water. */
  storyMark?(): Marked | undefined;
  /** What a story has put on the water. */
  tale?(): Tale | undefined;
  /** The towns where somebody waits for the captain. */
  questPorts?: () => ReadonlyMap<string, QuestMark>;
  /** The player hid the HUD: keep the sea clear of navigation aids too. */
  hidden(): boolean;
  fail(message: string): void;
  joinStatus(status: 'retrying' | 'catching_up' | null): void;
  /** Whether the shared sea answers now. */
  seaLive?(live: boolean): void;
  /** "Names over ships" on the shared sea, or 'off' while the HUD is hidden. */
  nameplates(): NameplateFilter;
  /** A few words under the name of a fort, light or monastery, such as "short of grain". */
  placeNote?: (id: string) => string;
}

const saveKey = 'maestrale.mediterranean.solo.v1';
const sightingsKey = 'maestrale.mediterranean.sightings.v1';
const stockHull = fittedBrig([]);
const hullId = stockHull.id;
/** In-world course arrows reach this far ahead; the label then points the way to a farther mark. */
const ARROW_REACH_M = 1500;
/** Read-only state for verification recipes (`window.__maestrale.inspect()`). */
export interface SailingInspection {
  celestial: { catalogueStars: number; state: CelestialState | null };
  pos: Vec2;
  headingRad: number;
  speedKn: number;
  target: Vec2 | null;
  legs: Vec2[];
  fishingBoats: ReturnType<RemoteFleet['inspect']>;
  merchants: Pick<Contact, 'id' | 'x' | 'z' | 'speed' | 'name' | 'hullId' | 'passage'>[];
  utcMs: number;
  seaBasin: string;
  activeGround: { id: string; name: string; kind: string; radiusM: number; bout: boolean } | null;
  net: NetInspection;
  crew: CrewInspection;
  damageFraction: number;
  /** What the last frame showed of the captain's orders, to time how soon each is answered. */
  felt: {
    sails: SailPlan;
    rudder: number;
    rollRad: number;
    viewRad: number;
    viewM: number;
    captainView: boolean;
    fromHelmM: number;
  };
  arrow: WorldWaypointInfo;
  groundFish: readonly Readonly<GroundFishState>[];
  wildlife: WildlifeInspection;
  finds: ReturnType<ReturnType<typeof createSeaFinds>['inspect']>;
  /** The scene of the story on the water, when it is drawn. */
  tale: ReturnType<StoryScene['inspect']>;
  kraken: KrakenInspection | null;
  battle: BattleReading | null;
  gunnery: RangeReading | null;
  sightings: readonly SeaSighting[];
}
const harbours = ports.map((p) => ({ name: p.town.name, pos: p.town.approach }));
const noGoHalfAngleRad = polarNoGoHalfAngle(stockHull.polar);
function navigable(world: WorldQuery, pos: Vec2, headingRad: number) {
  return (
    Number.isFinite(pos.x) &&
    Number.isFinite(pos.z) &&
    Number.isFinite(headingRad) &&
    inChart(pos.x, pos.z) &&
    shallowest(world, stockHull, pos, headingRad).depth >= currentDraft(stockHull, 0)
  );
}
function startPosition(online: boolean, world: WorldQuery, store: SoloStore) {
  if (online) return spawn;
  const url = new URL(location.href);
  const port = ports.find((p) => p.town.id === url.searchParams.get('port'));
  if (port) {
    url.searchParams.delete('port');
    history.replaceState(null, '', url);
    forgetCourse(store);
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
/** `shot`: a dev-server review capture (captureShot.ts); always null online and in builds. */
export async function sail(
  canvas: HTMLCanvasElement,
  online: boolean,
  ui: Callbacks,
  store: SoloStore,
  voyages = online,
  requested: CaptureShot | null = null,
  practice?: Practice,
) {
  if (practice && (online || voyages)) throw Error('Practice requires a separate local voyage.');
  // A constant null in a build, so the bundler drops every capture branch below.
  const shot = import.meta.env.DEV && !online ? requested : null;
  const setup = practice?.scene ?? shot;
  const terrain = terrainWorker((text) => ui.fail(text));
  const world = await loadCoast();
  if (setup && !navigable(world, setup.pos, setup.headingRad))
    throw new Error(`Capture shot refused: the brig cannot float at ${setup.pos.x},${setup.pos.z}.`);
  const start = setup ? { pos: { ...setup.pos }, headingRad: setup.headingRad } : startPosition(online, world, store);
  let refits: Refit[] = online ? [] : (practice?.refits ?? savedRefits(store));
  let company = online ? emptyCompany : readSoloCompany(store);
  let hands = 0;
  let hull = fittedBrig(refits);
  let condition: HullCondition | undefined;
  function survey(next: HullCondition) {
    if (voyages) condition = observeHull(hull.id, condition, next);
  }
  function refit(installed: readonly Refit[]) {
    // A sync already in flight can predate the purchase. Refits are permanent.
    if (installed.every((id) => refits.includes(id))) return;
    refits = [...new Set([...refits, ...installed])];
    hull = workedHull(fittedBrig(refits), hands);
    ship.setGunPairs(gunPairs(refits));
  }
  let epoch: number | undefined;
  let skipper = resolveLook(starterLook);
  let walking: Vec2 | null = null;
  let dockedTown: string | undefined;
  let streets: District | undefined;
  let confirmed: Vec2 = berth;
  let facing = 0;
  let outfit = starterLook;
  let loadFraction = 0;
  let cargoKg = 0;
  // The server sails a guest's ship with an empty hold and no officers. Only their eyes are the page's own.
  const sharedGuest = online && !voyages;
  /** The officers at work changed. Online the server says so; solo this page works it out. */
  function crew(next: number) {
    if (next === hands) return;
    hands = next;
    hull = workedHull(fittedBrig(refits), hands);
  }
  function cargo(kg: number) {
    cargoKg = kg;
    const aboard = kg + armamentKg(refits) + spaceKg(company);
    if (!sharedGuest) loadFraction = Number.isFinite(kg) ? Math.max(0, Math.min(1, aboard / cargoCapacityKg)) : 0;
    const work = handsOf(company, Math.round(1000 * loadFraction)) | (hands & asleep);
    if (!voyages) crew(sharedGuest ? work & lookoutHands : work);
  }
  if (!online) cargo(savedCargoKg(store));
  const sim = new LocalShipSimulator({
    ...start,
    speedMs: setup?.speedMs ?? 0,
    yawRateRadS: 0,
    sails: setup?.sails ?? 'furled',
    sailFill: setup?.speedMs ? 1 : 0,
    grounded: false,
  });
  const engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, false);
  if (engine.webGLVersion < 2) throw new Error('Sailing requires WebGL 2.');
  decodeOffThread(engine);
  let quality = ui.graphics(engine.getGlInfo().renderer || '');
  const scene = new Scene(engine);
  // The helm reads the pointer itself.
  scene.detachControl();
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
  rig.zoom = setup?.zoom ?? 0.19;
  rig.orbitOffset = setup?.orbitRad ?? 0.14;
  scene.activeCamera = rig.camera;
  let sunUtc = setup?.utcMs ?? Date.now();
  let sun = sunlight(sunUtc, start.pos);
  const environment = createEnvironment(scene, {
    onError: (error: Error) => {
      console.warn('Sky unavailable', error);
      notify('The night sky could not load. You can keep sailing; reload to retry.');
    },
    sun,
    initial: {
      wind: { fromRad: setup?.windFromRad ?? start.headingRad + 1.7, speedMs: setup?.windSpeedMs ?? 6.5 },
      seaState: setup?.sea ?? 'breeze',
      timeOfDayHours: sun.hour,
    },
  });
  const sighting =
    practice?.kind === 'kraken' ||
    practice?.kind === 'sighting' ||
    (!practice && import.meta.env.DEV && shot !== null && new URLSearchParams(location.search).get('kraken') === '1');
  const pulses = sighting ? new SurfacePulses() : undefined;
  const soloHunts = !online && !practice && !shot && !!ui.kraken;
  const sharedPulses = ((online && voyages) || soloHunts) && !sighting ? new SurfacePulses() : undefined;
  const ocean = createOcean(scene, { environment, pulses: pulses ?? sharedPulses, deferSurge: !!sharedPulses });
  const place = coordinates(start.pos);
  ocean.setSeaPlace(place.lat, place.lon);
  const coast = createCoastline(
    scene,
    terrain,
    ocean,
    origin,
    (text) => ui.fail(text),
    environment,
    quality,
    () => ui.trouble?.(),
  );
  if (!online) coast.update(start.pos);
  const assetBaseUrl = import.meta.env.BASE_URL + 'assets/';
  const ship = await loadLabShip(scene, { id: hullId, assetBaseUrl, quality, sweepWater: ocean.sampler });
  const audio = createSeaAudio({
    assetBaseUrl: assetBaseUrl + 'audio/',
    onRunningChange: ui.audioRunning,
    primeGuns: practice?.kind === 'guns' || practice?.kind === 'kraken',
    kraken: sighting,
  });
  ui.bindAudio(audio);
  const encounter = sharedPulses
    ? sharedSea({
        scene,
        ship,
        ocean,
        audio,
        rig,
        origin,
        assetBaseUrl,
        pulses: sharedPulses,
        quality: () => quality,
        sun: () => sun,
        motion: () => sim.authoritative(),
      })
    : undefined;
  const solo =
    soloHunts && encounter
      ? soloKraken({
          store,
          refitted: refit,
          motion: () => sim.authoritative(),
          report: (report, at, plan) => ui.kraken?.(report, at, plan),
          stage: (report, at) => encounter.sync(report, at),
          cargo: () => cargo(savedCargoKg(store)),
          place: savePlace,
          say: notify,
        })
      : undefined;
  let grippedUntil = 0;
  let inHunt = false;
  const duel: ReturnType<typeof duelScene> | undefined =
    online && voyages
      ? duelScene(
          {
            scene,
            ship,
            sampler: ocean.sampler,
            audio,
            origin,
            peer: (id) => (id < 0 ? merchants.visual(id) : session?.visual(id)),
            impact: (duelId, seq, dueMs) => ui.duelImpact?.(duelId, seq, dueMs),
          },
          rig,
        )
      : undefined;
  const inBattle = () => inHunt || !!duel?.active();
  const fight =
    practice?.kind === 'kraken'
      ? (await import('./kraken/fight')).createFight(
          scene,
          ship,
          ocean.sampler,
          audio,
          rig,
          origin,
          sim.authoritative(),
        )
      : null;
  const kraken = pulses
    ? await (
        await import('./kraken')
      ).createKraken(scene, {
        assetBaseUrl,
        sampler: ocean.sampler,
        pulses,
        battle: fight?.battle,
        deck: () => fight?.deck(),
        sun: () => sun,
        quality,
        origin,
        start,
        onImpact: (kind, pace, strength) => audio.impact(kind, pace, strength),
      })
    : null;
  ship.setGunPairs(gunPairs(refits));
  const bower = createBower(ship, ocean.sampler);
  const net = createFishingNet(ship, ocean.sampler);
  const buoyancy = createBuoyancy(ship.spec, ocean.sampler, hull, localWorld);
  const waterHeightsM: number[] = [];
  const gunnery =
    practice?.kind === 'guns'
      ? (await import('./gunnery/range')).createRange(scene, ship, ocean.sampler, audio, rig, practice.marker)
      : null;
  const listeners = new AbortController();
  if (!practice) {
    const unlock = () => audio.start();
    for (const name of ['keydown', 'pointerdown'])
      window.addEventListener(name, unlock, { once: true, signal: listeners.signal });
  }
  function order(mesh: AbstractMesh) {
    if (mesh === ocean.surface) return 4;
    if (mesh === environment.dome) return 2;
    // The mirror copies the frame before the ship is drawn, so she is not in it twice.
    if (mesh.isDescendantOf(ship.root)) return ocean.mirrorsWorld ? 3 : 0;
    // Crags and houses hide part of the hillside, which costs the most to shade.
    return coast.isHillside(mesh) ? 1.5 : 1;
  }
  scene.setRenderingOrder(
    0,
    (a, b) => order(a.getMesh()) - order(b.getMesh()) || RenderingGroup.PainterSortCompare(a, b),
  );
  ocean.setFocusShip(ship.root, environment.key);
  let local = { x: 0, z: 0 };
  const wildlife = createWildlife(scene, {
    sampler: ocean.sampler,
    world: localWorld,
    quality,
    ship: () => ({ pos: local, headingRad: sim.current().headingRad, speedMs: sim.current().speedMs, hull: ship.spec }),
    environment: () => environment.environment,
    churn: (slot, x, z, radiusM, strength) => ocean.setChurn?.(slot, x, z, radiusM, strength),
    assets: { baseUrl: assetBaseUrl + 'wildlife/' },
    fixture: false,
  });
  const seaSound = createSeaSound(audio, wildlife);
  const finds = createSeaFinds(scene, ocean.sampler, world, origin);
  let initialSightings: SeaSighting[] = [];
  if (!online) {
    try {
      const parsed = JSON.parse(store.getItem(sightingsKey) ?? '[]') as unknown;
      if (Array.isArray(parsed)) initialSightings = parsed as SeaSighting[];
    } catch {
      /* Ignore unreadable sightings cache. */
    }
  }
  const sightings = createSeaSightings(initialSightings);
  let fishDay = -1;
  let fishAnchor = { x: Infinity, z: Infinity };
  let wildlifeTick = -Infinity;
  let wildlifePos = { x: Infinity, z: Infinity };
  const wake = {
    get pose() {
      return ship.pose;
    },
    position: () => local,
    headingRad: () => sim.current().headingRad + (ship.pose?.waveYawRad ?? 0),
    speedMs: () => sim.current().speedMs,
    lengthM: ship.spec.lengthM,
    beamM: ship.spec.beamM,
  };
  ocean.addWakeSource(wake);
  const waypoint = new WorldWaypoint(scene, canvas, localWorld, ocean, ARROW_REACH_M);
  let seaMark: SeaMark | undefined;
  let scenery: StoryScene | undefined;
  const loadScenery = onDemand(async () => {
    const { createStoryScene } = await import('./story/scenes/storyScene');
    if (listeners.signal.aborted) return;
    scenery = createStoryScene({ scene, ocean, sampler: ocean.sampler, assetBaseUrl, quality: () => quality });
  });
  /** The sign and the scenes load with the first story that waits. */
  const loadSign = onDemand(async () => {
    const { SeaMark } = await import('./story/seaMark');
    if (!listeners.signal.aborted) seaMark = new SeaMark(scene, canvas);
  });
  let dress = '';
  const portNames = new PortNameplates(scene, canvas, ui.placeNote, ui.questPorts);
  // Leave the compass and the warning line clear in both fleet layers,
  // including a wrapped status on short phones. No per-frame layout reads.
  const labelInset = (width: number) =>
    duel?.active()
      ? (width < 936 ? 84 : 114) + (duel.opponentId && duel.opponentId < 0 ? 20 : 0)
      : inHunt
        ? width < 936
          ? 112
          : 144
        : 0;
  const merchants = new RemoteFleet({
    labelInset,
    scene,
    canvas,
    ocean,
    sampler: ocean.sampler,
    world: localWorld,
    quality: 'low',
    assetBaseUrl,
  });
  let lanes: ReturnType<typeof soloTraffic> = [];
  const lookouts = new MerchantPilots(world);
  const patrol = new PatrolFleet();
  let sharedShips: RemoteSample[] = [];
  let contactUntil = 0;
  function localShip<T extends RemoteSample>(shown: T) {
    return { ...shown, x: shown.x - origin.x, z: shown.z - origin.z };
  }
  let nextFleet = 0;
  let fishers: ReturnType<typeof nearbyFishingTrips> = [];
  let netPlans: Parameters<typeof nearbyFishingTrips>[2] = online ? [] : undefined;
  let nextNets = 0;
  function reconcileFleet(now: number) {
    merchants.reconcile([
      ...patrol.wanted,
      ...lanes.map((lane) => trafficSample(lane, origin, now)),
      ...fishers.map((plan) => fishingSample(plan, now)),
    ]);
  }
  function dispatch(plans: typeof lanes, now: number) {
    lanes = plans.filter(validMerchant);
    reconcileFleet(now);
  }
  let contacts: Contact[] = [],
    following: number | null = null,
    nextEscort = 0;
  let recovery: { heading: number; until: number; start: Vec2; metres: number } | undefined;
  /** Where the captain's own hand ended a row clear: until she has room, the pilot may not call the leg blocked. */
  let unclear: Vec2 | undefined;
  /** Where the crew last rowed her clear for the pilot. If that did not help, the course is blocked. */
  let castOff: Vec2 | undefined;
  let paused = false;
  let picks: readonly Vec2[] = [];
  let route: VoyageRoute | null = null,
    course: number | null = null,
    planner = new TackPlanner(bestUpwindAngle(hull));
  let ready = false,
    live = !online,
    /** Out of touch after joining: orders wait in the session until the server answers. */
    reconnecting = false,
    joined = !online,
    /** The session had ended before the first join. */
    barred = false,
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
        (hud = {
          ...hud,
          paused,
          voyage,
          awayNote: away,
          target: target(),
          legs: remainingStops(route),
          picks,
          message,
        }),
      );
  }
  /** Forget the local course only; a server voyage keeps sailing. */
  function clearCourse() {
    paused = false;
    unclear = undefined;
    route = null;
    course = null;
    message = '';
  }
  /** The captain takes the helm back: the server voyage ends too. */
  function cancel() {
    if (!duel?.active() && (recovery || following !== null)) {
      helm.sails = 'furled';
      sim.setRowing(false);
    }
    recovery = undefined;
    following = null;
    navigation.cancel();
    clearCourse();
    if (!duel?.active() && (session?.voyageActive || voyage?.status === 'stopped')) session?.cancelVoyage();
    voyage = null;
    answer();
  }
  /** Online, the course becomes a voyage the server sails even after this tab closes. */
  function sendVoyage(stops: readonly Vec2[]) {
    if (inBattle() || !session || !multiplayer || !voyages || paused || planner.propulsion === 'manual') return;
    voyage = { status: 'saving', remainingSeconds: null };
    session.setVoyage(multiplayer.voyageStops(stops), 'full');
    republish();
  }
  function recover() {
    if (!live || !ui.atHelm()) return;
    const state = sim.authoritative();
    if (anchored()) {
      notify('Weigh anchor before rowing clear.');
      return;
    }
    // With a course under the captain's own trim, the pilot takes her out and sails on.
    if (!online && route && !paused && following === null) {
      castOff = undefined;
      automatic();
      return;
    }
    const exit = escapeCourse(world, state.pos, state.headingRad);
    cancel();
    helm.sails = 'furled';
    sim.setRowing(false);
    if (!exit) {
      notify('No clear exit. Turn with the sails furled and try again.');
      return;
    }
    recovery = { ...exit, start: { ...state.pos }, until: timeSec + 60 };
    course = exit.heading;
    notify('Turning away from shore…');
  }
  /** Too close to a quay for the pilot to turn her: she is rowed clear first and keeps her course. */
  function rowClearFirst({ pos, headingRad }: { pos: Vec2; headingRad: number }) {
    if (following !== null || world.signedDistance(pos.x, pos.z) <= -movement.channelShoreM) return false;
    if (castOff && distance(castOff, pos) < 500) return false;
    const exit = escapeCourse(world, pos, headingRad);
    if (!exit) return false;
    castOff = { ...pos };
    recovery = { ...exit, start: castOff, until: timeSec + 90 };
    return true;
  }
  function escort(id: number) {
    if (duel?.active()) return notify('Keep the helm during the fight.');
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
      if (!clearDeparture(world, sim.authoritative().pos, activeLeg(route).stop))
        return notify('Coast blocks this leg. Edit the course.');
      paused = false;
      automatic();
      return;
    }
    paused = true;
    // As after a sail or oar order: on resuming, the crew may row her clear again from here.
    if (recovery) castOff = undefined;
    recovery = undefined;
    course = null;
    handover();
    helm.sails = 'furled';
    sim.setRowing(false);
    // At once: a join that answers before the next frame would set the voyage's sails again.
    session?.steer();
    notify('Course paused.');
  }
  function automatic() {
    if (!route || paused) return;
    unclear = undefined;
    planner = new TackPlanner(bestUpwindAngle(hull));
    notify('');
    sendVoyage(remainingStops(route));
  }
  function manual() {
    const order = handOrder(sim.authoritative(), !!recovery, !!route);
    if (order.endsCourse) cancel();
    else if (recovery) {
      unclear = recovery.start;
      recovery = undefined;
      // The crew may row her clear again from here, once the pilot has the trim back.
      castOff = undefined;
      course = null;
      message = '';
      sim.setRowing(false);
    }
    if (route) {
      planner.propulsion = 'manual';
      handover();
    }
    return order;
  }
  function sails(value: SailPlan) {
    if (practice && (!fight || fight.battle.outcome)) return;
    if (anchored()) return notify('Weigh anchor to sail.');
    manual();
    if (value !== helm.sails) audio.handle('canvas', value === 'furled' ? 0.7 : 1);
    helm.sails = value;
    session?.steer();
    answer();
  }
  function row() {
    if (practice && (!fight || fight.battle.outcome)) return;
    if (anchored()) return notify('Weigh anchor to row.');
    sim.setRowing(manual().row);
    session?.steer();
    answer();
  }
  /** A hand on the rudder takes the ship from her course. She cannot turn while reconnecting, so the course stays. */
  function turn() {
    if (live) cancel();
  }
  /** Take the way off her: sails furled, oars in, no pilot. */
  function stop() {
    cancel();
    helm.sails = 'furled';
    helm.buttonRudder = 0;
    sim.setRowing(false);
    session?.steer();
  }
  const recentre = () => rig.recentre(sim.current().headingRad);
  /** A fight keeps its own camera, for a moment longer than the page shows it. */
  const ownView = () => !practice && !fight && !encounter?.current?.view && !duel?.active() && ui.lookOut();
  function captainView() {
    if (practice || !ui.lookOut()) return;
    rig.toggleCaptain();
    answer();
  }
  let held = false,
    busy = false,
    lastOrder = 0;
  let soloCastGround: string | undefined;
  let towCast: number | null = null;
  let hauled: { id: number; at: number; units: number } | undefined;
  let cast: number | null = null,
    readyAt: number | null = null;
  const weighing = () => sim.authoritative().anchor?.phase === 'weighing';
  const anchored = () => (online ? held : !!sim.authoritative().anchor);
  /** Under way without a course of her own. The pilot's row clear has one, and the anchor only pauses it. */
  const offCourse = () => following !== null || (!!recovery && !route);
  function setHeld(down: boolean) {
    held = down;
    if (down) {
      if (offCourse()) cancel();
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
      if (sea.castMs !== null && cast !== sea.castMs) {
        towCast = groundAt(sim.authoritative().pos, sea.castMs)?.method === 'troll' ? sea.castMs : null;
      }
      cast = sea.castMs;
      readyAt = sea.readyMs;
    }
  }
  async function anchor() {
    if (!live || busy || weighing()) return;
    const state = sim.authoritative(),
      down = !anchored();
    if (down && offCourse()) cancel();
    // At a breach the helm offers Heave to in this slot. Let the hull lose
    // speed under its own momentum without attempting to anchor in the hunt.
    if (down && (inBattle() || msToKnots(state.speedMs) >= 1)) {
      if (route && !paused) pause();
      helm.sails = 'furled';
      sim.setRowing(false);
      if (!inBattle()) notify('Slowing down. Drop anchor below 1 kn.');
      return;
    }
    busy = true;
    try {
      if (online) {
        if (!epoch) return;
        lastOrder = await orderAnchor(down, epoch);
        setHeld(down);
      } else {
        const anchorWorld: WorldQuery = {
          bounds: world.bounds,
          elevationAt: (x, z) => anchorElevation(world.elevationAt(x, z), { x, z }, utcNow()),
        };
        const result = sim.setAnchor(down, hull, anchorWorld);
        if (result.refusedDepthM !== undefined)
          return notify('Too deep. Anchor near shore or on a charted shallow bank (≤ 40 m).');
        if (down) {
          if (offCourse()) cancel();
          if (route && !paused) pause();
          helm.sails = 'furled';
          const g = groundAt(sim.authoritative().pos, utcNow());
          if (cast !== null && g?.method === 'troll') cast = null;
        } else {
          const g = cast !== null ? groundAt(sim.authoritative().pos, cast) : null;
          if (!g || g.method === 'anchor') cast = null;
        }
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
    const when = cast ?? utc;
    const activeGround = groundAt(pos, when);
    const bank = nearestBank(pos, when);
    const offshoreBank = nearestOffshoreGround(pos, when);
    const bout = activeGround ? feedingBout(activeGround, when) : false;
    const lampOpen = activeGround ? isLampOpen(activeGround, when) : true;
    const nets = netState(cast, readyAt, utc, bout);
    const out = nets.kind === 'out';
    const state = sim.authoritative();
    const speedKn = msToKnots(state.speedMs);
    const hoveTo = anchored() || (helm.sails === 'furled' && !sweepsOrdered(state.rowing) && speedKn < 1);
    const trollingReady = !anchored() && speedKn >= TROLL_MIN_SPEED_KN;
    let methodReady = false;
    let fishHint = '';
    if (activeGround) {
      if (activeGround.method === 'anchor') {
        methodReady = anchored();
        if (!methodReady) {
          fishHint = activeGround.offshore
            ? `Slow below 1 kn and anchor on ${activeGround.name} (${activeGround.depthM} m) to fish.`
            : 'Slow below 1 kn, then anchor to fish.';
        }
      } else if (activeGround.method === 'hove-to') {
        if (activeGround.nightOnly && !lampOpen) {
          methodReady = false;
          fishHint = `${activeGround.name} rests by day — return from dusk to dawn.`;
        } else if (!hoveTo) {
          methodReady = false;
          fishHint = `Furl sails, stow oars and slow below 1 kn to fish ${activeGround.name} (no anchor needed).`;
        } else {
          methodReady = true;
        }
      } else if (activeGround.method === 'troll') {
        methodReady = trollingReady;
        if (!methodReady) {
          fishHint = `Raise sails and make ${TROLL_MIN_SPEED_KN}+ kn along ${activeGround.name} to trail lines.`;
        }
      }
    }
    const netLabel = out
      ? nets.readyInSec > 0
        ? (activeGround?.kind === 'trolling-lane' ? 'Lines trailing · ' : 'Nets soaking · ') +
          Math.ceil(nets.readyInSec) +
          ' s'
        : 'Haul ' +
          catchSize(nets.elapsedSec, activeGround ?? bank, bout) +
          ' crates of ' +
          catches[(activeGround ?? bank).kind].name.toLowerCase() +
          (bout ? ' (boil!)' : '') +
          (nets.fullInSec > 0 ? ' · full in ' + Math.ceil(nets.fullInSec) + ' s' : '')
      : nets.kind === 'cooldown'
        ? 'Nets drying · ' + Math.ceil(((readyAt ?? 0) - utc) / 1000) + ' s'
        : !activeGround
          ? 'Sail inside a marked fishing ground'
          : activeGround.kind === 'trolling-lane'
            ? 'Trail lines'
            : 'Cast nets';
    return {
      seaBasin: seaBasinAt(pos),
      bank,
      offshoreBank,
      activeGround,
      fishBout: bout,
      fishHint,
      fishOnceStopped:
        !!activeGround &&
        activeGround.method !== 'troll' &&
        !methodReady &&
        nets.kind === 'idle' &&
        (!activeGround.nightOnly || lampOpen),
      netLabel,
      netsOut: out,
      weighing: weighing(),
      canFish:
        !weighing() &&
        live &&
        !busy &&
        activeGround !== null &&
        methodReady &&
        (out ? nets.readyInSec <= 0 : nets.kind === 'idle'),
      anchored: anchored(),
      wildlifeNotice: sightings.activeNotice(),
      sightings: sightings.entries(),
    };
  }
  // Orders can finish between slow WebGL frames. Retire the old action immediately.
  function publishGear() {
    if (hud) ui.report((hud = { ...hud, ...gearReading(sim.authoritative().pos, utcNow()), message }));
  }
  async function fish() {
    if (duel?.active()) return notify('Keep the helm during the fight.');
    if (!live || busy || weighing()) return;
    const now = utcNow();
    const state = sim.authoritative();
    const when = cast ?? now;
    const active = groundAt(state.pos, when);
    if (!active) return notify('Move inside a marked fishing ground to fish.');
    const speedKn = msToKnots(state.speedMs);
    const hoveTo = anchored() || (helm.sails === 'furled' && !sweepsOrdered(state.rowing) && speedKn < 1);
    if (active.method === 'anchor' && !anchored()) return notify('Anchor inside this fishing ground first.');
    if (active.method === 'hove-to' && !hoveTo)
      return notify('Furl sails, stow oars and slow below 1 kn to fish here.');
    if (active.method === 'troll' && (anchored() || speedKn < TROLL_MIN_SPEED_KN))
      return notify(`Make at least ${TROLL_MIN_SPEED_KN} kn inside the trolling lane.`);
    if (active.nightOnly && !isLampOpen(active, when)) return notify('Lamp grounds run from dusk to dawn.');
    if (cast === null && (readyAt ?? 0) > now) return;
    const previous = cast;
    const setting = cast === null;
    if (!voyages && !setting && active.id !== soloCastGround) return notify('Return to the original fishing ground.');
    const bout = feedingBout(active, when);
    let units = setting ? 0 : catchSize((now - cast!) / 1000, active, bout);
    if (!setting && !units) return;
    busy = true;
    try {
      if (voyages) {
        if (!epoch) return;
        const { receipt, board } = await fishingOrder(active.port, epoch, setting);
        lastOrder = receipt.appliedAtMs;
        units = receipt.units;
        cast = setting ? lastOrder : null;
        readyAt = receipt.readyMs;
        cargo(mass(board.hold));
      } else {
        if (!setting) {
          units = haul(readSoloCompany(store), units);
          const kg = landFish(store, units, active.kind);
          if (!online) cargo(kg);
        }
        soloCastGround = setting ? active.id : undefined;
        cast = setting ? now : null;
        readyAt = setting ? null : now + dryingMs;
      }
      if (setting) towCast = active.method === 'troll' ? cast : null;
      if (previous !== null) hauled = { id: previous, at: utcNow(), units };
      notify(
        setting
          ? active.kind === 'trolling-lane'
            ? `Lines trailing along ${active.name}.`
            : `Nets out on ${active.name}.`
          : `Hauled ${units} crates of ${catches[active.kind].name.toLowerCase()}${bout ? ' (feeding bout!)' : ''}.`,
      );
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
      const base = localWorld.elevationAt(next.point.x, next.point.z);
      const depth = anchor ? anchorElevation(base, anchor.point, cast ?? utc) : base;
      bower.order(drawnAnchor, next, timeSec, depth);
    }
    drawnAnchor = next;
    const pose = bower.update(next, timeSec, quality);
    audio.setAnchorSound('anchor-run', pose.runAge);
    audio.setAnchorSound('anchor-splash', pose.impactAge);
    audio.setAnchorSound('windlass', pose.weighAge);
    if (hauled && utc - hauled.at < 8000) {
      return {
        kind: 'haul' as const,
        towed: hauled.id === towCast,
        id: hauled.id,
        elapsedSec: Math.max(0, utc - hauled.at) / 1000,
        soakSec: (hauled.at - hauled.id) / 1000,
        units: hauled.units,
        bout: false,
        cooling: true,
      };
    }
    const active = groundAt(state.pos, cast ?? utc);
    const nets = netState(cast, readyAt, utc, active ? feedingBout(active, cast ?? utc) : false);
    if (nets.kind === 'out') nets.towed = cast === towCast;
    return nets;
  }
  const helm = new HelmKeyboard(
    window,
    (action) => {
      if (practice && action !== 'row') return;
      if (action === 'chart') ui.chart();
      if (action === 'escape') cancel();
      if (action === 'row') row();
      if (action === 'anchor') void anchor();
      if (action === 'recentre') recentre();
      if (action === 'captainView') captainView();
    },
    // A window over the sea keeps the keys: Escape closes it and never drops the course.
    () => (live || reconnecting) && ui.atHelm() && !ui.covered() && !document.querySelector('dialog[open]'),
    sails,
    turn,
  );
  helm.sails = setup?.sails ?? 'furled';
  const feel = new HelmFeel();
  /** Show the order in the readings with the next frame, not at their next turn. */
  const answer = () => (lastHud = -Infinity);
  const plotting = 'Plotting a safe course…';
  function notify(text: string) {
    message = text;
    ui.course(remainingStops(route), message, picks);
  }
  function follow(stops: Vec2[], preserve = true) {
    if (following !== null || recovery) cancel();
    castOff = unclear = undefined;
    if (!preserve) paused = false;
    planner = new TackPlanner(bestUpwindAngle(hull), false, preserve && route ? planner.propulsion : 'auto');
    route = plotCourse(sim.authoritative().pos, stops);
    notify('');
    sendVoyage(stops);
  }
  async function plot(p: Vec2, append = false) {
    if (duel?.active()) {
      notify('Keep the helm during the fight.');
      return false;
    }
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
      (tail ? tail !== prefix.at(-1) : distance(pos, from) > 0 && !clearDeparture(world, pos, result.stops[0]!))
    ) {
      notify('Ship position changed. Plot again.');
      return false;
    }
    picks = [...(tail ? picks : []), result.stops.at(-1)!];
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
    if ('error' in result) return notify(result.error);
    picks = editedPicks(stops, result.stops, index, !!p, picks);
    follow(result.stops);
  }
  const release = bindWaterInput(
    canvas,
    rig,
    (x, y, append) => {
      if (practice || !ui.atHelm() || ui.covered()) return;
      const ray = scene.createPickingRay(x, y, Matrix.Identity(), rig.camera);
      const drawn = rig.captain.shown && ship.drawnHull();
      if (drawn && ray.intersectsMesh(drawn, true).hit) return;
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
        labelInset,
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
        onHullContact() {
          contactUntil = timeSec + 2;
        },
        placeShips(samples) {
          const own = sim.current();
          const adversary = duel?.opponentId;
          if (adversary !== undefined) {
            const i = samples.findIndex((s) => s.actorId === adversary);
            if (i !== -1) samples[i] = { ...samples[i]!, duel: duel?.opponent, damageFraction: duel?.wear(true) };
          }
          sharedShips = samples.map((s) => ({ ...s, x: s.x + origin.x, z: s.z + origin.z }));
          return spaceFleet(world, sharedShips, { owner: { state: own, hull } }).map(localShip);
        },
        onState(state) {
          live = state === 'live';
          reconnecting = joined && state === 'reconnecting';
          ui.seaLive?.(live);
          if (state === 'catching_up') joined = false;
          ui.joinStatus(
            state === 'catching_up' ? 'catching_up' : !joined && state === 'reconnecting' ? 'retrying' : null,
          );
          if (!joined && state === 'signed_out') ui.fail('Sign in to sail the shared Mediterranean.');
          // Signed in again before the first join: the voyage starts after all.
          else if (barred) ui.fail('');
          barred = !joined && state === 'signed_out';
          if (!joined && state === 'stopped') ui.fail('Unable to join the shared sea. Reload to reconnect.');
        },
        onGuestVoyageEnded: (end) => ui.fail(`Guest voyage ended. ${end.message}`),
        town() {
          if (!dockedTown || !walking) return;
          const path = walkRoute(confirmed, { x: walking.x, z: walking.z }, streets).slice(0, 24);
          return { port: dockedTown, heading: facing, look: outfit, path };
        },
        onTown(own, entries) {
          if (!dockedTown || own?.port !== dockedTown) return;
          confirmed = own;
          ui.visitors(entries.filter((e) => e.town?.port === dockedTown));
        },
        onStanding: (value, toll) => ui.standing(value, toll),
        look: () => ui.look?.() ?? false,
        crisis: () => ui.crisis?.(),
        onLog: passNews,
        onPlan(plan) {
          if (duel) ui.duelPlan?.(plan);
          if (!encounter) return;
          ui.krakenPlan?.(plan);
          const held = heldMotion(plan, sim.authoritative());
          grippedUntil = held ? plan.endMs : 0;
          if (held) sim.reset(held);
        },
        onKraken(report, at, plan) {
          if (!encounter) return;
          const battle = report?.battle;
          inHunt = !!battle && !battle.result && battle.status === 'fighting';
          ui.kraken?.(report, at, plan);
          encounter.sync(report, at);
        },
        onDuel(report, at, plan, opponent) {
          if (duel) ui.duel?.(report, at, plan, opponent);
        },
        onSea(sea, at) {
          if (sea.condition) survey(sea.condition);
          if (sea.refits) refit(sea.refits);
          if (voyages) crew(sea.hands ?? 0);
          if (voyages && sea.loadPermille !== undefined) loadFraction = sea.loadPermille / 1000;
          netPlans = sea.fishing;
          nextNets = 0;
          dispatch(sea.merchants, at);
          syncGear(sea, at);
        },
        onJoin(plan, current, surveyAtJoin, order) {
          epoch = plan.epoch;
          if (surveyAtJoin) survey(surveyAtJoin);
          const { x, z, h, v } = current;
          // A lease lost while the tab slept starts a new plan with furled sails. Keep what the captain set.
          helm.sails = order?.sails ?? plan.intent?.sails ?? 'furled';
          sim.reset({
            pos: { x, z },
            headingRad: h,
            speedMs: v,
            yawRateRadS: 0,
            grounded: false,
            sails: helm.sails,
            sailFill: 0,
          });
          sim.setRowing(order?.rowing ?? plan.intent?.rowing ?? false);
          joined = true;
          forceSnap = true;
        },
        onVoyage(reported, from, ordered) {
          // An order given by hand without a course left nothing to take up again.
          const report = ordered && !route ? null : reported;
          if (route && (paused || planner.propulsion === 'manual') && from !== 'join') return;
          if (from === 'join') away = multiplayer.awayNote(report);
          const ahead = report ? report.waypoints.slice(report.currentIndex) : [];
          /** The order that waits has the captain's sails already (`onJoin`). */
          const furl = () => {
            if (ordered) return;
            helm.sails = 'furled';
            sim.setRowing(false);
          };
          const saving = voyage?.status === 'saving';
          // The captain stopped her, and that order goes out now.
          const stopping = from === 'join' && report?.status === 'sailing' && session?.voyageActive === false;
          const kept =
            from === 'join'
              ? multiplayer.keptCourse(remainingStops(route), report, {
                  known: voyage?.status === 'sailing',
                  inHand: ordered || stopping,
                })
              : [];
          if (stopping || (kept.length && report?.status !== 'sailing')) {
            // Paused or under the captain's hand, as before. Resume must not go back to marks she has passed.
            if (kept.length) route = plotCourse(sim.authoritative().pos, kept);
            if (saving) {
              paused = true;
              course = null;
              notify('Course paused. ' + multiplayer.courseLost);
            }
            if (saving || stopping) furl();
            voyage = null;
            republish();
            return;
          }
          if (kept.length) message = multiplayer.courseLost;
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
            furl();
            notify('Voyage stopped short. Check the course before resuming.');
          } else if (report?.status === 'arrived' || report?.status === 'stopped') {
            clearCourse();
            furl();
            notify(report.status === 'arrived' ? 'At destination' : 'Voyage stopped short. Plot a new waypoint.');
          }
          voyage =
            report && report.status !== 'cancelled'
              ? {
                  offlineRefusal: report.offlineRefusal ?? '',
                  status: report.status,
                  remainingSeconds: report.remainingSeconds,
                }
              : null;
          republish();
        },
        onError(error) {
          if (error.request !== 'voyage' || voyage?.status !== 'saving') return;
          if (error.status < 400 || error.status >= 500 || error.status === 429 || error.status === 408) return;
          // The command waits for the ship's new lease, or for the captain to sign in again.
          if (error.status === 401 || error.code === 'lease_expired' || error.code === 'not_joined') return;
          // A refused replacement leaves the old voyage sailing. Give the local pilot control.
          handover();
          message = multiplayer.voyageRefusal(error);
          republish();
        },
        onWind({ source: provider, stale: old, kn, fromDeg, sea, cloud, rain }) {
          if (sea !== 'storm' && sea !== 'rough' && sea !== 'breeze' && sea !== 'calm') return;
          source = provider ?? 'unknown';
          stale = old ?? false;
          const { sky: _previous, ...rest } = environment.environment;
          environment.setEnvironment(
            {
              ...rest,
              seaState: sea,
              wind: { fromRad: (fromDeg * Math.PI) / 180, speedMs: knotsToMs(kn) },
              // Without a cloud reading the sky follows the sea state (the lab forecast, the fallback).
              ...(cloud === undefined ? {} : { sky: { cloud, rainMm: rain ?? 0 } }),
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
  // A capture shot keeps its own clock: the UTC asked for, moving only with simulation time.
  const utcNow = (): number =>
    setup ? setup.utcMs + (timeSec - setup.timeSec) * 1000 : (session?.serverNowMs() ?? Date.now());
  const renderScale = (q: QualityPreset) =>
    pixelSize(q, canvas.clientWidth || 1, canvas.clientHeight || 1, devicePixelRatio);
  const pacer = new ResolutionPacer(quality);
  function setQuality(q: QualityPreset) {
    pacer.reset(q);
    applyQuality(q);
  }
  function applyQuality(q: QualityPreset) {
    if (q !== quality) {
      quality = q;
      merchants.setQuality(q);
    }
    engine.setHardwareScalingLevel(renderScale(q));
    if (!practice) rig.setDeckView(ship.spec, q);
    buoyancy.setQuality?.(q);
    for (const s of [environment, ocean, coast, ship, session, wildlife, kraken, gunnery, fight, encounter])
      s?.setQuality(q);
  }
  setQuality(quality);
  function save() {
    savePlace();
    solo?.keep(utcNow());
  }
  function savePlace() {
    if (online || shot || practice) return;
    const { pos, headingRad } = sim.authoritative();
    try {
      if (navigable(world, pos, headingRad)) store.setItem(saveKey, JSON.stringify({ pos, headingRad }));
    } catch {
      /* Private browsing. */
    }
  }
  window.addEventListener('pagehide', save, { signal: listeners.signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      audio.rest(document.hidden);
      if (!document.hidden) solo?.shown(utcNow());
    },
    { signal: listeners.signal },
  );
  window.addEventListener(
    'resize',
    () => {
      engine.setHardwareScalingLevel(renderScale(quality) / pacer.scale);
      waypoint.resize();
      portNames.resize();
      seaMark?.resize();
      session?.resize();
      merchants.resize();
    },
    { signal: listeners.signal },
  );
  let last = performance.now(),
    lastCanvas: SailPlan | undefined,
    haulUntilSec = -Infinity,
    lastHud = 0,
    lastSave = 0,
    timeSec = setup?.timeSec ?? 0,
    attitude: ShipPose | null = null,
    rudder = 0,
    ordered = 0,
    gusting = false,
    terrainBuilt = false;
  /** One pass of the game loop. `draw` is false only while a capture steps the simulation. */
  function frame(now: number, frameSec: number, draw: boolean) {
    // Pausing a sighting holds the sea and skeleton, while the camera remains interactive.
    const dtSec = practice?.paused() ? 0 : frameSec;
    if (!joined || (!online && ui.covered() && !walking) || document.hidden) {
      waypoint.project(false);
      seaMark?.hide();
      portNames.hide();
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
    const voyageOrder = route && !paused ? session?.voyageHelm() : null;
    const utc = utcNow();
    if (!online && !practice && (forceSnap || now >= nextFleet)) {
      nextFleet = now + 3000;
      dispatch(soloTraffic(sim.authoritative().pos, utc), utc);
    }
    const participants = patrol.wanted.length;
    const roster = patrol.place(
      lanes.map((lane) => trafficSample(lane, { x: 0, z: 0 }, utc)),
      utc,
    );
    const fleet = lookouts.advance(roster, sim.authoritative(), hull, sharedShips, dtSec);
    if (participants !== patrol.wanted.length) reconcileFleet(utc);
    let secondsAgo = dtSec + sim.interpolation * FIXED_STEP_SEC;
    if (live && !held && utc >= grippedUntil && (online || !walking))
      sim.advanceTicks(dtSec, (before) => {
        let input = helm.rudder(),
          rowing: boolean | undefined;
        const auto = !online && !recovery && route && !paused && planner.propulsion !== 'manual';
        let blocked = false;
        if (recovery) {
          ({ rudder: input, rowing } = clearingOrder(before, recovery.heading));
          const clear = distance(recovery.start, before.pos) + stoppingDistanceM(before, cond, 0.05) >= recovery.metres;
          message = rowing ? 'Rowing clear of shore…' : 'Turning away from shore…';
          if (clear || (route && roomToSail(world, recovery.start, before.pos)) || timeSec > recovery.until) {
            recovery = undefined;
            course = null;
            input = 0;
            rowing = false;
            if (route) planner = new TackPlanner(bestUpwindAngle(hull));
            message = route
              ? ''
              : clear
                ? 'Clear of shore. Set sail or plot a course.'
                : 'Still near shore. Try rowing clear again.';
          }
        } else if (voyageOrder) {
          course = before.headingRad;
          input = voyageOrder.rudder;
          rowing = voyageOrder.rowing;
          helm.sails = voyageOrder.sails;
        } else if (route && !paused) {
          const leg = activeLeg(route);
          const cmd = planner.sailLeg({ ...before, sails: helm.sails }, leg.stop, cond, timeSec, leg.final);
          if (unclear && roomToSail(world, unclear, before.pos)) unclear = undefined;
          const unreachable = cmd.unreachable && !unclear;
          // Only a voyage report can advance or finish a server-controlled course.
          if (!session?.voyageActive && cmd.arrived && !leg.final) {
            // As in the island lab: a fresh tack plan for each leg, keeping the sail plan.
            route = nextLeg(route);
            planner = new TackPlanner(bestUpwindAngle(hull), false, planner.propulsion);
            input = cmd.rudder;
            rowing = cmd.rowing;
            course = cmd.courseRad;
            helm.sails = cmd.sails;
          } else if (auto && unreachable && rowClearFirst(before)) {
            helm.sails = 'furled';
            rowing = false;
          } else if (!session?.voyageActive && (unreachable || cmd.arrived)) {
            blocked = unreachable;
            if (unreachable) following = null;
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
        ordered = input;
        if (!online && before.sails === 'furled' && helm.sails !== 'furled')
          crew(makeSail(hands, sunlight(utcNow(), before.pos).elevationDeg < darkBelowDeg));
        const pivot =
          !online &&
          helm.sails === 'furled' &&
          !(rowing ?? sweepsOrdered(before.rowing)) &&
          (fight || inHunt || alongside(before, fleet));
        const next = stepShip(
          before,
          fight?.battle.outcome
            ? { rudder: 0, sails: before.sails, rowing: sweepsOrdered(before.rowing) }
            : { rudder: input, sails: helm.sails, rowing },
          recovery || pivot || gunnery ? { ...cond, backOars: !rowing } : cond,
          FIXED_STEP_SEC,
        );
        if (online) return next;
        if (fight) return fight.battle.step(before, next);
        secondsAgo -= FIXED_STEP_SEC;
        // Match a server voyage's emergency stop. A blocked pilot must not
        // hand an uncrewed ship back to inertia and drift into a shoal.
        if (auto && !recovery && (next.grounded || next.scraping) && !blocked && rowClearFirst(before)) {
          helm.sails = 'furled';
          return { ...before, speedMs: 0, yawRateRadS: 0, sails: 'furled', rowing: STOWED_SWEEPS };
        }
        if (auto && !recovery && (blocked || next.grounded || next.scraping)) {
          following = null;
          clearCourse();
          helm.sails = 'furled';
          message = 'Course blocked. Plot a closer waypoint.';
          return { ...before, speedMs: 0, yawRateRadS: 0, sails: 'furled', rowing: STOWED_SWEEPS };
        }
        const checked = soloContact(world, before, next, hull, fleet, secondsAgo);
        if (checked !== next) contactUntil = timeSec + 2;
        return solo ? solo.step(before, checked) : checked;
      });
    if (lifting && !weighing()) notify('Anchor weighed.');
    if (solo) {
      solo.frame(utc, !!walking);
      inHunt = solo.fighting;
    }
    timeSec += dtSec;
    const m = sim.current();
    // Under the captain's hand the blade answers this frame, whenever the next fixed step falls.
    if (!route && !recovery) {
      const hand = helm.rudder();
      if (hand && hand !== ordered && m.speedMs > 1) audio.handle('creak', m.speedMs / 5);
      ordered = hand;
    }
    rudder = turnHelm(rudder, ordered, dtSec);
    if (lastCanvas && m.sails !== lastCanvas) haulUntilSec = timeSec + 4;
    lastCanvas = m.sails;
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
    const terrainReady = (terrainBuilt = coast.update(m.pos, rebase, utc, reducedMotion ? 0 : timeSec));
    local = { x: m.pos.x - origin.x, z: m.pos.z - origin.z };
    ocean.advance(timeSec, local);
    encounter?.advance(utc);
    const shared = encounter?.current;
    const combat = fight ?? shared?.view;
    const beast = kraken ?? shared?.kraken;
    const pull = combat?.pull();
    beast?.displace(timeSec, reducedMotion, pull);
    const sailing = sailingWind(wind);
    const apparent = apparentWind(sailing, m.headingRad, m.speedMs);
    feel.step(
      dtSec,
      timeSec,
      { rudder: ordered, speedMs: m.speedMs, sails: helm.sails, windSpeedMs: sailing.speedMs },
      reducedMotion,
    );
    if (gusting !== feel.gust > 0.3) {
      gusting = !gusting;
      if (gusting && m.sailFill > 0.2) audio.handle('canvas', 0.5 * feel.gust);
    }
    const pose = buoyancy.step(
      dtSec,
      timeSec,
      {
        waveYaw: !reducedMotion && !m.anchor && !m.mooredAt,
        grounded: m.grounded,
        squatM: m.squatM,
        pos: local,
        headingRad: m.headingRad,
        speedMs: m.speedMs,
        yawRateRadS: m.yawRateRadS,
        windHeelRad: windHeel(apparent, m.sailFill) * feel.heelGain,
        loadFraction,
      },
      waterHeightsM,
    );
    const nets = drawGear(utc, rebase);
    rig.towSpread = 'towed' in nets && nets.towed ? netPose(nets).spread : 0;
    rig.trailM = feel.surgeM;
    rig.advanceZoom(frameSec);
    rig.followHeading = cameraFollowsHeading({
      manualHelm: route === null,
      autopilotActive: course !== null,
      waypointActive: route !== null,
      distanceM: rig.distanceM,
    });
    if (combat) combat.frame(frameSec, local, m.headingRad, pose.heaveM);
    else if (practice) practice.frame(rig, frameSec, pose.heaveM, timeSec, gunnery?.mark());
    else if (duel) {
      const peer = duel.opponentId;
      duel.frame(
        frameSec,
        local,
        m.headingRad,
        pose.heaveM,
        peer === undefined ? undefined : (peer < 0 ? fleet : sharedShips).find((s) => s.actorId === peer),
        now,
      );
    } else {
      rig.significantHeightM = environment.optics.climate.weather.significantHeightM;
      rig.update(dtSec, local.x, local.z, m.headingRad, pose.heaveM);
    }
    attitude = combat
      ? combat.pose(pose, pull)
      : gunnery
        ? { ...pose, rollRad: pose.rollRad + gunnery.roll(timeSec) }
        : feel.apply(pose);
    const kick = duel?.roll(timeSec);
    if (kick) attitude = { ...attitude, rollRad: attitude.rollRad + kick };
    ship.applyPose(attitude);
    rig.captain.windRad = apparent.relRad;
    // His eye is on the hull, so it waits for her pose. Sky, sea and names then follow the one camera.
    if (rig.captain.wanted && ownView()) rig.captain.take(ship.root, ship.helmEye, attitude.headingRad, rig.aspect);
    // Distances and names below read the camera as it now stands, not as the last frame left it.
    scene.updateTransformMatrix();
    const ctx: FrameContext = {
      dtSec,
      timeSec,
      camera: rig.camera,
      lampLevel: environment.lampLevel,
      whiteLight: environment.whiteLight,
      wind: sailing,
      focus: rig.focus,
      reducedMotion,
    };
    const observer = session?.observerPosition(utc, m.pos) ?? m.pos;
    // Sample the sun and the helm from the same clock, including after a server clock correction.
    if (rebase || Math.abs(utc - sunUtc) >= 1000) {
      sunUtc = utc;
      sun = sunlight(utc, observer);
      environment.setSun(sun);
      const { lat, lon } = coordinates(m.pos);
      ocean.setSeaPlace(lat, lon);
    }
    environment.setPlace({ eastM: observer.x, northM: observer.z, utcMs: utc, ...coordinates(observer) });
    environment.update(ctx);
    seaSound.lightning(environment.optics.thunderbolt, rig.camera);
    net.update(ctx, quality, m.headingRad, nets);
    audio.setNetSound('net-haul', nets.kind === 'haul' ? nets.elapsedSec - 2.8 : null);
    ship.updateRig(ctx, {
      waterHeightsM: m.mooredAt ? undefined : waterHeightsM,
      netSide: net.workingSide(),
      haulUntilSec,
      weighRemainingSec: m.anchor?.phase === 'weighing' ? m.anchor.weighRemainingSec : undefined,
      damageFraction: fight?.battle.wear ?? shared?.stage.wear ?? duel?.wear(false) ?? 0,
      priorDamageFraction: condition ? 1 - condition.hull / maxHull : 0,
      duelParticipant: duel?.active(),
      captainView: rig.captain.shown,
      skipper,
      rowing: m.rowing,
      rudder,
      reducedMotion,
      apparentWindRelRad: apparent.relRad,
      apparentWindSpeedMs: apparent.speedMs * feel.windGain,
      sails: m.sails,
      sailFill: m.sailFill,
      speedMs: m.speedMs,
      lightsOn: environment.isDark,
    });
    session?.update(ctx, sailing, environment.isDark, ui.covered() ? 'off' : ui.nameplates());
    audio.setNetSound('net-splash', nets.kind === 'out' ? nets.elapsedSec - 0.4 : null);
    if (!practice && (rebase || now >= nextNets)) {
      nextNets = now + 3000;
      fishers = nearbyFishingTrips(m.pos, utc, netPlans);
      reconcileFleet(utc);
    }
    const traffic: RemoteSample[] = fleet.map((s) => localShip(fendOff(world, s, m, hull)));
    for (const plan of fishers) traffic.push(localShip(fendOff(world, fishingSample(plan, utc), m, hull)));
    merchants.update(ctx, traffic, sailing, environment.isDark, ui.covered() || ui.hidden() ? 'off' : ui.nameplates());
    const bound = ui.hidden() ? null : target();
    waypoint.update(ctx, m.pos, bound, harbours, origin);
    ocean.update(ctx, wake);
    if (!voyages && cast !== null) {
      const castGround = groundAt(m.pos, cast);
      if (!castGround || castGround.id !== soloCastGround) {
        cast = null;
        notify('Left the fishing ground — nets fouled.');
      } else if (castGround.method === 'hove-to' && (helm.sails !== 'furled' || sweepsOrdered(m.rowing))) {
        cast = null;
        notify('Made way with nets out — catch abandoned.');
      }
    }
    const groundMs = cast ?? utc;
    const today = Math.floor(groundMs / 86400000);
    if (rebase || today !== fishDay || distance(m.pos, fishAnchor) > 320) {
      fishDay = today;
      fishAnchor = { x: m.pos.x, z: m.pos.z };
      wildlife.setGrounds(nearbyFishGrounds(origin, groundMs, 12000, m.pos));
    }
    const utcSec = utc / 1000;
    const wTick = Math.floor(utcSec * 2);
    if (rebase || wTick !== wildlifeTick || distance(m.pos, wildlifePos) > 25) {
      wildlifeTick = wTick;
      wildlifePos = { x: m.pos.x, z: m.pos.z };
      const cond = wildlifeConditions(utc, seaState, sun.hour);
      const seen = creaturesPercent(hands, msToKnots(m.speedMs));
      const events = [
        ...mediterraneanWildlifeEvents(world, m.pos, origin, utcSec, cond, seen),
        ...gullsOverNets(fishers, origin, utcSec, cond),
      ];
      wildlife.setEvents(events, cond, utcSec);
      const obs = sightings.observe(events, m.pos, m.headingRad, origin, utcSec, seen);
      if (obs.changed && !online && !shot) {
        try {
          store.setItem(sightingsKey, JSON.stringify(sightings.entries()));
        } catch {
          /* Private browsing. */
        }
      }
    }
    if (!ui.covered()) {
      wildlife.update(ctx);
      seaSound.frame(ctx, attitude);
      finds.update(ctx, {
        pos: m.pos,
        local,
        headingRad: m.headingRad,
        speedMs: m.speedMs,
        hull: ship.spec,
        utcMs: utc,
        solarHour: sun.hour,
        windMs: wind.speedMs,
        weather: environment.optics.climate.weather,
      });
      const tale = ui.tale?.();
      if (tale) loadScenery();
      scenery?.update(ctx, tale, m.pos, origin);
      beast?.update(ctx);
      combat?.update(ctx);
      duel?.update(ctx, utc, quality === 'low', rebase);
      gunnery?.update(ctx, m.headingRad, m.yawRateRadS);
      if (draw) scene.render();
    }
    const showMarks = !ui.covered() && !ui.hidden();
    const signs = showMarks && live && ready && terrainReady;
    if (signs && ui.atHelm()) portNames.project(m.pos, origin, environment.isDark, reducedMotion);
    else portNames.hide();
    const mark = signs ? ui.storyMark?.() : undefined;
    if (mark) loadSign();
    // A course to whoever waits ends under their own sign, once it is close enough to give the name and the range.
    const signed = seaMark?.project(mark, m.pos, origin, mark?.id ? scenery?.signM(mark.id) : undefined);
    waypoint.project(showMarks && !(signed && bound && mark?.at && distance(bound, mark.at) < 150));
    if (now - lastSave > 10000) {
      save();
      lastSave = now;
    }
    if (now - lastHud > 200) {
      lastHud = now;
      // Under a window the view waits, so the captain comes back to see the move.
      if (!ui.covered()) {
        const look = ui.looking?.();
        const hailed = look?.ship === undefined ? undefined : contacts.find((c) => c.id === look.ship);
        const end = route && !paused && following === null && !nextLeg(route) ? activeLeg(route).stop : undefined;
        frameMoment(
          rig,
          practice || shot || combat || duel?.active()
            ? undefined
            : {
                pos: m.pos,
                headingRad: m.headingRad,
                quay: look?.quay,
                hailed,
                nets: 'towed' in nets && nets.towed ? 0 : net.workingSide(),
                end,
                idle: !route && helm.sails === 'furled' && !sweepsOrdered(m.rowing),
              },
        );
      }
      const nearby = nearestPort(m.pos);
      // Hails and following use the timed position, before the local pilots make room.
      contacts = nearbyContacts(m.pos, [...roster, ...sharedShips], (id) => !!session?.hailing(id));
      ui.report(
        (hud = {
          utcMs: utc,
          ...gearReading(m.pos, utc),
          contacts,
          following,
          recovering: !!recovery,
          canRecover:
            !recovery &&
            // The pilot rows her clear by himself.
            !(!online && route && !paused && planner.propulsion !== 'manual') &&
            !anchored() &&
            m.speedMs < 0.8 &&
            world.signedDistance(m.pos.x, m.pos.z) > -movement.channelShoreM,
          phase: skyPhase(sun.elevationDeg),
          seaState,
          sky: environment.environment.sky,
          loadFraction,
          laden: ui.laden?.(),
          refits,
          hands,
          condition,
          epoch,
          pos: m.pos,
          headingRad: m.headingRad,
          speed: msToKnots(m.speedMs),
          sails: helm.sails,
          rowing: sweepsOrdered(m.rowing),
          captainView: rig.captain.wanted,
          paused,
          manual: planner.propulsion === 'manual',
          rowingPhase: m.rowing?.phase ?? 'stowed',
          windFromRad: wind.fromRad,
          windSpeedMs: wind.speedMs,
          sailingWindMs: sailing.speedMs,
          noGoHalfAngleRad,
          source,
          stale,
          target: target(),
          legs: remainingStops(route),
          picks,
          // Laden at her berth she touches the bank below the quay. That matters once the captain is at the helm.
          message:
            timeSec < contactUntil
              ? 'Hull contact. Turn clear.'
              : message || (m.grounded && ui.atHelm() ? 'Aground' : ''),
          ready: ready && terrainReady,
          nearby,
          range: distance(m.pos, nearby),
          voyage,
          awayNote: away,
        }),
      );
      seaSound.report(
        {
          town: walking ? townSound(walking, sun.hour, streets) : null,
          pos: m.pos,
          local,
          apparent,
          windGain: feel.windGain,
          speedMs: m.speedMs,
          sailFill: m.sailFill,
          seaState,
          signedDistanceM: world.signedDistance(m.pos.x, m.pos.z),
          zoom: rig.captain.shown ? 0 : rig.zoom,
          precipitation: environment.optics.climate.weather.precipitation,
          port: nearby,
          solarHour: sun.hour,
          utcMs: utc,
        },
        reducedMotion,
      );
    }
  }
  // Dev server only: the condition is a build-time constant, so builds carry no capture code.
  let marked = !(import.meta.env.DEV && shot?.mark);
  if (import.meta.env.DEV && shot?.mark) {
    void plot(shot.mark).then((set) => {
      // An uncaught error of the page, which every capture tool reports.
      if (!set) throw new Error(`Capture shot refused: ${message}`);
      marked = true;
    });
  }
  const capture =
    import.meta.env.DEV && shot
      ? (await import('./capture')).createCapture({
          engine,
          scene,
          rig,
          shot,
          frame,
          loaded: () =>
            ready &&
            marked &&
            (!shot.mark || waypoint.complete) &&
            finds.complete() &&
            terrainBuilt &&
            coast.settled() &&
            (!!environment.optics.celestialError ||
              (!environment.optics.pendingCelestial && environment.optics.catalogueCount > 0)),
          scaling: () => renderScale(quality),
          resetMotion() {
            ship.resetMotion();
            buoyancy.reset();
          },
          read() {
            const m = sim.current();
            const { wind, seaState } = environment.environment;
            return {
              pos: m.pos,
              headingRad: m.headingRad,
              speedMs: m.speedMs,
              sails: m.sails,
              grounded: m.grounded,
              timeSec,
              utcMs: utcNow(),
              seaState,
              windFromRad: wind.fromRad,
              windSpeedMs: wind.speedMs,
              sunHour: sun.hour,
              heaveM: attitude?.heaveM ?? 0,
              pitchRad: attitude?.pitchRad ?? 0,
              rollRad: attitude?.rollRad ?? 0,
              quality,
              hudHidden: ui.hidden(),
            };
          },
        })
      : null;
  engine.runRenderLoop(() => {
    if (capture) return capture.tick();
    // The display's own clock. performance.now() also counts how late this callback ran, which shakes the motion.
    const now = Number(document.timeline.currentTime ?? performance.now()),
      gapMs = now - last;
    if (!pacer.due(gapMs)) return;
    const dtSec = Math.min(0.2, gapMs / 1000);
    last = now;
    if (!ui.adaptive?.() || !ready || !terrainBuilt || document.hidden || ui.covered()) pacer.skip();
    else {
      const scale = pacer.frame(gapMs, now);
      // Resizing clears the canvas, so do it just before the frame that fills it again.
      if (scale !== null) {
        if (pacer.preset !== quality) applyQuality(pacer.preset);
        engine.setHardwareScalingLevel(renderScale(quality) / scale);
      }
    }
    frame(now, practice && (!ready || !terrainBuilt) ? 0 : dtSec, true);
  });
  void Promise.all([ocean.firstDraw, waitForShipDraw(ship)]).then(() => {
    ready = true;
  });
  function inspect(): SailingInspection {
    const m = sim.current();
    const arrow = waypoint.inspect();
    const stop = target();
    const shift = (p: Vec2 | null) => p && { x: p.x + origin.x, z: p.z + origin.z };
    const wInsp = wildlife.inspect();
    const utc = hud?.utcMs ?? utcNow();
    const active = groundAt(m.pos, cast ?? utc);
    return {
      pos: { ...m.pos },
      headingRad: m.headingRad,
      speedKn: msToKnots(m.speedMs),
      target: stop && { ...stop },
      legs: remainingStops(route).map((p) => ({ ...p })),
      utcMs: utc,
      celestial: {
        catalogueStars: environment.optics.catalogueCount,
        state: structuredClone(environment.optics.celestial),
      },
      seaBasin: seaBasinAt(m.pos),
      activeGround: active
        ? {
            id: active.id,
            name: active.name,
            kind: active.kind,
            radiusM: active.radiusM,
            bout: feedingBout(active, cast ?? utc),
          }
        : null,
      fishingBoats: merchants.inspect().filter((s) => s.actorId <= -fishingActorBase),
      merchants: contacts
        .filter((c) => c.kind === 'NPC')
        .map(({ id, x, z, speed, name, hullId, passage }) => ({ id, x, z, speed, name, hullId, passage })),
      net: net.inspect(),
      crew: ship.inspectCrew(),
      damageFraction: ship.damageFraction,
      felt: {
        sails: m.sails,
        rudder,
        rollRad: attitude?.rollRad ?? 0,
        viewRad: rig.camera.alpha,
        viewM: rig.camera.radius,
        captainView: rig.captain.shown,
        fromHelmM: Vector3.Distance(
          rig.camera.globalPosition,
          Vector3.TransformCoordinates(
            Vector3.FromArray([ship.helmEye.x, ship.helmEye.y, ship.helmEye.z]),
            ship.root.getWorldMatrix(),
          ),
        ),
      },
      arrow: { ...arrow, ring: shift(arrow.ring) },
      groundFish: wInsp.groundFish,
      wildlife: wInsp,
      finds: finds.inspect(),
      tale: scenery?.inspect(),
      kraken: (kraken ?? encounter?.current?.kraken)?.inspect() ?? null,
      battle: fight?.read() ?? null,
      gunnery: gunnery?.read() ?? null,
      sightings: sightings.entries(),
    };
  }
  (window as unknown as { __maestrale?: { inspect(): SailingInspection; capture?: CaptureControl } }).__maestrale = {
    inspect,
    ...(capture ? { capture: capture.control } : {}),
  };
  return {
    utcNow,
    fired: (receipt: KrakenReceipt) => encounter?.fire(receipt),
    huntOrder: (order: KrakenOrder) => solo?.order(order, utcNow()),
    duelReport(report: Duel | undefined, at: number) {
      const before = duel?.active();
      duel?.report(report, at);
      patrol.update(report, at);
      if (report?.npc && !report.result && !before) reconcileFleet(at);
      if (!before && duel?.active()) cancel();
    },
    duelCamera: (on: boolean) => duel?.track(on),
    gunnery,
    kraken,
    fight,
    resetDrill() {
      if (!gunnery) return;
      helm.buttonRudder = 0;
      sim.reset({ ...sim.authoritative(), headingRad: start.headingRad, yawRateRadS: 0 });
      gunnery.reset(start.headingRad);
    },
    recover,
    escort,
    dress(look: CaptainLook) {
      outfit = look;
      skipper = resolveLook(look);
    },
    /** What the captain hangs on the ship, by its codes (story/dress.ts). */
    turnOut(code: string) {
      dress = code;
      void turnOut(ship, code, () => !listeners.signal.aborted && dress === code);
    },
    clearWater: (x: number, z: number, roomM: number) => inChart(x, z) && world.signedDistance(x, z) <= -roomM,
    visit(port?: string) {
      const changed = dockedTown !== port;
      dockedTown = port;
      streets = port ? districtFor(port) : undefined;
      confirmed = berth;
      walking = port ? berth : null;
      facing = 0;
      ui.visitors([]);
      if (changed) session?.townChanged();
    },
    walk(pos: Vec2, heading = 0) {
      walking = pos;
      facing = heading % (Math.PI * 2);
      if (dockedTown) session?.townChanged();
    },
    moor() {
      cancel();
      helm.buttonRudder = 0;
      const state = sim.authoritative();
      sim.reset({ ...state, speedMs: 0, yawRateRadS: 0, anchor: undefined });
    },
    plot,
    stop,
    recentre,
    captainView,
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
    /** The officers aboard, whose gear weighs on her and whose work she feels. */
    company(next: Company) {
      company = next;
      cargo(cargoKg);
    },
    refit,
    survey,
    anchor,
    fish,
    setQuality,
    /** The level drawn now, which automatic graphics may have lowered. */
    get quality() {
      return quality;
    },
    leaveForSignOut: session?.leaveForSignOut,
    trim: (amount: number) => sails(adjacentSailPlan(helm.sails, amount)),
    steer(value: number) {
      if (value) turn();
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
      portNames.dispose();
      seaMark?.dispose();
      scenery?.dispose();
      capture?.dispose();
      engine.stopRenderLoop();
      coast.dispose();
      duel?.dispose();
      session?.dispose();
      merchants.dispose();
      bower.dispose();
      net.dispose();
      wildlife.dispose();
      finds.dispose();
      encounter?.dispose();
      kraken?.dispose();
      fight?.dispose();
      gunnery?.dispose();
      audio.dispose();
      ship.dispose();
      ocean.dispose();
      environment.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
