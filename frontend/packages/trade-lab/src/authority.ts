/**
 * The lab authority: an in-browser stand-in for the future server (docs/decisions.md 2026-12-09).
 * It owns the purse, hold, dock and nets, reads position, speed, anchor and time only from the lab's
 * own sailing simulation (the probe), never from UI input, and saves to a versioned storage key.
 * The demo has no backend, so nothing here is trusted: the backend replaces this class, not the UI.
 */
import type { WorldQuery } from '@aos/contracts';
import {
  commandContract,
  deliverContract,
  recordHaul,
  recordLanding,
  recordWarrant,
  watchRescue,
  type ContractCommand,
} from './contracts';
import { dailyFishingGrounds, withFishingGrounds } from './dailyFishing';
import { regionalEvents, type RegionalDay, type RegionalEvents } from './regionalDay';
import { transferCargo, type TransferRequest } from './inventory';
import { commandMerchant, type MerchantAction, type MerchantReading } from './piracy';
import { patrol } from './patrol';
import { advanceBattle, patrolDistance, commandBattle, type BattleCommand } from './encounter';
import type { FishingGround, TradeLabData } from './data';
import {
  castNets,
  cargoLoadFraction,
  checkDock,
  executeTrade,
  freshSave,
  groundAt,
  haulNets,
  holdMassKg,
  quoteTrade,
  watchCast,
  type CatchReceipt,
  type FishingCalendar,
  type FishingCast,
  type Quote,
  type Refusal,
  type ShipReading,
  type TradeLabSave,
  type TradeReceipt,
  type TradeRequest,
} from './rules';
import { harbourPatch, repairHull, condition, type HullId, yardOrder, isHull, type YardItem } from './shipyard';
import { parseSave, SAVE_KEY, serializeSave } from './save';
import { loadLabSettlementControl, type SettlementControl } from './settlementControl';
import { buildSnapshot, type TradeLabSnapshot } from './snapshot';

/** The subset of `Storage` the authority needs; injected so tests and Node need no DOM. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LabShipProbe {
  boardingRoll?: () => number;
  checkpoint?(): unknown;
  reading(): ShipReading;
  merchants?(): readonly MerchantReading[];
  /** The lab simulation clock, seconds. */
  simTimeSec(): number;
  /** The hull's cargo capacity, kilograms. */
  capacityKg(): number;
  calendar(): FishingCalendar;
  /** Whether the shared wildlife schedule has one of the ground's cue species there now. */
  feedingBout(ground: FishingGround): boolean;
}

export type LabResult<R> = { readonly ok: true; readonly message: string; readonly receipt: R } | Refusal;

/**
 * A command that goes to the server in the online game. The lab returns the result at once; a server-backed
 * authority returns a promise that resolves (never rejects) once the server has answered.
 */
export type LabCommand<R> = LabResult<R> | Promise<LabResult<R>>;

const PERSIST_EVERY_SEC = 10;

export interface CastOutcome {
  readonly kind: 'haul' | 'fouled';
  readonly cast: FishingCast;
  readonly atSec: number;
  readonly units: number;
}

/**
 * What the game needs from whoever holds the captain's state: this lab authority offline, a mirror of the
 * server's state online. Reads stay synchronous because the fixed step and render loop call them; the
 * commands the server owns return `LabCommand`. `Look` is the app's captain appearance type.
 */
export interface TradeAuthority<Look = unknown> {
  readonly data: TradeLabData;
  readonly schedule: RegionalEvents | undefined;
  readonly control: SettlementControl;
  readonly loadProblem: string | null;
  state(): TradeLabSave;
  snapshot(): TradeLabSnapshot;
  now(): number;
  resumeClock(): number;
  observe(dt?: number): string | null;
  persist(): void;
  applyRegionalDay(world: WorldQuery, day: RegionalDay, rotateGrounds?: boolean): boolean;
  lastCastOutcome(): CastOutcome | null;
  quote(req: TradeRequest): Quote | Refusal;
  dock(requested?: string): LabCommand<{ settlementId: string }>;
  undock(): LabCommand<{ settlementId: string | null }>;
  trade(req: TradeRequest): LabCommand<TradeReceipt>;
  transfer(req: TransferRequest): LabCommand<null>;
  outfit(item: YardItem): LabCommand<YardItem>;
  showGuide(guide: boolean): LabCommand<null>;
  setLook(look: Look): LabCommand<null>;
  repair(id: HullId): LabResult<null>;
  cast(): LabResult<FishingCast>;
  haul(): LabResult<CatchReceipt>;
  battle(command: BattleCommand): LabResult<null>;
  contract(command: ContractCommand): LabResult<null>;
  merchantAction(targetId: string, action: MerchantAction, actionId: number): LabResult<null>;
  resetSave(): void;
}

