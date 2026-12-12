/**
 * The lab authority: an in-browser stand-in for the future server (docs/decisions.md 2026-12-09).
 * It owns the purse, hold, dock and nets, reads position, speed, anchor and time only from the lab's
 * own sailing simulation (the probe), never from UI input, and saves to a versioned storage key.
 * The demo has no backend, so nothing here is trusted: the backend replaces this class, not the UI.
 */
import { transferCargo, type TransferRequest } from './inventory';
import { piracySnapshot, raidMerchant, type MerchantReading } from './piracy';
import { patrol } from './patrol';
import { advanceBattle, patrolDistance, battleSnapshot, commandBattle, type BattleCommand } from './encounter';
import type { FishingGround, TradeLabData } from './data';
import {
  castNets,
  castProgress,
  cargoLoadFraction,
  checkDock,
  executeTrade,
  formatMoney,
  freshSave,
  groundAt,
  haulNets,
  holdMassKg,
  holdSpaceUnits,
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
import {
  harbourPatch,
  repairHull,
  condition,
  type HullId,
  yardOrder,
  isHull,
  type Captain,
  type YardItem,
} from './shipyard';
import { parseSave, SAVE_KEY, serializeSave } from './save';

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

export interface TradeLabSnapshot {
  /** Always 'lab': this state is held by the browser and trusted by nothing. */
  readonly authority: 'lab';
  readonly captain: Captain;
  readonly piracy: ReturnType<typeof piracySnapshot>;
  readonly patrol: ReturnType<typeof battleSnapshot> & {
    readonly lastDefeat: TradeLabSave['encounter'];
    readonly bounty: string;
    readonly capturePay: string;
    readonly repairs: string;
  };
  readonly saveKey: string;
  readonly clockSec: number;
  readonly persisted: boolean;
  readonly loadProblem: string | null;
  readonly wallet: { readonly minor: number; readonly text: string; readonly currency: string };
  readonly hold: {
    readonly capacityKg: number;
    readonly usedKg: number;
    readonly loadFraction: number;
    readonly items: readonly { commodityId: string; name: string; units: number; unitLabel: string; massKg: number }[];
  };
  readonly entrepot: TradeLabSave['entrepot'];
  readonly storedOilUnits: number;
  readonly docked: { readonly settlementId: string; readonly name: string } | null;
  /** Where the ship could dock now, or why not (null when nothing is in reach). */
  readonly dock: { readonly settlementId: string; readonly name: string } | null;
  readonly dockRefusal: string | null;
  readonly market: readonly {
    commodityId: string;
    name: string;
    unit: string;
    unitPlural: string;
    unitMassKg: number;
    buyMinor: number;
    sellMinor: number;
    held: number;
    room: number;
  }[];
  readonly fishing: {
    readonly ground: { readonly id: string; readonly name: string; readonly kind: string } | null;
    readonly bout: boolean;
    readonly cooldownSec: number;
    readonly cast:
      (FishingCast & { readonly groundName: string; elapsedSec: number; readyInSec: number; fullInSec: number }) | null;
  };
  readonly lastMessage: string;
}

const PERSIST_EVERY_SEC = 10;

export interface CastOutcome {
  readonly kind: 'haul' | 'fouled';
  readonly cast: FishingCast;
  readonly atSec: number;
  readonly units: number;
}

export class LabTradeAuthority {
  private lastDefeat: TradeLabSave['encounter'] = null;
  private outcome: CastOutcome | null = null;

  private save: TradeLabSave;
  /** Game clock = lab simulation clock + offset, so it continues across reloads. */
  private offset: number;
  private lastPersistSec = -Infinity;
  private persisted = false;
  private lastMessage = '';
  readonly loadProblem: string | null;

  constructor(
    readonly data: TradeLabData,
    private readonly probe: LabShipProbe,
    private readonly storage: KeyValueStorage | null,
  ) {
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

  showGuide(guide: boolean): void {
    this.commit({ ...this.save, captain: { ...this.save.captain, guide } });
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
    const result = raidMerchant(
      this.save,
      this.probe.reading(),
      this.probe.merchants?.() ?? [],
      this.now(),
      this.data,
      this.probe.capacityKg(),
      targetId,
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
    );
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
    this.commit({ ...this.save, captain: harbourPatch(this.save.captain), dockedAt: settlementId });
    return this.done(`Docked at ${name}.`, { settlementId });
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
    this.commit(result.save);
    return this.done(result.receipt.text, result.receipt);
  }

  /**
   * Called from the lab's fixed simulation step. Fouls nets when the ship leaves the ground or makes
   * way, undocks a ship that sails out of the harbour, and saves the clock every few game seconds
   * while a cast or cooldown is pending. Returns a message when something changed.
   */
  observe(dt = 0): string | null {
    const ship = this.probe.reading();
    let message: string | null = null;
    const previous = this.save.encounter;
    if (previous) {
      const next = advanceBattle(this.save, ship, this.now(), dt);
      // Persist actions and consequences, never each tick of ship motion.
      if (next.encounter?.revision !== previous.revision || next.encounter?.outcome !== previous.outcome) {
        if (!next.encounter && previous.outcome === 'defeat') this.lastDefeat = previous;
        this.commit(next);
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
    const { data, save } = this;
    const ship = this.probe.reading();
    const capacityKg = this.probe.capacityKg();
    const now = this.now();
    const check = checkDock(data, ship);
    const nearest = check.ok
      ? data.settlement(check.settlementId)
      : data.settlements.find((s) => Math.hypot(ship.pos.x - s.harbour.x, ship.pos.z - s.harbour.z) <= s.dockRadiusM);
    const ground = groundAt(data, ship.pos);
    const cast = save.cast;
    const castGround = cast ? data.ground(cast.groundId) : undefined;
    return {
      authority: 'lab',
      captain: save.captain,
      piracy: piracySnapshot(save, ship, this.probe.merchants?.() ?? [], now, data, capacityKg),
      patrol: {
        ...battleSnapshot(
          save,
          ship,
          now,
          holdSpaceUnits(data, save.hold, capacityKg, patrol.prize.commodity) >= patrol.prize.units,
        ),
        lastDefeat: this.lastDefeat,
        bounty: formatMoney(patrol.bountyMinor, data.currency),
        capturePay: formatMoney(patrol.captureMinor, data.currency),

        repairs: formatMoney(condition(save.captain).costMinor, data.currency),
      },
      saveKey: SAVE_KEY,
      clockSec: now,
      persisted: this.persisted,
      loadProblem: this.loadProblem,
      wallet: { minor: save.purseMinor, text: formatMoney(save.purseMinor, data.currency), currency: data.currency.id },
      hold: {
        capacityKg,
        usedKg: holdMassKg(data, save.hold),
        loadFraction: cargoLoadFraction(data, save.hold, capacityKg),
        items: data.commodities
          .filter((c) => save.hold[c.id])
          .map((c) => {
            const units = save.hold[c.id]!;
            return {
              commodityId: c.id,
              name: c.name,
              units,
              unitLabel: units === 1 ? c.unit : c.unitPlural,
              massKg: units * c.unitMassKg,
            };
          }),
      },
      entrepot: save.entrepot,
      storedOilUnits: save.storedOilUnits,
      docked: save.dockedAt ? { settlementId: save.dockedAt, name: data.settlement(save.dockedAt)!.name } : null,
      dock: nearest ? { settlementId: nearest.id, name: nearest.name } : null,
      dockRefusal: check.ok ? null : nearest ? check.reason : null,
      market: save.dockedAt
        ? data.commodities.map((c) => {
            const p = data.price(save.dockedAt!, c.id)!;
            return {
              commodityId: c.id,
              name: c.name,
              unit: c.unit,
              unitPlural: c.unitPlural,
              unitMassKg: c.unitMassKg,
              buyMinor: p.buy,
              sellMinor: p.sell,
              held: save.hold[c.id] ?? 0,
              room: holdSpaceUnits(data, save.hold, capacityKg, c.id),
            };
          })
        : [],
      fishing: {
        ground: ground ? { id: ground.id, name: ground.name, kind: ground.kind } : null,
        bout: !!ground && this.probe.feedingBout(ground),
        cooldownSec: ground ? Math.max(0, Math.ceil((save.cooldowns[ground.id] ?? -Infinity) - now)) : 0,
        cast: cast && castGround ? { ...cast, groundName: castGround.name, ...castProgress(data, cast, now) } : null,
      },
      lastMessage: this.lastMessage,
    };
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
