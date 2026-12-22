import { clamp, type WakeSource, type WaveSampler } from '@aos/contracts';
import { bowRise, immersedWidth, waterline } from './wakeGeometry';

// Keep the same seven probes per side, closer together where the bow narrows.
// The last pair on each side also anchors the leading sheets of spray.
const stations = [-0.38, -0.22, -0.04, 0.13, 0.275, 0.365, 0.424] as const;
export const sprayStations = stations.length;
/** Sheets leave the top of the bow wave the water shader draws, not the sea underneath it. */
export function sheetRise(hull: Pick<WakeSource, 'speedMs' | 'beamM' | 'lengthM'>, alongM: number) {
  const fore = clamp((2 * alongM) / (waterline.bow * hull.lengthM) - 0.6, 0, 1);
  return 0.75 * fore * bowRise(hull.speedMs(), hull.beamM);
}
export function sampleHullWash(points: Float32Array, hull: WakeSource, waves: WaveSampler, time: number) {
  const p = hull.position();
  const heading = hull.headingRad();
  const dx = Math.sin(heading),
    dz = Math.cos(heading);
  const pose = hull.pose;
  const sp = Math.sin(pose?.pitchRad ?? 0),
    cp = Math.cos(pose?.pitchRad ?? 0),
    sr = Math.sin(pose?.rollRad ?? 0),
    cr = Math.cos(pose?.rollRad ?? 0);
  for (let i = 0; i < sprayStations; i++) {
    const along = stations[i]! * hull.lengthM;
    const width = immersedWidth(hull.lengthM, hull.beamM, along, 0);
    for (let side = 0; side < 2; side++) {
      const sign = 1 - 2 * side;
      const k = 4 * (i + side * sprayStations);
      const offset = (sign * (width + 0.08)) / cr;
      const x = p.x + along * cp * dx + offset * dz;
      const z = p.z + along * cp * dz - offset * dx;
      const { height, normal } = waves.sample(x, z, time);
      const forward = normal.x * dx + normal.z * dz;
      const across = normal.x * dz - normal.z * dx;
      let lateral = 0,
        longitudinal = 0,
        level = height,
        immersion = 0;
      if (pose) {
        // Solve for the height in the rolled section, then undo roll to find
        // the plank breadth. Refit against the same tangent plane, no resample.
        let breadth = width;
        for (let pass = 0; pass < 2; pass++) {
          const rolled = (level - pose.heaveM - along * sp) / cp;
          immersion = (rolled + sign * breadth * sr) / cr;
          breadth = immersedWidth(hull.lengthM, hull.beamM, along, immersion);
          longitudinal = -rolled * sp;
          lateral = (sign * (breadth - width) + sr * rolled) / cr;
          level = height - (forward * longitudinal + across * lateral) / Math.max(0.25, normal.y);
        }
      }
      points[k] = x + longitudinal * dx + lateral * dz;
      points[k + 1] = level + sheetRise(hull, along);
      points[k + 2] = z + longitudinal * dz - lateral * dx;
      // The windward face of a cross-sea can slap one side as the other drains.
      points[k + 3] = clamp(0.38 - 2.8 * forward - 1.8 * sign * across + 0.16 * immersion, 0, 1);
    }
  }
}

/** Fixed-time samples in the vessel's frame. Spray in flight keeps the water
 * height and impulse at launch even as the bow drops through the next trough.
 * Slot zero is live, slot one is the latest complete tick. */
export const sprayHz = 16;
export const spraySlots = sprayHz + 2;
export class SprayHistory {
  readonly samples = new Float32Array(4 * spraySlots);
  phase = 0;
  private time = -Infinity;
  private x = 0;
  private z = 0;

  get airborne() {
    for (let i = 2; i < this.samples.length; i += 4) if (this.samples[i]! > 0.04) return true;
    return false;
  }

  reset() {
    if (this.time === -Infinity) return;
    this.time = -Infinity;
    this.phase = 0;
    this.samples.fill(0);
  }

  update(time: number, x: number, z: number, bow: number, stern: number, strength: number, speed: number) {
    const s = this.samples;
    const tick = time * sprayHz;
    const elapsed = time - this.time;
    const steps = Math.floor(tick) - Math.floor(this.time * sprayHz);
    this.phase = tick - Math.floor(tick);
    // Cold start, scrubbing and relocation must not drag spray across the chart.
    if (elapsed < 0 || elapsed > 0.3 || Math.hypot(x - this.x, z - this.z) > 0.5 + 48 * elapsed) {
      for (let i = 4; i < s.length; i += 4) {
        s[i] = bow;
        s[i + 1] = stern;
        s[i + 2] = strength;
        s[i + 3] = speed;
      }
    } else if (steps > 0) {
      s.copyWithin(4 + 4 * steps, 4);
      for (let i = 0; i < steps; i++) {
        const a = (this.phase + i) / (elapsed * sprayHz);
        const j = 4 + 4 * i;
        s[j] = bow + (s[0]! - bow) * a;
        s[j + 1] = stern + (s[1]! - stern) * a;
        s[j + 2] = strength + (s[2]! - strength) * a;
        s[j + 3] = speed + (s[3]! - speed) * a;
      }
    }
    s[0] = bow;
    s[1] = stern;
    s[2] = strength;
    s[3] = speed;
    this.time = time;
    this.x = x;
    this.z = z;
  }
}

export const sprayGLSL = `
uniform vec4 washPoints[${2 * sprayStations}];
uniform float washStrength;
uniform vec4 launches[${spraySlots}];
uniform float launchPhase;
vec4 launchAt(float age){
  float stepAge=age*${sprayHz}.0;
  if(stepAge<launchPhase) return mix(launches[0],launches[1],stepAge/launchPhase);
  float sampleAge=min(${spraySlots - 2}.999,1.+stepAge-launchPhase);
  int i=int(sampleAge);
  return mix(launches[i],launches[i+1],fract(sampleAge));
}`;
