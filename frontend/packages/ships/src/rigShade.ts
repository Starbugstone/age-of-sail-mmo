import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vec3 } from '@aos/contracts';

/** build.py exports the flat outline of whatever throws shade, in ship metres. */
export interface RigPlan {
  readonly canvas: readonly { readonly joint: string; readonly corners: readonly Vec3[] }[];
  readonly masts: readonly { readonly foot: Vec3; readonly head: Vec3; readonly radius: number }[];
  readonly shrouds: readonly (readonly Vec3[])[];
}

/** A yard, gaff or stay. `angle` is how far its canvas is braced round, about the joint's own axis. */
export interface RigJoint {
  readonly name: string;
  readonly node: TransformNode;
  angle: number;
}

export const MAX_SHEETS = 12;
const MAX_PANES = MAX_SHEETS + 6;
const vector = ({ x, y, z }: Vec3) => new Vector3(x, y, z);

/** A direction or point carried round a fixed axis: still + cos · along + sin · across. */
class Turning {
  readonly now = new Vector3();
  private readonly still = new Vector3();
  private readonly along = new Vector3();
  private readonly across = new Vector3();

  constructor(at: Vector3, axis: Vector3, pivot = Vector3.ZeroReadOnly) {
    const arm = at.subtract(pivot);
    axis.scaleToRef(Vector3.Dot(arm, axis), this.still);
    arm.subtractToRef(this.still, this.along);
    Vector3.CrossToRef(axis, this.along, this.across);
    this.still.addInPlace(pivot);
  }

  turn(cos: number, sin: number) {
    this.now.copyFrom(this.still);
    this.along.scaleAndAddToRef(cos, this.now);
    this.across.scaleAndAddToRef(sin, this.now);
  }
}

interface Pane {
  joint?: RigJoint | undefined;
  upper: boolean;
  head: Turning;
  half: Turning;
  drop: Turning;
  /** Width of the foot against the head: 0 makes a triangle. */
  taper: number;
  halfM: number;
  dropM: number;
  /** Cloth within this distance of its own flat outline is the sheet itself. */
  clearM: number;
  dark: number;
}

function pane(corners: readonly Vec3[], clearM: number, dark: number, joint?: RigJoint, upper = false): Pane {
  const [a, b, c, d] = corners.map(vector) as [Vector3, Vector3, Vector3, Vector3 | undefined];
  const half = b.subtract(a).scaleInPlace(0.5);
  const head = Vector3.Center(a, b);
  const drop = (d ? Vector3.Center(c, d) : c).subtract(head);
  let axis = Vector3.Up(),
    pivot = Vector3.Zero();
  if (joint) {
    const rest = joint.node.computeWorldMatrix(true);
    axis = Vector3.TransformNormal(Vector3.Up(), rest).normalize();
    pivot = joint.node.getAbsolutePosition().clone();
  }
  return {
    joint,
    upper,
    head: new Turning(head, axis, pivot),
    half: new Turning(half, axis),
    drop: new Turning(drop, axis),
    taper: d ? Vector3.Distance(c, d) / (2 * half.length()) : 0,
    halfM: half.length(),
    dropM: drop.length(),
    clearM,
    dark,
  };
}

/** Depth of a full sail: sailmaker.py cuts square canvas far deeper than fore-and-aft. */
function camberM([a, b, c, d]: readonly Vec3[]) {
  const span = Vector3.Distance(vector(a!), vector(b!));
  return d && a!.y === b!.y ? Math.min(0.24 * span, 0.36 * (a!.y - c!.y)) : Math.min(1.75, 0.12 * span);
}

/**
 * Shade thrown by canvas, masts and shrouds, without a shadow map. Seen along the sun, each is a
 * flat pane, so three dot products in the fragment shader find where a ray would cross it.
 */
export class RigShade {
  /** Four vectors for each pane: height above it towards the sun, across, down, and its form. */
  readonly data = new Float32Array(16 * MAX_PANES);
  sheets = 0;
  fans = 0;
  private readonly canvas: Pane[];
  private readonly masts: Pane[];
  private readonly shrouds: Pane[];
  private readonly sun = new Vector3();
  private readonly inverse = new Matrix();
  private readonly normal = new Vector3();
  private readonly dual = new Vector3();
  private key?: DirectionalLight | undefined;

  /** Build while the root still stands at the origin, unturned. */
  constructor(
    private readonly root: TransformNode,
    plan: RigPlan,
    joints: readonly RigJoint[],
  ) {
    this.canvas = plan.canvas.map(({ joint, corners }) =>
      pane(
        corners,
        1.15 * camberM(corners),
        0.74,
        joints.find((j) => j.name === joint),
        joint.endsWith('Topgallant') || joint === 'Jib1',
      ),
    );
    this.masts = plan.masts.map(({ foot, head, radius }) => ({
      ...pane([head, { ...head, x: head.x + 1 }, foot], 4 * radius, 0.8),
      halfM: radius,
      taper: 1,
    }));
    this.shrouds = plan.shrouds.map((fan) => pane(fan, 0.5, 0.62));
  }

