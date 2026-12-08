import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { WakeSource } from '@aos/contracts';

const INTERVAL = 0.32,
  LIFETIME = 24,
  COUNT = Math.ceil(LIFETIME / INTERVAL) + 1;
const SIZE = 256,
  SPAN = 220;
export class Track {
  readonly x = new Float64Array(COUNT);
  readonly z = new Float64Array(COUNT);
  readonly heading = new Float32Array(COUNT);
  readonly speed = new Float32Array(COUNT);
  readonly birth = new Float64Array(COUNT).fill(-Infinity);
  next = 0;
  last = -Infinity;
  active = true;
  constructor(readonly source: WakeSource) {}
  record(t: number) {
    if (!this.active || t - this.last < INTERVAL) return;
    this.last = t;
    const pos = this.source.position(),
      h = this.source.headingRad(),
      v = this.source.speedMs();
    if (v < 0.12) return;
    const i = this.next;
    this.x[i] = pos.x - Math.sin(h) * this.source.lengthM * 0.48;
    this.z[i] = pos.z - Math.cos(h) * this.source.lengthM * 0.48;
    this.heading[i] = h;
    this.speed[i] = v;
    this.birth[i] = t;
    this.next = (i + 1) % COUNT;
  }
}

/** Rasterize the small local window of a timestamped world-space history. The same point in
 * the sea samples the same footprint after the window moves. This mask modulates the water
 * material itself, so wake foam follows every crest without a second displaced mesh. */
export class WakeField {
  readonly texture: RawTexture;
  readonly tracks: Track[] = [];
  readonly bounds = { x: 0, y: 0, z: 1 / SPAN, w: 1 / SPAN };
  private readonly pixels = new Uint8Array(2 * SIZE * SIZE);
  /** Sea-state breaking, 0–1. A hull working in a seaway throws foam at its waterline even at low speed. */
  agitation = 0;
  private painted = -Infinity;
  private dirty = true;
  constructor(scene: Scene) {
    this.texture = new RawTexture(
      this.pixels,
      SIZE,
      SIZE,
      Constants.TEXTUREFORMAT_RG,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
    );
    this.texture.wrapU = this.texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  }
  add(source: WakeSource) {
    const track = new Track(source);
    this.tracks.push(track);
    return () => {
      track.active = false;
    };
  }
  reset() {
    for (const track of this.tracks) {
      track.birth.fill(-Infinity);
      track.last = -Infinity;
    }
    this.dirty = true;
  }
  advance(t: number) {
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const track = this.tracks[i]!;
      if (!track.active && t - track.last > LIFETIME) this.tracks.splice(i, 1);
      else track.record(t);
    }
  }
  private stamp(x: number, z: number, r: number, strength: number, channel = 0) {
    const u = ((x - this.bounds.x) * SIZE) / SPAN - 0.5,
      v = ((z - this.bounds.y) * SIZE) / SPAN - 0.5,
      rad = (r * SIZE) / SPAN;
    const inv = 1 / (rad * rad);
    for (let j = Math.max(0, Math.floor(v - rad)); j <= Math.min(SIZE - 1, v + rad); j++) {
      const dz = (v - j) ** 2;
      for (let i = Math.max(0, Math.floor(u - rad)); i <= Math.min(SIZE - 1, u + rad); i++) {
        const f = 1 - ((u - i) ** 2 + dz) * inv;
        const k = 2 * (j * SIZE + i) + channel;
        this.pixels[k] = Math.max(this.pixels[k]!, 255 * strength * Math.max(0, f));
      }
    }
  }
  paint(t: number, x: number, z: number) {
    const left = (Math.round((x * SIZE) / SPAN) * SPAN) / SIZE - SPAN * 0.5,
      bottom = (Math.round((z * SIZE) / SPAN) * SPAN) / SIZE - SPAN * 0.5;
    if (
      !this.dirty &&
      t - this.painted < 0.1 &&
      Math.abs(left - this.bounds.x) < 4 &&
      Math.abs(bottom - this.bounds.y) < 4
    )
      return;
    this.dirty = false;
    this.painted = t;
    this.bounds.x = left;
    this.bounds.y = bottom;
    this.pixels.fill(0);
    for (const tr of this.tracks) {
      const beam = tr.source.beamM;
      for (let i = 0; i < COUNT; i++) {
        const age = t - tr.birth[i]!;
        if (age < 0 || age > LIFETIME) continue;
        const h = tr.heading[i]!,
          v = tr.speed[i]!,
          x = tr.x[i]!,
          z = tr.z[i]!;
        const fade = (1 - age / LIFETIME) ** 1.4 * Math.min(1, v / 2.5);
        const width = beam * (0.23 + age * 0.026);
        this.stamp(x, z, width * 1.6, 0.87 * fade);
        const spread = beam * 0.29 + age * v * 0.19;
        for (let side = -1; side <= 1; side += 2) {
          this.stamp(x + side * Math.cos(h) * spread, z - side * Math.sin(h) * spread, width * 0.69, fade);
        }
      }
      if (!tr.active) continue;
      const p = tr.source.position(),
        h = tr.source.headingRad(),
        s = Math.sin(h),
        c = Math.cos(h);
      const sea = this.agitation;
      const power = Math.min(1, tr.source.speedMs() / 2.8 + 0.5 * sea);
      for (let j = 0; j < 20; j++) {
        const u = j / 19,
          along = (0.48 - u * 0.93) * tr.source.lengthM,
          across = beam * (0.09 + 0.54 * Math.sin(Math.PI * u * 0.69));
        // The bow wave is the widest, brightest part of the contact foam (storm and close-zoom concepts).
        const bow = Math.max(0, 1 - u * 4.5);
        for (let side = -1; side <= 1; side += 2) {
          this.stamp(p.x + along * s + side * c * across, p.z + along * c - side * s * across, beam * 0.17, 0.62, 1);
          this.stamp(
            p.x + along * s + side * c * across * (1 + 0.3 * sea),
            p.z + along * c - side * s * across * (1 + 0.3 * sea),
            beam * (0.13 + 0.14 * u) * (1 + 0.45 * sea + 0.5 * bow * power),
            Math.min(1, power * (1 - 0.35 * u) * (1 + 0.65 * bow)),
          );
        }
      }
    }
    this.texture.update(this.pixels);
  }
  /** Read-only diagnostics for the lab's verification hook: live history samples of one source
   * (or all) at time t and the oldest one's age. Allocates one small object; not for per-frame use. */
  stats(t: number, source?: WakeSource): { samples: number; oldestAgeSec: number | null } {
    let samples = 0,
      oldest: number | null = null;
    for (const tr of this.tracks) {
      if (source && tr.source !== source) continue;
      for (let i = 0; i < COUNT; i++) {
        const age = t - tr.birth[i]!;
        if (age < 0 || age > LIFETIME) continue;
        samples++;
        oldest = Math.max(oldest ?? 0, age);
      }
    }
    return { samples, oldestAgeSec: oldest };
  }
  dispose() {
    this.texture.dispose();
    this.tracks.length = 0;
  }
}
