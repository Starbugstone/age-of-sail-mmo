/**
 * Talks to the movement API for one tab (docs/movement-sync.md): join, intents, voyages, polls,
 * leave and reconnect. It owns no ship state; it hands plans, rosters and wind to listeners. The game
 * injects the transport, a monotonic local clock and timers, so nothing here touches the DOM,
 * `fetch` or the wall clock.
 */
import { ServerClock } from './clock';
import { newId } from './ids';
import {
  isCommandId,
  isJoinId,
  isNewerPlan,
  parseApiError,
  parseIntentResponse,
  parseJoinResponse,
  parseLeaveResponse,
  parseSyncResponse,
  parseVoyageResponse,
  ProtocolError,
  SAIL_SETTINGS,
  VOYAGE_SAILS,
  type HelmOrder,
  type IntentResponse,
  type JoinRequest,
  type JoinResponse,
  type MovementPlan,
  type PlanWind,
  type RosterEntry,
  type SyncResponse,
  type TownOrder,
  type VoyageReport,
  type VoyageRequest,
  type VoyageResponse,
  type VoyageSails,
  type VoyageWaypoint,
} from './protocol';
import { SyncParts } from './syncParts';
import { resolveTuning, type NetSyncTuning } from './tuning';

// Marked pure so the demo, which only borrows helpers from this package, drops the paths (pages.yml checks it).
export const MOVEMENT_PATHS = /* @__PURE__ */ Object.freeze({
  join: '/api/v1/movement/join',
  intent: '/api/v1/movement/intent',
  sync: '/api/v1/movement/sync',
  leave: '/api/v1/movement/leave',
  voyage: '/api/v1/movement/voyage',
});

export interface TransportResponse {
  status: number;
  body: unknown;
}

export interface SyncTransport {
  /** POST a JSON body. Resolve with any HTTP answer; reject only when no answer arrived. */
  post(path: string, body: unknown): Promise<TransportResponse>;
}

export interface SyncClientDeps {
  transport: SyncTransport;
  town?(): TownOrder | undefined;
  /** Ask the server's lookout to report on this poll (docs/captains-log.md#online). */
  look?(): boolean;
  /** The state of the town crisis this page holds, when this poll should bring a newer one (docs/api.md#town-crises). */
  crisis?(): string | undefined;
  /** Local monotonic milliseconds, e.g. `performance.now()`. Never the wall clock. */
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface SyncClientOptions {
  tuning?: Partial<NetSyncTuning>;
  /** Share a clock with the rest of the game. A new one is made otherwise. */
  clock?: ServerClock;
  /**
   * Names this tab on every join, retries included: 8 to 64 characters from A–Z, a–z, 0–9, `_`
   * and `-`, e.g. `crypto.randomUUID()`. Make one per client and keep it for the client's life.
   * With it the server replays a repeated join instead of issuing a new epoch. Without it joins
   * carry neither `joinId` nor `resumeEpoch`.
   */
  joinId?: string;
  /** Longest wait between retries, ms. */
  maxBackoffMs?: number;
  /**
   * Makes a voyage `commandId`: 16 to 64 characters from A–Z, a–z, 0–9, `_` and `-`, unique per
   * command, e.g. `crypto.randomUUID()`. Defaults to `crypto.randomUUID` or random bytes.
   */
  newCommandId?: () => string;
}

/**
 * Final answers for a guest's ship (docs/movement-sync.md#guests): the client stops and the game
 * ends the guest voyage with the server's message.
 */
export const GUEST_VOYAGE_ENDED: readonly string[] = ['guest_play_closed', 'guest_removed', 'guest_signed_in'];

export type SyncState =
  'idle' | 'joining' | 'catching_up' | 'live' | 'reconnecting' | 'superseded' | 'signed_out' | 'stopped';

export type SyncRequestKind = 'join' | 'intent' | 'sync' | 'leave' | 'voyage';

/** Which answer reported a voyage. */
export type VoyageSource = 'join' | 'sync' | 'command';

/** A problem worth telling the player or a log about. The client has already reacted to it. */
export interface SyncError {
  request: SyncRequestKind;
  /** HTTP status, or 0 when no answer arrived. */
  status: number;
  /** API error code, `network`, or `protocol` for an answer that failed validation. */
  code: string;
  message: string;
  /** The refused route leg of a `route_blocked` voyage. */
  leg?: number;
}

export type Unsubscribe = () => void;

const DEFAULT_MAX_BACKOFF_MS = 30_000;
/** Bounds on the server's `nextPollMs`, so a bad answer can neither spin nor stall the client. */
const MIN_POLL_MS = 250;
const MAX_POLL_MS = 60_000;
/** While the lease is live, the last retry is due this long before it ends, in server time. */
const LEASE_RETRY_MARGIN_MS = 2000;
/** Shortest wait before a retry. */
const MIN_RETRY_MS = 250;

interface Request {
  kind: SyncRequestKind;
  generation: number;
  /** `signIns` when it was sent. */
  signIns: number;
  sentAtMs: number;
  /** The intent this request carries, when it is one. */
  intent: SentIntent | null;
  /** The voyage command this request carries, when it is one. */
  voyage: VoyageCommand | null;
  /** The parts this poll listed as held. */
  have: string;
}

/**
 * A voyage set or cancel. Every retry within one epoch sends the same commandId, so the server applies it
 * once. The first join of a new epoch settles one that still waits (`settleOrders`).
 */
interface VoyageCommand {
  commandId: string;
  order: { waypoints: VoyageWaypoint[]; sails: VoyageSails } | 'cancel';
}

interface SentIntent {
  seq: number;
  order: HelmOrder;
}

type Listener<A extends unknown[]> = (...args: A) => void;

class Listeners<A extends unknown[]> {
  private readonly set = new Set<Listener<A>>();

