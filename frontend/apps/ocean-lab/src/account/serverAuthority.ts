/**
 * The online game's trade authority (docs/ocean-lab.md#online-mode). The server owns the captain; this
 * class keeps a `TradeLabSave`-shaped mirror of the server's captain so the lab's per-frame readers
 * stay synchronous. Money and cargo are pessimistic: one command in flight, the mirror replaced by the
 * server's answer (refusals carry the current captain too). The pure lab rules run only as an instant
 * refusal before a request. Look and guide are optimistic and rolled back on refusal. Online code only:
 * loaded through mode.ts, never in the demo bundle.
 */
import type {
  ApiFailure,
  ApiResult,
  CaptainLookJson,
  CommandAnswer,
  GameApi,
  ServerCaptain,
  ServerFeatures,
} from '@aos/game-api';
import type { WorldQuery } from '@aos/contracts';
import {
  STARTER,
  buildSnapshot,
  checkDock,
  dailyFishingGrounds,
  executeTrade,
  formatMoney,
  freshSave,
  holdMassKg,
  isHull,
  isItem,
  newCaptain,
  quoteTrade,
  regionalEvents,
  shipPrices,
  transferCargo,
  withFishingGrounds,
  yardOrder,
  type CastOutcome,
  type LabCommand,
  type LabResult,
  type LabShipProbe,
  type Quote,
  type RegionalDay,
  type RegionalEvents,
  type Refusal,
  type SettlementControl,
  type TradeAuthority,
  type TradeFeatures,
  type TradeLabData,
  type TradeLabSave,
  type TradeLabSnapshot,
  type TradeReceipt,
  type TradeRequest,
  type TransferRequest,
  type YardItem,
} from '@aos/trade-lab';
import type { CachedVoyage, CaptainCache } from './captainCache';

/** What the player sees about the link to the server, as text (never colour alone). */
export type SyncStatus = 'syncing' | 'synced' | 'confirming' | 'retrying' | 'unreachable' | 'signed-out' | 'reload';

export const SYNC_LABELS: Readonly<Record<SyncStatus, string>> = {
  syncing: 'Syncing with the harbour master…',
  synced: 'Synced',
  confirming: 'Confirming…',
  retrying: 'No answer yet. Retrying…',
  unreachable: 'Harbour master unreachable. Your last confirmed purse and hold are shown.',
  'signed-out': 'Signed out. Sign in again to trade.',
  reload: 'A new version of Maestrale is ready. Reload to continue.',
};

export const MESSAGES = {
  waiting: 'Waiting for the harbour master…',
  offlineOnly: 'Offline demo only — opens when ships sail on server time',
  signedOut: 'Your session has ended. Sign in again to continue.',
  reload: SYNC_LABELS.reload,
  notConfirmed: 'Not confirmed. Your purse and hold now show what the server holds.',
  unreachable: 'The harbour master did not answer. Nothing changed. Try again shortly.',
  reset: 'Your captain is kept on the server. There is no save to reset.',
  closed: 'This service is closed on the server.',
} as const;

/** Server features the online client implements. Others stay off whatever the server says. */
const SUPPORTED: Readonly<Record<keyof TradeFeatures, string | null>> = {
  trade: 'trade',
  entrepot: 'entrepot',
  shipyard: 'shipyard',
  fishing: null,
  contracts: null,
  patrol: null,
  piracy: null,
  repair: null,
};

export function onlineFeatures(server: ServerFeatures): TradeFeatures {
  const out = {} as Record<keyof TradeFeatures, boolean>;
  for (const [name, serverName] of Object.entries(SUPPORTED) as [keyof TradeFeatures, string | null][])
    out[name] = serverName !== null && server[serverName] === true;
  return out;
}

const counts = (data: TradeLabData, value: Readonly<Record<string, number>>): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(value)) if (n > 0 && data.commodity(id)) out[id] = n;
  return out;
};

