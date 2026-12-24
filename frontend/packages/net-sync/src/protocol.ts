import { newsOf, type News } from './syncParts';
import { krakenReport, type KrakenReport } from './kraken';
import { validDuel, validReceipt, type Duel, type DuelReceipt } from './duel';
import repairs from '@shared/data/ships/repairs.json';
/**
 * Wire types of the movement API (docs/movement-sync.md) and the guards that turn unknown JSON
 * from the server into them. Nothing from the network is used before it has passed a parser here.
 */

export const SAIL_SETTINGS = ['full', 'reefed', 'furled'] as const;
export type SailSetting = (typeof SAIL_SETTINGS)[number];

export const PLAN_END_REASONS = ['open', 'lease', 'weather', 'coast', 'edge', 'contact', 'arrived', 'grip'] as const;
export type PlanEndReason = (typeof PLAN_END_REASONS)[number];

export const INTENT_OUTCOMES = ['accepted', 'stale'] as const;
export type IntentOutcome = (typeof INTENT_OUTCOMES)[number];

/** Who sails a remote ship: a signed-in captain or a guest without an account (docs/movement-sync.md#guests). */
export const ACTOR_KINDS = ['captain', 'guest'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

/**
 * Longest display name accepted from the server, in UTF-16 units. Account names are at most 24
 * characters and guest labels like "Guest 4821" shorter; this only bounds hostile input.
 */
export const MAX_ACTOR_NAME_LENGTH = 64;

/** Upper bound on legs in one plan. A 30 s plan has a handful; this only bounds hostile input. */
export const MAX_PLAN_LEGS = 512;
export const MAX_ROSTER_ENTRIES = 512;
/** Bounds hostile input only; the server's own cap is voyageMaxWaypoints in movement.json. */
export const MAX_VOYAGE_WAYPOINTS = 160;

/**
 * Voyage states (docs/movement-sync.md#offline-voyages). `stopped` ended short of the last
 * waypoint (coast or chart edge); `cancelled` only answers a cancel.
 */
export const VOYAGE_STATUSES = ['sailing', 'arrived', 'stopped', 'cancelled'] as const;
export type VoyageStatus = (typeof VOYAGE_STATUSES)[number];
export const VOYAGE_SAILS = ['full', 'reefed'] as const;
export type VoyageSails = (typeof VOYAGE_SAILS)[number];

export interface PlanStart {
  /** World metres, +x east. */
  x: number;
  /** World metres, +z north. */
  z: number;
  /** Heading, radians clockwise from north. */
  h: number;
  /** Water speed, m/s. */
  v: number;
}

export interface Leg {
  /** Owner-only voyage propulsion, in effect until changed by a later leg. */
  drive?: 'oars' | 'furled' | 'reefed' | 'full';
  /** Duration, positive integer milliseconds. */
  ms: number;
  /** Yaw rate, rad/s, positive = starboard. */
  w: number;
  /** Target water speed, m/s. */
  vt: number;
  /** Response time, seconds, > 0. */
  tau: number;
  /** World metres per metre of water travel. */
  s: number;
}

export interface PlanWind {
  source?: string;
  stale?: boolean;
  rev: number;
  fromDeg: number;
  kn: number;
  sea: string;
  /** Observed cloud area fraction (0–1) and precipitation (mm); visual only, absent without a reading. */
  cloud?: number;
  rain?: number;
}

export interface Intent {
  seq: number;
  headingDeg: number;
  sails: SailSetting;
  rowing: boolean;
  stopAt?: VoyageWaypoint;
}

/** What the helm asks for. The client adds `epoch` and `seq`. */
export type HelmOrder = Omit<Intent, 'seq'>;

export interface MovementPlan {
  v: 1;
  actorId: number;
  sceneId: string;
  epoch: number;
  rev: number;
  /** UTC server milliseconds. */
  t0: number;
  start: PlanStart;
  legs: Leg[];
  /** UTC server milliseconds, exactly `t0 + Σ legs[].ms`. */
  endMs: number;
  end: PlanEndReason;
  /** Absent only if the server strips it from another captain's plan. */
  wind?: PlanWind;
  /** Present on the caller's own plan. The server never sends another captain's intent. */
  intent?: Intent;
}

export interface TownPose extends VoyageWaypoint {
  port: string;
  heading: number;
  look: Record<string, string | boolean>;
}
export interface TownOrder extends Omit<TownPose, 'x' | 'z'> {
  path: VoyageWaypoint[];
}
export interface RosterEntry {
  /** Visible damage only. Exact points and prices stay in the owner's report. */
  wear?: 'scarred' | 'battered';
  gunPairs?: number;
  /** What her captain hung on her: one code per slot (docs/stories.md#on-the-ship). */
  dress?: string;
  /** Her captain's calling and level, "3.2" (docs/commissions.md#what-others-see). */
  calling?: string;
  town?: TownPose;
  /** The movement actor id. Not an account id. */
  actorId: number;
  kind: ActorKind;
  /** A captain's account display name, or a guest's label such as "Guest 4821". */
  name: string;
  hullId: string;
  plan: MovementPlan;
  /**
   * Optional: true while a registered captain is disconnected and the ship keeps sailing its
   * server plan (offline voyages). Absent means false. Guests never have it.
   */
  away?: boolean;
  offlineVoyage?: boolean;
  hailing?: boolean;
}

/** A voyage waypoint, world metres. */
export interface VoyageWaypoint {
  x: number;
  z: number;
}

/** The caller's voyage as join, sync and voyage commands report it. */
export interface VoyageReport {
  offlineRefusal?: string;
  status: VoyageStatus;
  rev: number;
  waypoints: VoyageWaypoint[];
  /** Waypoint being sailed to; the waypoint count once arrived. */
  currentIndex: number;
  /** Estimate at the current wind; 0 once arrived, null when ended short or unknown. */
  remainingSeconds: number | null;
  /** Share of the route length behind the ship, 0 to 1. */
  progress: number;
  /** World metres sailed while the captain was away; reported by the join that ends the absence. */
  distanceSailedM: number;
  /** UTC server milliseconds the voyage arrived or stopped. */
  arrivedAtMs?: number;
}

/** Body of POST /api/v1/movement/voyage. */
export type VoyageRequest =
  | { epoch: number; commandId: string; waypoints: VoyageWaypoint[]; sails: VoyageSails }
  | { epoch: number; commandId: string; cancel: true };

export interface VoyageResponse {
  serverTimeMs: number;
  leaseUntilMs: number;
  plan: MovementPlan;
  voyage: VoyageReport;
}

const COMMAND_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** True for a voyage `commandId` the server accepts: 16 to 64 of A–Z, a–z, 0–9, `_` and `-`. */
export function isCommandId(value: string): boolean {
  return COMMAND_ID.test(value);
}

/** Body of POST /api/v1/movement/join. */
export interface JoinRequest {
  sceneId: string;
  hullId: string;
  /** Names this tab for the life of its client, so a repeated join replays instead of taking over. */
  joinId?: string;
  /** Only on an automatic re-join: the epoch this tab last held. Another tab's join then wins. */
  resumeEpoch?: number;
}

const JOIN_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** True for a `joinId` the server accepts: 8 to 64 characters from A–Z, a–z, 0–9, `_` and `-`. */
export function isJoinId(value: string): boolean {
  return JOIN_ID.test(value);
}

export interface JoinResponse {
  condition?: HullCondition;
  /** Restore an ongoing duel immediately, before the next roster poll. */
  duel?: Duel;
  serverTimeMs: number;
  epoch: number;
  leaseUntilMs: number;
  nextPollMs: number;
  plan: MovementPlan;
  /** Present while a voyage sails, or after one arrived or stopped until a new order. */
  voyage?: VoyageReport;
}

export interface IntentResponse {
  outcome: IntentOutcome;
  serverTimeMs: number;
  leaseUntilMs: number;
  plan: MovementPlan;
}

export interface MerchantPlan {
  sampleMs?: number;
  pace?: number;
  departedAt?: number;
  npc?: { id: number; name: string; hullId: string };
  route: number;
  slot: number;
  startMs: number;
}
export interface SeaState {
  condition?: HullCondition;
  refits?: ('sweeps' | 'canvas' | `gun-${4 | 6}-${1 | 2 | 3 | 4}`)[];
  loadPermille?: number;
  /** Officers at work aboard, as bits (docs/ships-company.md#at-sea). */
  hands?: number;
  anchored: boolean;
  castMs: number | null;
  readyMs: number | null;
  merchants: MerchantPlan[];
  fishing?: { port: string; tick: number; legMs: number }[];
}
export interface SyncResponse extends News {
  standing?: unknown;
  toll?: unknown;
  kraken?: KrakenReport;
  duel?: Duel;
  town?: TownPose;
  sea?: SeaState;
  serverTimeMs: number;
  leaseUntilMs: number;
  nextPollMs: number;
  plan: MovementPlan;
  wind: PlanWind;
  roster: RosterEntry[];
  voyage?: VoyageReport;
}

export interface LeaveResponse {
  serverTimeMs: number;
}

export interface ApiErrorBody {
  /** `leg` is the refused route leg of a `route_blocked` error. */
  error: { code: string; message: string; leg?: number };
}

/** The server sent something that is not the documented shape. */
export class ProtocolError extends Error {
  readonly path: string;

  constructor(path: string, detail: string) {
    super(`${path}: ${detail}`);
    this.name = 'ProtocolError';
    this.path = path;
  }
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function object(value: unknown, path: string): JsonObject {
  if (!isObject(value)) throw new ProtocolError(path, 'expected an object');
  return value;
}

function array(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new ProtocolError(path, 'expected an array');
  if (value.length > max) throw new ProtocolError(path, `more than ${max} items`);
  return value;
}

function finite(obj: JsonObject, key: string, path: string, min = -Infinity, max = Infinity): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ProtocolError(`${path}.${key}`, 'expected a finite number');
  }
  if (value < min || value > max) throw new ProtocolError(`${path}.${key}`, `expected a number from ${min} to ${max}`);
  return value;
}

