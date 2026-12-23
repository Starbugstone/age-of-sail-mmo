import { angleDelta, clamp, type Vec2 } from '@aos/contracts';
import tuning from '@shared/data/pve/kraken.json';
import type { Attack } from './battle';
import type { Breach } from './choreography';
import { BRIG, fromHull, nearRail, openWater, toHull, type Hull, type Ship } from './hull';

export interface AimedPass {
  anchor: Breach;
  target: Vec2;
  kind: Attack;
  /** Seconds until the blow. Negative once it has landed. */
  left: number;
  /** The blow cannot hurt this ship: broken, or a late arrival's first pass. */
  harmless: boolean;
  held: boolean;
}

/** Where the arm is going, in world metres. The rules commit the threatened
 * circle and decide the damage. This only leads the drawn arm to the hull that
 * the rules say it will hit, or keeps it in open water when they say it misses. */
export interface Aim {
  ship: Ship;
  /** Eases between a miss at 0 and a blow on the hull at 1. */
  hit: number;
  /** The moment has passed and the aim is final. */
  landed: boolean;
  struck: boolean;
  /** On the rail, in the ship's own frame: starboard +X, bow +Z. */
  rail: Vec2;
  contact: Vec2;
  /** Landing point of a miss. */
  open: Vec2;
  /** Turn from the breach bearing that faces the ship. */
  gaze: number;
  /** From the mantle to the ship as the diving surge arrives. */
  surgeM: number;
}

const ease = (dt: number, sec: number) => 1 - Math.exp(-dt / sec);

export class StrikeAim {
  private anchor?: Breach;
  private last?: Vec2;
  private vx = 0;
  private vz = 0;
  private state!: Aim;

  constructor(private hull: Hull = BRIG) {}

  read(): Readonly<Aim> {
    return this.state;
  }

  step(dt: number, pass: AimedPass, ship: Ship) {
    const fresh = this.anchor !== pass.anchor;
    this.anchor = pass.anchor;
    if (this.last && dt > 0) {
      const k = ease(dt, 0.25);
      const x = (ship.pos.x - this.last.x) / dt,
        z = (ship.pos.z - this.last.z) / dt;
      // A corrected position is a jump, not a turn of speed.
      const real = Math.hypot(x, z) < 40;
      this.vx += ((real ? x : 0) - this.vx) * k;
      this.vz += ((real ? z : 0) - this.vz) * k;
    }
    this.last = { ...ship.pos };

    const facing = Math.atan2(pass.anchor.x - ship.pos.x, pass.anchor.z - ship.pos.z);
    const gaze = clamp(angleDelta(pass.anchor.bearing, facing), -1.25, 1.25);
    const previous = this.state;
    const turn = fresh ? 1 : ease(dt, 1.1);
    const turned = previous && !fresh ? previous.gaze + (gaze - previous.gaze) * turn : gaze;

    if (previous?.landed && !fresh) {
      const hit = previous.hit + ((previous.struck ? 1 : 0) - previous.hit) * ease(dt, 0.06);
      // A caught ship carries the hook around with her as she pivots.
      const contact = pass.held ? fromHull(ship, previous.rail) : previous.contact;
      this.state = { ...previous, ship, gaze: turned, hit, contact };
      return;
    }
    const left = Math.max(0, pass.left);
    const reach = tuning.attacks[pass.kind].radiusM;
    const met: Ship = {
      headingRad: ship.headingRad,
      pos: { x: ship.pos.x + this.vx * left, z: ship.pos.z + this.vz * left },
    };
    const gap = Math.hypot(met.pos.x - pass.target.x, met.pos.z - pass.target.z);
    const threatened = !pass.harmless && gap <= reach;
    const rail = nearRail(met, pass.anchor, this.hull);
    const contact = fromHull(met, rail);
    const open = openWater(met, pass.target, this.hull);
    const surgeM = clamp(
      Math.hypot(met.pos.x - pass.anchor.x, met.pos.z - pass.anchor.z),
      20,
      tuning.attacks.dive.radiusM,
    );
    const landed = pass.left <= 0;
    // Steady aim while the arm is raised, quick to settle as it falls. On the
    // deciding tick the ship's position is exact.
    const k = fresh || !previous || landed ? 1 : ease(dt, 0.14);
    const mix = (a: number, b: number) => a + (b - a) * k;
    const at = (a: Vec2 | undefined, b: Vec2) => (a && !fresh ? { x: mix(a.x, b.x), z: mix(a.z, b.z) } : b);
    const hit = threatened ? 1 : 0;
    this.state = {
      ship,
      hit: previous && !fresh ? previous.hit + (hit - previous.hit) * ease(dt, landed ? 0.06 : 0.14) : hit,
      landed,
      struck: landed && threatened,
      rail: landed ? toHull(ship, contact) : at(previous?.rail, rail),
      contact: at(previous?.contact, contact),
      open: at(previous?.open, open),
      gaze: turned,
      surgeM: previous && !fresh ? previous.surgeM + (surgeM - previous.surgeM) * ease(dt, 0.5) : surgeM,
    };
  }
}
