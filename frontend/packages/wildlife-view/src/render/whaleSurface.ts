import type { WildlifeEvent } from '@aos/contracts';
import type { SampleBudget } from './budget';
import type { Point } from './model';
import { BURST_RUNOFF, BURST_SPOUT, BURST_WASH, type SprayPool } from './spray';
import type { Blow } from './visuals';

const FLUKE_ENTRY = 0.89;
const FOAM_SEC = 2.8;

/** One reusable scratch pose for the current whale. Motion supplies the shared
 * track and wave height. The renderer times the breath and the dive locally. */
export class WhaleSurface {
  height = 0;
  tilt = 0;
  arch = 0;
  breath = -1;
  private flukes = false;
  private age = -1;
  private x = 0;
  private z = 0;
  private fx = 0;
  private fz = 1;

  constructor(private readonly spray: Pick<SprayPool, 'add'>) {}

  /** One turn is the surfacing interval. Continue the descent after turn 1
   * so the whale finishes levelling out entirely underwater. */
  pose(
    blow: Blow,
    turn: number,
    show: number,
    y: number,
    pitch: number,
    size: number,
    length: number,
    reduced: boolean,
  ) {
    this.height = y - blow.cruiseM * size;
    this.tilt = pitch;
    this.arch = 0;
    this.flukes = !!blow.flukeDive;
    this.breath = turn < 1 ? turn : -1;
    this.age = this.flukes ? (turn - FLUKE_ENTRY) * blow.surfaceSec : -1;
    if (turn < 1) {
      // The sperm whale rests high for a breath. A fin whale rolls over in one arc.
      const rise = Math.sin(Math.PI * turn);
      const afloat = this.flukes ? Math.sin(Math.PI * 0.5 * Math.min(1, turn / 0.32, (1 - turn) / 0.4)) ** 2 : rise;
      this.height += show * blow.riseM * size * afloat;
      this.arch = turn > 0.35 ? show * Math.sin((Math.PI * (turn - 0.35)) / 0.65) : 0;
      this.tilt += 0.05 * Math.cos(Math.PI * turn) * show * (this.flukes ? rise : 1);
    }
    if (!this.flukes || turn < 0.55 || turn >= 1.38) return;
    // The head leads the descent while the tail stock is still rising.
    const dive = Math.min(1, (turn - 0.55) / 0.45);
    const level = Math.max(0, (turn - 1) / 0.38);
    const arc = Math.sin(Math.PI * 0.5 * Math.min(1, dive / 0.88)) ** 2;
    const drop = Math.sin(Math.PI * 0.5 * Math.max(0, (dive - 0.19) / 0.81)) ** 4;
    const recovery = Math.cos(Math.PI * 0.5 * level) ** 2;
    this.tilt -= (reduced ? 0.24 : 0.99) * arc * recovery * show;
    this.height -= (reduced ? 0.16 : 0.45) * drop * recovery * length * show;
  }

  wash(
    x: number,
    z: number,
    fx: number,
    fz: number,
    length: number,
    wave: number,
    seconds: number,
    track: WildlifeEvent['track'] | undefined,
    samples: SampleBudget,
    surfaceAt: (x: number, z: number) => number,
  ) {
    if (this.breath >= 0) this.contact(x, this.height, z, fx, fz, length, wave, seconds, samples, surfaceAt);
    if (this.age <= 0 || this.age >= FOAM_SEC || !samples.take()) return;
    this.footprint(track, this.age, x, z, fx, fz, length);
    const age = this.age / FOAM_SEC;
    const foam = Math.min(1, 10 * age) * (1 - age) ** 2;
    this.spray.add(
      this.x,
      surfaceAt(this.x, this.z),
      this.z,
      foam,
      1.45 + age,
      2 + 1.6 * age,
      BURST_WASH,
      seconds,
      this.fx,
      this.fz,
    );
  }