function integer(obj: JsonObject, key: string, path: string, min = Number.MIN_SAFE_INTEGER): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new ProtocolError(`${path}.${key}`, 'expected an integer');
  }
  if (value < min) throw new ProtocolError(`${path}.${key}`, `expected an integer of at least ${min}`);
  return value;
}

function string(obj: JsonObject, key: string, path: string): string {
  const value = obj[key];
  if (typeof value !== 'string') throw new ProtocolError(`${path}.${key}`, 'expected a string');
  return value;
}

function boolean(obj: JsonObject, key: string, path: string): boolean {
  const value = obj[key];
  if (typeof value !== 'boolean') throw new ProtocolError(`${path}.${key}`, 'expected a boolean');
  return value;
}

function oneOf<T extends string>(obj: JsonObject, key: string, path: string, allowed: readonly T[]): T {
  const value = obj[key];
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) throw new ProtocolError(`${path}.${key}`, `expected one of ${allowed.join(', ')}`);
  return match;
}

export function parseWind(value: unknown, path = 'wind'): PlanWind {
  const o = object(value, path);
  return {
    rev: integer(o, 'rev', path),
    fromDeg: finite(o, 'fromDeg', path),
    kn: finite(o, 'kn', path),
    sea: string(o, 'sea', path),
    ...(o.source !== undefined ? { source: string(o, 'source', path), stale: boolean(o, 'stale', path) } : {}),
    ...(o.cloud !== undefined ? { cloud: finite(o, 'cloud', path, 0, 1), rain: finite(o, 'rain', path, 0) } : {}),
  };
}

