import { msToKnots, sweepsOrdered, wrapAngle, type ShipMotionState, type Vec2 } from '@aos/contracts';
import { FIXED_STEP_SEC, VOYAGE_SCALE } from '@aos/sailing-model';
import tuning from '@shared/data/pve/kraken.json';
import gunnery from '@shared/data/pve/gunnery.json';
import { battery, degrees, discharge, gunState, lay, magazine, type Ball, type Side } from '../gunnery/drill';
import { StrikeAim } from './aim';
import { CYCLE_SEC, IMPACT_SEC, PLUNGE_SEC, fromRig, lair, type Breach } from './choreography';
import { flinch, jolt } from './poise';

export type Attack = keyof typeof tuning.attacks;
export type Outcome = 'victory' | 'sunk' | 'escaped';
export type Order = 'fire' | 'brace' | 'repair';
const attacks: Attack[] = ['slam', 'grab', 'dive'];
const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
const bearing = (a: Vec2, b: Vec2) => Math.atan2(b.x - a.x, b.z - a.z);
const compass = (a: number) => Math.round(wrapAngle(a) * degrees) % 360;
const secondsLeft = (end: number, now: number) => Math.max(0, Math.ceil(end - now));

export interface Hold {
  position: Vec2;
  headingRad: number;
  wrist: Vec2;
  start: number;
  until: number;
}

interface Pass {
  anchor: Breach;
  target: Vec2;
  kind: Attack;
  starts: number;
  speed: number;
  warn: number;
  strike: number;
  furious: boolean;
  resolved: boolean;
  broken: boolean;
  releasedAt?: number;
  hold?: Hold;
}

/** The committed water, the same as Attack::breach on the server. A hit then
 * leads the arm on to the hull. The dive sends a surge out from the mantle. */
export function strikePoint(anchor: Breach, kind: Attack): Vec2 {
  return kind === 'dive' ? { x: anchor.x, z: anchor.z } : fromRig(anchor, tuning.choreography.wrist);
}

function pass(anchor: Breach, kind: Attack, starts: number, speed: number, furious: boolean): Pass {
  const strike = starts + (kind === 'dive' ? PLUNGE_SEC : IMPACT_SEC) / speed;
  return {
    anchor,
    kind,
    starts,
    speed,
    furious,
    strike,
    warn: strike - tuning.attacks[kind].warningSec + (furious ? tuning.fury.shorterWarningSec : 0),
    target: strikePoint(anchor, kind),
    resolved: false,
    broken: false,
  };
}

export interface Threat extends Vec2 {
  radiusM: number;
  age: number;
  left: number;
  warningSec: number;
}

/** Which way the ship is knocked, in hull axes: starboard +1, bow +1. */
export interface Blow {
  side: number;
  fore: number;
  strength: number;
}

export function blowFrom(ship: { pos: Vec2; headingRad: number }, from: Vec2, braced: boolean): Blow {
  const a = bearing(ship.pos, from) - ship.headingRad;
  return { side: Math.sin(a), fore: Math.cos(a), strength: braced ? 0.4 : 1 };
}

/** Pure 30 Hz encounter. The renderer follows this clock and never reports hits.
 * The ship, each breach and each threatened patch of water have world coordinates. */
export class Battle {
  readonly centre: Vec2;
  readonly guns = magazine(tuning.ship.rounds);
  readonly seed: number;
  private tick = 0;
  private ship: ShipMotionState;
  private course: Pass;
  private previous?: Breach;
  private wave = 1;
  private hull = tuning.ship.hull;
  private strength = tuning.strength;
  private repairs = tuning.ship.repairs;
  private repairUntil = 0;
  private braceUntil = 0;
  private braceReady = 0;
  private landed = 0;
  private message = '';
  private noticeUntil = 0;
  private resolvedAt = 0;
  private _outcome?: Outcome;
  private _salvo: Ball[] = [];
  lastHit = -Infinity;
  lastBlow = -Infinity;
  blow?: Blow;
  private aim = new StrikeAim();