export class LabTradeAuthority implements TradeAuthority {
  private lastDefeat: TradeLabSave['encounter'] = null;
  private outcome: CastOutcome | null = null;

  private save: TradeLabSave;
  /** Game clock = lab simulation clock + offset, so it continues across reloads. */
  private offset: number;
  private lastPersistSec = -Infinity;
  private persisted = false;
  private lastMessage = '';
  readonly loadProblem: string | null;
  private events?: RegionalEvents;
  get schedule() {
    return this.events;
  }
  private activeData: TradeLabData;

  get data(): TradeLabData {
    return this.activeData;
  }

  /** Publish one complete regional draw. Replayed and out-of-order packets are harmless. */
  applyRegionalDay(world: WorldQuery, day: RegionalDay, rotateGrounds = true): boolean {
    const next = regionalEvents(this.activeData.regionId, day);
    if (this.events && next.utcDay <= this.events.utcDay) return false;
    if (rotateGrounds) this.activeData = withFishingGrounds(this.activeData, dailyFishingGrounds(world, next));
    this.events = next;
    return true;
  }

  constructor(
    data: TradeLabData,
    private readonly probe: LabShipProbe,
    private readonly storage: KeyValueStorage | null,
    readonly control: SettlementControl = loadLabSettlementControl(data),
  ) {
    this.activeData = data;
    if (control.regionId !== data.regionId || data.settlements.some((s) => !control.owner(s.id)))
      throw new RangeError('Settlement control does not match the region');
    let text: string | null = null;
    try {
      text = storage?.getItem(SAVE_KEY) ?? null;
    } catch {
      /* Storage blocked: play without a save. */
    }
    const loaded = parseSave(data, text);
    this.loadProblem = loaded.problem;
    this.save = loaded.save ?? freshSave(data, probe.simTimeSec());
    this.offset = this.save.clockSec - probe.simTimeSec();
    this.lastPersistSec = this.save.clockSec;
    this.persisted = !!loaded.save;
  }

  now(): number {
    return this.probe.simTimeSec() + this.offset;
  }

  resumeClock(): number {
    this.offset = 0;
    return this.save.clockSec;
  }

  showGuide(guide: boolean): LabResult<null> {
    this.commit({ ...this.save, captain: { ...this.save.captain, guide } });
    return { ok: true, message: guide ? 'First delivery guide on.' : 'First delivery guide off.', receipt: null };
  }

  /** The look rides in the voyage checkpoint the probe supplies, so saving it is a persist. */
  setLook(): LabResult<null> {
    this.persist();
    return { ok: true, message: 'Appearance saved.', receipt: null };
  }

  repair(id: HullId): LabResult<null> {
    const order = repairHull(this.save, id);
    if (!order.ok) return this.refuse(order.reason);
    this.commit(order.save);
    return this.done('Hull restored to full strength.', null);
  }

  outfit(item: YardItem): LabResult<YardItem> {
    const order = yardOrder(this.save, item, holdMassKg(this.data, this.save.hold));
    if (!order.ok) return this.refuse(order.reason);
    const previous = this.save;
    this.commit(order.save);
    if (isHull(item) && !this.persisted) {
      this.save = previous;
      return this.refuse('Enable local saves to change ships.');
    }
    if (item === 'cannons') return this.done('Gilded cannon trim fitted.', item);
    return this.done(isHull(item) ? 'Ship ready.' : 'Outfit fitted.', item);
  }

  loadFraction(): number {
    return cargoLoadFraction(this.data, this.save.hold, this.probe.capacityKg());
  }

  /** The current save (immutable). */
  state(): TradeLabSave {
    return this.save;
  }

  /** Last completed cast in this session, for cosmetic playback after the save has settled. */
  lastCastOutcome(): CastOutcome | null {
    return this.outcome;
  }

  private finishCast(kind: CastOutcome['kind'], units: number): void {
    if (this.save.cast) this.outcome = { kind, units, cast: this.save.cast, atSec: this.now() };
  }

  raid(targetId: string, actionId: number): LabResult<null> {
    return this.merchantAction(targetId, 'attack', actionId);
  }