export function parseIntent(value: unknown, path = 'intent'): Intent {
  const o = object(value, path);
  return {
    seq: integer(o, 'seq', path, 0),
    headingDeg: finite(o, 'headingDeg', path),
    sails: oneOf(o, 'sails', path, SAIL_SETTINGS),
    rowing: boolean(o, 'rowing', path),
    ...(o.stopAt === undefined ? {} : { stopAt: parseWaypoint(o.stopAt, `${path}.stopAt`) }),
  };
}

function parseStart(value: unknown, path: string): PlanStart {
  const o = object(value, path);
  return { x: finite(o, 'x', path), z: finite(o, 'z', path), h: finite(o, 'h', path), v: finite(o, 'v', path) };
}

function parseLeg(value: unknown, path: string): Leg {
  const o = object(value, path);
  const tau = finite(o, 'tau', path);
  if (!(tau > 0)) throw new ProtocolError(`${path}.tau`, 'expected a response time above 0');
  return {
    ...(o.drive !== undefined && { drive: oneOf(o, 'drive', path, ['oars', 'furled', 'reefed', 'full'] as const) }),
    ms: integer(o, 'ms', path, 1),
    w: finite(o, 'w', path),
    vt: finite(o, 'vt', path),
    tau,
    s: finite(o, 's', path),
  };
}

