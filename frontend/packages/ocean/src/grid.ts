import type { QualityPreset } from '@aos/contracts';

const densities = {
  low: { edge: 1.7, maxEdge: 8.4, growth: 0.18, core: 30 },
  medium: { edge: 1.4, maxEdge: 8.5, growth: 0.17, core: 34 },
  high: { edge: 1.05, maxEdge: 7.75, growth: 0.085, core: 34 },
};

// Hold an intermediate resolution across the sailing area before expanding to the horizon.
function outerEdge(distance: number, edge: number, growth: number, maxEdge: number, core: number) {
  return Math.max(edge, Math.min((distance - core) * growth, maxEdge), (distance - 440) * 0.6);
}

/** Nested squares in metres relative to the hull. A changing eye position must
 * never slide rows across a breaker or reconnect the triangles underneath it. */
export function buildGrid(quality: QualityPreset) {
  const { edge, maxEdge, growth, core } = densities[quality];
  const positions = [0, 0, 0],
    indices: number[] = [];
  let radius = 0,
    inner = 0,
    innerSteps = 0;
  while (radius < 24000) {
    const spacing = outerEdge(radius, edge, growth, maxEdge, core);
    radius += spacing;
    const steps = Math.ceil((2 * radius) / spacing - 1e-8);
    const outer = positions.length / 3;
    // Each side owns its starting corner and shares the next side's first point.
    for (let side = 0; side < 4; side++) {
      for (let k = 0; k < steps; k++) {
        const p = radius * ((2 * k) / steps - 1);
        if (side === 0) positions.push(p, 0, -radius);
        if (side === 1) positions.push(radius, 0, p);
        if (side === 2) positions.push(-p, 0, radius);
        if (side === 3) positions.push(-radius, 0, -p);
      }
      // Merge the two ordered edges by segment midpoint. The first ring
      // starts as a fan at the origin. No skipped vertex leaves a T-junction.
      const inside = (k: number) => (innerSteps ? inner + ((side * innerSteps + k) % (4 * innerSteps)) : 0);
      const outside = (k: number) => outer + ((side * steps + k) % (4 * steps));
      let i = 0,
        j = 0;
      while (i < innerSteps || j < steps) {
        if (j === steps || (i < innerSteps && (2 * i + 1) * steps <= (2 * j + 1) * innerSteps)) {
          indices.push(inside(i), inside(i + 1), outside(j));
          i++;
        } else {
          indices.push(inside(i), outside(j + 1), outside(j));
          j++;
        }
      }
    }
    inner = outer;
    innerSteps = steps;
  }
  return { positions, indices };
}

export class SurfaceFootprint {
  x = 0;
  z = 0;
  readonly eye = { x: 0, y: 0 };
  readonly lod = { x: 0, y: 0, z: 0, w: 0 };
  set(quality: QualityPreset, x: number, z: number, eyeX: number, eyeY: number, eyeZ: number, pixelAngle: number) {
    this.recenter(quality, x, z);
    this.eye.x = eyeX - x;
    this.eye.y = eyeZ - z;
    this.lod.z = pixelAngle;
    this.lod.w = eyeY;
  }
  /** Between renders the eye offset and pixel angle travel with the hull. */
  recenter(quality: QualityPreset, x: number, z: number) {
    const { edge, maxEdge, growth, core } = densities[quality];
    this.x = x;
    this.z = z;
    this.lod.x = growth;
    this.lod.y = core;
    this.edge = edge;
    this.maxEdge = maxEdge;
  }
  private edge = 0;
  private maxEdge = 0;
  spacing(x: number, z: number) {
    x -= this.x;
    z -= this.z;
    if (!this.edge) return 0;
    const dx = x - this.eye.x,
      dz = z - this.eye.y;
    const pixel = this.lod.z * Math.sqrt(dx * dx + dz * dz + this.lod.w * this.lod.w);
    const radius = Math.max(Math.abs(x), Math.abs(z));
    return Math.max(pixel, outerEdge(radius, this.edge, this.lod.x, this.maxEdge, this.lod.y));
  }
}

export const gridGLSL = `
uniform vec2 gridCentre,eyeOffset;
uniform vec4 gridLod;
uniform float gridEdge,gridMaxEdge;
float gridSpacing(vec2 p){
  if(gridEdge==0.)return 0.;
  float radius=max(abs(p.x),abs(p.y));
  float edge=max(min((radius-gridLod.y)*gridLod.x,gridMaxEdge),(radius-440.)*.6);
  float pixel=gridLod.z*length(vec3(p-eyeOffset,gridLod.w));
  return max(max(gridEdge,pixel),edge);
}
vec3 gridVertex(vec2 p){
  return vec3(p,gridSpacing(p));
}`;
export const gridEdge = (quality: QualityPreset) => densities[quality].edge;

export const gridMaxEdge = (quality: QualityPreset) => densities[quality].maxEdge;