/** The server captain as the save shape the lab reads. Fields the server does not run keep their defaults. */
export function projectCaptain(data: TradeLabData, captain: ServerCaptain, base: TradeLabSave): TradeLabSave {
  const hull = isHull(captain.ship.activeHull) ? captain.ship.activeHull : STARTER;
  const owned = captain.ship.owned.filter(isItem);
  const dockedAt = captain.berth?.dockedAt ?? null;
  return {
    ...base,
    captain: {
      ...newCaptain(),
      hull,
      owned: owned.includes(hull) ? owned : [hull, ...owned],
      guide: captain.guide.enabled,
      oilUnits: captain.guide.oilUnits,
      profitMinor: captain.guide.profitMinor,
    },
    purseMinor: captain.purseMinor,
    hold: counts(data, captain.hold),
    entrepot: counts(data, captain.entrepot),
    storedOilUnits: captain.guide.storedOilUnits,
    dockedAt: dockedAt && data.settlement(dockedAt) ? dockedAt : null,
  };
}

const sameLook = (a: CaptainLookJson, b: CaptainLookJson): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);

const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 30_000;
/** After this long without a confirmed answer the command gives up and the mirror is refetched. */
export const RETRY_BUDGET_MS = 60_000;
const PERSIST_EVERY_SEC = 10;
const AUTO_UNDOCK_RETRY_SEC = 5;

function transient(error: ApiFailure): boolean {
  if (error.kind === 'network' || error.kind === 'timeout') return true;
  return error.kind === 'http' && (error.status === 429 || error.status === 503);
}

export interface ServerAuthorityDeps<Look> {
  readonly api: GameApi;
  readonly data: TradeLabData;
  readonly control: SettlementControl;
  readonly probe: LabShipProbe;
  readonly captain: ServerCaptain;
  readonly features: ServerFeatures;
  /** False when the captain came from the browser cache: the first command waits for a revalidation. */
  readonly synced: boolean;
  /** The server's rules differ from this build's: every command is refused until the page reloads. */
  readonly rulesChanged?: boolean;
  readonly cache: CaptainCache;
  readonly voyage: CachedVoyage | null;
  readonly lookOf: (captain: ServerCaptain) => Look;
  readonly lookJson: (look: Look) => CaptainLookJson;
  readonly newCommandId: () => string;
  readonly sleep: (ms: number) => Promise<void>;
  readonly nowMs: () => number;
  readonly onStatus?: (status: SyncStatus) => void;
  /**
   * The server's captain moved under the running scene (another tab or device docked, undocked,
   * changed ship or look). The cache already holds the new state; the online build reloads.
   */
  readonly onDiverged?: () => void;
}

type Gate = Refusal | null;

export class ServerTradeAuthority<Look = unknown> implements TradeAuthority<Look> {
  readonly control: SettlementControl;
  readonly loadProblem = null;
  private activeData: TradeLabData;
  private events?: RegionalEvents;
  private captain: ServerCaptain;
  private serverFeatures: ServerFeatures;
  private save: TradeLabSave;
  private offset: number;
  private lastPersistSec = -Infinity;
  private lastMessage = '';
  private busy = false;
  private synced: boolean;
  private blocked: 'signed-out' | 'reload' | null;
  private unreachable = false;
  private retrying = false;
  private revalidation: Promise<boolean> | null = null;
  private autoUndockAt = -Infinity;
  private status: SyncStatus | null = null;

  constructor(private readonly deps: ServerAuthorityDeps<Look>) {
    this.activeData = deps.data;
    this.control = deps.control;
    this.captain = deps.captain;
    this.serverFeatures = deps.features;
    this.synced = deps.synced;
    this.blocked = deps.rulesChanged ? 'reload' : null;
    const look = deps.lookJson(deps.lookOf(deps.captain));
    const region = deps.data.regionId;
    const cached = deps.voyage?.voyage;
    const voyage =
      cached &&
      typeof cached === 'object' &&
      !Array.isArray(cached) &&
      (cached as { region?: unknown }).region === region
        ? { ...cached, look }
        : { version: 1, region, appearanceOnly: true, look };
    const clockSec = deps.voyage?.clockSec ?? deps.probe.simTimeSec();
    this.save = projectCaptain(deps.data, deps.captain, { ...freshSave(deps.data, clockSec), voyage });
    this.offset = clockSec - deps.probe.simTimeSec();
    this.publishStatus();
  }