export function parsePlan(value: unknown, path = 'plan'): MovementPlan {
  const o = object(value, path);
  if (o.v !== 1) throw new ProtocolError(`${path}.v`, 'unsupported plan version');
  const t0 = integer(o, 't0', path);
  const legs = array(o.legs, `${path}.legs`, MAX_PLAN_LEGS).map((leg, i) => parseLeg(leg, `${path}.legs[${i}]`));
  const endMs = integer(o, 'endMs', path);
  const sum = legs.reduce((total, leg) => total + leg.ms, t0);
  if (endMs !== sum) throw new ProtocolError(`${path}.endMs`, 'expected t0 plus the leg durations');
  const plan: MovementPlan = {
    v: 1,
    actorId: integer(o, 'actorId', path),
    sceneId: string(o, 'sceneId', path),
    epoch: integer(o, 'epoch', path, 0),
    rev: integer(o, 'rev', path, 0),
    t0,
    start: parseStart(o.start, `${path}.start`),
    legs,
    endMs,
    end: oneOf(o, 'end', path, PLAN_END_REASONS),
  };
  if (o.wind !== undefined && o.wind !== null) plan.wind = parseWind(o.wind, `${path}.wind`);
  if (o.intent !== undefined && o.intent !== null) plan.intent = parseIntent(o.intent, `${path}.intent`);
  return plan;
}

function parseTown(value: unknown, path: string): TownPose {
  const o = object(value, path);
  const look: TownPose['look'] = {};
  const choices = object(o.look, path + '.look');
  for (const key of ['skin', 'hair', 'coat', 'sash', 'hat', 'beard', 'queue', 'female']) {
    const v = choices[key];
    if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 32)) look[key] = v;
  }
  const pos = parseWaypoint(o, path);
  if (Math.abs(pos.x) > 31 || pos.z < -4 || pos.z > 25.9) throw new ProtocolError(path, 'outside town');
  return { ...pos, port: string(o, 'port', path), heading: finite(o, 'heading', path), look };
}

export function parseRosterEntry(value: unknown, path = 'roster[]'): RosterEntry {
  const o = object(value, path);
  const name = string(o, 'name', path);
  const pairs = o.gunPairs === undefined ? undefined : integer(o, 'gunPairs', path, 0);
  if (pairs !== undefined && pairs > 4) throw new ProtocolError(path + '.gunPairs', 'too many gun stations');
  if (name.length > MAX_ACTOR_NAME_LENGTH) {
    throw new ProtocolError(`${path}.name`, `longer than ${MAX_ACTOR_NAME_LENGTH} characters`);
  }
  return {
    actorId: integer(o, 'actorId', path),
    kind: oneOf(o, 'kind', path, ACTOR_KINDS),
    ...(pairs === undefined ? {} : { gunPairs: pairs }),
    ...(o.kind === 'captain' && (o.wear === 'scarred' || o.wear === 'battered') ? { wear: o.wear } : {}),
    ...(typeof o.dress === 'string' && /^\d{1,3}(\.\d{1,3}){5}$/.test(o.dress) ? { dress: o.dress } : {}),
    ...(typeof o.calling === 'string' && /^\d\.\d$/.test(o.calling) ? { calling: o.calling } : {}),
    name,
    hullId: string(o, 'hullId', path),
    plan: parsePlan(o.plan, `${path}.plan`),
    ...(o.town === undefined ? {} : { town: parseTown(o.town, path + '.town') }),
    ...(o.hailing === undefined ? {} : { hailing: boolean(o, 'hailing', path) }),
    ...(o.offlineVoyage === undefined ? {} : { offlineVoyage: boolean(o, 'offlineVoyage', path) }),
    ...(o.away === undefined ? {} : { away: boolean(o, 'away', path) }),
  };
}

function parseWaypoint(value: unknown, path: string): VoyageWaypoint {
  const o = object(value, path);
  return { x: finite(o, 'x', path), z: finite(o, 'z', path) };
}

export function parseVoyage(value: unknown, path = 'voyage'): VoyageReport {
  const o = object(value, path);
  const status = oneOf(o, 'status', path, VOYAGE_STATUSES);
  const rev = integer(o, 'rev', path, 0);
  if (status === 'cancelled') {
    return { status, rev, waypoints: [], currentIndex: 0, remainingSeconds: null, progress: 0, distanceSailedM: 0 };
  }
  const waypoints = array(o.waypoints, `${path}.waypoints`, MAX_VOYAGE_WAYPOINTS).map((wp, i) =>
    parseWaypoint(wp, `${path}.waypoints[${i}]`),
  );
  const currentIndex = integer(o, 'currentIndex', path, 0);
  if (currentIndex > waypoints.length) throw new ProtocolError(`${path}.currentIndex`, 'past the last waypoint');
  const progress = finite(o, 'progress', path);
  if (progress < 0 || progress > 1) throw new ProtocolError(`${path}.progress`, 'expected 0 to 1');
  const report: VoyageReport = {
    ...(o.offlineRefusal === undefined ? {} : { offlineRefusal: string(o, 'offlineRefusal', path) }),
    status,
    rev,
    waypoints,
    currentIndex,
    remainingSeconds: o.remainingSeconds === null ? null : integer(o, 'remainingSeconds', path, 0),
    progress,
    distanceSailedM: Math.max(0, finite(o, 'distanceSailedM', path)),
  };
  if (o.arrivedAtMs !== undefined) report.arrivedAtMs = integer(o, 'arrivedAtMs', path);
  return report;
}