  merchantAction(targetId: string, action: MerchantAction, actionId: number): LabResult<null> {
    const result = commandMerchant(
      this.save,
      this.probe.reading(),
      this.probe.merchants?.() ?? [],
      this.now(),
      this.data,
      this.probe.capacityKg(),
      targetId,
      action,
      actionId,
    );
    if (!result.ok) return this.refuse(result.reason);
    this.commit(result.save);
    return this.done(result.message, null);
  }

  battle(command: BattleCommand): LabResult<null> {
    const result = commandBattle(
      this.save,
      this.probe.reading(),
      this.now(),
      command,
      this.data,
      this.probe.capacityKg(),
      this.probe.boardingRoll,
      this.events?.rushAfterSec,
    );
    if (!result.ok) return this.refuse(result.reason);
    this.commit(recordWarrant(this.save, result.save, command.action === 'menace'));
    return this.done(result.message, null);
  }

  contract(command: ContractCommand): LabResult<null> {
    const result = commandContract(this.save, this.probe.reading(), this.now(), this.data, command, this.events);
    if (!result.ok) return this.refuse(result.reason);
    this.commit(result.save);
    return this.done(result.message, null);
  }

  dock(requested?: string): LabResult<{ settlementId: string }> {
    if (this.save.encounter) return this.refuse('Leave the encounter before docking.');
    if (this.save.cast) return this.refuse('Haul the nets before docking.');
    const check = checkDock(this.data, this.probe.reading(), requested);
    if (!check.ok) return this.refuse(check.reason);
    const { settlementId } = check;
    const name = this.data.settlement(settlementId)!.name;
    if (this.save.dockedAt === settlementId) return this.done(`Already docked at ${name}.`, { settlementId });
    this.lastDefeat = null;
    const docked = recordLanding(
      { ...this.save, captain: harbourPatch(this.save.captain), dockedAt: settlementId },
      this.now(),
    );
    const contract = deliverContract(docked, this.probe.reading(), this.now(), this.data);
    this.commit(contract.ok ? contract.save : docked);
    return this.done(contract.ok ? contract.message : `Docked at ${name}.`, { settlementId });
  }

  undock(): LabResult<{ settlementId: string | null }> {
    const was = this.save.dockedAt;
    if (!was) return this.refuse('Not docked.');
    this.commit({ ...this.save, dockedAt: null });
    return this.done(`Left ${this.data.settlement(was)!.name}.`, { settlementId: was });
  }

  quote(req: TradeRequest): Quote | Refusal {
    if (!this.save.dockedAt) return { ok: false, reason: 'Dock at a settlement to trade.' };
    return quoteTrade(this.data, this.save.dockedAt, req);
  }

  trade(req: TradeRequest): LabResult<TradeReceipt> {
    const result = executeTrade(this.data, this.save, req, this.probe.reading(), this.probe.capacityKg());
    if (!result.ok) return this.refuse(result.reason);
    this.commit(result.save);
    return this.done(result.receipt.text, result.receipt);
  }

  transfer(req: TransferRequest): LabResult<null> {
    const result = transferCargo(this.data, this.save, req, this.probe.reading(), this.probe.capacityKg());
    if (!result.ok) return this.refuse(result.reason);
    this.commit(result.save);
    return this.done(result.message, null);
  }

  cast(): LabResult<FishingCast> {
    if (this.save.encounter) return this.refuse('Leave the encounter before fishing.');
    const active = this.save.contracts?.active;
    if (active?.kind === 'rescue' && active.lineAt !== null) return this.refuse('Finish the rescue first.');
    const ship = this.probe.reading();
    const ground = groundAt(this.data, ship.pos);
    const result = castNets(this.data, this.save, {
      ship,
      calendar: this.probe.calendar(),
      bout: !!ground && this.probe.feedingBout(ground),
      nowSec: this.now(),
    });
    if (!result.ok) return this.refuse(result.reason);
    this.outcome = null;
    this.commit(result.save);
    const g = this.data.ground(result.cast.groundId)!;
    const { minCastSec, maxCastSec } = this.data.fishing;
    return this.done(
      `Nets cast at ${g.name}${result.cast.bout ? ' among feeding tuna' : ''}. Haul after ${minCastSec} s; full at ${maxCastSec} s.`,
      result.cast,
    );
  }