  add(fn: Listener<A>): Unsubscribe {
    this.set.add(fn);
    return () => {
      this.set.delete(fn);
    };
  }

  emit(...args: A): void {
    for (const fn of [...this.set]) fn(...args);
  }
}

function sameOrder(a: HelmOrder, b: HelmOrder): boolean {
  return (
    a.headingDeg === b.headingDeg &&
    a.sails === b.sails &&
    a.rowing === b.rowing &&
    a.stopAt?.x === b.stopAt?.x &&
    a.stopAt?.z === b.stopAt?.z
  );
}

function duelHoldsHelm({ duel }: Pick<JoinResponse, 'duel'>): boolean {
  return duel?.phase === 'countdown' || duel?.phase === 'fighting';
}

export class SyncClient {
  readonly clock: ServerClock;
  private readonly deps: SyncClientDeps;
  private readonly tuning: NetSyncTuning;
  private readonly maxBackoffMs: number;
  private readonly joinId: string | null;
  private readonly newCommandId: () => string;

  private readonly stateListeners = new Listeners<[state: SyncState, previous: SyncState]>();
  private readonly planListeners = new Listeners<[plan: MovementPlan, join?: JoinResponse]>();
  private readonly rosterListeners = new Listeners<[entries: RosterEntry[], serverNow: number, reply: SyncResponse]>();
  private readonly windListeners = new Listeners<[wind: PlanWind]>();
  private readonly errorListeners = new Listeners<[error: SyncError]>();
  private readonly voyageListeners = new Listeners<[voyage: VoyageReport | null, source: VoyageSource]>();

  private currentState: SyncState = 'idle';
  /** Bumped by `join` and `leave`. Answers to requests of an older generation are discarded. */
  private generation = 0;
  private inFlight = false;
  private wakeHandle: unknown = null;
  private hasWake = false;

  private scene: { sceneId: string; hullId: string } | null = null;
  private needJoin = false;
  /** Set while the join to send is an automatic re-join: the epoch this tab last held. */
  private resumeEpoch: number | null = null;
  private currentEpoch: number | null = null;
  private inDuel = false;
  private plan: MovementPlan | null = null;
  private localWind: PlanWind | null = null;
  private leaseUntil: number | null = null;

  private nextSeq = 1;
  /** Latest order from the helm that has not been sent. */
  private pendingOrder: HelmOrder | null = null;
  /** An intent whose answer was lost: resent with the same seq. */
  private retryIntent: SentIntent | null = null;
  /** The last order sent in this epoch, to skip repeats and to restore it after a re-join. */
  private lastOrder: HelmOrder | null = null;
  private lastIntentSentAtMs = Number.NEGATIVE_INFINITY;
  /** Latest voyage command not yet answered: sent, or resent with the same id after a failure. */
  private pendingVoyage: VoyageCommand | null = null;
  private voyageReport: VoyageReport | null = null;

  /** What this tab holds of the last sync answer, so the next one can leave it out. */
  private readonly parts = new SyncParts();

  private hidden = false;
  private nextPollMs: number;
  private pollBaseMs = 0;
  /** How many polls still follow the ordinary pace instead of the quiet one: a visit changed, the ship left her berth or an answer was lost. */
  private stirred = 0;
  private failures = 0;
  private retryAtMs = Number.NEGATIVE_INFINITY;
  /** Set by `wake` while a request is out: if that one fails, the next follows at once. */
  private retrySoon = false;
  /** How often the player signed in again: a 401 to a request from before says nothing about this session. */
  private signIns = 0;

  private leaving: { epoch: number | null; done: () => void } | null = null;
  private leavePromise: Promise<void> | null = null;

  constructor(deps: SyncClientDeps, options: SyncClientOptions = {}) {
    this.deps = deps;
    this.tuning = resolveTuning(options.tuning);
    this.clock = options.clock ?? new ServerClock();
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    if (options.joinId !== undefined && !isJoinId(options.joinId)) {
      throw new RangeError('joinId must be 8 to 64 characters from A-Z, a-z, 0-9, _ and -');
    }
    this.joinId = options.joinId ?? null;
    this.newCommandId = options.newCommandId ?? newId;
    this.nextPollMs = this.tuning.pollMs;
  }

  get state(): SyncState {
    return this.currentState;
  }

  /** Session epoch of this tab, or null before the first join answer. */
  get epoch(): number | null {
    return this.currentEpoch;
  }

  /** Newest own plan accepted so far. */
  get ownPlan(): MovementPlan | null {
    return this.plan;
  }