  /** Leave a fading patch where the tail went under. Rewind both position
   * and heading about the scheduled centre, including an off-axis follower.
   * No history to invalidate at a floating-origin change or a lab time jump.
   */
  private footprint(
    track: WildlifeEvent['track'] | undefined,
    age: number,
    x: number,
    z: number,
    fx: number,
    fz: number,
    length: number,
  ) {
    if (track?.kind === 'loiter' && track.periodSec > 0) {
      const angle = (2 * Math.PI * age) / track.periodSec;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const dx = x - track.centre.x,
        dz = z - track.centre.z;
      x = track.centre.x + dx * c - dz * s;
      z = track.centre.z + dx * s + dz * c;
      this.fx = fx * c - fz * s;
      this.fz = fx * s + fz * c;
    } else {
      const distance = track?.kind === 'lane' ? track.speedMs * age : 0;
      x -= fx * distance;
      z -= fz * distance;
      this.fx = fx;
      this.fz = fz;
    }
    // At entry the fluke is about 0.47 lengths aft at a 55 degree angle.
    this.x = x - 0.27 * length * this.fx;
    this.z = z - 0.27 * length * this.fz;
  }

  /**
   * Intersect the rolling body with the sampled water, separately at the head,
   * barrel and tail. The wet span shrinks to zero as each section lifts clear.
   * A flukes-up dive spends the aft sample under the trailing edge instead.
   */
  private contact(
    x: number,
    y: number,
    z: number,
    fx: number,
    fz: number,
    length: number,
    wave: number,
    seconds: number,
    samples: SampleBudget,
    surfaceAt: (x: number, z: number) => number,
  ) {
    const { tilt, arch, breath } = this;
    const dipping = this.flukes && breath > 0.56;
    const sine = Math.sin(tilt),
      cosine = Math.cos(tilt);
    // Follow this wave's intersection with the descending back.
    const line = dipping && sine < -0.16 ? Math.max(-0.41, Math.min(0.055, (wave - y) / (length * sine))) : 0.055;
    for (let site = 0; site < 3; site++) {
      if (!samples.take()) break;
      const blade = dipping && site === 2;
      const along = site === 0 ? 0.365 : site === 1 ? line : blade ? -0.472 : -0.215;
      const up = (blade ? 0.006 : 0) - 0.035 * arch * (2 * along) ** 2;
      const forward = length * (along * cosine - up * sine);
      const px = x + fx * forward,
        pz = z + fz * forward;
      const top = surfaceAt(px, pz);
      const centre = y + length * (along * sine + up * cosine);
      const clearance = centre - top;
      if (blade && clearance > 0.12) {
        this.spray.add(px, top, pz, breath, length * 0.135, clearance, BURST_RUNOFF, site, fx, fz);
      }
      const radius = length * (site === 1 ? 0.084 + Math.min(0, line) * 0.14 : blade ? 0.14 : 0.062);
      const reach = blade ? 1 - Math.abs(clearance) / 1.15 : 1 - (clearance / radius) ** 2;
      if (reach <= 0) continue;
      const strength = (blade ? 0.98 : 0.79) * Math.sqrt(reach);
      this.spray.add(
        px,
        top,
        pz,
        strength,
        radius * Math.sqrt(reach),
        length * (blade ? 0.075 : 0.151),
        BURST_WASH,
        seconds + site,
        fx,
        fz,
      );
    }
  }

  /** Anchor the jet to the forehead up close and to the waterline at range. */
  spout(
    blow: Blow,
    joint: Point,
    x: number,
    y: number,
    z: number,
    fx: number,
    fz: number,
    size: number,
    breath: number,
    seed: number,
    tilt?: number,
    archPerM = 0,
  ): void {
    // Apply the same quadratic bend along the spine as the swimmer shader.
    const leaning = blow.leftM !== undefined;
    const rise = joint[1] - archPerM * joint[2] ** 2;
    const ahead = size * (tilt !== undefined ? joint[2] * Math.cos(tilt) - rise * Math.sin(tilt) : joint[2]);
    const up = tilt !== undefined ? size * (joint[2] * Math.sin(tilt) + rise * Math.cos(tilt)) : 0.2;
    const drift = leaning ? blow.heightM * size : 0;
    this.spray.add(
      x + fx * ahead + fz * joint[0] * size,
      y + up,
      z + fz * ahead - fx * joint[0] * size,
      (breath - 0.2) / 0.36,
      blow.radiusM * size,
      blow.heightM * size,
      BURST_SPOUT,
      seed & 255,
      drift * (fx * 0.82 - fz * 0.55),
      drift * (fz * 0.82 + fx * 0.55),
    );
  }
}