  get data(): TradeLabData {
    return this.activeData;
  }

  get schedule(): RegionalEvents | undefined {
    return this.events;
  }

  /** The look the server holds, for the scene's first paint. */
  look(): Look {
    return this.deps.lookOf(this.captain);
  }

  state(): TradeLabSave {
    return this.save;
  }

  now(): number {
    return this.deps.probe.simTimeSec() + this.offset;
  }

  resumeClock(): number {
    this.offset = 0;
    return this.save.clockSec;
  }

  /** The regional draw stays a local cosmetic schedule online (fishing and contracts are off). */
  applyRegionalDay(world: WorldQuery, day: RegionalDay, rotateGrounds = true): boolean {
    const next = regionalEvents(this.activeData.regionId, day);
    if (this.events && next.utcDay <= this.events.utcDay) return false;
    if (rotateGrounds) this.activeData = withFishingGrounds(this.activeData, dailyFishingGrounds(world, next));
    this.events = next;
    return true;
  }

  lastCastOutcome(): CastOutcome | null {
    return null;
  }

  features(): TradeFeatures {
    return onlineFeatures(this.serverFeatures);
  }

  snapshot(): TradeLabSnapshot {
    return buildSnapshot(this.data, this.save, this.deps.probe, this.now(), {
      control: this.control,
      events: this.events,
      lastDefeat: null,
      persisted: true,
      loadProblem: null,
      lastMessage: this.lastMessage,
      authority: 'server',
      features: this.features(),
      pending: this.busy,
    });
  }

  /** Only the voyage checkpoint is local: position, route and the spot ashore. */
  persist(): void {
    const now = this.now();
    const voyage = this.deps.probe.checkpoint?.();
    this.save = { ...this.save, clockSec: now, voyage };
    this.lastPersistSec = now;
    this.deps.cache.writeVoyage({ clockSec: now, voyage });
  }

  /** Undocks on the server when the ship has left the harbour; saves the voyage checkpoint now and then. */
  observe(): string | null {
    const now = this.now();
    const docked = this.save.dockedAt;
    if (docked && !this.busy && !this.blocked && now >= this.autoUndockAt) {
      const s = this.data.settlement(docked)!;
      const ship = this.deps.probe.reading();
      if (Math.hypot(ship.pos.x - s.harbour.x, ship.pos.z - s.harbour.z) > s.dockRadiusM) {
        this.autoUndockAt = now + AUTO_UNDOCK_RETRY_SEC;
        void this.undock();
      }
    }
    if (now - this.lastPersistSec >= PERSIST_EVERY_SEC) this.persist();
    return null;
  }

  quote(req: TradeRequest): Quote | Refusal {
    if (!this.save.dockedAt) return { ok: false, reason: 'Dock at a settlement to trade.' };
    return quoteTrade(this.data, this.save.dockedAt, req);
  }

  dock(requested?: string): LabCommand<{ settlementId: string }> {
    const check = checkDock(this.data, this.deps.probe.reading(), requested);
    if (!check.ok) return this.refuse(check.reason);
    const { settlementId } = check;
    const name = this.data.settlement(settlementId)!.name;
    if (this.save.dockedAt === settlementId) return this.done(`Already docked at ${name}.`, { settlementId });
    return this.command(
      () => (this.save.dockedAt && this.save.dockedAt !== settlementId ? refusal('Cast off first.') : null),
      () => () => this.deps.api.berth({ action: 'dock', settlementId }),
      (captain) => captain,
      () => this.done(`Docked at ${name}.`, { settlementId }),
      'berth',
    );
  }

  undock(): LabCommand<{ settlementId: string | null }> {
    const was = this.save.dockedAt;
    if (!was) return this.refuse('Not docked.');
    return this.command(
      () => null,
      () => () => this.deps.api.berth({ action: 'undock' }),
      (captain) => captain,
      () => this.done(`Left ${this.data.settlement(was)!.name}.`, { settlementId: was }),
      'berth',
    );
  }

