import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import { GRAVITY, type QualityPreset, type WakeSource } from '@aos/contracts';
import {
  bowToTrail,
  kelvinSpread,
  lanternRangeSquared,
  loft,
  trailStrength,
  wakeStrength,
  wakeTexelM,
  waterline,
} from './wakeGeometry';
import voyage from '@shared/data/sailing/voyage.json';

const INTERVAL = 0.32 / voyage.groundScale,
  LIFETIME = 24 / voyage.groundScale,
  BUBBLE_LIFETIME = 58 / voyage.groundScale,
  COUNT = Math.ceil(BUBBLE_LIFETIME / INTERVAL) + 1;
const SIZE = 384,
  SPAN = SIZE * wakeTexelM;
export const CONTACT_HULLS = 8;
export const LAMP_GROUPS = Math.ceil(CONTACT_HULLS / 4);
const lanternRadius = Math.sqrt(lanternRangeSquared);
/** Patches of churned water that are no wake (a feeding shoal): x, z, radius, strength each. */
export const CHURN_SLOTS = 4;
/** Blobs of foam a churned patch is made of. */
const CHURN_BLOBS = 7;
export class Track {
  readonly x = new Float64Array(COUNT);
  readonly z = new Float64Array(COUNT);
  readonly heading = new Float32Array(COUNT);
  readonly curvature = new Float32Array(COUNT);
  readonly groundSpeed = new Float32Array(COUNT);
  readonly speed = new Float32Array(COUNT);
  readonly birth = new Float64Array(COUNT).fill(-Infinity);
  next = 0;
  last = -Infinity;
  // Signed lateral bow speed as a fraction of headway. A positive turn
  // drives the starboard shoulder and sweeps the counter to port.
  swing = 0;
  private lastX = 0;
  private lastZ = 0;
  active = true;
  paintedHull = false;
  get afloat() {
    return this.active && this.source.afloat?.() !== false;
  }
  constructor(readonly source: WakeSource) {}
  record(t: number) {
    if (!this.afloat || t - this.last < INTERVAL) return;
    this.last = t;
    const pos = this.source.position(),
      h = this.source.headingRad(),
      v = this.source.speedMs();
    if (v < 0.12) {
      this.swing = 0;
      return;
    }
    const i = this.next;
    this.x[i] = pos.x + Math.sin(h) * this.source.lengthM * waterline.trailStation;
    this.z[i] = pos.z + Math.cos(h) * this.source.lengthM * waterline.trailStation;
    const previous = (i + COUNT - 1) % COUNT;
    const turn = h - this.heading[previous]!;
    const dt = t - this.birth[previous]!;
    // Hard turns shorten the demo's distance scale. Follow the actual centre
    // path, excluding the stern's lateral swing. A fixed-centre source has
    // only its nominal tow speed to go on.
    const distance = Math.hypot(pos.x - this.lastX, pos.z - this.lastZ);
    const nominal = voyage.groundScale * v;
    if (dt > 0 && dt < 3 * INTERVAL && distance <= 1 + 2 * dt * voyage.groundScale * v) {
      const angle = Math.atan2(Math.sin(turn), Math.cos(turn));
      const speed = distance > 0.01 ? distance / dt : nominal;
      this.groundSpeed[i] = Math.min(nominal, speed);
      this.curvature[i] = angle / Math.max(0.01, dt * speed);
      const cross = (angle * waterline.bow * this.source.lengthM) / (dt * Math.max(1, v));
      this.swing += (Math.max(-1, Math.min(1, cross)) - this.swing) * (1 - Math.exp(-dt / 0.18));
    } else {
      this.groundSpeed[i] = nominal;
      this.curvature[i] = 0;
      this.swing = 0;
    }
    this.lastX = pos.x;
    this.lastZ = pos.z;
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
  readonly sizes = new Float32Array(CONTACT_HULLS * 4);
  readonly attitudes = new Float32Array(CONTACT_HULLS * 4);
  // Each vec4 contains the same coordinate of four lamps for one fragment distance test.
  readonly lampX = new Float32Array(LAMP_GROUPS * 4);
  readonly lampZ = new Float32Array(LAMP_GROUPS * 4);
  private readonly lampDistanceSq = new Float64Array(CONTACT_HULLS);
  readonly lampBounds = { x: 0, y: 0, z: 0, w: 0 };
  lampCount = 0;
  readonly bounds = { x: 0, y: 0, z: 1 / SPAN, w: 1 / SPAN };
  // World-space rectangle of occupied texels, expanded for bilinear reads and eddy drift.
  readonly activeBounds = { x: 0, y: 0, z: -1, w: -1 };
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
      track.next = 0;
      track.swing = 0;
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
      if (!track.active && t - track.last > BUBBLE_LIFETIME) {
        this.tracks.splice(i, 1);
        // Compaction can shift either contact slot before the next scheduled paint.
        if (i < CONTACT_HULLS) this.dirty = true;
      } else track.record(t);
    }
  }
  private extendBounds(x: number, z: number, radius: number) {
    const { bounds, activeBounds: a } = this;
    const minX = Math.max(bounds.x, x - radius),
      minZ = Math.max(bounds.y, z - radius);
    const maxX = Math.min(bounds.x + SPAN, x + radius),
      maxZ = Math.min(bounds.y + SPAN, z + radius);
    if (maxX < minX || maxZ < minZ) return;
    a.x = Math.min(a.x, minX - wakeTexelM);
    a.y = Math.min(a.y, minZ - wakeTexelM);
    a.z = Math.max(a.z, maxX + wakeTexelM);
    a.w = Math.max(a.w, maxZ + wakeTexelM);
  }
  private stamp(x: number, z: number, r: number, foam: number, bubbles = 0, crest = 0) {
    this.extendBounds(x, z, r);
    const u = (x - this.bounds.x) / wakeTexelM - 0.5;
    const v = (z - this.bounds.y) / wakeTexelM - 0.5;
    const rad = r / wakeTexelM;
    const inv = 1 / (rad * rad);
    const x0 = Math.max(0, Math.ceil(u - rad)),
      x1 = Math.min(SIZE - 1, Math.floor(u + rad));
    const z0 = Math.max(0, Math.ceil(v - rad)),
      z1 = Math.min(SIZE - 1, Math.floor(v + rad));
    const channel = crest ? 3 : 2;
    const amplitude = 255 * (crest || bubbles);
    const foamByte = 255 * foam;
    for (let j = z0; j <= z1; j++) {
      const centre = 1 - (v - j) ** 2 * inv;
      let k = 4 * (j * SIZE + x0);
      for (let i = x0; i <= x1; i++, k += 4) {
        const f = centre - (u - i) ** 2 * inv;
        if (f <= 0) continue;
        const surface = f * foamByte;
        if (surface > this.pixels[k]!) this.pixels[k] = Math.min(255, surface);
        const value = crest ? f * f * amplitude : f * amplitude;
        if (value > this.pixels[k + channel]!) this.pixels[k + channel] = value;
      }
    }
  }
  private packLamp(x: number, z: number, distanceSq: number) {
    let slot = this.lampCount;
    if (slot < CONTACT_HULLS) {
      this.lampCount++;
    } else {
      slot = 0;
      for (let i = 1; i < CONTACT_HULLS; i++) {
        if (this.lampDistanceSq[i]! > this.lampDistanceSq[slot]!) slot = i;
      }
      if (distanceSq >= this.lampDistanceSq[slot]!) return;
    }
    this.lampX[slot] = x;
    this.lampZ[slot] = z;
    this.lampDistanceSq[slot] = distanceSq;
  }
  updateContacts(eyeX: number, eyeZ: number, visibilityM: number, player?: WakeSource) {
    const bounds = this.lampBounds;
    this.lampCount = 0;
    let playerSwing = 0;
    // Beyond this circle the water shader has already returned the fog colour.
    const reach = visibilityM + lanternRadius;
    bounds.x = eyeX + reach;
    bounds.y = eyeZ + reach;
    bounds.z = eyeX - reach;
    bounds.w = eyeZ - reach;
    this.sizes.fill(0);
    this.attitudes.fill(0);
    for (let i = 0; i < this.tracks.length; i++) {
      const tr = this.tracks[i]!;
      if (!tr.afloat) continue;
      if (tr.source === player) playerSwing = tr.swing;
      const h = tr.source.headingRad(),
        p = tr.source.position();
      const sin = Math.sin(h),
        cos = Math.cos(h);
      const stern = tr.source.lengthM * waterline.stern;
      const x = p.x + stern * sin,
        z = p.z + stern * cos;
      const distanceSq = (x - eyeX) ** 2 + (z - eyeZ) ** 2;
      if (distanceSq <= reach * reach) this.packLamp(x, z, distanceSq);
      // The wake texture stores the track index. Its contact slots stay stable across repaint intervals.
      if (i >= CONTACT_HULLS) continue;
      this.poses[i * 4] = p.x;
      this.poses[i * 4 + 1] = p.z;
      this.poses[i * 4 + 2] = sin;
      this.poses[i * 4 + 3] = cos;
      this.sizes[i * 4] = tr.source.lengthM;
      this.sizes[i * 4 + 1] = tr.source.beamM;
      this.sizes[i * 4 + 2] = wakeStrength(tr.source.speedMs());
      this.sizes[i * 4 + 3] = 1 / Math.max(0.1, tr.source.lengthM);
      const pose = tr.source.pose;
      if (pose) {
        this.attitudes[i * 4] = Math.sin(pose.pitchRad);
        this.attitudes[i * 4 + 1] = Math.sin(pose.rollRad);
        this.attitudes[i * 4 + 2] = pose.heaveM;
      }
      this.attitudes[i * 4 + 3] = tr.swing;
    }
    for (let i = 0; i < this.lampCount; i++) {
      const x = this.lampX[i]!,
        z = this.lampZ[i]!;
      bounds.x = Math.min(bounds.x, x - lanternRadius);
      bounds.y = Math.min(bounds.y, z - lanternRadius);
      bounds.z = Math.max(bounds.z, x + lanternRadius);
      bounds.w = Math.max(bounds.w, z + lanternRadius);
    }
    // A partial vec4 tests every lane. Park unused lanes outside all visible water.
    this.lampX.fill(eyeX + 2 * reach, this.lampCount);
    this.lampZ.fill(eyeZ + 2 * reach, this.lampCount);
    return playerSwing;
  }
  // Contact uniforms can be a frame behind the paint. Keep just the pose of each painted slot.
  private readonly maskPoses = Array.from({ length: CONTACT_HULLS }, () => ({ u: 0, v: 0, sine: 0, cosine: 0 }));
  private maskDistance(index: number, i: number, j: number) {
    const { u, v, sine, cosine } = this.maskPoses[index]!;
    const { lengthM, beamM } = this.tracks[index]!.source;
    const dx = (i - u) * wakeTexelM,
      dz = (j - v) * wakeTexelM;
    const along = dx * sine + dz * cosine;
    // Signed distance to a capsule whose end caps reach the stem and stern.
    const r = waterline.halfBeam * beamM;
    const past = Math.max(0, waterline.stern * lengthM + r - along, along - (waterline.bow * lengthM - r));
    const across = dx * cosine - dz * sine;
    return Math.sqrt(across * across + past * past) - r;
  }
  // Two one-based slots in G, nearest in the low nibble. A lone hull keeps its original byte.
  private insertHull(slots: number, index: number, i: number, j: number) {
    if (!slots) return index + 1;
    const distance = this.maskDistance(index, i, j);
    const { u, v } = this.maskPoses[index]!;
    for (let shift = 0; shift <= 4; shift += 4) {
      const previous = ((slots >> shift) & 15) - 1;
      if (previous < 0) return slots | ((index + 1) << shift);
      const delta = distance - this.maskDistance(previous, i, j);
      const other = this.maskPoses[previous]!;
      if (delta < 0 || (delta === 0 && (u < other.u || (u === other.u && v < other.v)))) {
        const first = slots & 15;
        return shift === 0 ? (first << 4) | (index + 1) : first | ((index + 1) << 4);
      }
    }
    return slots;
  }
  paint(t: number, x: number, z: number) {
    const left = (Math.round((x * SIZE) / SPAN) * SPAN) / SIZE - SPAN * 0.5,
      bottom = (Math.round((z * SIZE) / SPAN) * SPAN) / SIZE - SPAN * 0.5;
    if (
      !this.dirty &&
      t - this.painted < 0.1 - 1e-9 &&
      Math.abs(left - this.bounds.x) < 4 &&
      Math.abs(bottom - this.bounds.y) < 4 &&
      // The old mask would otherwise keep pointing at an empty slot, even while paused.
      !this.tracks.some((track) => track.paintedHull !== track.afloat)
    )
      return;
    this.dirty = false;
    this.painted = t;
    this.bounds.x = left;
    this.bounds.y = bottom;
    this.activeBounds.x = left + SPAN;
    this.activeBounds.y = bottom + SPAN;
    this.activeBounds.z = left;
    this.activeBounds.w = bottom;
    this.pixels.fill(0);
    for (const [index, tr] of this.tracks.entries()) {
      const beam = tr.source.beamM;
      const beamScale = Math.min(1, Math.sqrt(beam / 8));
      for (let i = 0; i < COUNT; i++) {
        const age = t - tr.birth[i]!;
        if (age < 0 || age > BUBBLE_LIFETIME) continue;
        const h = tr.heading[i]!,
          v = tr.speed[i]!,
          x = tr.x[i]!,
          z = tr.z[i]!;
        // Far from the map, neither the arms of the V nor the foam inside them can touch it.
        const distance = tr.groundSpeed[i]! * age;
        const spread = waterline.bowOffsetBeam * beam + kelvinSpread * (bowToTrail * tr.source.lengthM + distance);
        const reach = spread + beam + 3 * wakeTexelM;
        if (x + reach < left || x - reach > left + SPAN || z + reach < bottom || z - reach > bottom + SPAN) continue;
        const foam = Math.max(0, 1 - age / LIFETIME);
        const previous = (i + COUNT - 1) % COUNT;
        const densePair =
          i % 2 !== 0 &&
          (i + 1) % COUNT !== tr.next &&
          tr.birth[i]! - tr.birth[previous]! <= 3 * INTERVAL &&
          Math.abs(tr.curvature[i]!) * beam < 0.2 &&
          Math.hypot(x - tr.x[previous]!, z - tr.z[previous]!) < 0.48 * Math.max(2.7 * wakeTexelM, 0.75 * beam);
        // Once the surface froth has gone, adjacent records lie inside the same diffuse bubble plume.
        if (!foam && densePair) continue;
        const bubbles = (1 - age / BUBBLE_LIFETIME) ** 1.3;
        const power = trailStrength(v) * beamScale;
        const elapsed = age * voyage.groundScale;
        const rightX = Math.cos(h),
          rightZ = -Math.sin(h);
        // Stern water entrains separate port and starboard vortices. Age expands
        // their bubble plumes; the stronger white water dies much sooner.
        const width = Math.max(wakeTexelM, beam * 0.4 + 0.035 * distance * beamScale);
        const eddy = Math.sin(tr.birth[i]! * 2.13 + elapsed * 0.092);
        const offset = beam * 0.073 * eddy;
        const turn = Math.max(-1, Math.min(1, tr.curvature[i]! * tr.source.lengthM));
        this.stamp(
          x + rightX * offset,
          z + rightZ * offset,
          width * 1.15,
          0.5 * power * foam ** 3 * (0.33 + 0.12 * eddy),
          power * bubbles * 0.9,
        );
        // The wider pressure stamps overlap. Keep alternating records, the head and
        // isolated samples (a gap, teleport or tight turn can separate their centres).
        const pressure = foam > 0 && !densePair && this.quality !== 'low';
        const phase = distance / Math.max(2.5, (v * v) / GRAVITY);
        for (let side = -1; side <= 1; side += 2) {
          const swirl = side * eddy;
          const rail = offset + side * (beam * (0.34 + 0.055 * swirl) + distance * 0.054 * beamScale);
          // Past the counter the white edges curl apart and lose bubbles
          // to the deeper, smoother centre. The outside edge takes the swing.
          const sweep = 1 - 0.31 * side * turn;
          this.stamp(
            x + rightX * rail,
            z + rightZ * rail,
            width * 0.86,
            power * foam * foam * (1 + 0.24 * swirl) * sweep,
            power * bubbles * 0.52 * sweep,
          );
          if (!foam || densePair) continue;
          // A parallel curve forms a cusp where its offset reaches the turn radius.
          const curvature = side * tr.curvature[i]!;
          const wing = side * (curvature > 0 ? Math.min(spread, 0.75 / curvature) : spread);
          const energy = Math.min(1, power * foam * (0.86 + 0.14 * Math.cos(phase + 0.6 * swirl)) * sweep);
          if (pressure)
            this.stamp(x + rightX * wing, z + rightZ * wing, Math.max(2.7 * wakeTexelM, beam * 0.75), 0, 0, energy);
          // The arms of the V break along their crests: bright off the shoulder, then in dashes that thin out astern.
          const spill = wakeStrength(v) * beamScale * foam ** 1.4 * (0.6 + 0.4 * Math.cos(phase + 1.1 * swirl)) * sweep;
          this.stamp(
            x + rightX * wing,
            z + rightZ * wing,
            Math.max(1.5 * wakeTexelM, beam * 0.42),
            0.78 * spill,
            0.55 * spill,
          );
        }
      }
      tr.paintedHull = tr.afloat;
      if (!tr.paintedHull || index >= CONTACT_HULLS) continue;
      // Cover the loft and its divergent bow train, with room for texel filtering
      // and the motion between two paints. The open water beside the stern stays empty.
      const pos = tr.source.position(),
        lengthM = tr.source.lengthM;
      const heading = tr.source.headingRad(),
        sine = Math.sin(heading),
        cosine = Math.cos(heading);
      const pad = 1.6 * wakeTexelM + 0.12 * voyage.groundScale * tr.source.speedMs();
      const sternArm = waterline.bowOffsetBeam * beam + kelvinSpread * bowToTrail * lengthM;
      const rear = waterline.stern * lengthM - loft.counterRun * beam;
      const radius = Math.hypot(-rear, Math.max(0.5 * beam + 2.4, sternArm + 3.8)) + pad;
      this.extendBounds(pos.x, pos.z, radius + wakeTexelM);
      const u = (pos.x - this.bounds.x) / wakeTexelM - 0.5;
      const v = (pos.z - this.bounds.y) / wakeTexelM - 0.5;
      const pose = this.maskPoses[index]!;
      pose.u = u;
      pose.v = v;
      pose.sine = sine;
      pose.cosine = cosine;
      const n = Math.ceil(radius / wakeTexelM);
      for (let j = Math.max(0, Math.ceil(v - n)); j <= Math.min(SIZE - 1, Math.floor(v + n)); j++) {
        const dz = (j - v) * wakeTexelM;
        for (let i = Math.max(0, Math.ceil(u - n)); i <= Math.min(SIZE - 1, Math.floor(u + n)); i++) {
          const dx = (i - u) * wakeTexelM,
            along = dx * sine + dz * cosine;
          if (along < rear - pad || along > waterline.bow * lengthM + pad) continue;
          const arm =
            along < waterline.stern * lengthM - pad
              ? 0
              : waterline.bowOffsetBeam * beam + kelvinSpread * (waterline.bow * lengthM - along);
          if (Math.abs(dx * cosine - dz * sine) > Math.max(0.5 * beam + 2.4, arm + 3.8) + pad) continue;
          const k = 4 * (j * SIZE + i) + 1;
          this.pixels[k] = this.insertHull(this.pixels[k]!, index, i, j);
        }
      }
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
    this.activeBounds.x = Math.max(left, this.activeBounds.x);
    this.activeBounds.y = Math.max(bottom, this.activeBounds.y);
    this.activeBounds.z = Math.min(left + SPAN, this.activeBounds.z);
    this.activeBounds.w = Math.min(bottom + SPAN, this.activeBounds.w);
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