  constructor(initial: ShipMotionState, seed = tuning.seed) {
    this.ship = initial;
    this.seed = seed;
    const opening = lair(initial);
    this.centre = { x: opening.x, z: opening.z };
    this.course = pass(opening, 'slam', 0, 1, false);
    this.follow(0);
  }
  get time() {
    return this.tick * FIXED_STEP_SEC;
  }
  get anchor() {
    return this.course.anchor;
  }
  get outcome() {
    return this._outcome;
  }
  get aftermath() {
    return this.outcome ? this.time - this.resolvedAt : 0;
  }
  get salvo() {
    return this._salvo;
  }
  get wear() {
    return 1 - this.hull / tuning.ship.hull;
  }
  get hold(): Readonly<Hold> | undefined {
    return this.course.hold;
  }
  private get gripUntil() {
    return this.hold?.until ?? 0;
  }
  private get warning() {
    return !this.outcome && !this.course.resolved && this.time >= this.course.warn;
  }
  private get repairing() {
    return this.time < this.repairUntil;
  }
  private get bracing() {
    return this.time < this.braceUntil;
  }
  private get gripped() {
    return this.time < this.gripUntil;
  }
  private get incoming() {
    return this.landed < this.salvo.length;
  }
  private get second() {
    return (this.time - this.course.starts) * this.course.speed;
  }

  private follow(dt: number) {
    const { anchor, target, kind, strike, broken } = this.course;
    this.aim.step(
      dt,
      { anchor, target, kind, left: strike - this.time, harmless: broken, held: this.gripped },
      this.ship,
    );
  }

  /** The committed water, from the warning until just after the blow. */
  private threat(): Threat | undefined {
    const { target, kind, strike, warn, broken } = this.course;
    if (broken || this.outcome || this.time < warn || this.time > strike + 0.7) return;
    return {
      ...target,
      radiusM: tuning.attacks[kind].radiusM,
      age: this.time - warn,
      left: strike - this.time,
      warningSec: strike - warn,
    };
  }