  trade(req: TradeRequest): LabCommand<TradeReceipt> {
    let predicted: TradeReceipt | null = null;
    const precheck = (): Gate => {
      if (!this.features().trade) return refusal(MESSAGES.closed);
      const local = executeTrade(this.data, this.save, req, this.deps.probe.reading(), this.deps.probe.capacityKg());
      if (!local.ok) return local;
      predicted = local.receipt;
      return null;
    };
    return this.command(
      precheck,
      () => {
        const body = {
          commandId: this.deps.newCommandId(),
          settlementId: predicted!.settlementId,
          side: req.side,
          commodityId: req.commodityId,
          quantity: req.quantity,
          limitTotalMinor: predicted!.totalMinor,
        };
        return () => this.deps.api.trade(body);
      },
      (answer: CommandAnswer) => answer.captain,
      (answer) => {
        const receipt = tradeReceipt(this.data, predicted!, answer);
        return this.done(receipt.text, receipt);
      },
    );
  }

  transfer(req: TransferRequest): LabCommand<null> {
    let message = '';
    return this.command(
      () => {
        if (!this.features().entrepot) return refusal(MESSAGES.closed);
        const local = transferCargo(this.data, this.save, req, this.deps.probe.reading(), this.deps.probe.capacityKg());
        if (!local.ok) return local;
        message = local.message;
        return null;
      },
      () => {
        const body = {
          commandId: this.deps.newCommandId(),
          direction: req.direction,
          commodityId: req.commodityId,
          quantity: req.quantity,
        };
        return () => this.deps.api.transfer(body);
      },
      (answer: CommandAnswer) => answer.captain,
      () => this.done(message, null),
    );
  }

  outfit(item: YardItem): LabCommand<YardItem> {
    let priceMinor = 0;
    return this.command(
      () => {
        if (!this.features().shipyard) return refusal(MESSAGES.closed);
        const local = yardOrder(this.save, item, holdMassKg(this.data, this.save.hold));
        if (!local.ok) return local;
        priceMinor = this.save.captain.owned.includes(item) ? 0 : shipPrices[item];
        return null;
      },
      () => {
        const body = { commandId: this.deps.newCommandId(), itemId: item, limitPriceMinor: priceMinor };
        return () => this.deps.api.yardOrder(body);
      },
      (answer: CommandAnswer) => answer.captain,
      () =>
        this.done(
          item === 'cannons' ? 'Gilded cannon trim fitted.' : isHull(item) ? 'Ship ready.' : 'Outfit fitted.',
          item,
        ),
      isHull(item) ? 'hull' : null,
    );
  }

  showGuide(guide: boolean): LabCommand<null> {
    const previous = this.save;
    return this.command(
      () => {
        this.save = { ...this.save, captain: { ...this.save.captain, guide } };
        return null;
      },
      () => () => this.deps.api.setGuide(guide),
      (captain) => captain,
      () => this.done(guide ? 'First delivery guide on.' : 'First delivery guide off.', null),
      null,
      () => {
        if (this.save.captain.guide === guide) this.save = { ...this.save, captain: previous.captain };
      },
    );
  }

  /** The lab shows the new look at once and puts the old one back if this resolves with a refusal. */
  setLook(look: Look): LabCommand<null> {
    const json = this.deps.lookJson(look);
    return this.command(
      () => null,
      () => () => this.deps.api.setLook(json),
      (captain) => captain,
      () => {
        this.persist();
        return this.done('Appearance saved.', null);
      },
      'look',
    );
  }

  repair(): LabResult<null> {
    return this.refuse(MESSAGES.offlineOnly);
  }

  cast(): LabResult<never> {
    return this.refuse(MESSAGES.offlineOnly);
  }

  haul(): LabResult<never> {
    return this.refuse(MESSAGES.offlineOnly);
  }

  battle(): LabResult<null> {
    return this.refuse(MESSAGES.offlineOnly);
  }

  contract(): LabResult<null> {
    return this.refuse(MESSAGES.offlineOnly);
  }

  merchantAction(): LabResult<null> {
    return this.refuse(MESSAGES.offlineOnly);
  }

  resetSave(): void {
    this.lastMessage = MESSAGES.reset;
  }

  /** The tab returned, the player signed in again, or a command gave up: ask the server what is true. */
  revalidate(): Promise<boolean> {
    this.revalidation ??= this.fetchCaptain().finally(() => {
      this.revalidation = null;
    });
    return this.revalidation;
  }

