import type { QualityPreset } from '@aos/contracts';

const densities = {
  low: { edge: 1.7, maxEdge: 8.4, growth: 0.18, halfBridge: 15 },
  medium: { edge: 1.4, maxEdge: 8.5, growth: 0.17, halfBridge: 17 },
  high: { edge: 1.05, maxEdge: 7.75, growth: 0.085, halfBridge: 22 },
};

// Hold an intermediate resolution across the sailing area before expanding to the horizon.
function outerEdge(distance: number, edge: number, growth: number, maxEdge: number) {
  return Math.max(edge, Math.min(distance * growth, maxEdge), (distance - 440) * 0.6);
}

// Only skip bridge vertices if even the longest remaining edge is at most the hull patch spacing.
export function bridgeStride(quality: QualityPreset, span: number) {
  const { halfBridge, edge } = densities[quality];
  const budget = (2 * halfBridge * edge) / Math.max(0.001, Math.abs(span));
  for (const stride of [16, 8, 4, 2]) if (stride <= budget) return stride;
  return 1;
}

// The mesh topology uses the upper end of a camera-span bucket; real bridge
// intervals can only be shorter. Its vertex positions still follow both foci continuously.
export function gridSpan(span: number) {
  return Math.max(8, 2 ** Math.ceil(Math.log2(Math.max(1, Math.abs(span)))));
}

export function axisPoint(u: number, eye: number, extra: number) {
  const lo = Math.min(0, eye),
    hi = Math.max(0, eye);
  if (u <= 0) return lo + u;
  if (u >= 1) return hi + u - 1;
  const t = 2 * Math.min(u, 1 - u),
    base = 0.5 * Math.abs(eye) - 0.875 * extra;
  const d = t * base + extra * (t < 0.25 ? 2 * t * t : t - 0.125);
  return u < 0.5 ? lo + d : hi - d;
}

type Knot = { id: number; t: number };

/** Join two nested rectangle edges. Each edge is shared by the rings on both
 * sides. Advancing one triangle at a time admits fewer vertices on a coarser ring. */
function joinEdges(inner: Knot[], outer: Knot[], indices: number[]) {
  let i = 0,
    j = 0;
  while (i + 1 < inner.length || j + 1 < outer.length) {
    if (j + 1 === outer.length || (i + 1 < inner.length && inner[i + 1]!.t <= outer[j + 1]!.t)) {
      indices.push(inner[i]!.id, inner[i + 1]!.id, outer[j]!.id);
      i++;
    } else {
      indices.push(inner[i]!.id, outer[j + 1]!.id, outer[j]!.id);
      j++;
    }
  }
}

