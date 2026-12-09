import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset, WakeSource } from '@aos/contracts';
import voyage from '@shared/data/sailing/voyage.json';

const INTERVAL = 0.32 / voyage.groundScale,
  LIFETIME = 24 / voyage.groundScale,
  BUBBLE_LIFETIME = 58 / voyage.groundScale,
  COUNT = Math.ceil(BUBBLE_LIFETIME / INTERVAL) + 1;
const SIZE = 384,
  SPAN = 1440;
// tan(asin(1/3)): the half-angle of a steady deep-water Kelvin envelope.
const KELVIN_SPREAD = 1 / Math.sqrt(8);
export const CONTACT_HULLS = 8;
/** Patches of churned water that are no wake (a feeding shoal): x, z, radius, strength each. */
export const CHURN_SLOTS = 4;
/** Blobs of foam a churned patch is made of. */
const CHURN_BLOBS = 7;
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
  // The G channel locates candidate hulls. Their exact pose is uploaded at render cadence.
  readonly poses = new Float32Array(CONTACT_HULLS * 4);
  readonly sizes = new Float32Array(CONTACT_HULLS * 3);
  readonly bounds = { x: 0, y: 0, z: 1 / SPAN, w: 1 / SPAN };
  private readonly pixels = new Uint8Array(4 * SIZE * SIZE);

  private quality: QualityPreset = 'medium';
  private readonly churn = new Float32Array(CHURN_SLOTS * 4);
  /** Each patch as it was last painted: a paused sea repaints only when one has changed. */
  private readonly churnPainted = new Float32Array(CHURN_SLOTS * 4);
  private painted = -Infinity;
  private dirty = true;
  constructor(scene: Scene) {
    this.texture = new RawTexture(
      this.pixels,
      SIZE,
      SIZE,
      Constants.TEXTUREFORMAT_RGBA,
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
  setQuality(quality: QualityPreset) {
    this.quality = quality;
    this.dirty = true;
  }
  reset() {
    for (const track of this.tracks) {
      track.birth.fill(-Infinity);
      track.last = -Infinity;
    }
    this.dirty = true;
  }
  /** A strength of 0 clears the slot. A patch that appears, goes or has moved is painted on the next frame. */
  setChurn(slot: number, x: number, z: number, radiusM: number, strength: number) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= CHURN_SLOTS) return;
    const k = slot * 4,
      { churn, churnPainted: was } = this;
    churn[k] = x;
    churn[k + 1] = z;
    churn[k + 2] = Math.max(0, radiusM);
    churn[k + 3] = Number.isFinite(x + z + radiusM) ? Math.max(0, Math.min(1, strength)) : 0;
    if (
      churn[k + 3]! > 0 !== was[k + 3]! > 0 ||
      (churn[k + 3]! > 0 &&
        (Math.hypot(x - was[k]!, z - was[k + 1]!) > 2 ||
          Math.abs(churn[k + 2]! - was[k + 2]!) > 1 ||
          Math.abs(churn[k + 3]! - was[k + 3]!) > 0.1))
    )
      this.dirty = true;
  }
  /** Live churned patches, for the lab's verification hook. */
  churnCount(): number {
    let n = 0;
    for (let k = 3; k < this.churn.length; k += 4) if (this.churn[k]! > 0) n++;
    return n;
  }
  advance(t: number) {
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const track = this.tracks[i]!;
      if (!track.active && t - track.last > BUBBLE_LIFETIME) this.tracks.splice(i, 1);
      else track.record(t);
    }
  }
  private stamp(x: number, z: number, r: number, foam: number, bubbles = 0, crest = 0) {
    const u = ((x - this.bounds.x) * SIZE) / SPAN - 0.5,
      v = ((z - this.bounds.y) * SIZE) / SPAN - 0.5,
      rad = (r * SIZE) / SPAN;
    const inv = 1 / (rad * rad);
    for (let j = Math.max(0, Math.floor(v - rad)); j <= Math.min(SIZE - 1, v + rad); j++) {
      const dz = (v - j) ** 2;
      for (let i = Math.max(0, Math.floor(u - rad)); i <= Math.min(SIZE - 1, u + rad); i++) {
        const f = 1 - ((u - i) ** 2 + dz) * inv;
        if (f <= 0) continue;
        const k = 4 * (j * SIZE + i);
        const weight = 255 * f;
        this.pixels[k] = Math.max(this.pixels[k]!, Math.min(255, weight * foam));
        this.pixels[k + 2] = Math.max(this.pixels[k + 2]!, weight * bubbles);
        this.pixels[k + 3] = Math.max(this.pixels[k + 3]!, weight * crest);
      }
    }
  }
  updateContacts() {
    this.sizes.fill(0);
    for (let i = 0; i < Math.min(this.tracks.length, CONTACT_HULLS); i++) {
      const tr = this.tracks[i]!;
      if (!tr.active) continue;
      const h = tr.source.headingRad(),
        p = tr.source.position();
      this.poses[i * 4] = p.x;
      this.poses[i * 4 + 1] = p.z;
      this.poses[i * 4 + 2] = Math.sin(h);
      this.poses[i * 4 + 3] = Math.cos(h);
      this.sizes[i * 3] = tr.source.lengthM;
      this.sizes[i * 3 + 1] = tr.source.beamM;
      this.sizes[i * 3 + 2] = tr.source.speedMs();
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
    for (const [index, tr] of this.tracks.entries()) {
      const beam = tr.source.beamM;
      for (let i = 0; i < COUNT; i++) {
        const age = t - tr.birth[i]!;
        if (age < 0 || age > BUBBLE_LIFETIME) continue;
        const h = tr.heading[i]!,
          v = tr.speed[i]!,
          x = tr.x[i]!,
          z = tr.z[i]!;
        const foam = Math.max(0, 1 - age / LIFETIME);
        const bubbles = (1 - age / BUBBLE_LIFETIME) ** 1.3;
        const power = Math.min(1, Math.sqrt(v / 6));
        const elapsed = age * voyage.groundScale;
        const distance = v * elapsed;
        const rightX = Math.cos(h),
          rightZ = -Math.sin(h);
        // Stern water entrains separate port and starboard vortices. Age expands
        // their bubble plumes; the stronger white water dies much sooner.
        const width = Math.max(3, beam * (0.34 + 0.021 * elapsed));
        const eddy = Math.sin(tr.birth[i]! * 1.77 + elapsed * 0.12);
        const offset = beam * 0.15 * eddy;
        this.stamp(
          x + rightX * offset,
          z + rightZ * offset,
          width * 1.45,
          power * foam * foam * (0.32 + 0.12 * eddy),
          power * bubbles * 0.9,
        );
        for (const side of [-1, 1]) {
          const swirl = side * eddy;
          const rail = offset + side * beam * (0.27 + 0.013 * elapsed + 0.12 * swirl);
          this.stamp(
            x + rightX * rail,
            z + rightZ * rail,
            width * 0.84,
            power * foam * (0.78 + 0.2 * swirl),
            power * bubbles * 0.44,
          );
          if (!foam || this.quality === 'low') continue;
          // The bow train already spans the hull's length when it passes the stern.
          const spread = KELVIN_SPREAD * (0.919 * tr.source.lengthM + distance);
          const wing = side * spread;
          const feather = 0.55 + 0.45 * Math.cos(distance / Math.max(2.4, (v * v) / 9.81));
          const energy = power * foam * foam;
          this.stamp(
            x + rightX * wing,
            z + rightZ * wing,
            Math.max(4.0, beam * 0.55),
            energy * feather * 0.3,
            0,
            energy * (0.52 + 0.48 * feather),
          );
        }
      }
      if (!tr.active || index >= CONTACT_HULLS) continue;
      // The broad lookup covers travel between repaints and is constant through the contact region.
      const pos = tr.source.position();
      const radius = tr.source.lengthM * 0.7 + 8;
      const u = Math.round(((pos.x - this.bounds.x) * SIZE) / SPAN - 0.5),
        v = Math.round(((pos.z - this.bounds.y) * SIZE) / SPAN - 0.5);
      const n = Math.ceil((radius * SIZE) / SPAN);
      for (let j = Math.max(0, v - n); j <= Math.min(SIZE - 1, v + n); j++)
        for (let i = Math.max(0, u - n); i <= Math.min(SIZE - 1, u + n); i++)
          this.pixels[4 * (j * SIZE + i) + 1] = index + 1;
    }
    // Churned water: a ragged cluster of foam that works about its centre, never a clean disc.
    const { churn } = this;
    this.churnPainted.set(churn);
    for (let k = 0; k < churn.length; k += 4) {
      const strength = churn[k + 3]!,
        radius = churn[k + 2]!;
      if (strength <= 0 || radius <= 0) continue;
      // A strength above 1 is clipped by the stamp: white through the middle of each blob, ragged at its edge.
      this.stamp(churn[k]!, churn[k + 1]!, radius * 0.6, strength * 1.8);
      for (let b = 0; b < CHURN_BLOBS; b++) {
        const turn = b * 2.39996 + 0.07 * t,
          reach = radius * (0.35 + 0.5 * ((b * 0.618) % 1));
        const pulse = 0.85 + 0.15 * Math.sin(1.3 * t + b * 1.9);
        this.stamp(
          churn[k]! + Math.sin(turn) * reach,
          churn[k + 1]! + Math.cos(turn) * reach,
          radius * (0.3 + 0.25 * ((b * 0.382) % 1)),
          strength * pulse * 1.8,
        );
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
