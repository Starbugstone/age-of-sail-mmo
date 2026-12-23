import { clamp } from '@aos/contracts';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import { cloudField, cloudTrack, onTile, type CloudTrack, type DeckPoint } from './cloudDrift';
import { SkyBake, type CloudScene } from './skyBake';
import { skyCharacter, type SkyCharacter, type SkyPlace } from './skyCharacter';
import type { MarineClimate } from './weather';

/** Seconds for the ground shadows to fade out, change to a new wind aloft and return. */
const SHADOW_TURN_SEC = 6;
const SHADOW_EVERY_SEC = 1.5;
/** A clock correction larger than this moves the clouds at once; a smaller one is eased in. */
const CLOCK_JUMP_SEC = 30;

interface Painted extends CloudScene {
  readonly track: CloudTrack;
  readonly field: DeckPoint;
}

export interface CloudLight {
  readonly sun: { readonly x: number; readonly y: number; readonly z: number };
  readonly moon: { readonly x: number; readonly y: number; readonly z: number };
  readonly day: number;
}

/** Decides what clouds stand over the ship and when each picture of them is painted. */
export class CloudLayer {
  readonly bake: SkyBake<Painted>;
  character: SkyCharacter = { cumulus: 0, cirrus: 0, tower: 0, haze: 0, mist: 0, ember: 0.5 };
  /** How far each panorama on show has moved since it was painted, in deck heights (from.xz, to.xz). */
  readonly shift = { x: 0, y: 0, z: 0, w: 0 };
  /** The same for the shadow map. */
  readonly shadowShift = { x: 0, y: 0 };
  /** Strength of the ground shadows while they change from one wind aloft to another. */
  shadowFade = 0;
  private place: SkyPlace | undefined;
  private utcSec: number | undefined;
  private time: number | undefined;
  /** The hour and the weather the clouds were last asked for. */
  private readonly asked = new Float64Array(4);
  private track: CloudTrack | undefined;
  private shadowTrack: CloudTrack | undefined;
  private shadowField: DeckPoint | undefined;
  private shadowAge = Infinity;
  private characterAt = -Infinity;
  private strips = 0;
  /** Strips due but not painted yet. */
  private pending = 0;
  private next: Painted | undefined;
  private shadowDue = false;
  /** The clouds were just painted whole, not a strip at a time. */
  repainted = false;

  constructor(
    scene: Scene,
    private quality: QualityPreset,
  ) {
    this.bake = new SkyBake(scene, quality);
  }

  /** Where the ship is on the chart and what time it is there. Without it the lab's own hour is used. */
  setPlace(place: SkyPlace): void {
    this.place = place;
  }

  setQuality(quality: QualityPreset): void {
    this.quality = quality;
    this.bake.setQuality(quality);
  }

  /** The clock the clouds move by, in UTC seconds. */
  get clock(): number {
    return this.utcSec ?? 0;
  }

  advance(time: number, hour: number, climate: MarineClimate, light: CloudLight, still: boolean): void {
    const { weather } = climate,
      { asked } = this;
    // A held clock still owes the first clouds, and new ones when the weather or the hour is set by hand.
    const same =
      hour === asked[0] &&
      weather.cloudCover === asked[1] &&
      weather.overcast === asked[2] &&
      weather.precipitation === asked[3];
    const held = time === this.time;
    if (held) {
      if (this.bake.jobs[1] && same) return;
      this.characterAt = -Infinity;
    }
    asked[0] = hour;
    asked[1] = weather.cloudCover;
    asked[2] = weather.overcast;
    asked[3] = weather.precipitation;
    const dt = this.time === undefined ? 0 : Math.max(0, time - this.time);
    this.time = time;
    const target = this.place ? this.place.utcMs / 1000 : hour * 3600 + time;
    if (this.utcSec === undefined) this.utcSec = target;
    else if (!still) {
      this.utcSec += dt;
      const late = target - this.utcSec;
      if (this.place) this.utcSec += Math.abs(late) > CLOCK_JUMP_SEC ? late : late * Math.min(1, dt * 0.2);
    }
    this.track = cloudTrack(climate.windFromRad, climate.windSpeedMs, this.track);
    if (Math.abs(this.utcSec - this.characterAt) >= 1) {
      this.characterAt = this.utcSec;
      this.character = skyCharacter(
        weather,
        climate.observed,
        { eastM: this.place?.eastM ?? 0, northM: this.place?.northM ?? 0, utcMs: this.utcSec * 1000 },
        light.sun.y,
        light.sun.x > 0,
        climate.windSpeedMs,
      );
    }
    if (!this.bake.ready) return;
    this.next = this.describe(climate, light);
    const [, shown] = this.bake.jobs;
    this.repainted = held || !shown || this.jumped(shown, this.next);
    if (this.repainted) {
      this.bake.paintAll(this.next);
      this.shadowTrack = undefined;
      this.strips = this.bake.length;
    }
    this.pending = Math.min(4, this.pending + (dt / sky.bake[this.quality].cycleSec) * this.bake.length);
    this.follow(dt);
  }

