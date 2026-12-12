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
    this.time = -Infinity;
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
uniform vec4 launches[${spraySlots}];
uniform float launchPhase;
vec4 launchAt(float age){
  float stepAge=age*${sprayHz}.0;
  if(stepAge<launchPhase) return mix(launches[0],launches[1],stepAge/launchPhase);
  float sampleAge=min(${spraySlots - 2}.999,1.+stepAge-launchPhase);
  int i=int(sampleAge);
  return mix(launches[i],launches[i+1],fract(sampleAge));
}`;