  staging() {
    // When the ship breaks contact or wins, go directly into the authored dive.
    // Keep an already-submerged creature below the surface.
    const exit = this.outcome && this.outcome !== 'sunk';
    const last = (this.resolvedAt - this.course.starts) * this.course.speed;
    const withdraw = exit && last < 21.5;
    const second = withdraw
      ? last < 1.6
        ? CYCLE_SEC
        : Math.min(CYCLE_SEC, 20.82 + this.aftermath)
      : Math.min(CYCLE_SEC, this.second);
    return {
      anchor: this.anchor,
      previous: this.previous,
      second,
      kind: this.course.kind,
      exitFrom: withdraw && last >= 1.6 ? last : undefined,
      exitAge: this.aftermath,
      releasedAt: this.course.releasedAt,
      pace: this.course.speed,
      holdFrom: this.hold ? (this.hold.start - this.course.starts) * this.course.speed : undefined,
      holdUntil: this.hold ? (this.hold.until - this.course.starts) * this.course.speed : undefined,
      recoil: this.recoil(),
      flinch: this.landed ? flinch(this.time - this.salvo[0]!.arrives, this.time - this.lastHit) : 0,
      beaten: withdraw && last >= 1.6 && this.outcome === 'victory' ? this.aftermath : undefined,
      waterSec: withdraw ? (last < 1.6 ? CYCLE_SEC + 10 : 20.82 + this.aftermath) : this.second,
      aim: this.aim.read(),
      threat: this.threat(),
    };
  }
  // Sum the individual impulses. A later round must not reset an earlier
  // round's reaction halfway through its movement.
  private recoil() {
    if (this.time - this.lastHit >= 2.1) return 0;
    let recoil = 0;
    for (let i = 0; i < this.landed; i++) recoil += jolt(this.time - this.salvo[i]!.arrives);
    return Math.tanh(recoil * 0.88);
  }
  private random(salt: number) {
    let n = Math.imul(this.seed + this.wave * 31 + salt, 0x9e3779b1);
    n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
    return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
  }
  private nextPass() {
    this.previous = this.anchor;
    this.wave++;
    const furious = this.strength <= tuning.strength * tuning.fury.threshold;
    const kind = attacks[(this.wave - 1) % attacks.length]!;
    // Choose a point off the bow only while submerged. Reckon ahead on the
    // old course once, so a change of helm or a burst of speed can foil it.
    const { headingRad: heading, pos, speedMs } = this.ship;
    const lead = Math.min(90, speedMs * VOYAGE_SCALE * 9);
    const side = this.random(1) < 0.5 ? -1 : 1;
    const yaw = side * (0.68 + this.random(2) * 0.97);
    let anchor = fromRig({ ...pos, bearing: heading }, { x: 42 * Math.sin(yaw), z: lead + 42 * Math.cos(yaw) });
    let facing = heading + yaw;
    if (distance(anchor, this.centre) > tuning.escapeRadiusM - 12) {
      // A captain reaching the edge should be leaving the danger behind.
      facing = bearing(pos, this.centre) + side * 0.68;
      anchor = fromRig({ ...pos, bearing: facing }, { x: 0, z: 58 });
    }
    const speed = (furious ? 1.06 : 0.91) + this.random(3) * 0.12;
    this.course = pass({ ...anchor, bearing: facing }, kind, this.time, speed, furious);
  }
  private firingSolution() {
    const { pos, headingRad } = this.ship;
    const range = distance(pos, this.anchor);
    const course = bearing(pos, this.anchor);
    const aim = lay(headingRad, { bearing: course });
    // The mantle is wider than a hulk. Hold the shot if it would arrive after the dive.
    const bears = Math.abs(aim.error) <= gunnery.layDegrees + Math.atan2(5, range) * degrees;
    const flight = range / gunnery.flightMps + (battery.length - 1) * gunnery.rippleSec;
    const exposed =
      this.second >= tuning.choreography.exposedMs / 1000 &&
      this.second + flight * this.course.speed < tuning.choreography.diveMs / 1000;
    const bank = (side: Side) => gunState(this.guns, side, this.time, range);
    const port = bank('port'),
      starboard = bank('starboard');
    const canFire = !!(
      !this.outcome &&
      exposed &&
      bears &&
      !this.incoming &&
      !this.bracing &&
      !this.repairing &&
      (aim.side === 'port' ? port : starboard).ready
    );
    return { ...aim, bears, course, range, exposed, port, starboard, canFire };
  }
  private get canRepair() {
    return (
      !this.outcome &&
      !this.repairing &&
      !this.bracing &&
      !this.gripped &&
      !this.incoming &&
      this.hull < tuning.ship.hull &&
      this.repairs > 0
    );
  }
  private get canBrace() {
    // Too early and the crew let go before the blow lands.
    return (
      this.warning &&
      !this.course.broken &&
      !this.repairing &&
      !this.incoming &&
      this.time >= this.braceReady &&
      this.braceWait <= 0
    );
  }
  private get braceWait() {
    return this.course.strike - this.time - (tuning.ship.braceSec - FIXED_STEP_SEC);
  }
  order(order: Order) {
    if (this.outcome) return false;
    if (order === 'repair') {
      if (!this.canRepair) return false;
      this.repairUntil = this.time + tuning.ship.repairSec;
    } else if (order === 'brace') {
      if (!this.canBrace) return false;
      this.braceUntil = this.time + tuning.ship.braceSec;
      this.braceReady = this.time + tuning.ship.braceRecoverySec;
    } else {
      const { canFire, side, range, course } = this.firingSolution();
      if (!canFire) return false;
      const rounds = discharge(this.guns, side, range, this.time);
      this._salvo = rounds.map((r) => ({
        ...r,
        side,
        course,
        heading: this.ship.headingRad,
        aim: 'hull',
        offset: (r.station - 2) * 2.1,
        hit: true,
      }));
      this.landed = 0;
    }
    return true;
  }
  private notice(text: string) {
    this.message = text;
    this.noticeUntil = this.time + 3;
  }
  private finish(result: Outcome) {
    if (this.course.hold && this.gripped) this.course.hold.until = this.time;
    this._outcome = result;
    this.resolvedAt = this.time;
  }
  private resolveShots() {
    while (this.incoming && this.salvo[this.landed]!.arrives <= this.time) {
      const shot = this.salvo[this.landed++]!;
      this.strength = Math.max(0, this.strength - shot.damage);
      this.guns.hits++;
      this.lastHit = this.time;
      if (!this.strength) return this.finish('victory');
      if (this.course.kind === 'grab' && (this.warning || this.gripped)) {
        if (this.course.hold) this.course.hold.until = this.time;
        this.course.releasedAt ??= this.second;
        this.course.broken = true;
        this.notice('Grip broken');
      } else if (!this.incoming && !this.course.broken) {
        this.notice('Broadside hit · −' + this.salvo.reduce((sum, s) => sum + s.damage, 0));
      }
    }
  }
  private get threatened() {
    return distance(this.ship.pos, this.course.target) <= tuning.attacks[this.course.kind].radiusM;
  }
  private strike() {
    const attack = this.course;
    attack.resolved = true;
    if (attack.broken) return;
    if (!this.threatened) return this.notice('Clear of the strike');
    const damage = tuning.attacks[attack.kind].damage + (attack.furious ? tuning.fury.extraDamage : 0);
    const loss = this.bracing ? Math.ceil(damage / 4) : damage;
    this.hull = Math.max(0, this.hull - loss);
    this.lastBlow = this.time;
    this.blow = blowFrom(this.ship, attack.anchor, this.bracing);
    if (attack.kind === 'grab' && !this.bracing && this.hull > 0) {
      attack.hold = {
        position: { ...this.ship.pos },
        headingRad: this.ship.headingRad,
        wrist: attack.target,
        start: this.time,
        until: this.time + tuning.gripSec,
      };
    }
    const text = this.repairing ? 'Repair interrupted' : this.bracing ? 'Braced' : 'Hull hit';
    this.repairUntil = 0;
    this.notice(text + ' · −' + loss);
    if (!this.hull) this.finish('sunk');
  }
  /** Do not let the keel cross a surfaced head. Preserve tangent movement
   * and the ability to turn at rest. The arms and the wake remain passable. */
  private clearance(before: ShipMotionState, next: ShipMotionState) {
    if (this.gripped) return { ...next, pos: before.pos, speedMs: 0 };
    if (this.second < 1.6 || this.second > 25.4) return next;
    const d = distance(next.pos, this.anchor);
    if (d >= tuning.clearanceM) return next;
    const outward = bearing(this.anchor, d === 0 ? before.pos : next.pos);
    const pos = fromRig({ ...this.anchor, bearing: outward }, { x: 0, z: tuning.clearanceM });
    const inward = Math.min(0, Math.cos(outward - next.headingRad));
    return { ...next, pos, speedMs: next.speedMs * (1 - inward * inward) };
  }
  /** Resolve flight, crossing, then incoming blows. A finishing shot or the
   * escape of a living ship on the same tick beats a last incoming hit. */
  step(before: ShipMotionState, next: ShipMotionState): ShipMotionState {
    const over = this.outcome;
    const after = this.advance(before, next);
    if (!over) this.follow(FIXED_STEP_SEC);
    return after;
  }
  private advance(before: ShipMotionState, next: ShipMotionState): ShipMotionState {
    this.tick++;
    if (this.outcome) {
      // Keep the result at the crossing. In the background the helm is
      // amidships and the brig sails on with its last sail or oar order.
      return this.outcome === 'sunk' ? { ...before, sails: 'furled', sailFill: 0, speedMs: 0, yawRateRadS: 0 } : next;
    }
    this.ship = this.clearance(before, next);
    // Pivoting still works under the hook. Freeze the last contact when
    // the ship breaks free so the residual foam cannot follow the helm.
    if (this.course.hold && this.gripped) this.course.hold.headingRad = this.ship.headingRad;
    this.resolveShots();
    if (this.outcome) return this.ship;
    if (distance(this.ship.pos, this.centre) >= tuning.escapeRadiusM) {
      this.finish('escaped');
      return this.ship;
    }
    if (this.repairUntil && !this.repairing) {
      this.repairUntil = 0;
      this.repairs--;
      this.hull = Math.min(tuning.ship.hull, this.hull + tuning.ship.patch);
      this.notice('Hull patched');
    }
    if (!this.course.resolved && this.time >= this.course.strike) this.strike();
    if (!this.outcome && this.second >= CYCLE_SEC) this.nextPass();
    return this.ship;
  }
  read() {
    const ship = this.ship;
    const course = this.course;
    const toEdge = Math.max(0, tuning.escapeRadiusM - distance(ship.pos, this.centre));
    return {
      ...this.firingSolution(),
      wave: this.wave,
      furious: course.furious,
      elapsed: this.outcome ? this.resolvedAt : this.time,
      after: this.aftermath,
      outcome: this.outcome ?? null,
      showResult: this.outcome !== undefined && this.aftermath >= (this.outcome === 'escaped' ? 3 : 5.5),
      hull: this.hull,
      strength: this.strength,
      repairs: this.repairs,
      shot: this.guns.shot,
      hits: this.guns.hits,
      fired: this.guns.fired,
      prize: this.outcome === 'victory' ? tuning.practicePrize : 0,
      heading: compass(ship.headingRad),
      speedKn: msToKnots(ship.speedMs),
      sails: ship.sails,
      rowing: sweepsOrdered(ship.rowing),
      edge: Math.ceil(toEdge),
      outward: compass(bearing(this.centre, ship.pos)),
      warning: this.warning ? course.kind : null,
      threatened: this.threatened,
      broken: course.broken,
      impactSec: this.warning ? course.strike - this.time : 0,
      brace: secondsLeft(this.braceUntil, this.time),
      canBrace: this.canBrace,
      braceIn: this.warning ? Math.max(0, Math.ceil(this.braceWait)) : 0,
      repair: secondsLeft(this.repairUntil, this.time),
      canRepair: this.canRepair,
      grip: secondsLeft(this.gripUntil, this.time),
      notice: this.noticeUntil > this.time ? this.message : '',
      firing: this.incoming,
    };
  }
}
export type BattleReading = ReturnType<Battle['read']>;
