import type { QualityPreset } from '@aos/contracts';

const densities = {
  low: { edge: 1.7, growth: 0.18, halfBridge: 15 },
  medium: { edge: 1.25, growth: 0.15, halfBridge: 19 },
  high: { edge: 1.05, growth: 0.14, halfBridge: 22 },
};

// Hold an intermediate resolution across the sailing area before expanding to the horizon.
function outerEdge(distance: number, edge: number, growth: number) {
  return Math.max(edge, Math.min(distance * growth, 10 + 1.5 * edge), (distance - 440) * 0.6);
}

// Only skip bridge vertices if even the longest remaining edge is at most the hull patch spacing.
export function bridgeStride(quality: QualityPreset, span: number) {
  const { halfBridge, edge } = densities[quality];
  const budget = (2 * halfBridge * edge) / Math.max(0.001, Math.abs(span));
  for (const stride of [16, 8, 4, 2]) if (stride <= budget) return stride;
  return 1;
}

/** Coordinates outside [0,1] measure metres beyond the nearer end. Inside, two
 * eased half-intervals join fine patches at the eye and hull without a seam. */
export function buildGrid(quality: QualityPreset, strideX = 1, strideZ = 1) {
  const { edge, growth, halfBridge } = densities[quality];
  const outside: number[] = [];
  let r = 0;
  while (r < 24000) {
    r += outerEdge(r, edge, growth);
    outside.push(r);
  }
  const axis = (stride: number) => [
    ...outside.map((v) => -v).reverse(),
    ...Array.from({ length: 2 * halfBridge + 1 }, (_, i) => i / (2 * halfBridge)).filter(
      (u, i) => u === 1 || i % stride === 0,
    ),
    ...outside.map((v) => 1 + v),
  ];
  const xs = axis(strideX),
    zs = axis(strideZ);
  const positions: number[] = [],
    indices: number[] = [];
  for (const [j, z] of zs.entries())
    for (const [i, x] of xs.entries()) {
      positions.push(x, 0, z);
      if (i && j) {
        const d = j * xs.length + i,
          a = d - xs.length - 1;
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
    this.bridge.x = (Math.max(0, 0.5 * Math.abs(this.eye.x) - edge * halfBridge) * 8) / 7;
    this.bridge.y = (Math.max(0, 0.5 * Math.abs(this.eye.y) - edge * halfBridge) * 8) / 7;
    this.lod.x = growth;
    this.lod.y = 1 / halfBridge;
    this.lod.z = pixelAngle;
    this.lod.w = eyeY;
    this.edge = edge;
  }
  private edge = 0;
  private axisSpacing(p: number, eye: number, extra: number) {
    const d = Math.min(Math.abs(p), Math.abs(p - eye));
    if (p * (p - eye) >= 0) return outerEdge(d, this.edge, this.lod.x);
    const base = 0.5 * Math.abs(eye) - 0.875 * extra;
    return Math.max(this.edge, this.lod.y * Math.min(base + extra, Math.sqrt(base * base + 8 * extra * d)));
  }
  spacing(x: number, z: number) {
    x -= this.x;
    z -= this.z;
    if (!this.edge) return 0;
    const dx = x - this.eye.x,
      dz = z - this.eye.y;
    const pixel = this.lod.z * Math.sqrt(dx * dx + dz * dz + this.lod.w * this.lod.w);
    return Math.max(
      pixel,
      this.axisSpacing(x, this.eye.x, this.bridge.x),
      this.axisSpacing(z, this.eye.y, this.bridge.y),
    );
  }
}

export const gridGLSL = `
uniform vec2 gridCentre,eyeOffset,bridgeExtra;
uniform vec4 gridLod;
uniform float gridEdge;
vec2 gridPoint(vec2 uv){
  vec2 lo=min(eyeOffset,vec2(0.)), hi=max(eyeOffset,vec2(0.));
  vec2 t=2.*min(clamp(uv,0.,1.),1.-clamp(uv,0.,1.));
  vec2 base=.5*abs(eyeOffset)-.875*bridgeExtra;
  vec2 d=t*base+bridgeExtra*mix(2.*t*t,t-.125,step(.25,t));
  return mix(lo+d,hi-d,step(.5,uv))+min(uv,0.)+max(uv-1.,0.);
}
float gridSpacing(vec2 p){
  if(gridEdge==0.)return 0.;
  vec2 d=min(abs(p),abs(p-eyeOffset));
  vec2 outer=max(max(vec2(gridEdge),min(d*gridLod.x,vec2(10.+1.5*gridEdge))),(d-440.)*.6);
  vec2 base=.5*abs(eyeOffset)-.875*bridgeExtra;
  vec2 inner=max(vec2(gridEdge),gridLod.y*min(base+bridgeExtra,sqrt(base*base+8.*bridgeExtra*d)));
  vec2 edge=mix(inner,outer,step(vec2(0.),p*(p-eyeOffset)));
  float pixel=gridLod.z*length(vec3(p-eyeOffset,gridLod.w));
  return max(pixel,max(edge.x,edge.y));
}`;
export const gridEdge = (quality: QualityPreset) => densities[quality].edge;
