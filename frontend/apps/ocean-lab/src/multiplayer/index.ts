/**
 * Opt-in multiplayer for the ocean lab (`?mp=1`, docs/movement-sync.md). Joins the lab sea through
 * SyncClient, turns the helm into intents, keeps the owner's simulator near its server plan and
 * draws the other captains. Without the flag none of this is created and the lab is unchanged.
 *
 * Network cadence is SyncClient's: this module calls `steer` at most once per frame with an order
 * that only changes on a real helm change, and never sends a position. While a voyage sails
 * (docs/movement-sync.md#offline-voyages) it sends no helm orders at all: the server steers.
 */
import type { Scene } from '@babylonjs/core/scene';
import type {
  Vec2,
  FrameContext,
  HelmInput,
  OceanSystem,
  QualityPreset,
  ShipMotionState,
  ShipVisual,
  WaveSampler,
  WindState,
  WorldQuery,
} from '@aos/contracts';
import {
  evaluatePlan,
  GUEST_VOYAGE_ENDED,
  reconcileOwner,
  Roster,
  SyncClient,
  type MovementPlan,
  type HullCondition,
  type KrakenReport,
  type Duel,
  type TrajectoryPose,
  type PlanWind,
  type RosterEntry,
  type SeaState,
  type SyncError,
  type SyncState,
  type TownPose,
  type TownOrder,
  type VoyageReport,
  type VoyageSails,
  type VoyageSource,
  newId,
} from '@aos/net-sync';
import { connectionBadge, reconcilesOwner } from './connection';
import { helmRelay } from './helmRelay';
import type { HelmOrder, HelmReading } from './intent';
import {
  correctedState,
  correctionGapM,
  observerPosition,
  ownerPose,
  reachedStop,
  voyageHelm,
  type OwnerPoseLike,
} from './owner';
import type { NameplateFilter } from './nameplates';
import { RemoteFleet, type RemoteSample, type RemoteShipInspection } from './remoteFleet';
import { ConnectionBadgeView } from './badge';
import { fetchTransport } from './transport';
import { onLostAnswer } from '../apiRequest';
import { SESSION_ENDED, SIGNED_IN_AGAIN } from '../sessionEvents';

export { multiplayerEnabled } from './flag';
export { awayNote, courseLost, keptCourse, voyageRefusal, voyageStops } from './voyage';
export {
  loadNameplateFilter,
  NAMEPLATE_FILTER_LABELS,
  NAMEPLATE_FILTERS,
  saveNameplateFilter,
  type NameplateFilter,
} from './nameplates';

/** Why the server ended a guest's voyage, with its message for the player. */
export interface GuestVoyageEnd {
  readonly code: string;
  readonly message: string;
}

export interface MultiplayerHost {
  readonly labelInset?: (width: number) => number;
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly ocean: Pick<OceanSystem, 'addWakeSource'>;
  readonly sampler: WaveSampler;
  readonly world: WorldQuery;
  readonly quality: QualityPreset;
  readonly assetBaseUrl: string;
  /** Absolute position of the local rendering origin. */
  readonly origin?: Vec2;
  onWind?(wind: PlanWind): void;
  town?(): TownOrder | undefined;
  look?(): boolean;
  crisis?(): string | undefined;
  onLog?(reply: { log?: unknown }): void;
  onTown?(own: TownPose | undefined, entries: RosterEntry[]): void;
  onStanding?(standing: unknown, toll?: unknown): void;
  onSea?(sea: SeaState, at: number): void;
  onPlan?(plan: MovementPlan): void;
  onKraken?(event: KrakenReport | undefined, at: number, plan: MovementPlan): void;
  onDuel?(duel: Duel | undefined, at: number, plan: MovementPlan, opponent?: MovementPlan): void;
  onHullContact?(): void;
  placeShips?(samples: RemoteSample[]): RemoteSample[];
  /** `order`: after an automatic re-join, the helm order this tab gave last and is about to repeat. */
  onJoin?(plan: MovementPlan, current: TrajectoryPose, condition?: HullCondition, order?: HelmOrder): void;
  onState?(state: SyncState): void;
  /** A voyage reported by a join, a sync or a voyage command; null when there is none. `ordered`: a helm order waits. */
  onVoyage?(voyage: VoyageReport | null, source: VoyageSource, ordered: boolean): void;
  onError?(error: SyncError): void;
  readonly sceneId: string;
  readonly hullId: string;
  /** The local simulator's latest fixed-step state. */
  motion(): ShipMotionState;
  /** Move the local simulator onto a corrected state; `snapped` resets its interpolation too. */
  applyOwner(state: ShipMotionState, snapped: boolean): void;
  /** A stopped voyage still owns the remaining marks until the captain takes over. */
  holdingCourse?(): boolean;
  helm(): HelmReading;
  /**
   * The server ended this guest's voyage (guest play closed, or the ship was removed). The
   * session has stopped; the game decides how to end the voyage. Never called for captains.
   */
  onGuestVoyageEnded?(end: GuestVoyageEnd): void;
}

