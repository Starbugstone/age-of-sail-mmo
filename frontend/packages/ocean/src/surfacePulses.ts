import type { WaveSampler } from '@aos/contracts';

// One pressure front and its trough return the surface to rest without a height step.
// Pack the same position, radius and signed amplitude once per simulation step for
// the ship's water probes and the ocean vertex shader.
const count = 4;
const width = 2.9;
const cut = 3.6;
export class SurfacePulses {
  readonly fronts = new Float32Array(count * 4);
  readonly body = new Float32Array(4);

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
  }
  /** A broad, soft contact shadow and aerated water beneath a surfacing mass. */
  shade(x: number, z: number, radius: number, amount: number) {
    this.body[0] = x;
    this.body[1] = z;
    this.body[2] = radius;
    this.body[3] = amount;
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
        const r = Math.sqrt(dx * dx + dz * dz + 0.01);
        const u = (r - fronts[j + 2]!) / width;
        if (Math.abs(u) >= cut) continue;
        const e = a * Math.exp(-u * u);
        y += e * (1 - 2 * u * u);
        if (tilt) {
          const slope = (e * u * (4 * u * u - 6) * normal.y) / (r * width);
          normal.x -= dx * slope;
          normal.z -= dz * slope;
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
uniform vec4 fronts[${count}], immersed;
varying vec3 surge;
void addSurge(inout vec3 p,inout vec3 n){
  vec2 rel=p.xz-immersed.xy;
  surge.y=immersed.w*(1.-smoothstep(.2,1.,dot(rel,rel)/max(.1,immersed.z*immersed.z)));
  for(int j=0;j<${count};j++){
    vec4 front=fronts[j];
    if(front.w==0.)continue;
    vec2 delta=p.xz-front.xy;
    float r=sqrt(dot(delta,delta)+.01);
    // Entrained air stays at the crossing after the skin is out of sight.
    // The compressed crown of the wave moves on, leaving a broken, widening boil.
    float width=3.+.54*front.z;
    float churn=(1.-smoothstep(.25,1.3,r/width))*abs(front.w);
    surge.z=max(surge.z,churn*(1.-smoothstep(13.,31.,front.z)));
    float u=(r-front.z)/${width};
    if(abs(u)>=${cut}) continue;
    float e=front.w*exp(-u*u);
    float y=e*(1.-2.*u*u);
    p.y+=y;
    n.xz-=delta*(e*u*(4.*u*u-6.)*n.y/(r*${width}));
    surge.x+=max(y,-.48*y);
  }
  n=normalize(n);
}
#endif
`;