export function buildGrid(quality: QualityPreset, strideX = 1, strideZ = 1, spanX = 64, spanZ = 64) {
  const { edge, maxEdge, growth, halfBridge } = densities[quality];
  const outside: number[] = [];
  let r = 0;
  while (r < 24000) {
    r += outerEdge(r, edge, growth, maxEdge);
    outside.push(r);
  }
  const axis = (stride: number, span: number) => {
    const core = Array.from({ length: 2 * halfBridge + 1 }, (_, i) => i / (2 * halfBridge)).filter(
      (u, i) => u === 1 || i % stride === 0,
    );
    const uv = [...outside.map((v) => -v).reverse(), ...core, ...outside.map((v) => 1 + v)];
    const extra = (Math.max(0, 0.5 * span - edge * halfBridge) * 8) / 7;
    return { uv, world: uv.map((u) => axisPoint(u, span, extra)), end: outside.length + core.length - 1 };
  };
  const xs = axis(strideX, spanX),
    zs = axis(strideZ, spanZ);
  const positions: number[] = [],
    indices: number[] = [];
  const ids = new Int32Array(xs.uv.length * zs.uv.length).fill(-1);
  function vertex(x: number, z: number) {
    const key = z * xs.uv.length + x;
    let id = ids[key]!;
    if (id < 0) {
      id = positions.length / 3;
      positions.push(xs.uv[x]!, 0, zs.uv[z]!);
      ids[key] = id;
    }
    return id;
  }
  const start = outside.length;
  for (let z = start; z < zs.end; z++)
    for (let x = start; x < xs.end; x++) {
      const a = vertex(x, z),
        b = vertex(x + 1, z),
        c = vertex(x, z + 1),
        d = vertex(x + 1, z + 1);
      indices.push(a, c, d, a, d, b);
    }
  function knots(axis: typeof xs, ring: number, spacing: number) {
    const first = start - ring,
      last = axis.end + ring;
    const points = [first];
    for (let i = first; i < last;) {
      let next = i + 1;
      while (next < last && axis.world[next + 1]! - axis.world[i]! <= spacing) next++;
      points.push(next);
      i = next;
    }
    return points;
  }
  function sides(ring: number, spacing: number) {
    const x = knots(xs, ring, spacing),
      z = knots(zs, ring, spacing);
    const x0 = start - ring,
      x1 = xs.end + ring,
      z0 = start - ring,
      z1 = zs.end + ring;
    function edgeKnots(axis: typeof xs, knots: number[], id: (k: number) => number, reverse: boolean) {
      const first = axis.world[knots[0]!]!,
        width = axis.world[knots[knots.length - 1]!]! - first;
      const out = knots.map((k) => ({ id: id(k), t: (axis.world[k]! - first) / width }));
      return reverse ? out.reverse().map((k) => ({ id: k.id, t: 1 - k.t })) : out;
    }
    return [
      edgeKnots(xs, x, (k) => vertex(k, z0), false),
      edgeKnots(zs, z, (k) => vertex(x1, k), false),
      edgeKnots(xs, x, (k) => vertex(k, z1), true),
      edgeKnots(zs, z, (k) => vertex(x0, k), true),
    ];
  }
  let inner = sides(0, 0);
  for (let i = 0; i < outside.length; i++) {
    const step = outside[i]! - (i ? outside[i - 1]! : 0);
    const outer = sides(i + 1, step);
    for (let side = 0; side < 4; side++) joinEdges(inner[side]!, outer[side]!, indices);
    inner = outer;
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
    const { edge, maxEdge, growth, halfBridge } = densities[quality];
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
    this.maxEdge = maxEdge;
  }
  private edge = 0;
  private maxEdge = 0;
  private axisSpacing(p: number, eye: number, extra: number) {
    const d = Math.min(Math.abs(p), Math.abs(p - eye));
    if (p * (p - eye) >= 0) return outerEdge(d, this.edge, this.lod.x, this.maxEdge);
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
uniform float gridEdge,gridMaxEdge;
vec3 gridVertex(vec2 uv){
  vec2 u=clamp(uv,0.,1.), outside=uv-u, t=2.*min(u,1.-u);
  vec2 span=abs(eyeOffset), base=.5*span-.875*bridgeExtra;
  vec2 d=t*base+bridgeExtra*mix(2.*t*t,t-.125,step(.25,t));
  vec2 p=mix(min(eyeOffset,vec2(0.))+d,max(eyeOffset,vec2(0.))-d,step(.5,uv))+outside;
  // At a mesh vertex the derivative follows directly from t. The
  // quadratic is only inverted below for arbitrary sample points.
  vec2 outer=max(min(abs(outside)*gridLod.x,vec2(gridMaxEdge)),(abs(outside)-440.)*.6);
  vec2 inner=gridLod.y*(base+bridgeExtra*min(4.*t,1.));
  vec2 edge=max(outer,inner);
  float pixel=gridLod.z*length(vec3(p-eyeOffset,gridLod.w));
  return vec3(p,gridEdge==0.?0.:max(max(gridEdge,pixel),max(edge.x,edge.y)));
}
float gridSpacing(vec2 p){
  if(gridEdge==0.)return 0.;
  vec2 d=min(abs(p),abs(p-eyeOffset));
  vec2 outer=max(max(vec2(gridEdge),min(d*gridLod.x,vec2(gridMaxEdge))),(d-440.)*.6);
  vec2 base=.5*abs(eyeOffset)-.875*bridgeExtra;
  vec2 inner=max(vec2(gridEdge),gridLod.y*min(base+bridgeExtra,sqrt(base*base+8.*bridgeExtra*d)));
  vec2 edge=mix(inner,outer,step(vec2(0.),p*(p-eyeOffset)));
  float pixel=gridLod.z*length(vec3(p-eyeOffset,gridLod.w));
  return max(pixel,max(edge.x,edge.y));
}`;
export const gridEdge = (quality: QualityPreset) => densities[quality].edge;

export const gridMaxEdge = (quality: QualityPreset) => densities[quality].maxEdge;
