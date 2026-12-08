/**
 * Procedural animal geometry. Models are built in code (no skeleton, no file to download): a lofted
 * body plus thin sheets for wings and fins, coloured per vertex. Axes match the ships: metres,
 * +z towards the bill or beak, +x to the animal's right, +y up.
 */

export type Rgb = readonly [number, number, number];

export interface ModelData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** RGBA in display space, as StandardMaterial's vertex tint expects. */
  readonly colors: Float32Array;
  /** Four animation weights per vertex. Their meaning belongs to the motion class (animation.ts). */
  readonly anim: Float32Array;
  /** Second pose (folded wings, lowered head) as a position; equals `positions` where unused. */
  readonly rest: Float32Array;
  readonly indices: Uint16Array;
  readonly triangles: number;
}

/** One body cross-section. The outline is two half-ellipses, so the back and the belly can differ. */
export interface Section {
  readonly z: number;
  /** Half-width. Zero closes the loft in a point. */
  readonly rx: number;
  readonly top: number;
  readonly bottom: number;
  /** Height of the widest line of the section. */
  readonly cy: number;
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (lo: number, hi: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Interpolated section at `z`; sections run from the front (largest z) to the back. */
export function sectionAt(sections: readonly Section[], z: number): Section {
  const first = sections[0]!;
  if (z >= first.z) return first;
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1]!,
      b = sections[i]!;
    if (z >= b.z) {
      const t = (a.z - z) / (a.z - b.z || 1);
      return {
        z,
        rx: mix(a.rx, b.rx, t),
        top: mix(a.top, b.top, t),
        bottom: mix(a.bottom, b.bottom, t),
        cy: mix(a.cy, b.cy, t),
      };
    }
  }
  return sections[sections.length - 1]!;
}

export class ModelBuilder {
  private readonly p: number[] = [];
  private readonly c: number[] = [];
  private readonly a: number[] = [];
  private readonly r: number[] = [];
  private readonly idx: number[] = [];

  get vertexCount(): number {
    return this.p.length / 3;
  }

  vertex(
    x: number,
    y: number,
    z: number,
    rgb: Rgb,
    anim: readonly [number, number, number, number] = [0, 0, 0, 0],
    rest?: readonly [number, number, number],
  ): number {
    this.p.push(x, y, z);
    this.c.push(rgb[0], rgb[1], rgb[2], 1);
    this.a.push(anim[0], anim[1], anim[2], anim[3]);
    this.r.push(rest ? rest[0] : x, rest ? rest[1] : y, rest ? rest[2] : z);
    return this.p.length / 3 - 1;
  }

  /**
   * Adds a triangle whose front face looks along (ox, oy, oz). Babylon's front face is the one
   * whose `cross(p1 - p2, p3 - p2)` points at the viewer, so the order is fixed here once and no
   * caller reasons about winding.
   */
  tri(i1: number, i2: number, i3: number, ox: number, oy: number, oz: number): void {
    const p = this.p;
    const ax = p[i1 * 3]! - p[i2 * 3]!,
      ay = p[i1 * 3 + 1]! - p[i2 * 3 + 1]!,
      az = p[i1 * 3 + 2]! - p[i2 * 3 + 2]!;
    const bx = p[i3 * 3]! - p[i2 * 3]!,
      by = p[i3 * 3 + 1]! - p[i2 * 3 + 1]!,
      bz = p[i3 * 3 + 2]! - p[i2 * 3 + 2]!;
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    if (nx * nx + ny * ny + nz * nz < 1e-16) return;
    if (nx * ox + ny * oy + nz * oz >= 0) this.idx.push(i1, i2, i3);
    else this.idx.push(i1, i3, i2);
  }

  quad(i1: number, i2: number, i3: number, i4: number, ox: number, oy: number, oz: number): void {
    this.tri(i1, i2, i3, ox, oy, oz);
    this.tri(i1, i3, i4, ox, oy, oz);
  }

