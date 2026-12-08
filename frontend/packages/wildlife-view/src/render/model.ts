/**
 * Procedural animal geometry. Models are built in code (no skeleton, no file to download): a lofted
 * body, tubes for necks, legs and horns, and thin sheets for wings and fins, coloured per vertex. Axes match the ships: metres,
 * +z towards the bill or beak, +x to the animal's right, +y up.
 */

export type Rgb = readonly [number, number, number];

export interface ModelData {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** RGBA in display space, as StandardMaterial's vertex tint expects. */
  readonly colors: Float32Array;
  /** Into the painted atlas, for a model that came from a file; a procedural model has none. */
  readonly uvs?: Float32Array;
  /** Four animation weights per vertex. Their meaning belongs to the motion class (animation.ts). */
  readonly anim: Float32Array;
  /** Second pose (folded wings, lowered head, hauled out) as a position; equals `positions` where unused. */
  readonly rest: Float32Array;
  /** The second pose's own normals, so an animal that stands up or lies down is lit as it is posed. */
  readonly restNormals: Float32Array;
  /** Third pose (a bird perched upright), in the frame the animal is drawn in; equals `rest` where unused. */
  readonly perch: Float32Array;
  readonly perchNormals: Float32Array;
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

export type Point = readonly [number, number, number];

/** One point on a tube's centre line, with the tube's radius there. */
export interface TubePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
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
  private readonly q: number[] = [];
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
    perch?: readonly [number, number, number],
  ): number {
    this.p.push(x, y, z);
    this.c.push(rgb[0], rgb[1], rgb[2], 1);
    this.a.push(anim[0], anim[1], anim[2], anim[3]);
    const second: readonly [number, number, number] = rest ?? [x, y, z];
    this.r.push(second[0], second[1], second[2]);
    const third = perch ?? second;
    this.q.push(third[0], third[1], third[2]);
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
    rest?: (x: number, y: number, z: number) => Point,
    perch?: (x: number, y: number, z: number) => Point,
  ): void {
    const rings: number[][] = [];
    for (const s of sections) {
      const ring: number[] = [];
      const count = s.rx <= 0 ? 1 : sides;
      for (let j = 0; j < count; j++) {
        const angle = (j / sides) * Math.PI * 2;
        const side = count === 1 ? 0 : Math.sin(angle),
          up = count === 1 ? 0 : Math.cos(angle);
        const x = s.rx * side,
          y = s.cy + (up > 0 ? s.top : s.bottom) * up;
        ring.push(this.vertex(x, y, s.z, colour(s, up, side), anim(s), rest?.(x, y, s.z), perch?.(x, y, s.z)));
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

  /**
   * A tapering tube along `path`: a neck, a leg, a horn. A radius of zero closes it in a point.
   * `restPath` and `perchPath` are the same tube in the second and third poses, point for point.
   * `colour` gets the path index and `up`, 1 on the side that faces up on a level tube (forward on
   * one that hangs down).
   */
  tube(
    path: readonly TubePoint[],
    sides: number,
    colour: (index: number, up: number) => Rgb,
    anim: (index: number) => readonly [number, number, number, number] = () => [0, 0, 0, 0],
    restPath?: readonly TubePoint[],
    perchPath?: readonly TubePoint[],
  ): void {
    const ringAt = (points: readonly TubePoint[], i: number, j: number): Point => {
      const here = points[i]!,
        before = points[Math.max(0, i - 1)]!,
        after = points[Math.min(points.length - 1, i + 1)]!;
      // The ring lies across the path. A tube stays in its own vertical plane or leans sideways, so
      // "across" is the model's x axis turned to stay square to the path.
      let tx = after.x - before.x,
        ty = after.y - before.y,
        tz = after.z - before.z;
      const length = Math.hypot(tx, ty, tz) || 1;
      tx /= length;
      ty /= length;
      tz /= length;
      let sx = 1 - tx * tx,
        sy = -tx * ty,
        sz = -tx * tz;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl;
      sy /= sl;
      sz /= sl;
      const ux = ty * sz - tz * sy,
        uy = tz * sx - tx * sz,
        uz = tx * sy - ty * sx;
      const angle = (j / sides) * Math.PI * 2;
      const c = Math.cos(angle) * here.r,
        d = Math.sin(angle) * here.r;
      return [here.x + d * sx + c * ux, here.y + d * sy + c * uy, here.z + d * sz + c * uz];
    };
    const rings: number[][] = [];
    path.forEach((point, i) => {
      const ring: number[] = [];
      const count = point.r <= 0 ? 1 : sides;
      for (let j = 0; j < count; j++) {
        const at = ringAt(path, i, j);
        const up = count === 1 ? 0 : Math.cos((j / sides) * Math.PI * 2);
        const rest = restPath && ringAt(restPath, i, j);
        const perch = perchPath && ringAt(perchPath, i, j);
        ring.push(this.vertex(at[0], at[1], at[2], colour(i, up), anim(i), rest, perch));
      }
      rings.push(ring);
    });
    const p = this.p;
    for (let i = 0; i + 1 < rings.length; i++) {
      const a0 = rings[i]!,
        b0 = rings[i + 1]!;
      const mx = (path[i]!.x + path[i + 1]!.x) / 2,
        my = (path[i]!.y + path[i + 1]!.y) / 2,
        mz = (path[i]!.z + path[i + 1]!.z) / 2;
      for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides;
        const a = a0[j % a0.length]!,
          b = a0[k % a0.length]!,
          c = b0[k % b0.length]!,
          d = b0[j % b0.length]!;
        const ox = (p[a * 3]! + p[b * 3]! + p[c * 3]! + p[d * 3]!) / 4 - mx,
          oy = (p[a * 3 + 1]! + p[b * 3 + 1]! + p[c * 3 + 1]! + p[d * 3 + 1]!) / 4 - my,
          oz = (p[a * 3 + 2]! + p[b * 3 + 2]! + p[c * 3 + 2]! + p[d * 3 + 2]!) / 4 - mz;
        if (a !== b) this.tri(a, b, c, ox, oy, oz);
        if (c !== d) this.tri(a, c, d, ox, oy, oz);
      }
    }
    // Open ends are closed flat, facing away from the tube.
    for (const [ring, inner] of [
      [rings[0]!, 1],
      [rings[rings.length - 1]!, rings.length - 2],
    ] as const) {
      if (ring.length < 3) continue;
      const end = ring === rings[0] ? 0 : path.length - 1;
      const ox = path[end]!.x - path[inner]!.x,
        oy = path[end]!.y - path[inner]!.y,
        oz = path[end]!.z - path[inner]!.z;
      for (let j = 1; j + 1 < ring.length; j++) this.tri(ring[0]!, ring[j]!, ring[j + 1]!, ox, oy, oz);
    }
  }

  /**
   * A thin sheet: an ear, a flipper, a fin. `outline` is in the sheet's own plane and is drawn on
   * both faces, `thickness` apart along the normal at each point (zero at a knife edge).
   */
  sheet(
    outline: readonly Point[],
    triangles: readonly (readonly [number, number, number])[],
    normal: Point,
    thickness: readonly number[],
    colour: Rgb,
    anim: (point: Point) => readonly [number, number, number, number] = () => [0, 0, 0, 0],
    /** The same sheet in the second pose: its outline, point for point, and its normal there. */
    rest?: { readonly outline: readonly Point[]; readonly normal: Point },
  ): void {
    for (const face of [1, -1]) {
      const ids = outline.map((q, i) => {
        const t = face * thickness[i]!;
        const at: Point = [q[0] + normal[0] * t, q[1] + normal[1] * t, q[2] + normal[2] * t];
        const r = rest?.outline[i];
        return this.vertex(
          at[0],
          at[1],
          at[2],
          colour,
          anim(q),
          r && rest && [r[0] + rest.normal[0] * t, r[1] + rest.normal[1] * t, r[2] + rest.normal[2] * t],
        );
      });
      for (const t of triangles)
        this.tri(ids[t[0]]!, ids[t[1]]!, ids[t[2]]!, face * normal[0], face * normal[1], face * normal[2]);
    }
  }

  build(): ModelData {
    const positions = new Float32Array(this.p),
      rest = new Float32Array(this.r),
      perch = new Float32Array(this.q);
    const normals = normalsOf(positions, this.idx);
    return {
      positions,
      normals,
      colors: new Float32Array(this.c),
      anim: new Float32Array(this.a),
      rest,
      restNormals: normalsOf(rest, this.idx, normals),
      perch,
      perchNormals: normalsOf(perch, this.idx, normals),
      indices: new Uint16Array(this.idx),
      triangles: this.idx.length / 3,
    };
  }
}

/**
 * Area-weighted vertex normals of one pose. A vertex whose triangles all collapse in this pose (a
 * folded wing's hidden face) keeps the normal it has in `fallback`.
 */
function normalsOf(positions: Float32Array, idx: readonly number[], fallback?: Float32Array): Float32Array {
  const normals = new Float32Array(positions.length);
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
    // The cross product's length is twice the triangle's area.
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
    const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!);
    if (length < 1e-9) {
      normals[i] = fallback ? fallback[i]! : 0;
      normals[i + 1] = fallback ? fallback[i + 1]! : 1;
      normals[i + 2] = fallback ? fallback[i + 2]! : 0;
      continue;
    }
    normals[i] = normals[i]! / length;
    normals[i + 1] = normals[i + 1]! / length;
    normals[i + 2] = normals[i + 2]! / length;
  }
  return normals;
}