  /** The voyage as last reported, or null when there is none. */
  get voyage(): VoyageReport | null {
    return this.voyageReport;
  }

  /**
   * True while the ship follows a voyage, or a voyage order waits to be sent. Steering then
   * cancels it: the game should send no helm orders of its own meanwhile.
   */
  get voyageActive(): boolean {
    if (this.pendingVoyage !== null) return this.pendingVoyage.order !== 'cancel';
    return this.voyageReport?.status === 'sailing';
  }

  /** Server time the lease runs to, as last reported. */
  get leaseUntilMs(): number | null {
    return this.leaseUntil;
  }

  /** Estimate of server time now. Evaluate plans at this time. */
  serverNow(): number {
    return this.clock.now(this.deps.now());
  }

  onState(fn: (state: SyncState, previous: SyncState) => void): Unsubscribe {
    return this.stateListeners.add(fn);
  }

  onOwnPlan(fn: (plan: MovementPlan, join?: JoinResponse) => void): Unsubscribe {
    return this.planListeners.add(fn);
  }

  onRoster(fn: (entries: RosterEntry[], serverNow: number, reply: SyncResponse) => void): Unsubscribe {
    return this.rosterListeners.add(fn);
  }

  onWind(fn: (wind: PlanWind) => void): Unsubscribe {
    return this.windListeners.add(fn);
  }

  onError(fn: (error: SyncError) => void): Unsubscribe {
    return this.errorListeners.add(fn);
  }

  /**
   * Join, command and changed sync reports unless a newer order is pending. A join
   * that ends an absence reports `distanceSailedM` above 0 once.
   */
  onVoyage(fn: (voyage: VoyageReport | null, source: VoyageSource) => void): Unsubscribe {
    return this.voyageListeners.add(fn);
  }

  /** Claim control of the ship for this tab in `sceneId`. Also restarts a stopped client. */
  join(sceneId: string, hullId: string): void {
    this.generation += 1;
    this.finishLeave();
    this.scene = { sceneId, hullId };
    this.stirred = 0;
    this.needJoin = true;
    this.resumeEpoch = null;
    this.pendingOrder = null;
    this.retryIntent = null;
    this.lastOrder = null;
    this.pendingVoyage = null;
    this.voyageReport = null;
    this.failures = 0;
    this.retryAtMs = Number.NEGATIVE_INFINITY;
    this.setState('joining');
    this.pump();
  }

  /**
   * Sail through `waypoints` (world metres) under `sails`, from wherever the ship is when the
   * server applies it. The voyage carries on while this tab is closed. A later call replaces
   * the route; a helm order or `cancelVoyage` ends it. Retries reuse the command's id, so the
   * server applies it once. Ignored unless joined, joining or signed out; throws a RangeError for a route
   * the server would reject on its shape.
   */
  setVoyage(waypoints: readonly VoyageWaypoint[], sails: VoyageSails = 'full'): void {
    if (waypoints.length < 1 || waypoints.length > this.tuning.voyageMaxWaypoints) {
      throw new RangeError(`a voyage has 1 to ${this.tuning.voyageMaxWaypoints} waypoints`);
    }
    if (!waypoints.every((wp) => Number.isFinite(wp.x) && Number.isFinite(wp.z))) {
      throw new RangeError('waypoints need finite x and z');
    }
    if (!VOYAGE_SAILS.includes(sails)) throw new RangeError('voyage sails must be full or reefed');
    if (!this.takesVoyages()) return;
    this.pendingVoyage = {
      commandId: this.commandId(),
      order: { waypoints: waypoints.map(({ x, z }) => ({ x, z })), sails },
    };
    // The voyage replaces any helm order still waiting; a re-join must not restore one either.
    this.pendingOrder = null;
    this.retryIntent = null;
    this.lastOrder = null;
    this.pump();
  }

  /** End the voyage: the ship holds where it is under furled sails. Ignored as `setVoyage` is. */
  cancelVoyage(): void {
    if (!this.takesVoyages()) return;
    this.pendingVoyage = { commandId: this.commandId(), order: 'cancel' };
    this.pump();
  }

  /** The helm works until the page asks for the password, so an order given meanwhile waits for `resume`. */
  private takesVoyages(): boolean {
    return this.isActive() || this.currentState === 'signed_out';
  }

  private commandId(): string {
    const id = this.newCommandId();
    if (!isCommandId(id))
      throw new RangeError('newCommandId must return 16 to 64 characters from A-Z, a-z, 0-9, _ and -');
    return id;
  }

  /**
   * Order a heading, sail setting and oars. Only the latest order is kept, and an order equal to
   * the last one sent is dropped, so this may be called every frame. Ignored unless joined or
   * joining. Throws a RangeError for an order the server would reject.
   */
  steer(order: HelmOrder): void {
    if (!Number.isFinite(order.headingDeg)) throw new RangeError('headingDeg must be a finite number');
    if (order.stopAt && ![order.stopAt.x, order.stopAt.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 5_000_000))
      throw new RangeError('stopAt needs bounded x and z');
    if (!SAIL_SETTINGS.includes(order.sails)) throw new RangeError('sails must be full, reefed or furled');
    if (!this.isActive()) return;
    const next: HelmOrder = {
      headingDeg: ((order.headingDeg % 360) + 360) % 360,
      sails: order.sails,
      rowing: order.rowing === true,
      ...(order.stopAt ? { stopAt: { x: order.stopAt.x, z: order.stopAt.z } } : {}),
    };
    const latest = this.pendingOrder ?? this.retryIntent?.order ?? this.lastOrder;
    if (latest !== null && sameOrder(latest, next)) return;
    // Manual control wins: an order given after a voyage command supersedes it.
    if (this.pendingVoyage?.order !== 'cancel') this.pendingVoyage = null;
    this.pendingOrder = next;
    this.pump();
  }

