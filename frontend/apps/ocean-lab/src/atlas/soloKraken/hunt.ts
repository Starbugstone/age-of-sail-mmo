import type { KrakenBattle, KrakenOrder, KrakenReceipt, KrakenReport, MovementPlan } from '@aos/net-sync';
import { wrapAngle, type ShipMotionState } from '@aos/contracts';
import { VOYAGE_SCALE } from '@aos/sailing-model';
import tuning from '@shared/data/pve/kraken.json';
import rules from '@shared/data/pve/kraken-online.json';
import { pairs } from '../armament';
import { Battle, type Hunt } from '../kraken/battle';
import { breachDraw } from '../kraken/schedule';
import { OrderRefused } from '../marketRequest';
import type { SoloStore } from '../soloStore';
import { ammunition, beginHunt, keepHunt, settleHunt, type SavedHunt } from './save';

const { choreography } = tuning;
/** The pilot's guess ahead: the helm warns of a blow at most this long before it lands. */
const AHEAD_MS = 30000;
/** Let the clocks differ by a frame or two before moving the fight along the real one. */
const DRIFT_MS = 70;

/** The authority for a solo hunt. The practice fight decides everything; this gives it the voyage's
 * guns, ammunition and save, and answers with the reports and receipts of the shared sea. */
export class SoloHunt {
  private battle: Battle;
  private readonly rules: Hunt;
  /** The last change written to the save. */
  private kept = 0;
  private settled = false;
  private wonMinor = 0;
  /** When the fight began on the UTC clock. A pause under a window moves it on. */
  private epochMs = -Infinity;
  private rev = 0;

  private constructor(
    private store: SoloStore,
    private saved: SavedHunt,
    refits: readonly string[],
    ship: ShipMotionState,
    resume: boolean,
  ) {
    const { window, limitSec } = saved;
    this.rules = {
      centre: { x: window.x, z: window.z },
      guns: pairs.filter((p) => refits.includes(p.id)),
      limitSec,
      draw: (wave, salt) => breachDraw(window.startsMs, wave, salt),
    };
    this.battle = resume ? Battle.resume(saved.battle, ship, this.rules) : new Battle(ship, undefined, this.rules);
  }
  static begin(
    store: SoloStore,
    at: Pick<SavedHunt, 'kraken' | 'window'>,
    refits: readonly string[],
    ship: ShipMotionState,
    now: number,
  ) {
    const limitSec = Math.min(rules.maxFightMs, at.window.endsMs - now) / 1000;
    const saved = { ...at, limitSec, reserve: 0 } as SavedHunt;
    const hunt = new SoloHunt(store, saved, refits, ship, false);
    beginHunt(store, hunt.state());
    return hunt;
  }
  static resume(store: SoloStore, saved: SavedHunt, refits: readonly string[], ship: ShipMotionState) {
    const hunt = new SoloHunt(store, saved, refits, ship, true);
    const { hull, strength } = hunt.battle.snapshot();
    const sound = (value: number, most: number) => value > 0 && value <= most;
    if (!sound(hull, tuning.ship.hull) || !sound(strength, tuning.strength) || !(hunt.battle.time >= 0))
      throw Error('Could not read the saved hunt.');
    return hunt;
  }

  get id() {
    return this.saved.window.startsMs;
  }
  get kraken() {
    return this.saved.kraken;
  }
  /** Decided, paid and written down. */
  get over() {
    return this.settled;
  }
  get fighting() {
    return !this.battle.outcome;
  }
  /** Moves on whenever the helm has news. */
  get cursor() {
    return this.battle.snapshot().cursor;
  }
  private state(): SavedHunt {
    return { ...this.saved, battle: this.battle.record() };
  }
  step(before: ShipMotionState, next: ShipMotionState) {
    return this.battle.outcome ? next : this.battle.step(before, next);
  }
  /** Writes down every blow, hit and repair as it happens, and the end of the hunt with its prize.
   * Throws when the save cannot be written: call again until it is. Returns the silver won, once. */
  keep(now: number, always = false) {
    if (this.settled) return 0;
    if (this.battle.outcome) {
      const prize = this.battle.outcome === 'victory' ? this.saved.window.rewardSilver * 100 : 0;
      if (settleHunt(this.store, this.saved, prize, now + rules.restMs)) this.wonMinor = prize;
      this.settled = true;
      return this.wonMinor;
    }
    const { cursor } = this;
    if (cursor === this.kept && !always) return 0;
    // Another tab has finished this hunt.
    if (!keepHunt(this.store, this.state())) this.settled = true;
    this.kept = cursor;
    return 0;
  }

