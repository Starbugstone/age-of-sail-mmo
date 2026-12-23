import type { Vec2 } from '@aos/contracts';
import type { KrakenBattle, KrakenReceipt } from '@aos/net-sync';
import tuning from '@shared/data/pve/kraken.json';
import gunnery from '@shared/data/pve/gunnery.json';
import type { Ball } from '../gunnery/drill';
import { blowFrom, type Battle, type Blow, type Hold, type Outcome, type Threat } from '../kraken/battle';
import { StrikeAim } from '../kraken/aim';
import { flinch, jolt } from '../kraken/poise';
import { CYCLE_SEC, type Breach } from '../kraken/choreography';

type Ship = { pos: Vec2; headingRad: number };

/** A read-only view over the server's clock and breach. Never simulates combat. */
export class SharedStage {
  private nowMs = 0;
  private previous?: Breach;
  private endedMs = 0;
  anchor: Breach;
  hold: Hold | undefined;
  salvo: Ball[] = [];
  outcome: Outcome | undefined;
  blow: Blow | undefined;
  private aim = new StrikeAim();
  /** A catch drawn from the server's rules while its answer is on the way. */
  private guessed = false;
  constructor(
    private battle: KrakenBattle,
    now: number,
    ship: Ship,
    private live: () => Ship = () => ship,
  ) {
    this.anchor = battle.pass;
    this.sync(battle, now, ship);
  }
  get time() {
    return (this.nowMs - this.battle.startMs) / 1000;
  }
  private since(t: number) {
    return (this.nowMs - t) / 1000;
  }
  get lastHit() {
    const t = this.battle.lastHitMs;
    return t && this.since(t) < 1.8 ? (t - this.battle.startMs) / 1000 : -Infinity;
  }
  get lastBlow() {
    const told = this.battle.lastBlowMs ? (this.battle.lastBlowMs - this.battle.startMs) / 1000 : -Infinity;
    return this.guessed ? Math.max(told, (this.battle.pass.impactMs - this.battle.startMs) / 1000) : told;
  }
  get aftermath() {
    return this.endedMs ? Math.max(0, this.since(this.endedMs)) : 0;
  }
  get wear() {
    return 1 - this.battle.hull / tuning.ship.hull;
  }
  advance(now: number) {
    const from = this.nowMs;
    this.nowMs = Math.max(this.nowMs, now);
    if (this.outcome && this.outcome !== 'sunk') return;
    const dt = from ? Math.min(0.5, (this.nowMs - from) / 1000) : 0;
    const p = this.battle.pass;
    const left = -this.since(p.impactMs);
    this.aim.step(
      dt,
      {
        anchor: this.anchor,
        target: { x: p.targetX, z: p.targetZ },
        kind: p.kind,
        left,
        harmless: (!!p.brokenMs && p.brokenMs < p.impactMs) || this.battle.protected || p.impactMs >= this.battle.endMs,
        held: !!this.hold && this.time < this.hold.until,
      },
      this.live(),
    );
    if (left <= 0 && left > -1.5 && !p.resolved) this.expect();
  }
  /** Answers arrive once a second. Close the hook on time, then let the
   * server's word stand. This moves the drawing alone: no hull, no plan. */
  private expect() {
    const p = this.battle.pass;
    const { struck, ship } = this.aim.read();
    if (!struck || this.guessed) return;
    this.guessed = true;
    const start = (p.impactMs - this.battle.startMs) / 1000;
    const braced = this.battle.braceUntilMs > p.impactMs;
    this.blow = blowFrom(ship, this.anchor, braced);
    if (p.kind === 'grab' && !braced && !this.hold)
      this.hold = {
        position: { ...ship.pos },
        headingRad: ship.headingRad,
        wrist: { x: p.targetX, z: p.targetZ },
        start,
        until: start + tuning.gripSec,
      };
  }
  /** The poll after a lost final response carries no fight. End only the
   * visual sequence. A later valid snapshot can still restore it. */
  leave(now: number) {
    if (this.outcome) return;
    this.endedMs = now;
    this.outcome = 'escaped';
  }
  sync(b: KrakenBattle, now: number, ship: Ship) {
    this.advance(now);
    if (b.id !== this.battle.id || b.cursor < this.battle.cursor) return;
    if (this.endedMs && !this.battle.result && this.battle.status === 'fighting') {
      this.endedMs = 0;
      this.outcome = undefined;
    }
    if (b.wave !== this.battle.wave) {
      this.previous = this.anchor;
      this.anchor = b.pass;
      this.hold = this.blow = undefined;
      this.guessed = false;
    }
    this.battle = b;
    const p = b.pass;
    const told = b.lastBlowMs === p.impactMs;
    if (p.resolved || told) {
      if (told) this.blow ??= blowFrom(ship, this.anchor, b.braceUntilMs > p.impactMs);
      if (this.guessed && (!told || (b.gripMs <= p.impactMs && !p.brokenMs))) this.hold = undefined;
      else if (this.hold && b.gripMs > p.impactMs) this.hold.until = (b.gripMs - b.startMs) / 1000;
      this.guessed = false;
    }
    if (told && b.gripMs > b.lastBlowMs && p.kind === 'grab' && !this.hold) {
      this.hold = {
        position: { ...ship.pos },
        headingRad: ship.headingRad,
        wrist: { x: p.targetX, z: p.targetZ },
        start: this.lastBlow,
        until: (b.gripMs - b.startMs) / 1000,
      };
    }
    if (p.brokenMs && this.hold) this.hold.until = Math.min(this.hold.until, (p.brokenMs - b.startMs) / 1000);
    if (!this.endedMs && (b.result || b.status !== 'fighting')) {
      this.endedMs = b.status === 'sunk' ? b.lastBlowMs : b.resolvedMs || now;
      this.outcome = b.status === 'sunk' ? 'sunk' : b.result === 'victory' ? 'victory' : 'escaped';
    }
  }
  fire(receipt: KrakenReceipt, ship: Ship) {
    const b = receipt.battle;
    if (
      b.id !== this.battle.id ||
      b.wave !== this.battle.wave ||
      !receipt.salvo.length ||
      this.since(receipt.serverTimeMs) > 2
    )
      return false;
    const course = Math.atan2(b.pass.x - ship.pos.x, b.pass.z - ship.pos.z);
    this.salvo = receipt.salvo.map(({ station, dueMs, damage }, i) => ({
      station,
      side: b.side,
      aim: 'hull',
      heading: ship.headingRad,
      course,
      offset: (station - 2) * 2.1,
      hit: true,
      fired: (receipt.serverTimeMs - b.startMs) / 1000 + gunnery.rippleSec * i,
      arrives: (dueMs - b.startMs) / 1000,
      damage,
    }));
    return true;
  }
  private threat(): Threat | undefined {
    const b = this.battle;
    const p = b.pass;
    const { nowMs } = this;
    if (this.outcome || b.protected || p.brokenMs || p.impactMs >= b.endMs) return;
    if (nowMs < p.warnMs || nowMs > p.impactMs + 700) return;
    return {
      x: p.targetX,
      z: p.targetZ,
      radiusM: p.radiusM,
      age: this.since(p.warnMs),
      left: -this.since(p.impactMs),
      warningSec: (p.impactMs - p.warnMs) / 1000,
    };
  }
  staging(): ReturnType<Battle['staging']> {
    const p = this.battle.pass;
    const phase = (t: number) => Math.max(0, ((t - p.startsMs) * p.pace) / 1000);
    const last = phase(this.endedMs);
    const leaving = !!this.outcome && this.outcome !== 'sunk' && last < 21.5;
    const t = leaving ? (last < 1.6 ? CYCLE_SEC + 10 : 20.82 + this.aftermath) : phase(this.nowMs);
    const age = this.since(this.battle.lastHitMs);
    return {
      anchor: this.anchor,
      previous: this.previous,
      kind: p.kind,
      second: Math.min(t, CYCLE_SEC),
      waterSec: t,
      aim: this.aim.read(),
      threat: this.threat(),
      exitAge: this.aftermath,
      exitFrom: leaving && last >= 1.6 ? last : undefined,
      pace: p.pace,
      releasedAt: p.brokenMs ? phase(p.brokenMs) : undefined,
      holdFrom: this.hold ? phase(this.battle.startMs + 1000 * this.hold.start) : undefined,
      holdUntil: this.hold ? phase(this.battle.startMs + 1000 * this.hold.until) : undefined,
      recoil: Math.tanh(0.88 * jolt(age)),
      flinch: flinch(age, age),
      beaten: leaving && last >= 1.6 && this.outcome === 'victory' ? this.aftermath : undefined,
    };
  }
}