  /** After a new sign-in: the session is back, so commands may go again once revalidated. */
  resume(): Promise<boolean> {
    if (this.blocked === 'signed-out') this.blocked = null;
    this.synced = false;
    this.publishStatus();
    return this.revalidate();
  }

  private async fetchCaptain(): Promise<boolean> {
    this.publishStatus();
    const result = await this.deps.api.captain(this.captain.revision);
    if (!result.ok) {
      this.failedQuietly(result.error);
      return false;
    }
    this.unreachable = false;
    const answer = result.value;
    if (!answer.unchanged) {
      if (answer.captain === null) {
        this.deps.onDiverged?.();
        return false;
      }
      this.serverFeatures = answer.features;
      if (!this.adopt(answer.captain, null, true)) return false;
    }
    this.synced = true;
    this.publishStatus();
    return true;
  }

  private failedQuietly(error: ApiFailure): void {
    if (error.kind === 'http' && error.status === 401) this.blocked = 'signed-out';
    else if (error.kind === 'http' && error.code === 'rules_changed') this.blocked = 'reload';
    else this.unreachable = true;
    this.publishStatus();
  }

  /**
   * Replaces the mirror with the server's captain (never with an older revision) and caches it.
   * Returns false when the scene no longer matches it, after asking the page to reload.
   */
  private adopt(captain: ServerCaptain, expected: 'berth' | 'hull' | 'look' | null, checkLook = false): boolean {
    if (captain.revision < this.captain.revision) return true;
    const before = this.save;
    const lookChanged = !sameLook(captain.look, this.captain.look);
    this.captain = captain;
    this.save = projectCaptain(this.data, captain, this.save);
    this.deps.cache.write({ captain, features: this.serverFeatures });
    const diverged =
      (before.dockedAt !== this.save.dockedAt && expected !== 'berth') ||
      (before.captain.hull !== this.save.captain.hull && expected !== 'hull') ||
      (checkLook && lookChanged && expected !== 'look');
    if (diverged) this.deps.onDiverged?.();
    return !diverged;
  }

  private blockedReason(): string | null {
    if (this.blocked === 'reload') return MESSAGES.reload;
    if (this.blocked === 'signed-out') return MESSAGES.signedOut;
    return null;
  }

  private gate(): Gate {
    const blocked = this.blockedReason();
    if (blocked) return refusal(blocked);
    if (this.busy) return refusal(MESSAGES.waiting);
    return null;
  }

  /**
   * One command in flight. `precheck` is the instant local refusal. `prepare` runs once after it and
   * returns the request, which every retry repeats with the same commandId and body. `onOk` runs after
   * the mirror holds the server's answer.
   */
  private command<T, R>(
    precheck: () => Gate,
    prepare: () => () => Promise<ApiResult<T>>,
    captainOf: (value: T) => ServerCaptain,
    onOk: (value: T) => LabResult<R>,
    expected: 'berth' | 'hull' | 'look' | null = null,
    rollback?: () => void,
  ): LabCommand<R> {
    const stop = this.gate() ?? (this.synced ? precheck() : null);
    if (stop) return this.refuse(stop.reason);
    this.busy = true;
    this.publishStatus();
    return this.run(precheck, prepare, captainOf, onOk, expected, rollback)
      .catch((error: unknown) => {
        // A LabCommand resolves, never rejects. Report the bug; the mirror still shows the server's state.
        console.error(error);
        rollback?.();
        return this.refuse(MESSAGES.unreachable);
      })
      .finally(() => {
        this.busy = false;
        this.retrying = false;
        this.publishStatus();
      });
  }