  private clock(now: number) {
    const start = now - this.battle.time * 1000;
    if (Math.abs(start - this.epochMs) > DRIFT_MS) this.epochMs = Math.round(start);
    return (sec: number) => Math.round(this.epochMs + sec * 1000);
  }
  report(now: number): KrakenReport {
    return { window: this.saved.window, battle: this.reading(now), pollMs: rules.encounterPollMs };
  }
  private reading(now: number): KrakenBattle {
    const at = this.clock(now);
    /** Zero and "never" both read as no time at all. */
    const moment = (sec: number) => (sec > 0 ? at(sec) : 0);
    const sets = ammunition(this.store);
    this.stock(sets);
    const s = this.battle.snapshot();
    const { course: p } = s;
    const phase = (ms: number) => at(p.starts + ms / 1000 / p.speed);
    const { outcome, guns, lastBlow, lastHit } = this.battle;
    const { hull } = s;
    const sunk = outcome === 'sunk' || !hull;
    const status = sunk ? 'sunk' : outcome === 'escaped' && !s.lapsed ? 'withdrawn' : 'fighting';
    const over = outcome === 'victory' ? 'victory' : sunk ? 'defeat' : s.lapsed ? 'expired' : '';
    return {
      id: this.id,
      cursor: s.cursor,
      revision: s.revision,
      startMs: at(0),
      endMs: at(this.saved.limitSec),
      resolvedMs: outcome ? at(s.resolvedAt) : 0,
      wave: s.wave,
      pass: {
        kind: p.kind,
        x: p.anchor.x,
        z: p.anchor.z,
        bearing: p.anchor.bearing,
        targetX: p.target.x,
        targetZ: p.target.z,
        radiusM: tuning.attacks[p.kind].radiusM,
        damage: tuning.attacks[p.kind].damage + (p.furious ? tuning.fury.extraDamage : 0),
        startsMs: at(p.starts),
        warnMs: at(p.warn),
        impactMs: at(p.strike),
        exposedMs: phase(choreography.exposedMs),
        diveMs: phase(choreography.diveMs),
        nextMs: phase(choreography.cycleMs),
        pace: p.speed,
        furious: p.furious,
        resolved: p.resolved,
        brokenMs: p.broken ? phase(1000 * (p.releasedAt ?? 0)) : 0,
      },
      strength: s.strength,
      lastHitMs: moment(lastHit),
      ships: status === 'withdrawn' ? [] : [{ actorId: 0, status, hull, hits: guns.hits }],
      result: over,
      shareMinor: this.wonMinor,
      status,
      hull,
      kits: s.repairs,
      braceUntilMs: moment(s.braceUntil),
      repairMs: moment(s.repairUntil),
      gripMs: p.broken || outcome ? 0 : moment(s.gripUntil),
      // The step that carries a blow ends a little after it. The stage matches the two by the millisecond.
      lastBlowMs: lastBlow >= p.strike ? at(p.strike) : moment(lastBlow),
      lastLoss: s.lastLoss,
      hits: guns.hits,
      fired: guns.fired,
      reserve: this.saved.reserve,
      pairs: sets,
      roundsPerPair: rules.roundsPerPair,
      protected: false,
      side: s.side,
      reloadMs: s.reload === null ? -1 : Math.ceil(s.reload * 1000),
      ready: s.ready,
      canFire: s.canFire,
      canBrace: s.canBrace,
      canRepair: s.canRepair,
    };
  }
  private stock(sets: number) {
    const { guns } = this.battle;
    guns.shot = guns.charges = this.saved.reserve + sets * rules.roundsPerPair;
  }

  order({ commandId, id, revision, order }: KrakenOrder, now: number, ship: ShipMotionState): KrakenReceipt {
    const refuse = (code: string, message: string) => new OrderRefused({ code, message });
    if (id !== this.id || this.battle.outcome) throw refuse('encounter_closed', 'This hunt is over.');
    if (revision !== this.battle.snapshot().revision)
      throw refuse('encounter_stale', 'The fight moved on. Order again.');
    const before = this.state();
    this.stock(ammunition(this.store));
    if (!this.battle.order(order)) throw refuse('order_unavailable', 'That order is unavailable now.');
    const { salvo } = this.battle;
    const spent = order === 'fire' ? salvo.length : 0;
    const opened = spent > before.reserve ? 1 : 0;
    this.saved = { ...this.saved, reserve: before.reserve + opened * rules.roundsPerPair - spent };
    try {
      if (!keepHunt(this.store, this.state(), opened)) throw refuse('encounter_closed', 'This hunt is over.');
    } catch (error) {
      // Nothing was written, so nothing was fired.
      this.battle = Battle.resume(before.battle, ship, this.rules);
      this.saved = before;
      throw error;
    }
    const battle = this.reading(now);
    this.kept = battle.cursor;
    const due = (sec: number) => Math.round(this.epochMs + sec * 1000);
    return {
      serverTimeMs: Math.floor(now),
      commandId,
      opened,
      battle,
      salvo: spent ? salvo.map((s) => ({ station: s.station, dueMs: due(s.arrives), damage: s.damage })) : [],
    };
  }

  /** Where she goes if the captain touches nothing, for the helm's warnings. */
  plan(now: number, { pos, headingRad, speedMs, yawRateRadS }: ShipMotionState): MovementPlan {
    const v = Math.max(0, speedMs);
    return {
      v: 1,
      actorId: 0,
      sceneId: 'solo',
      epoch: 1,
      rev: ++this.rev,
      t0: now,
      start: { x: pos.x, z: pos.z, h: wrapAngle(headingRad), v },
      legs: [{ ms: AHEAD_MS, w: yawRateRadS, vt: v, tau: 1, s: VOYAGE_SCALE }],
      endMs: now + AHEAD_MS,
      end: 'open',
    };
  }
}