export function parseVoyageResponse(value: unknown): VoyageResponse {
  const o = object(value, 'voyage');
  return {
    serverTimeMs: integer(o, 'serverTimeMs', 'voyage'),
    leaseUntilMs: integer(o, 'leaseUntilMs', 'voyage'),
    plan: parsePlan(o.plan, 'voyage.plan'),
    voyage: parseVoyage(o.voyage, 'voyage.voyage'),
  };
}

export interface HullCondition {
  hullId: string;
  hull: number;
  revision: number;
  pricePerPointMinor: number;
}

/** Damage is private to the captain. A bad optional report must not stop navigation. */
export function readHullCondition(value: unknown): HullCondition | undefined {
  if (!isObject(value)) return;
  const { hullId, hull, revision, pricePerPointMinor } = value;
  if (
    typeof hullId !== 'string' ||
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(hullId) ||
    typeof hull !== 'number' ||
    !Number.isInteger(hull) ||
    hull < repairs.rescueHull ||
    hull > repairs.maxHull ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof pricePerPointMinor !== 'number' ||
    pricePerPointMinor <= 0 ||
    !Number.isSafeInteger(pricePerPointMinor) ||
    !Number.isSafeInteger(pricePerPointMinor * repairs.maxHull)
  )
    return;
  return { hullId, hull, revision, pricePerPointMinor };
}

export function parseJoinResponse(value: unknown): JoinResponse {
  const o = object(value, 'join');
  const condition = readHullCondition(o.condition);
  return {
    ...(condition && { condition }),
    serverTimeMs: integer(o, 'serverTimeMs', 'join'),
    epoch: integer(o, 'epoch', 'join', 0),
    leaseUntilMs: integer(o, 'leaseUntilMs', 'join'),
    nextPollMs: integer(o, 'nextPollMs', 'join', 1),
    plan: parsePlan(o.plan, 'join.plan'),
    ...(isDuel(o.duel) ? { duel: o.duel } : {}),
    ...(o.voyage !== undefined ? { voyage: parseVoyage(o.voyage, 'join.voyage') } : {}),
  };
}

export function parseIntentResponse(value: unknown): IntentResponse {
  const o = object(value, 'intent');
  return {
    outcome: oneOf(o, 'outcome', 'intent', INTENT_OUTCOMES),
    serverTimeMs: integer(o, 'serverTimeMs', 'intent'),
    leaseUntilMs: integer(o, 'leaseUntilMs', 'intent'),
    plan: parsePlan(o.plan, 'intent.plan'),
  };
}