  private field(track: CloudTrack): DeckPoint {
    return cloudField(track, this.utcSec!, this.place?.eastM ?? 0, this.place?.northM ?? 0);
  }

  private describe(climate: MarineClimate, light: CloudLight): Painted {
    const track = this.track!;
    const field = this.field(track);
    const { weather, windFromRad, windSpeedMs } = climate;
    const key = light.day > 0.12 ? light.sun : light.moon;
    const { cumulus, cirrus, tower } = this.character;
    // A tall cell drops a squall now and then even when the weather below is fair.
    const squall = clamp((tower - 0.62) / 0.3, 0, 1) * clamp((cumulus - 0.3) / 0.25, 0, 1) * 0.34;
    const lean = Math.min(0.55, windSpeedMs * 0.03);
    return {
      track,
      field,
      place: onTile(field),
      churn: this.churn,
      keyX: key.x,
      keyY: Math.max(-0.02, key.y),
      keyZ: key.z,
      cumulus,
      cirrus,
      tower,
      overcast: weather.overcast,
      rain: Math.max(squall, weather.precipitation),
      leanX: -Math.sin(windFromRad) * lean,
      leanZ: -Math.cos(windFromRad) * lean,
    };
  }

  private get churn(): number {
    // One turn of the noise volume an hour and a half.
    return ((this.utcSec! / 5400) % 1) * 1.6;
  }

  /** Paint the shadow map if it is due, or else the strips that are: one small job. */
  paintNext(): void {
    const { bake } = this;
    if (!this.next) return;
    if (this.shadowDue) {
      this.paintShadow(this.field(this.shadowTrack!));
      return;
    }
    const count = Math.floor(this.pending);
    if (count < 1) return;
    this.pending -= count;
    if (this.strips >= bake.length) {
      bake.begin(this.next);
      this.strips = 0;
    }
    this.strips += count;
    if (bake.advance(count)) this.strips = bake.length;
  }

  /** The scene changed more than a slow fade can follow: another place, another hour, another sky. */
  private jumped(shown: Painted, next: Painted): boolean {
    const here = this.field(shown.track);
    const lit = shown.keyX * next.keyX + shown.keyY * next.keyY + shown.keyZ * next.keyZ;
    return (
      Math.hypot(here.x - shown.field.x, here.z - shown.field.z) > 1.5 ||
      (lit < 0.97 && shown.keyY > 0 && next.keyY > 0 && Math.sign(shown.keyX) === Math.sign(next.keyX)) ||
      Math.abs(shown.overcast - next.overcast) > 0.5 ||
      Math.abs(shown.cumulus - next.cumulus) > 0.5
    );
  }

  private follow(dt: number): void {
    const { bake, shift } = this;
    const [from, to] = bake.jobs;
    const moved = (painted: Painted | undefined) => {
      if (!painted) return { x: 0, z: 0 };
      const now = this.field(painted.track);
      return { x: now.x - painted.field.x, z: now.z - painted.field.z };
    };
    const a = moved(from),
      b = moved(to);
    shift.x = a.x;
    shift.y = a.z;
    shift.z = b.x;
    shift.w = b.z;

    const rate = (2 * dt) / SHADOW_TURN_SEC;
    if (!this.shadowTrack) this.shadowFade = 1;
    else if (this.shadowTrack !== this.track) this.shadowFade = Math.max(0, this.shadowFade - rate);
    else this.shadowFade = Math.min(1, this.shadowFade + rate);
    const turn = !this.shadowTrack || (this.shadowTrack !== this.track && this.shadowFade === 0);
    if (turn) this.shadowTrack = this.track;
    this.shadowAge += dt;
    const here = this.field(this.shadowTrack!);
    if (turn || !this.shadowField) this.paintShadow(here);
    else if (this.shadowAge > SHADOW_EVERY_SEC) this.shadowDue = true;
    this.shadowShift.x = this.shadowField!.x - here.x;
    this.shadowShift.y = this.shadowField!.z - here.z;
  }

  private paintShadow(here: DeckPoint): void {
    this.shadowDue = false;
    this.shadowAge = 0;
    this.shadowField = here;
    this.bake.paintShadow(onTile(here), this.churn, this.character.cumulus, this.character.tower);
  }

  dispose(): void {
    this.bake.dispose();
  }
}