  update(gather: number, reef: number, detail: 'none' | 'sheets' | 'shrouds') {
    this.key ??= this.root.getScene().lights.find((light) => light instanceof DirectionalLight);
    this.sheets = this.fans = 0;
    if (!this.key || detail === 'none') return;
    const world = this.root.computeWorldMatrix(true);
    world.invertToRef(this.inverse);
    Vector3.TransformNormalToRef(this.key.direction, this.inverse, this.sun);
    this.sun.scaleInPlace(-1).normalize();
    if (this.sun.y < 0.03) return;

    for (const sheet of this.canvas) {
      const angle = sheet.joint?.angle ?? 0;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      sheet.head.turn(cos, sin);
      sheet.half.turn(cos, sin);
      sheet.drop.turn(cos, sin);
      const rolled = sheet.upper ? Math.max(gather, reef) : gather;
      this.lay(this.sheets++, sheet, 1 - 0.93 * rolled, world);
    }
    for (const mast of this.masts) {
      mast.head.turn(1, 0);
      mast.drop.turn(1, 0);
      // Face the stick to the sun: it throws the same strip from every side.
      Vector3.CrossToRef(mast.drop.now, this.sun, mast.half.now);
      mast.half.now.normalize().scaleInPlace(mast.halfM);
      this.lay(this.sheets++, mast, 1, world);
    }
    if (detail === 'sheets') return;
    for (const fan of this.shrouds) {
      fan.head.turn(1, 0);
      fan.half.turn(1, 0);
      fan.drop.turn(1, 0);
      this.lay(this.sheets + this.fans++, fan, 1, world);
    }
  }

  private lay(
    index: number,
    { head, half, drop, taper, halfM, dropM, clearM, dark }: Pane,
    shown: number,
    world: Matrix,
  ) {
    const { sun, normal, dual } = this;
    Vector3.CrossToRef(half.now, drop.now, normal);
    normal.normalize();
    let facing = Vector3.Dot(sun, normal);
    if (facing < 0) {
      normal.scaleInPlace(-1);
      facing = -facing;
    }
    // Even edge-on to the sun a drawing sail has some belly to throw shade.
    facing = Math.max(0.34, facing);
    const at = 16 * index;
    normal.scaleToRef(-1 / clearM, dual);
    this.write(at, dual, head.now, world);
    this.measure(at + 4, half.now, drop.now, 1, facing, head.now, world);
    this.measure(at + 8, drop.now, half.now, 1 / shown, facing, head.now, world);
    this.data[at + 12] = taper;
    this.data[at + 13] = 0.13 / halfM;
    this.data[at + 14] = 0.13 / (dropM * shown);
    this.data[at + 15] = dark;
  }

  /** How far along one edge of the pane, skew to the other, a ray towards the sun crosses it. */
  private measure(
    at: number,
    edge: Vector3,
    other: Vector3,
    scale: number,
    facing: number,
    head: Vector3,
    world: Matrix,
  ) {
    const { sun, normal, dual } = this;
    Vector3.CrossToRef(other, normal, dual);
    dual.scaleInPlace(scale / Vector3.Dot(edge, dual));
    normal.scaleAndAddToRef(-Vector3.Dot(sun, dual) / facing, dual);
    this.write(at, dual, head, world);
  }

  /** An affine function of the ship's own axes, turned to world axes about her origin. */
  private write(at: number, slope: Vector3, origin: Vector3, world: Matrix) {
    this.data[at + 3] = -Vector3.Dot(slope, origin);
    Vector3.TransformNormalToRef(slope, world, slope);
    this.data[at] = slope.x;
    this.data[at + 1] = slope.y;
    this.data[at + 2] = slope.z;
  }

  bind(buffer: UniformBuffer) {
    buffer.updateFloatArray('rigPanes', this.data);
    buffer.updateFloat2('rigCount', this.sheets, this.fans);
  }
}

export const rigShadeUniforms = {
  ubo: [
    { name: 'rigPanes', size: 4, type: 'vec4', arraySize: 4 * MAX_PANES },
    { name: 'rigCount', size: 2, type: 'vec2' },
  ],
  fragment: ` uniform vec4 rigPanes[${4 * MAX_PANES}]; uniform vec2 rigCount;`,
};

export const rigShade = `
float rigShade(vec3 fromShip) {
  vec4 at = vec4(fromShip, 1.);
  float light = 1.;
  int sheets = int(rigCount.x), all = sheets + int(rigCount.y);
  for (int i = 0; i < all; i++) {
    float lift = dot(rigPanes[4 * i], at);
    if (lift < .8) continue;
    float down = dot(rigPanes[4 * i + 2], at);
    if (down < -.2 || down > 1.2) continue;
    float across = dot(rigPanes[4 * i + 1], at);
    vec4 form = rigPanes[4 * i + 3];
    vec2 soft = form.yz * (1. + .16 * lift);
    float width = mix(1., form.x, down);
    float cover = smoothstep(-soft.x, soft.x, width - abs(across)) *
      smoothstep(-soft.y, soft.y, min(down, 1. - down)) * smoothstep(.8, 1.1, lift);
    if (i >= sheets) {
      // Five shrouds spread from the hounds, with ratlines rattled down across them.
      float lane = abs(fract(2. * across / max(.05, width) + .5) - .5) * width / (2. * form.y);
      float rung = abs(fract(18. * down) - .5) * .055 / form.z;
      float blur = .32 + .05 * lift;
      cover *= max(1. - smoothstep(.22, .22 + blur, lane), .6 * (1. - smoothstep(.12, .12 + blur, rung)));
    }
    light *= 1. - form.w * cover;
  }
  return light;
}`;