  haul(): LabResult<CatchReceipt> {
    const result = haulNets(this.data, this.save, {
      ship: this.probe.reading(),
      nowSec: this.now(),
      capacityKg: this.probe.capacityKg(),
    });
    if (!result.ok) {
      // A fouled cast is spent: clear it so the captain can cast again.
      const watched = watchCast(this.data, this.save, this.probe.reading());
      if (watched.fouled) {
        this.finishCast('fouled', 0);
        this.commit(watched.save);
      }
      return this.refuse(result.reason);
    }
    this.finishCast('haul', result.receipt.units);
    this.commit(recordHaul(result.save, result.receipt.commodityId, result.receipt.units));
    return this.done(result.receipt.text, result.receipt);
  }

  /**
   * Called from the lab's fixed simulation step. Fouls nets when the ship leaves the ground or makes
   * way, undocks a ship that sails out of the harbour, and saves the clock every few game seconds
   * while a cast or cooldown is pending. Returns a message when something changed.
   */
  observe(dt = 0): string | null {
    const ship = this.probe.reading();
    const rescue = watchRescue(this.save, ship, this.now());
    if (rescue) this.commit(rescue.save);
    let message: string | null = rescue?.message ?? null;
    const previous = this.save.encounter;
    if (previous) {
      const next = advanceBattle(this.save, ship, this.now(), dt);
      // Persist actions and consequences, never each tick of ship motion.
      if (next.encounter?.revision !== previous.revision || next.encounter?.outcome !== previous.outcome) {
        if (!next.encounter && previous.outcome === 'defeat') this.lastDefeat = previous;
        this.commit(recordWarrant(this.save, next));
        message = next.encounter
          ? 'Pirates in pursuit.'
          : previous.outcome === 'victory'
            ? previous.enemy
              ? 'Prize taken. Sell the wine at Torre Grigia.'
              : 'Raider sunk. Bounty paid.'
            : previous.outcome === 'defeat'
              ? 'Dock for a free patch to ' + patrol.harbourPatch + ' hull. Use the shipyard for full repairs.'
              : 'Pursuit ended.';
      } else this.save = next;
    } else if (
      !this.save.dockedAt &&
      !this.save.cast &&
      !ship.anchored &&
      (this.save.patrolUntil ?? 0) <= this.now() &&
      patrolDistance(ship.pos) <= patrol.radiusM &&
      condition(this.save.captain).hull >= patrol.minimumHull
    ) {
      if (this.battle({ action: 'engage', id: this.save.nextActionId }).ok) message = 'Pirates sighted!';
    }
    const watched = watchCast(this.data, this.save, ship);
    if (watched.fouled) {
      this.finishCast('fouled', 0);
      this.commit(watched.save);
      message = watched.fouled;
    }
    const docked = this.save.dockedAt;
    if (docked) {
      const s = this.data.settlement(docked)!;
      if (Math.hypot(ship.pos.x - s.harbour.x, ship.pos.z - s.harbour.z) > s.dockRadiusM) {
        this.commit({ ...this.save, dockedAt: null });
        message = `Left ${s.name}.`;
      }
    }
    if (message) this.lastMessage = message;
    const now = this.now();
    const pending =
      this.probe.checkpoint !== undefined ||
      this.save.cast ||
      Object.values(this.save.raidedUntil).some((until) => until > now) ||
      Object.values(this.save.menacedUntil).some((until) => until > now) ||
      Object.values(this.save.bribedUntil).some((until) => until > now) ||
      Object.values(this.save.cooldowns).some((until) => until > now);
    if (pending && now - this.lastPersistSec >= PERSIST_EVERY_SEC) this.persist();
    return message;
  }

  /** Forget the save: a fresh purse and an empty hold. */
  resetSave(): void {
    try {
      this.storage?.removeItem(SAVE_KEY);
    } catch {
      /* Nothing stored. */
    }
    this.outcome = null;
    this.lastDefeat = null;
    this.save = freshSave(this.data, this.now());
    this.persist();
    this.lastMessage = 'Lab save reset.';
  }

  snapshot(): TradeLabSnapshot {
    return buildSnapshot(this.data, this.save, this.probe, this.now(), {
      control: this.control,
      events: this.events,
      lastDefeat: this.lastDefeat,
      persisted: this.persisted,
      loadProblem: this.loadProblem,
      lastMessage: this.lastMessage,
    });
  }

  private commit(next: TradeLabSave): void {
    this.save = next;
    this.persist();
  }

  persist(): void {
    const now = this.now();
    this.save = { ...this.save, clockSec: now, voyage: this.probe.checkpoint?.() };
    this.lastPersistSec = now;
    try {
      this.storage?.setItem(SAVE_KEY, serializeSave(this.save));
      this.persisted = !!this.storage;
    } catch {
      this.persisted = false;
    }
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
