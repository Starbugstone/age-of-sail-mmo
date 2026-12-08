import type { QualityPreset } from '@aos/contracts';

const densities = {
  low: { edge: 1.7, growth: 0.13, halfBridge: 16 },
  medium: { edge: 1.25, growth: 0.095, halfBridge: 22 },
  high: { edge: 0.9, growth: 0.075, halfBridge: 28 },
};

/** Coordinates outside [0,1] measure metres beyond the nearer end. Inside, two
 * exponential half-intervals join fine patches at the eye and hull without a seam. */
export function buildGrid(quality: QualityPreset) {
  const { edge, growth, halfBridge } = densities[quality];
  const outside: number[] = [];
  let r = 0;
  while (r < 24000) {
    r += Math.max(edge, r * growth, (r - 650) * 0.46);
    outside.push(r);
  }
  const axis = [
    ...outside.map((v) => -v).reverse(),
    ...Array.from({ length: 2 * halfBridge + 1 }, (_, i) => i / (2 * halfBridge)),
    ...outside.map((v) => 1 + v),
  ];
  const positions: number[] = [],
    indices: number[] = [];
  for (const [j, z] of axis.entries())
    for (const [i, x] of axis.entries()) {
      positions.push(x, 0, z);
      if (i && j) {
        const d = j * axis.length + i,
          a = d - axis.length - 1;
        indices.push(a, d - 1, d, a, d, a + 1);
      }
    }
  return { positions, indices };
}

export class SurfaceFootprint {
  x = 0;
  z = 0;
  readonly eye = { x: 0, y: 0 };
  readonly bridge = { x: 0, y: 0 };
  readonly lod = { x: 0, y: 0, z: 0, w: 0 };
  set(quality: QualityPreset, x: number, z: number, eyeX: number, eyeY: number, eyeZ: number, pixelAngle: number) {
    const { edge, growth, halfBridge } = densities[quality];
    this.x = x;
    this.z = z;
    this.eye.x = eyeX - x;
    this.eye.y = eyeZ - z;
    this.bridge.x = Math.log1p(Math.abs(this.eye.x) / 12);
    this.bridge.y = Math.log1p(Math.abs(this.eye.y) / 12);
    this.lod.x = growth;
    this.lod.y = 1 / halfBridge;
    this.lod.z = pixelAngle;
    this.lod.w = eyeY;
    this.edge = edge;
  }
  private edge = 0;
  private axisSpacing(p: number, eye: number, logSpan: number) {
    const d = Math.min(Math.abs(p), Math.abs(p - eye));
    return p * (p - eye) < 0
      ? (6 + d) * Math.expm1(logSpan * this.lod.y)
      : Math.max(this.edge, d * this.lod.x, (d - 650) * 0.46);
  }
  spacing(x: number, z: number) {
    x -= this.x;
    z -= this.z;
    const r2 = x * x + z * z;
    if (!this.edge || r2 <= 24 * 24) return 0;
    const dx = x - this.eye.x,
      dz = z - this.eye.y;
    const pixel = this.lod.z * Math.sqrt(dx * dx + dz * dz + this.lod.w * this.lod.w);
    return (
      Math.max(pixel, this.axisSpacing(x, this.eye.x, this.bridge.x), this.axisSpacing(z, this.eye.y, this.bridge.y)) *
      Math.min(1, (Math.sqrt(r2) - 24) / 24)
    );
  }
}

export const gridGLSL = `
uniform vec2 gridCentre,eyeOffset,bridgeLog;
uniform vec4 gridLod;
uniform float gridEdge;
vec2 gridPoint(vec2 uv){
  vec2 lo=min(eyeOffset,vec2(0.)), hi=max(eyeOffset,vec2(0.));
  vec2 d=6.*(exp(2.*min(clamp(uv,0.,1.),1.-clamp(uv,0.,1.))*bridgeLog)-1.);
  return mix(lo+d,hi-d,step(.5,uv))+min(uv,0.)+max(uv-1.,0.);
}
float gridSpacing(vec2 p){
  if(gridEdge==0.)return 0.;
  vec2 d=min(abs(p),abs(p-eyeOffset));
  vec2 outer=max(max(vec2(gridEdge),d*gridLod.x),(d-650.)*.46);
  vec2 inner=(6.+d)*(exp(bridgeLog*gridLod.y)-1.);
  vec2 edge=mix(inner,outer,step(vec2(0.),p*(p-eyeOffset)));
  float pixel=gridLod.z*length(vec3(p-eyeOffset,gridLod.w));
  return max(pixel,max(edge.x,edge.y))*clamp((length(p)-24.)/24.,0.,1.);
}`;
export const gridEdge = (quality: QualityPreset) => densities[quality].edge;