export interface MultiplayerInspection {
  readonly state: SyncState;
  readonly badge: string;
  readonly epoch: number | null;
  readonly serverNowMs: number | null;
  readonly ownPlan: {
    readonly epoch: number;
    readonly rev: number;
    readonly end: string;
    readonly t0: number;
    /** Absolute world metres the plan starts from. */
    readonly start: { readonly x: number; readonly z: number };
  } | null;
  /** Where the server's plan has the local ship now, absolute world metres. */
  readonly serverAt: { readonly x: number; readonly z: number } | null;
  /** Distance from the local ship to its server pose at the last frame, metres. */
  readonly correctionM: number | null;
  readonly lastOrder: HelmOrder | null;
  readonly lastError: string | null;
  /** Set once the server ended this guest's voyage. */
  readonly guestVoyageEnded: GuestVoyageEnd | null;
  readonly voyage: VoyageReport | null;
  readonly voyageActive: boolean;
  /** Drawn around `origin`, which moves with this page's own ship. */
  readonly remotes: RemoteShipInspection[];
  readonly origin: Vec2;
}

export interface MultiplayerSession {
  observerPosition(utcMs: number, local: Vec2): Vec2;
  voyageHelm(): HelmInput | null;
  serverNowMs(): number | null;
  reachedStop(mark: Vec2): OwnerPoseLike | null;
  /** `nameplates`: the "Names over ships" preference, or 'off' while the HUD is hidden. */
  update(ctx: FrameContext, wind: WindState, lightsOn: boolean, nameplates: NameplateFilter): void;
  /** Hand over the helm's order now instead of at the next frame, which may come late or never in a hidden tab. */
  steer(): void;
  townChanged(): void;
  /** Leave the ship sailing through these absolute waypoints, online or not. */
  setVoyage(waypoints: readonly Vec2[], sails: VoyageSails): void;
  cancelVoyage(): void;
  readonly voyageActive: boolean;
  setQuality(q: QualityPreset): void;
  resize(): void;
  pick(x: number, y: number, touch: boolean): number | undefined;
  hailing(id: number): boolean;
  visual(id: number): ShipVisual | undefined;
  leaveForSignOut(this: void): Promise<(() => void) | undefined>;
  inspect(): MultiplayerInspection;
  dispose(): void;
}