  /** The helm order that will be sent next: after a re-join, the one the player last gave. */
  get waitingOrder(): HelmOrder | null {
    return this.pendingOrder;
  }

  /** End a quiet wait. The next poll goes out as soon as the ordinary pace allows. */
  stir(polls = 1): void {
    if (!this.isActive()) return;
    this.stirred = Math.max(this.stirred, polls);
    this.pump();
  }

  /**
   * Slow the polls down while the tab is hidden. Becoming visible polls as soon as one is due and
   * drops any wait left over from failures while nobody was looking.
   */
  setHidden(hidden: boolean): void {
    if (this.hidden === hidden) return;
    this.hidden = hidden;
    if (hidden) this.pump();
    else this.wake();
  }

  /**
   * The player or the network is back: try again now. A sleeping tab or a computer waking up has
   * often failed several times, and the ship stands still until the client is live again.
   */
  wake(): void {
    if (!this.isActive()) return;
    this.failures = 0;
    this.retryAtMs = Number.NEGATIVE_INFINITY;
    // A request sent before the pause may still fail on a dead connection.
    this.retrySoon = this.inFlight;
    this.pump();
  }

  /**
   * The same account signed in again. A client that stopped as `signed_out` takes its ship back as
   * after a lost lease: it names the epoch it held, so another tab that has the helm by now keeps it,
   * and the orders the server never took wait for the epoch it gets.
   */
  resume(): void {
    this.signIns += 1;
    if (this.currentState !== 'signed_out') return;
    this.failures = 0;
    this.retryAtMs = Number.NEGATIVE_INFINITY;
    this.setState(this.currentEpoch === null ? 'joining' : 'reconnecting');
    this.pump();
  }

  /**
   * Stop and tell the server, which halts the ship and takes it off the rosters. The state is
   * `stopped` at once; the promise settles when the leave request has been answered or has
   * failed. During an accepted duel the server refuses leave. Stop this client locally
   * and let a rejoin or lease expiry settle the ship.
   */
  leave(): Promise<void> {
    if (this.leaving !== null && this.leavePromise !== null) return this.leavePromise;
    if (!this.isActive()) {
      this.clearWake();
      if (this.currentState === 'idle') this.setState('stopped');
      return Promise.resolve();
    }
    this.generation += 1;
    this.pendingOrder = null;
    this.retryIntent = null;
    this.pendingVoyage = null;
    this.needJoin = false;
    this.leavePromise = new Promise<void>((resolve) => {
      this.leaving = { epoch: this.inDuel ? null : this.currentEpoch, done: resolve };
    });
    const promise = this.leavePromise;
    this.setState('stopped');
    this.pump();
    return promise;
  }

  isActive(): boolean {
    return (
      this.currentState === 'joining' ||
      this.currentState === 'catching_up' ||
      this.currentState === 'live' ||
      this.currentState === 'reconnecting'
    );
  }

  private setState(next: SyncState): void {
    const previous = this.currentState;
    if (previous === next) return;
    this.currentState = next;
    this.stateListeners.emit(next, previous);
  }

  private clearWake(): void {
    if (!this.hasWake) return;
    this.deps.clearTimer(this.wakeHandle);
    this.hasWake = false;
    this.wakeHandle = null;
  }

  private wakeIn(ms: number): void {
    this.hasWake = true;
    this.wakeHandle = this.deps.setTimer(
      () => {
        this.hasWake = false;
        this.wakeHandle = null;
        this.pump();
      },
      Math.max(0, Math.ceil(ms)),
    );
  }

  private pollIntervalMs(): number {
    if (this.hidden) return Math.max(this.nextPollMs, this.tuning.hiddenPollMs);
    return this.stirred ? Math.min(this.nextPollMs, this.tuning.pollMs) : this.nextPollMs;
  }

