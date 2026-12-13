import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { figureUVs } from './finish';

export type Binding = number | [a: number, b: number, fraction: number];
type Skin = Binding | ((x: number, y: number, z: number) => Binding);
type Section = [height: number, width: number, depth: number, z?: number, x?: number, value?: number];
type Point = [x: number, y: number, z: number, value?: number, tint?: string];

// Keep coordinates at full precision until both the cloth projection and the
// normals have been computed. Everything else goes straight into its final buffer.
class Outfit {
  readonly positions: number[] = [];
  readonly colors: Float32Array;
  readonly joints: Float32Array;
  readonly weights: Float32Array;
  readonly indices: Uint16Array;
  private next = 0;
  private palette = new Map<string, Color3>();

  constructor(vertices: number, indices: number) {
    this.colors = new Float32Array(vertices * 4);
    this.joints = new Float32Array(vertices * 4);
    this.weights = new Float32Array(vertices * 4);
    this.indices = new Uint16Array(indices);
  }

  color(tint: string) {
    let c = this.palette.get(tint);
    if (!c) {
      c = Color3.FromHexString(tint);
      this.palette.set(tint, c);
    }
    return c;
  }

  vertex(x: number, y: number, z: number, c: Color3, shade: number, skin: Skin) {
    const k = (this.positions.length / 3) * 4;
    this.positions.push(x, y, z);
    this.colors[k] = c.r * shade;
    this.colors[k + 1] = c.g * shade;
    this.colors[k + 2] = c.b * shade;
    this.colors[k + 3] = 1;
    const binding = typeof skin === 'function' ? skin(x, y, z) : skin;
    if (typeof binding === 'number') {
      this.joints[k] = binding;
      this.weights[k] = 1;
    } else {
      this.joints[k] = binding[0];
      this.joints[k + 1] = binding[1];
      this.weights[k] = 1 - binding[2];
      this.weights[k + 1] = binding[2];
    }
  }

  triangle(a: number, b: number, c: number) {
    this.indices[this.next++] = a;
    this.indices[this.next++] = b;
    this.indices[this.next++] = c;
  }

  grid(start: number, rows: number, steps: number, stride: number) {
    for (let r = 0; r + 1 < rows; r++) {
      for (let i = 0; i < steps; i++) {
        const a = start + stride * r + i;
        const b = i + 1 === stride ? a + 1 - stride : a + 1;
        this.triangle(a, a + stride, b);
        this.triangle(b, a + stride, b + stride);
      }
    }
  }
}

/** Record the panels first so each packed attribute can be allocated exactly once.
 * Increasing angle runs from the front towards +X. */
export class FigureMesh {
  private vertices = 0;
  private indices = 0;
  private pieces: ((out: Outfit) => void)[] = [];

  private panel(rows: number, steps: number, closed: boolean, draw: (out: Outfit, stride: number) => void) {
    const start = this.vertices;
    const stride = closed ? steps : steps + 1;
    this.vertices += rows * stride;
    this.indices += (rows - 1) * steps * 6;
    this.pieces.push((out) => {
      draw(out, stride);
      out.grid(start, rows, steps, stride);
    });
  }

  surface(
    color: string,
    skin: Skin,
    rows: number,
    steps: number,
    point: (row: number, u: number) => Point,
    closed = false,
  ) {
    this.panel(rows, steps, closed, (out, stride) => {
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < stride; i++) {
          const [x, y, z, shade = 1, tint = color] = point(r, i / steps);
          out.vertex(x, y, z, out.color(tint), shade, skin);
        }
      }
    });
  }

  /** Sections use half-width and half-depth. Bias the pigment into the troughs of the pleats. */
  cut(color: string, skin: Skin, sections: Section[], steps = 14, pleat = 0) {
    this.panel(sections.length, steps, true, (out) => {
      const c = out.color(color);
      for (const [y, w, d, z = 0, x = 0, shade = 1] of sections) {
        for (let i = 0; i < steps; i++) {
          const angle = 2 * Math.PI * (i / steps);
          const crease = pleat ? pleat * (Math.cos(5 * angle + y * 9) + 0.6 * Math.sin(3 * angle - y * 15)) : 0;
          out.vertex(
            x + w * Math.sin(angle) * (1 + crease),
            y + crease * 0.08,
            z + d * Math.cos(angle) * (1 + crease),
            c,
            shade * (1 + crease * 2.7),
            skin,
          );
        }
      }
    });
  }

  /** Small domed buttons and knots close around a single vertex at each pole. */
  button(color: string, joint: Binding, x: number, y: number, z: number, w: number, h: number, d: number) {
    const start = this.vertices;
    const lower = 0.68,
      upper = 1.08;
    this.cut(
      color,
      joint,
      [
        [y - h * 0.68, w * 0.69, d * 0.69, z, x, lower],
        [y, w, d, z, x, 0.99],
        [y + h * 0.68, w * 0.69, d * 0.69, z, x, upper],
      ],
      8,
    );
    this.vertices += 2;
    this.indices += 2 * 8 * 3;
    this.pieces.push((out) => {
      for (const s of [-1, 1]) {
        const pole = out.positions.length / 3;
        const edge = start + (s < 0 ? 0 : 16);
        out.vertex(x, y + h * s, z, out.color(color), s < 0 ? lower : upper, joint);
        for (let j = 0; j < 8; j++) {
          const a = edge + j,
            b = edge + ((j + 1) % 8);
          if (s < 0) out.triangle(pole, a, b);
          else out.triangle(pole, b, a);
        }
      }
    });
  }

  dress(face: VertexData, head: number, chin: number, forward: number) {
    const count = this.vertices + face.positions!.length / 3;
    const out = new Outfit(count, this.indices + face.indices!.length);
    for (const piece of this.pieces) piece(out);
    const normals = new Float32Array(count * 3);
    const offset = this.vertices * 3;
    VertexData.ComputeNormals(out.positions, out.indices.subarray(0, this.indices), normals.subarray(0, offset));
    normals.set(face.normals!, offset);
    for (let i = 0, j = this.vertices * 4; i < face.positions!.length; i += 3, j += 4) {
      out.positions.push(face.positions![i]!, chin + face.positions![i + 1]!, forward + face.positions![i + 2]!);
      out.joints[j] = head;
      out.weights[j] = 1;
    }
    out.colors.set(face.colors!, this.vertices * 4);
    for (let i = 0; i < face.indices!.length; i++) out.indices[this.indices + i] = this.vertices + face.indices![i]!;
    const data = new VertexData();
    data.positions = new Float32Array(out.positions);
    data.uvs = figureUVs(out.positions, 'twill', offset);
    data.indices = out.indices;
    data.colors = out.colors;
    data.normals = normals;
    data.matricesIndices = out.joints;
    data.matricesWeights = out.weights;
    return data;
  }
}