  private async run<T, R>(
    precheck: () => Gate,
    prepare: () => () => Promise<ApiResult<T>>,
    captainOf: (value: T) => ServerCaptain,
    onOk: (value: T) => LabResult<R>,
    expected: 'berth' | 'hull' | 'look' | null,
    rollback?: () => void,
  ): Promise<LabResult<R>> {
    if (!this.synced) {
      if (!(await this.revalidate())) return this.refuse(this.blockedReason() ?? MESSAGES.unreachable);
      const stop = precheck();
      if (stop) return this.refuse(stop.reason);
    }
    const request = prepare();
    let result = await request();
    const started = this.deps.nowMs();
    for (let attempt = 1; !result.ok && transient(result.error); attempt++) {
      const hinted = result.error.kind === 'http' ? (result.error.retryAfterSec ?? 0) * 1000 : 0;
      const wait = Math.min(RETRY_MAX_MS, Math.max(RETRY_FIRST_MS * 2 ** (attempt - 1), hinted));
      if (this.deps.nowMs() - started + wait > RETRY_BUDGET_MS) break;
      this.retrying = true;
      this.publishStatus();
      await this.deps.sleep(wait);
      result = await request();
    }
    if (result.ok) {
      this.unreachable = false;
      this.retrying = false;
      this.adopt(captainOf(result.value), expected);
      return onOk(result.value);
    }
    rollback?.();
    return this.failed(result.error);
  }

  private async failed(error: ApiFailure): Promise<Refusal> {
    if (error.kind === 'http') {
      if (error.status === 401) {
        this.blocked = 'signed-out';
        return this.refuse(MESSAGES.signedOut);
      }
      if (error.code === 'rules_changed') {
        this.blocked = 'reload';
        return this.refuse(MESSAGES.reload);
      }
      if (error.code === 'captain_missing') {
        this.deps.onDiverged?.();
        return this.refuse(error.message || MESSAGES.notConfirmed);
      }
      if (error.captain) {
        this.adopt(error.captain, null);
        return this.refuse(error.message || MESSAGES.notConfirmed);
      }
      if (!transient(error) && error.code !== 'idempotency_conflict')
        return this.refuse(error.message || MESSAGES.unreachable);
    }
    // Lost or unreadable answer: the command may have been applied. Show what the server holds.
    this.synced = false;
    if (await this.fetchCaptain()) return this.refuse(MESSAGES.notConfirmed);
    return this.refuse(MESSAGES.unreachable);
  }

  private publishStatus(): void {
    const next: SyncStatus = this.blocked
      ? this.blocked
      : this.retrying
        ? 'retrying'
        : this.unreachable
          ? 'unreachable'
          : this.busy
            ? 'confirming'
            : this.synced
              ? 'synced'
              : 'syncing';
    if (next === this.status) return;
    this.status = next;
    this.deps.onStatus?.(next);
  }

  private refuse(reason: string): Refusal {
    this.lastMessage = reason;
    return { ok: false, reason };
  }

  private done<R>(message: string, receipt: R): LabResult<R> {
    this.lastMessage = message;
    return { ok: true, message, receipt };
  }
}

const refusal = (reason: string): Refusal => ({ ok: false, reason });

const num = (receipt: Record<string, unknown>, key: string, fallback: number): number => {
  const v = receipt[key];
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : fallback;
};

/** The receipt as the server applied it, worded like the lab's. */
export function tradeReceipt(data: TradeLabData, predicted: TradeReceipt, answer: CommandAnswer): TradeReceipt {
  const r = answer.receipt;
  const quantity = num(r, 'quantity', predicted.quantity);
  const totalMinor = num(r, 'totalMinor', predicted.totalMinor);
  const commodity = data.commodity(predicted.commodityId)!;
  const settlement = data.settlement(predicted.settlementId)!;
  const units = `${quantity} ${quantity === 1 ? commodity.unit : commodity.unitPlural}`;
  return {
    ...predicted,
    quantity,
    totalMinor,
    unitPriceMinor: num(r, 'unitPriceMinor', predicted.unitPriceMinor),
    purseAfterMinor: answer.captain.purseMinor,
    heldAfter: answer.captain.hold[predicted.commodityId] ?? 0,
    holdMassAfterKg: num(r, 'holdMassAfterKg', predicted.holdMassAfterKg),
    text: `${predicted.side === 'buy' ? 'Bought' : 'Sold'} ${units} of ${commodity.name.toLowerCase()} ${
      predicted.side === 'buy' ? 'for' : 'and received'
    } ${formatMoney(totalMinor, data.currency)} at ${settlement.name}.`,
  };
}