  /** Send the most urgent request that is due, or set one timer for the next thing to do. */
  private pump(): void {
    this.clearWake();
    if (this.inFlight) return;
    if (this.leaving !== null) {
      if (this.leaving.epoch === null) this.finishLeave();
      else this.send('leave', { epoch: this.leaving.epoch });
      return;
    }
    if (!this.isActive() || this.scene === null) return;
    const now = this.deps.now();
    if (now < this.retryAtMs) {
      this.wakeIn(this.retryAtMs - now);
      return;
    }
    if (this.needJoin || this.currentEpoch === null) {
      this.send('join', this.joinBody(this.scene));
      return;
    }
    const epoch = this.currentEpoch;
    const pollDueAtMs = this.pollBaseMs + this.pollIntervalMs();
    // An overdue poll goes first. On a slow link intents alone could otherwise fill every slot,
    // and the lease, the roster and the plan renewal all ride on the poll.
    if (now >= pollDueAtMs) {
      this.stirred = Math.max(0, this.stirred - 1);
      this.pollBaseMs = Number.NEGATIVE_INFINITY; // A lost poll stays due after backoff.
      const town = this.deps.town?.();
      const look = this.deps.look?.() && { look: true };
      const crisis = this.deps.crisis?.();
      this.send('sync', {
        epoch,
        have: this.parts.have,
        ...(town ? { town } : {}),
        ...look,
        ...(crisis !== undefined && { crisis }),
      });
      return;
    }
    if (this.pendingVoyage !== null) {
      this.sendVoyage(epoch, this.pendingVoyage);
      return;
    }
    let wakeAtMs = pollDueAtMs;
    if (this.retryIntent !== null && this.pendingOrder !== null) this.retryIntent = null;
    if (this.retryIntent !== null) {
      this.sendIntent(epoch, this.retryIntent);
      return;
    }
    if (this.pendingOrder !== null) {
      const dueAtMs = this.lastIntentSentAtMs + this.tuning.intentMinIntervalMs;
      if (now >= dueAtMs) {
        const intent: SentIntent = { seq: this.nextSeq, order: this.pendingOrder };
        this.nextSeq += 1;
        this.pendingOrder = null;
        this.sendIntent(epoch, intent);
        return;
      }
      wakeAtMs = Math.min(wakeAtMs, dueAtMs);
    }
    this.wakeIn(wakeAtMs - now);
  }

  private joinBody(scene: { sceneId: string; hullId: string }): JoinRequest {
    const body: JoinRequest = { sceneId: scene.sceneId, hullId: scene.hullId };
    if (this.joinId !== null) {
      body.joinId = this.joinId;
      // Only an automatic re-join says which epoch it resumes. The server then refuses it with
      // `superseded` if another tab joined meanwhile, instead of taking the ship back from it.
      if (this.resumeEpoch !== null) body.resumeEpoch = this.resumeEpoch;
    }
    return body;
  }

  private sendIntent(epoch: number, intent: SentIntent): void {
    this.lastIntentSentAtMs = this.deps.now();
    this.lastOrder = intent.order;
    this.send('intent', { epoch, seq: intent.seq, ...intent.order }, intent);
  }

  private sendVoyage(epoch: number, command: VoyageCommand): void {
    const { commandId, order } = command;
    const body: VoyageRequest =
      order === 'cancel'
        ? { epoch, commandId, cancel: true }
        : { epoch, commandId, waypoints: order.waypoints, sails: order.sails };
    this.send('voyage', body, null, command);
  }

  private send(
    kind: SyncRequestKind,
    body: unknown,
    intent: SentIntent | null = null,
    voyage: VoyageCommand | null = null,
  ): void {
    this.inFlight = true;
    const { have } = this.parts;
    const { generation, signIns } = this;
    const request: Request = { kind, generation, signIns, sentAtMs: this.deps.now(), intent, voyage, have };
    let answer: Promise<TransportResponse>;
    try {
      answer = this.deps.transport.post(MOVEMENT_PATHS[kind], body);
    } catch (error) {
      answer = Promise.reject(error instanceof Error ? error : new Error('transport failed'));
    }
    void answer.then(
      (response) => this.complete(request, response),
      () => this.complete(request, null),
    );
  }

  private complete(request: Request, response: TransportResponse | null): void {
    this.inFlight = false;
    try {
      if (request.kind === 'leave') {
        this.onLeaveDone(request, response);
      } else if (request.generation !== this.generation) {
        this.onDiscarded(request, response);
      } else {
        this.handle(request, response);
      }
    } finally {
      this.pump();
    }
  }

  private isOk(response: TransportResponse | null): response is TransportResponse {
    return response !== null && response.status >= 200 && response.status < 300;
  }

  private feedClock(request: Request, serverTimeMs: number): void {
    this.clock.addSample(request.sentAtMs, this.deps.now(), serverTimeMs);
  }

  private onLeaveDone(request: Request, response: TransportResponse | null): void {
    if (this.isOk(response)) {
      try {
        this.feedClock(request, parseLeaveResponse(response.body).serverTimeMs);
      } catch (error) {
        if (!(error instanceof ProtocolError)) throw error;
      }
    }
    if (request.generation === this.generation) this.finishLeave();
  }

  /** An answer to a request made before `join` or `leave` was called again. */
  private onDiscarded(request: Request, response: TransportResponse | null): void {
    if (!this.isOk(response)) return;
    try {
      // The other captain may have accepted the offer while our final poll was in flight.
      if (request.kind === 'sync' && this.leaving !== null) {
        const answer = parseSyncResponse(this.parts.merge(response.body, request.have));
        if (answer.plan.epoch === this.currentEpoch) {
          this.leaving.epoch = duelHoldsHelm(answer) ? null : this.currentEpoch;
        }
      }
      if (request.kind !== 'join') return;
      const joined = parseJoinResponse(response.body);
      this.feedClock(request, joined.serverTimeMs);
      // Use the newly issued epoch if the ship is free to leave.
      if (this.leaving !== null) this.leaving.epoch = duelHoldsHelm(joined) ? null : joined.epoch;
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error;
    }
  }