export function startMultiplayer(host: MultiplayerHost): MultiplayerSession {
  const client = new SyncClient(
    {
      transport: fetchTransport(),
      town: () => host.town?.(),
      look: () => host.look?.() ?? false,
      crisis: () => host.crisis?.(),
      now: () => performance.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
    },
    // One identity per tab, reused for every join so a retried join replays its epoch.
    { joinId: newId() },
  );
  const roster = new Roster();
  const fleet = new RemoteFleet(host);
  const badge = new ConnectionBadgeView(host.canvas);
  let lastError: string | null = null;
  let lastCode: string | null = null;
  const relay = helmRelay(client, host);
  let orderEpoch: number | null = null;
  let correctionM: number | null = null;
  let guestEnded: GuestVoyageEnd | null = null;

  const currentBadge = () =>
    guestEnded
      ? { text: 'Guest voyage ended', tone: 'off' as const, detail: guestEnded.message }
      : connectionBadge(client.state, lastError, lastCode);
  const showState = (): void => badge.show(currentBadge());
  const unsubscribe = [
    client.onWind((wind) => host.onWind?.(wind)),
    client.onState((next) => {
      host.onState?.(next);
      if (next === 'signed_out') window.dispatchEvent(new Event(SESSION_ENDED));
      if (next === 'live') lastError = lastCode = null;
      if (next !== 'live' && next !== 'reconnecting') correctionM = null;
      showState();
    }),
    client.onError((error) => {
      lastError = error.message;
      lastCode = error.code;
      if (error.status === 403 && GUEST_VOYAGE_ENDED.includes(error.code) && !guestEnded) {
        guestEnded = { code: error.code, message: error.message };
        host.onGuestVoyageEnded?.(guestEnded);
      } else if (error.code !== 'network') {
        console.warn(`[multiplayer] ${error.request}: ${error.code} ${error.message}`);
      }
      host.onError?.(error);
      showState();
    }),
    client.onVoyage((voyage, source) => host.onVoyage?.(voyage, source, client.waitingOrder !== null)),
    client.onOwnPlan((plan: MovementPlan, joined) => {
      // A new epoch starts a new intent sequence: give the helm's order again.
      if (plan.epoch !== orderEpoch) {
        // A resumed voyage starts its plan at a checkpoint up to one step in the past.
        host.onJoin?.(
          plan,
          evaluatePlan(plan, client.serverNow()),
          joined?.condition,
          client.waitingOrder ?? undefined,
        );
        orderEpoch = plan.epoch;
        relay.reset();
      }
      if (joined) host.onDuel?.(joined.duel, joined.serverTimeMs, plan);
      host.onPlan?.(plan);
    }),
    client.onRoster((entries: RosterEntry[], serverNow: number, reply) => {
      host.onTown?.(reply.town, entries);
      host.onLog?.(reply);
      if (reply.standing !== undefined) host.onStanding?.(reply.standing, reply.toll);
      if (reply.sea) host.onSea?.(reply.sea, reply.serverTimeMs);
      host.onKraken?.(reply.kraken, reply.serverTimeMs, client.ownPlan ?? reply.plan);
      host.onDuel?.(
        reply.duel,
        reply.serverTimeMs,
        client.ownPlan ?? reply.plan,
        reply.duel ? entries.find((e) => e.actorId === reply.duel?.opponentId)?.plan : undefined,
      );
      roster.apply(entries, serverNow);
      reconcileFleet();
    }),
    // The connection may be gone. Learn it before the page asks again for what it missed (useRereads.ts):
    // the first poll can still get through, so the second comes soon too.
    onLostAnswer(() => client.stir(2)),
  ];

  function reconcileFleet(): void {
    fleet.reconcile(roster.actorIds().map((actorId) => ({ actorId, hullId: roster.entry(actorId)?.hullId ?? '' })));
  }

  const onVisibility = (): void => client.setHidden(document.hidden);
  const onWake = (): void => client.wake();
  // Never sent for a guest, nor for another account: that one reloads the page.
  const onSignedInAgain = (): void => client.resume();
  let leftWithPage = false;
  const onPageHide = (): void => {
    leftWithPage = client.isActive();
    void client.leave();
  };
  // Back and forward can restore this very page, with the ship it left on the way out.
  const onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted && leftWithPage) client.join(host.sceneId, host.hullId);
    leftWithPage = false;
  };
  document.addEventListener('visibilitychange', onVisibility);
  // Chrome freezes a tab left in the background and thaws it with this event.
  document.addEventListener('resume', onWake);
  window.addEventListener('online', onWake);
  window.addEventListener(SIGNED_IN_AGAIN, onSignedInAgain);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  client.setHidden(document.hidden);
  showState();
  client.join(host.sceneId, host.hullId);

  function evaluated(plan: MovementPlan) {
    const { x, z } = evaluatePlan(plan, client.serverNow());
    return { x, z };
  }

  function reconcile(dtSec: number): void {
    const plan = client.ownPlan;
    if (!plan || !reconcilesOwner(client.state) || !client.clock.isSynced) return;
    const local = host.motion();
    if (local.mooredAt) return; // Lab docking is not on the server yet; the ship rejoins its plan on casting off.
    const server = evaluatePlan(plan, client.serverNow());
    correctionM = correctionGapM(local, server);
    const corrected = reconcileOwner(ownerPose(local), server, dtSec);
    // When the server stops at the coast, continued local thrust would otherwise
    // push the bow through its clearance margin on every frame.
    if (!server.moving && ['coast', 'edge', 'arrived', 'contact'].includes(plan.end)) {
      if (plan.end === 'contact') host.onHullContact?.();
      host.applyOwner({ ...local, pos: { x: server.x, z: server.z }, speedMs: 0, headingRad: corrected.h }, false);
      return;
    }
    if (client.voyageActive && client.voyage?.status === 'sailing') {
      // The local tack planner cannot predict the server's turns at chart gates.
      // Read the continuous approved path, keeping local rig and wave animation.
      host.applyOwner(
        { ...local, pos: { x: server.x, z: server.z }, headingRad: server.h, speedMs: server.v },
        corrected.snapped,
      );
      return;
    }
    const next = correctedState(local, corrected);
    if (next) host.applyOwner(next, corrected.snapped);
  }

  function samples(serverNow: number): RemoteSample[] {
    const out: RemoteSample[] = [];
    for (const actorId of roster.actorIds()) {
      const entry = roster.entry(actorId);
      const pose = roster.pose(actorId, serverNow);
      if (!entry || !pose) continue;
      out.push({
        actorId,
        kind: entry.kind,
        offlineVoyage: entry.offlineVoyage ?? false,
        away: entry.away ?? false,
        name: entry.name,
        hullId: entry.hullId,
        gunPairs: entry.gunPairs ?? 0,
        dress: entry.dress,
        calling: entry.calling,
        wear: entry.wear,
        x: pose.x - (host.origin?.x ?? 0),
        z: pose.z - (host.origin?.z ?? 0),
        h: pose.h,
        v: pose.v,
        moving: pose.moving,
        opacity: roster.opacity(actorId, serverNow),
      });
    }
    return host.placeShips?.(out) ?? out;
  }

  let disposed = false;
  const session: MultiplayerSession = {
    async leaveForSignOut() {
      // A displaced tab must never reclaim another tab's helm if sign-out fails.
      if (!client.isActive()) return;
      await client.leave();
      return () => {
        if (!disposed && client.state === 'stopped') client.join(host.sceneId, host.hullId);
      };
    },
    voyageHelm: () =>
      client.voyageActive && client.voyage?.status === 'sailing' && client.ownPlan && client.clock.isSynced
        ? voyageHelm(client.ownPlan, client.serverNow())
        : null,
    reachedStop: (mark) =>
      !client.voyageActive && client.clock.isSynced ? reachedStop(client.ownPlan, mark, client.serverNow()) : null,
    serverNowMs: () => (client.clock.isSynced ? client.serverNow() : null),
    observerPosition: (utcMs, local) => observerPosition(client.clock.isSynced ? client.ownPlan : null, utcMs, local),
    update(ctx, wind, lightsOn, nameplates) {
      relay.steer();
      reconcile(ctx.dtSec);
      if (!client.clock.isSynced) return;
      const serverNow = client.serverNow();
      if (roster.sweep(serverNow).length) reconcileFleet();
      fleet.update(ctx, samples(serverNow), wind, lightsOn, nameplates, client.ownPlan?.actorId ?? null);
    },
    steer: () => relay.steer(),
    townChanged: () => client.stir(),
    setVoyage(waypoints, sails) {
      client.setVoyage(waypoints, sails);
      // It replaces the helm's order, also when it ends before the next frame.
      relay.reset();
    },
    cancelVoyage() {
      client.cancelVoyage();
      relay.reset();
    },
    get voyageActive() {
      return client.voyageActive;
    },
    setQuality(q) {
      fleet.setQuality(q);
    },
    resize() {
      fleet.resize();
    },
    pick: (x, y, touch) => fleet.pick(x, y, touch),
    hailing: (id) => !!roster.entry(id)?.hailing,
    visual: (id) => fleet.visual(id),
    inspect() {
      const plan = client.ownPlan;
      return {
        state: client.state,
        badge: currentBadge().text,
        epoch: client.epoch,
        serverNowMs: session.serverNowMs(),
        ownPlan: plan
          ? {
              epoch: plan.epoch,
              rev: plan.rev,
              end: plan.end,
              t0: plan.t0,
              start: { x: plan.start.x, z: plan.start.z },
            }
          : null,
        serverAt: plan ? evaluated(plan) : null,
        correctionM,
        lastOrder: relay.last,
        lastError,
        guestVoyageEnded: guestEnded,
        voyage: client.voyage,
        voyageActive: client.voyageActive,
        remotes: fleet.inspect(),
        origin: { x: host.origin?.x ?? 0, z: host.origin?.z ?? 0 },
      };
    },
    dispose() {
      disposed = true;
      for (const off of unsubscribe) off();
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('resume', onWake);
      window.removeEventListener('online', onWake);
      window.removeEventListener(SIGNED_IN_AGAIN, onSignedInAgain);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      void client.leave();
      roster.clear();
      fleet.dispose();
      badge.dispose();
      delete (window as MultiplayerWindow).__aosMultiplayer;
    },
  };
  // Lab test hook beside window.__aosLab: read-only inspection of the shared-sea session.
  (window as MultiplayerWindow).__aosMultiplayer = { inspect: () => session.inspect() };
  return session;
}

type MultiplayerWindow = Window & { __aosMultiplayer?: { inspect(): MultiplayerInspection } };