function parseSea(value: unknown): SeaState {
  const sea = object(value, 'sync.sea');
  const condition = readHullCondition(sea.condition);
  const refits =
    sea.refits === undefined
      ? undefined
      : array(sea.refits, 'sync.sea.refits', 6).map((id) => {
          if (id !== 'sweeps' && id !== 'canvas' && (typeof id !== 'string' || !/^gun-[46]-[1-4]$/.test(id)))
            throw new ProtocolError('sync.sea.refits', 'unknown refit');
          return id as NonNullable<SeaState['refits']>[number];
        });
  const load = sea.loadPermille === undefined ? undefined : integer(sea, 'loadPermille', 'sync.sea', 0);
  if (load !== undefined && load > 1000) throw new ProtocolError('sync.sea.loadPermille', 'load exceeds capacity');
  if (refits && new Set(refits.map((id) => (id.startsWith('gun-') ? id.slice(-1) : id))).size !== refits.length)
    throw new ProtocolError('sync.sea.refits', 'duplicate refit');
  return {
    ...(condition && { condition }),
    ...(refits && { refits }),
    ...(load === undefined ? {} : { loadPermille: load }),
    ...(sea.hands === undefined ? {} : { hands: integer(sea, 'hands', 'sync.sea', 0) }),
    anchored: boolean(sea, 'anchored', 'sync.sea'),
    castMs: sea.castMs === null ? null : integer(sea, 'castMs', 'sync.sea', 0),
    readyMs: sea.readyMs === null ? null : integer(sea, 'readyMs', 'sync.sea', 0),
    ...(sea.fishing === undefined
      ? {}
      : {
          fishing: array(sea.fishing, 'sync.sea.fishing', 162).map((item) => {
            const boat = object(item, 'fishing');
            return {
              port: string(boat, 'port', 'fishing'),
              tick: integer(boat, 'tick', 'fishing', 0),
              legMs: integer(boat, 'legMs', 'fishing', 1),
            };
          }),
        }),
    merchants: array(sea.merchants, 'sync.sea.merchants', 10).map((item) => {
      const p = object(item, 'merchant');
      const pace = p.pace === undefined ? undefined : integer(p, 'pace', 'merchant', 0);
      if (pace !== undefined && pace > 120) throw new ProtocolError('merchant.pace', 'excessive speed');
      const npc = p.npc === undefined ? undefined : object(p.npc, 'merchant.npc');
      return {
        ...(npc
          ? {
              npc: {
                id: integer(npc, 'id', 'merchant.npc', 1),
                name: string(npc, 'name', 'merchant.npc'),
                hullId: oneOf(npc, 'hullId', 'merchant.npc', ['lateen-coaster', 'hero-merchant', 'three-mast-trader']),
              },
            }
          : {}),
        ...(pace === undefined
          ? {}
          : {
              pace,
              sampleMs: integer(p, 'sampleMs', 'merchant', 0),
              departedAt: integer(p, 'departedAt', 'merchant'),
            }),
        route: integer(p, 'route', 'merchant', 0),
        slot: integer(p, 'slot', 'merchant', 0),
        startMs: integer(p, 'startMs', 'merchant'),
      };
    }),
  };
}
export function parseSyncResponse(value: unknown): SyncResponse {
  const o = object(value, 'sync');
  return {
    serverTimeMs: integer(o, 'serverTimeMs', 'sync'),
    leaseUntilMs: integer(o, 'leaseUntilMs', 'sync'),
    nextPollMs: integer(o, 'nextPollMs', 'sync', 1),
    plan: parsePlan(o.plan, 'sync.plan'),
    wind: parseWind(o.wind, 'sync.wind'),
    ...(o.town === undefined ? {} : { town: parseTown(o.town, 'sync.town') }),
    ...(o.sea !== undefined ? { sea: parseSea(o.sea) } : {}),
    ...(o.toll !== undefined ? { toll: o.toll } : {}),
    ...(o.kraken !== undefined ? { kraken: krakenReport(o.kraken) } : {}),
    ...(isDuel(o.duel) ? { duel: o.duel } : {}),
    ...(o.standing !== undefined ? { standing: o.standing } : {}),
    ...newsOf(o),
    roster: array(o.roster, 'sync.roster', MAX_ROSTER_ENTRIES).map((entry, i) =>
      parseRosterEntry(entry, `sync.roster[${i}]`),
    ),
    ...(o.voyage !== undefined ? { voyage: parseVoyage(o.voyage, 'sync.voyage') } : {}),
  };
}

export function parseLeaveResponse(value: unknown): LeaveResponse {
  const o = object(value, 'leave');
  return { serverTimeMs: integer(o, 'serverTimeMs', 'leave') };
}

export function parseApiError(value: unknown): ApiErrorBody {
  const o = object(value, 'body');
  const error = object(o.error, 'error');
  const body: ApiErrorBody = {
    error: { code: string(error, 'code', 'error'), message: string(error, 'message', 'error') },
  };
  if (error.leg !== undefined) body.error.leg = integer(error, 'leg', 'error', 0);
  return body;
}

export function isDuel(value: unknown): value is Duel {
  return validDuel(value, parsePlan);
}

export function isDuelReceipt(value: unknown): value is DuelReceipt {
  return validReceipt(value, parsePlan);
}

/** True when `candidate` is strictly newer than `current` in (epoch, rev) order. */
export function isNewerPlan(
  candidate: Pick<MovementPlan, 'epoch' | 'rev'>,
  current: Pick<MovementPlan, 'epoch' | 'rev'> | null,
): boolean {
  if (current === null) return true;
  return candidate.epoch > current.epoch || (candidate.epoch === current.epoch && candidate.rev > current.rev);
}