  private finishLeave(): void {
    const leaving = this.leaving;
    if (leaving === null) return;
    this.leaving = null;
    this.leavePromise = null;
    this.currentEpoch = null;
    this.inDuel = false;
    leaving.done();
  }

  private handle(request: Request, response: TransportResponse | null): void {
    if (response === null) {
      this.fail(request, { request: request.kind, status: 0, code: 'network', message: 'No answer from the server' });
      return;
    }
    const { status, body } = response;
    if (
      request.kind === 'join' &&
      status === 202 &&
      typeof body === 'object' &&
      body !== null &&
      'catchingUp' in body &&
      body.catchingUp === true
    ) {
      // The server committed a checkpoint but has not granted control yet. Retry the same join.
      this.failures = 0;
      this.retryAtMs = this.deps.now() + 1000;
      this.setState('catching_up');
      return;
    }
    if (this.isOk(response)) {
      try {
        this.onSuccess(request, response.body);
      } catch (error) {
        if (!(error instanceof ProtocolError)) throw error;
        this.fail(request, { request: request.kind, status, code: 'protocol', message: error.message });
      }
      return;
    }
    const error = this.describe(request.kind, response);
    if (status === 401 && request.signIns === this.signIns) {
      this.awaitSignIn(request, error);
    } else if (status === 409 && error.code === 'superseded') {
      this.stop('superseded', error);
    } else if (status === 409 && (error.code === 'lease_expired' || error.code === 'not_joined')) {
      this.rejoin(request, error);
    } else if (status === 401) {
      // Sent before the player signed in again.
      this.rejoin(request, error);
    } else if (status === 403 && GUEST_VOYAGE_ENDED.includes(error.code)) {
      // Guest play closed, a harbour master removed this guest ship, or the guest signed in: retrying cannot help.
      this.stop('stopped', error);
    } else if (
      request.kind === 'voyage' &&
      (error.code === 'idempotency_conflict' || (status >= 400 && status < 500 && status !== 408 && status !== 429))
    ) {
      // A refused route (blocked, too long, guest): drop it; the ship keeps its current orders.
      this.markReachable();
      if (this.pendingVoyage !== request.voyage) return;
      this.pendingVoyage = null;
      this.errorListeners.emit(error);
    } else if (status === 429 || status >= 500 || status < 400 || status === 409 || status === 408) {
      this.fail(request, error);
    } else if (request.kind === 'join') {
      // Unknown scene or hull, or a refused request: trying again cannot help.
      this.stop('stopped', error);
    } else if (request.kind === 'intent') {
      // The server refused this order. Drop it and carry on; the next order gets a new seq.
      this.markReachable();
      this.errorListeners.emit(error);
    } else {
      this.fail(request, error);
    }
  }

  private describe(kind: SyncRequestKind, response: TransportResponse): SyncError {
    try {
      const { error } = parseApiError(response.body);
      const described: SyncError = { request: kind, status: response.status, code: error.code, message: error.message };
      if (error.leg !== undefined) described.leg = error.leg;
      return described;
    } catch (thrown) {
      if (!(thrown instanceof ProtocolError)) throw thrown;
      return { request: kind, status: response.status, code: `http_${response.status}`, message: 'Request failed' };
    }
  }

  private onSuccess(request: Request, body: unknown): void {
    if (request.kind === 'join') {
      const joined = parseJoinResponse(body);
      this.feedClock(request, joined.serverTimeMs);
      this.onJoined(request, joined);
    } else if (request.kind === 'intent') {
      const answer = parseIntentResponse(body);
      this.feedClock(request, answer.serverTimeMs);
      this.onIntentAnswer(request, answer);
    } else if (request.kind === 'voyage') {
      const answer = parseVoyageResponse(body);
      this.feedClock(request, answer.serverTimeMs);
      this.onVoyageAnswer(request, answer);
    } else {
      const whole = this.parts.merge(body, request.have);
      if (whole === null && request.have !== '') {
        // The answer leaves out something this tab does not hold. Ask for all of it at once.
        this.markReachable();
        this.pollBaseMs = Number.NEGATIVE_INFINITY;
        return;
      }
      const answer = parseSyncResponse(whole);
      this.feedClock(request, answer.serverTimeMs);
      this.onSynced(answer, request.sentAtMs);
    }
  }

