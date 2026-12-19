import type { WaveSampler } from '@aos/contracts';

// One pressure front and its trough return the surface to rest without a height step.
// Pack the same position, radius and signed amplitude once per simulation step for
// the ship's water probes and the ocean vertex shader.
const count = 4;
const width = 5.65;
const lobe = 0.82;
const cut = 3.6;
export class SurfacePulses {
  readonly fronts = new Float32Array(count * 4);
  readonly body = new Float32Array(4);
  // Two long arms, each projected through four joints on the sea.
  readonly arms = new Float32Array(8 * 4);

  set(index: number, x: number, z: number, radius: number, amplitude: number) {
    const j = index * 4;
    this.fronts[j] = x;
    this.fronts[j + 1] = z;
    this.fronts[j + 2] = radius;
    this.fronts[j + 3] = amplitude;
  }
  clear() {
    this.fronts.fill(0);
    this.body.fill(0);
    this.arms.fill(0);
  }
  /** A broad, soft contact shadow and aerated water beneath a surfacing mass. */
  shade(x: number, z: number, radius: number, amount: number) {
    this.body[0] = x;
    this.body[1] = z;
    this.body[2] = radius;
    this.body[3] = amount;
  }

  cast(index: number, p: { x: number; y: number; z: number }, sun: { x: number; y: number; z: number }) {
    if (sun.y < 0.08) return;
    const i = index * 4;
    const height = Math.max(0, p.y);
    const reach = height / Math.max(0.35, sun.y);
    this.arms[i] = p.x - sun.x * reach;
    this.arms[i + 1] = p.z - sun.z * reach;
    this.arms[i + 2] = 3.4 - (index % 4) * 0.7 + height * 0.055;
    this.arms[i + 3] = (Math.min(1, Math.max(0, (p.y + 0.6) / 2), 5 * (sun.y - 0.08)) * 0.54) / (1 + height * 0.042);
  }

  over(base: WaveSampler): WaveSampler {
    const fronts = this.fronts;
    const normal = { x: 0, y: 1, z: 0 };
    const surface = { height: 0, normal };
    const rise = (x: number, z: number, t: number, tilt: boolean) => {
      let y: number;
      if (tilt) {
        const s = base.sample(x, z, t);
        y = s.height;
        normal.x = s.normal.x;
        normal.y = s.normal.y;
        normal.z = s.normal.z;
      } else y = base.heightAt ? base.heightAt(x, z, t) : base.sample(x, z, t).height;
      for (let j = 0; j < fronts.length; j += 4) {
        const a = fronts[j + 3]!;
        if (!a) continue;
        const dx = x - fronts[j]!,
          dz = z - fronts[j + 1]!;
        const r = Math.sqrt(dx * dx + dz * dz + 1);
        const radius = fronts[j + 2]!;
        if (Math.abs(r - radius) > cut * width + 2.1) continue;
        // Two crossing bands refract the front and break up the crest.
        // Keep both spatial derivatives in lockstep with addSurge below.
        const f = 0.22 * dx + 0.13 * dz + 0.09 * radius,
          g = -0.14 * dx + 0.31 * dz - 0.12 * radius;
        const sf = Math.sin(f),
          sg = Math.sin(g),
          cg = Math.cos(g);
        const u = (r - radius + 1.12 * sf + 0.92 * sg) / width;
        if (Math.abs(u) >= cut) continue;
        const e = a * Math.exp(-u * u);
        const envelope = 0.78 + 0.15 * cg + 0.07 * sf;
        const h = e * (1 - lobe * u * u);
        y += h * envelope;
        if (tilt) {
          const cf = Math.cos(f);
          const slope = (2 * e * u * (lobe * u * u - 1 - lobe) * envelope) / width;
          const df = cf * (1.12 * slope + 0.07 * h),
            dg = 0.92 * slope * cg - 0.15 * sg * h;
          normal.x -= normal.y * ((dx / r) * slope + 0.22 * df - 0.14 * dg);
          normal.z -= normal.y * ((dz / r) * slope + 0.13 * df + 0.31 * dg);
        }
      }
      return y;
    };
    return {
      get resetSerial() {
        return base.resetSerial ?? 0;
      },
      sample(x, z, t) {
        surface.height = rise(x, z, t, true);
        const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
        normal.x *= inv;
        normal.y *= inv;
        normal.z *= inv;
        return surface;
      },
      heightAt: (x, z, t) => rise(x, z, t, false),
    };
  }
}

export const pulseGLSL = `
#ifdef LOCAL_SURGE
uniform vec4 fronts[${count}], immersed, armShadow[8];
varying vec3 surge;
void addSurge(inout vec3 p,inout vec3 n){
  vec2 rel=p.xz-immersed.xy;
  surge.y=immersed.w*(1.-smoothstep(.2,1.,dot(rel,rel)/max(.1,immersed.z*immersed.z)));
  #ifndef WATER_LOW
  if(dot(rel,rel)<9000.){
    for(int i=0;i<7;i++){
      if(i==3)continue;
      vec4 a=armShadow[i], b=armShadow[i+1];
      if(a.w+b.w<=0.)continue;
      vec2 d=b.xy-a.xy;
      float u=clamp(dot(p.xz-a.xy,d)/max(.01,dot(d,d)),0.,1.);
      vec4 at=mix(a,b,u);
      vec2 diff=p.xz-at.xy;
      surge.y=max(surge.y,at.w*(1.-smoothstep(.0,1.,dot(diff,diff)/max(.1,at.z*at.z))));
    }
  }
  #endif
  for(int j=0;j<${count};j++){
    vec4 front=fronts[j];
    if(front.w==0.)continue;
    vec2 delta=p.xz-front.xy;
    float r=sqrt(dot(delta,delta)+1.);
    if(abs(r-front.z)>${width * cut + 2.1})continue;
    // Entrained air stays at the crossing after the skin is out of sight.
    // The compressed crown of the wave moves on, leaving a broken, widening boil.
    float width=3.+.54*front.z;
    float churn=(1.-smoothstep(.25,1.3,r/width))*abs(front.w);
    surge.z=max(surge.z,churn*(1.-smoothstep(13.,31.,front.z)));
    vec2 kf=vec2(.22,.13), kg=vec2(-.14,.31);
    float f=dot(delta,kf)+.09*front.z, g=dot(delta,kg)-.12*front.z;
    float sf=sin(f),sg=sin(g),cf=cos(f),cg=cos(g);
    float u=(r-front.z+1.12*sf+.92*sg)/${width};
    if(abs(u)>=${cut}) continue;
    float e=front.w*exp(-u*u);
    float envelope=.78+.15*cg+.07*sf;
    float h=e*(1.-${lobe}*u*u);
    float y=h*envelope;
    p.y+=y;
    float slope=2.*e*u*(${lobe}*u*u-1.-${lobe})*envelope/${width};
    n.xz-=n.y*(delta/r*slope+kf*(cf*(1.12*slope+.07*h))+kg*(.92*slope*cg-.15*sg*h));
    surge.x+=max(y,-.48*y);
  }
  n=normalize(n);
}
#endif
`;