  /**
   * A closed skin over the sections. `colour` and `anim` are sampled per vertex; `up` is the cosine
   * of the angle from the back (1 on the spine, -1 on the keel) and `side` its sine (+1 right).
   */
  loft(
    sections: readonly Section[],
    sides: number,
    colour: (s: Section, up: number, side: number) => Rgb,
    anim: (s: Section) => readonly [number, number, number, number] = () => [0, 0, 0, 0],
  ): void {
    const rings: number[][] = [];
    for (const s of sections) {
      const ring: number[] = [];
      const count = s.rx <= 0 ? 1 : sides;
      for (let j = 0; j < count; j++) {
        const angle = (j / sides) * Math.PI * 2;
        const side = count === 1 ? 0 : Math.sin(angle),
          up = count === 1 ? 0 : Math.cos(angle);
        ring.push(this.vertex(s.rx * side, s.cy + (up > 0 ? s.top : s.bottom) * up, s.z, colour(s, up, side), anim(s)));
      }
      rings.push(ring);
    }
    const p = this.p;
    for (let i = 0; i + 1 < rings.length; i++) {
      const front = rings[i]!,
        back = rings[i + 1]!;
      const axisY = (sections[i]!.cy + sections[i + 1]!.cy) / 2,
        axisZ = (sections[i]!.z + sections[i + 1]!.z) / 2;
      for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides;
        const a = front[j % front.length]!,
          b = front[k % front.length]!,
          c = back[k % back.length]!,
          d = back[j % back.length]!;
        // Outward is away from the axis, leaning along it where the skin closes on a point.
        const ox = (p[a * 3]! + p[b * 3]! + p[c * 3]! + p[d * 3]!) / 4,
          oy = (p[a * 3 + 1]! + p[b * 3 + 1]! + p[c * 3 + 1]! + p[d * 3 + 1]!) / 4 - axisY,
          oz = ((p[a * 3 + 2]! + p[b * 3 + 2]! + p[c * 3 + 2]! + p[d * 3 + 2]!) / 4 - axisZ) * 0.2;
        if (a !== b) this.tri(a, b, c, ox, oy, oz);
        if (c !== d) this.tri(a, c, d, ox, oy, oz);
      }
    }
    const last = rings[rings.length - 1]!;
    // A flat end (a tail fan) is closed with a fan; its normal faces aft.
    for (let j = 1; j + 1 < last.length; j++) this.tri(last[0]!, last[j]!, last[j + 1]!, 0, 0, -1);
  }

  build(): ModelData {
    const positions = new Float32Array(this.p);
    const normals = new Float32Array(positions.length);
    const idx = this.idx;
    for (let t = 0; t < idx.length; t += 3) {
      const i1 = idx[t]! * 3,
        i2 = idx[t + 1]! * 3,
        i3 = idx[t + 2]! * 3;
      const ax = positions[i1]! - positions[i2]!,
        ay = positions[i1 + 1]! - positions[i2 + 1]!,
        az = positions[i1 + 2]! - positions[i2 + 2]!;
      const bx = positions[i3]! - positions[i2]!,
        by = positions[i3 + 1]! - positions[i2 + 1]!,
        bz = positions[i3 + 2]! - positions[i2 + 2]!;
      // Area-weighted: the cross product's length is twice the triangle's area.
      const nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx;
      for (const i of [i1, i2, i3]) {
        normals[i] = normals[i]! + nx;
        normals[i + 1] = normals[i + 1]! + ny;
        normals[i + 2] = normals[i + 2]! + nz;
      }
    }
    for (let i = 0; i < normals.length; i += 3) {
      const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!) || 1;
      normals[i] = normals[i]! / length;
      normals[i + 1] = normals[i + 1]! / length;
      normals[i + 2] = normals[i + 2]! / length;
    }
    return {
      positions,
      normals,
      colors: new Float32Array(this.c),
      anim: new Float32Array(this.a),
      rest: new Float32Array(this.r),
      indices: new Uint16Array(idx),
      triangles: idx.length / 3,
    };
  }
}