  private onJoined(request: Request, joined: JoinResponse): void {
    const resumed = this.resumeEpoch !== null;
    this.needJoin = false;
    this.resumeEpoch = null;
    // A join the server replays keeps the epoch, and with it the intent sequence.
    const lastEpoch = this.currentEpoch;
    if (joined.epoch !== lastEpoch) this.nextSeq = 1;
    this.currentEpoch = joined.epoch;
    this.inDuel = duelHoldsHelm(joined);
    this.leaseUntil = joined.leaseUntilMs;
    if (joined.leaseUntilMs <= joined.serverTimeMs) {
      // The server replayed an epoch whose lease has ended: this tab holds nothing yet. Resume
      // that epoch right away instead of waiting for a poll to be refused. If the join sent
      // already was such a resume, or cannot be one, wait first so this can never spin.
      this.needJoin = true;
      const canResume = this.joinId !== null && joined.epoch >= 1;
      if (canResume) this.resumeEpoch = joined.epoch;
      if (canResume && !resumed) return;
      const message = 'The join answer carried a lease that had already ended';
      this.fail(request, { request: 'join', status: 200, code: 'lease_expired', message });
      return;
    }
    this.parts.reset();
    const report = joined.voyage ?? null;
    // An unanswered intent belonged to the old epoch. Its order is sent again as a new intent.
    this.pendingOrder ??= this.retryIntent?.order ?? null;
    this.retryIntent = null;
    const waited = this.pendingVoyage;
    if (lastEpoch !== null && joined.epoch !== lastEpoch) this.settleOrders(report);
    this.setPollInterval(joined.nextPollMs);
    this.pollBaseMs = this.deps.now();
    this.markReachable();
    // A join starts a new session: its plan replaces the old one whatever the numbers say.
    this.plan = joined.plan;
    this.planListeners.emit(joined.plan, joined);
    if (joined.plan.wind !== undefined) this.acceptWind(joined.plan.wind);
    // A helm order that waits was given after any voyage and ends it, so she no longer sails that one. An end
    // that this tab knew is older than such an order, and than a course that waited.
    const known = this.voyageReport;
    const news = report !== null && (report.rev !== known?.rev || known.status === 'sailing');
    const ordered = this.pendingOrder !== null;
    const replaced = ordered || (waited !== null && waited.order !== 'cancel' && this.pendingVoyage === null);
    const old = report?.status === 'sailing' ? ordered : replaced && !news;
    this.voyageReport = old ? null : report;
    // A rejoin can report an older course while the latest edit still needs to be retried.
    if (this.pendingVoyage === null) this.voyageListeners.emit(this.voyageReport, 'join');
    // The captain's stop is on its way, but the marks she passed meanwhile are behind her.
    else if (this.pendingVoyage.order === 'cancel' && news) this.voyageListeners.emit(report, 'join');
  }

  /**
   * A new epoch: the server has sailed her alone. A course that waits, sent or not, may name marks that she
   * has passed by now, so the voyage of the join counts and the captain gives the course again. A stop is
   * still wanted while she sails, but without one no helm order may end that voyage.
   */
  private settleOrders(report: VoyageReport | null): void {
    const sails = report?.status === 'sailing';
    if (this.pendingVoyage !== null) {
      const stop = this.pendingVoyage.order === 'cancel' && sails;
      this.pendingVoyage = stop ? { commandId: this.commandId(), order: 'cancel' } : null;
    }
    if (sails && this.pendingVoyage === null) this.pendingOrder = null;
  }

  private onVoyageAnswer(request: Request, answer: VoyageResponse): void {
    if (this.pendingVoyage === request.voyage) this.pendingVoyage = null;
    this.leaseUntil = answer.leaseUntilMs;
    this.markReachable();
    this.noteDeparture();
    this.acceptOwnPlan(answer.plan);
    if (answer.plan.wind !== undefined) this.acceptWind(answer.plan.wind);
    // Retain the last accepted course if the next edit fails, but never confirm that edit early.
    this.voyageReport = answer.voyage;
    if (this.pendingVoyage === null) this.voyageListeners.emit(answer.voyage, 'command');
  }

  private onIntentAnswer(request: Request, answer: IntentResponse): void {
    this.retryIntent = null;
    this.leaseUntil = answer.leaseUntilMs;
    this.markReachable();
    this.noteDeparture();
    this.acceptOwnPlan(answer.plan);
    if (answer.plan.wind !== undefined) this.acceptWind(answer.plan.wind);
    const sent = this.unanswered(request);
    const storedSeq = answer.plan.intent?.seq;
    if (answer.outcome === 'stale' && sent !== null && storedSeq !== undefined && storedSeq > sent.seq) {
      // The server counts further than this client does. Catch up and give the order again.
      this.nextSeq = Math.max(this.nextSeq, storedSeq + 1);
      this.pendingOrder ??= sent.order;
    }
  }

  private onSynced(answer: SyncResponse, sentAtMs: number): void {
    this.inDuel = duelHoldsHelm(answer);
    this.leaseUntil = answer.leaseUntilMs;
    this.setPollInterval(answer.nextPollMs);
    // Measure combat polls from send time, leaving a slot for helm input even
    // when the response itself took longer than the entire poll interval.
    const now = this.deps.now();
    this.pollBaseMs =
      answer.kraken?.pollMs || (answer.duel && answer.duel.phase !== 'finished')
        ? Math.max(sentAtMs, now - this.nextPollMs + this.tuning.intentMinIntervalMs)
        : now;
    this.markReachable();
    this.acceptOwnPlan(answer.plan);
    this.acceptWind(answer.wind);
    this.rosterListeners.emit(answer.roster, this.serverNow(), answer);
    const voyage = answer.voyage ?? null;
    // A command or helm order still to be sent ends the voyage reported here; a cancelled one stays reported until replaced.
    if (this.pendingVoyage !== null || this.pendingOrder !== null || this.retryIntent !== null) return;
    if (voyage === null && this.voyageReport?.status === 'cancelled') return;
    if (JSON.stringify(voyage) === JSON.stringify(this.voyageReport)) return;
    this.voyageReport = voyage;
    this.voyageListeners.emit(voyage, 'sync');
  }

  /** An order given at rest may take the ship off her berth, where the server allowed the quiet pace. */
  private noteDeparture(): void {
    if (this.ownPlan?.start.v === 0) this.stirred = Math.max(this.stirred, 1);
  }

  private setPollInterval(ms: number): void {
    this.nextPollMs = Math.min(Math.max(ms, MIN_POLL_MS), MAX_POLL_MS);
  }

  /** Plans are ordered by (epoch, rev), so a late sync answer cannot undo a newer intent answer. */
  private acceptOwnPlan(plan: MovementPlan): void {
    if (!isNewerPlan(plan, this.plan)) return;
    this.plan = plan;
    this.planListeners.emit(plan);
  }

  private acceptWind(wind: PlanWind): void {
    // Wind varies with position and publication blending even within a forecast revision.
    const last = this.localWind;
    if (
      last &&
      last.rev === wind.rev &&
      last.fromDeg === wind.fromDeg &&
      last.kn === wind.kn &&
      last.sea === wind.sea &&
      last.source === wind.source &&
      last.stale === wind.stale &&
      last.cloud === wind.cloud &&
      last.rain === wind.rain
    )
      return;
    this.localWind = wind;
    this.windListeners.emit(wind);
  }

  private markReachable(): void {
    this.failures = 0;
    this.retrySoon = false;
    this.retryAtMs = Number.NEGATIVE_INFINITY;
    this.setState('live');
  }

  /**
   * The helm order of a request without a good answer, to be given again. Voyage commands are sent
   * before helm orders, so one that waits now came later: the captain has replaced this order.
   */
  private unanswered(request: Request): SentIntent | null {
    return this.pendingVoyage === null ? request.intent : null;
  }

  /**
   * No usable answer: wait `pollMs · 2^n`, capped, then try the most urgent request again. While
   * the lease is still live the wait never runs past its end, so an outage shorter than the
   * lease does not cost the session.
   */
  private fail(request: Request, error: SyncError): void {
    this.retryIntent = this.unanswered(request) ?? this.retryIntent;
    // Whatever went wrong with a poll, the next one asks for a complete answer.
    if (request.kind === 'sync') this.parts.reset();
    let delay = Math.min(this.tuning.pollMs * 2 ** this.failures, this.maxBackoffMs);
    const leaseLeftMs = this.leaseRetryWindowMs();
    if (leaseLeftMs !== null) delay = Math.min(delay, Math.max(leaseLeftMs, MIN_RETRY_MS));
    if (this.retrySoon) {
      this.retrySoon = false;
      delay = MIN_RETRY_MS;
    } else this.failures += 1;
    this.retryAtMs = this.deps.now() + delay;
    this.setState('reconnecting');
    this.errorListeners.emit(error);
  }

  /**
   * Time left in which a retry can still renew the lease, or null when the client does not
   * believe it holds a live one. Measured on the server clock, never the local wall clock.
   */
  private leaseRetryWindowMs(): number | null {
    if (this.needJoin || this.currentEpoch === null || this.leaseUntil === null || !this.clock.isSynced) return null;
    const left = this.leaseUntil - LEASE_RETRY_MARGIN_MS - this.serverNow();
    return left > 0 ? left : null;
  }

  /**
   * The server no longer has this session. Join again with the same scene and hull. A plain join
   * takes control from any other tab, so it waits for the usual backoff. A join that names the
   * epoch it resumes cannot: the server refuses it if another tab has joined since, so the first
   * one follows at once. A join that is itself refused always backs off, so this never loops.
   */
  private rejoin(request: Request, error: SyncError): void {
    this.prepareRejoin(request);
    if (request.kind !== 'join') {
      // The server answered, so failures from before no longer count.
      this.failures = 0;
      this.retrySoon = this.joinId !== null && this.resumeEpoch !== null;
    }
    this.fail({ ...request, intent: null }, error);
  }

  /** The session has ended: nothing is sent until `resume`, which joins again with the orders kept here. */
  private awaitSignIn(request: Request, error: SyncError): void {
    this.prepareRejoin(request);
    this.setState('signed_out');
    this.errorListeners.emit(error);
  }

  private prepareRejoin(request: Request): void {
    // The helm's last order must survive the new epoch, which starts with furled sails. Not
    // while a voyage sails: the server resumes it, and an order would cancel it.
    if (!this.voyageActive) this.pendingOrder ??= this.unanswered(request)?.order ?? this.lastOrder;
    this.retryIntent = null;
    this.lastOrder = null;
    this.needJoin = true;
    if (this.currentEpoch !== null && this.currentEpoch >= 1) this.resumeEpoch = this.currentEpoch;
  }

  private stop(state: 'superseded' | 'stopped', error: SyncError): void {
    this.pendingOrder = null;
    this.retryIntent = null;
    this.pendingVoyage = null;
    this.needJoin = false;
    this.setState(state);
    this.errorListeners.emit(error);
  }
}
