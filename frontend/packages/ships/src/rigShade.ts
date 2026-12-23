import { Constants } from '@babylonjs/core/Engines/constants';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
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

const VEIL_TEXELS = 512;
// Room round each outline for its soft edge, in half widths across and lengths down.
const CORNERS = [
  [-1.3, -0.4],
  [1.3, -0.4],
  [1.3, 1.4],
  [-1.3, 1.4],
] as const;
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
    this.turn(1, 0);
  }

  turn(cos: number, sin: number) {
    this.now.copyFrom(this.still);
    this.along.scaleAndAddToRef(cos, this.now);
    this.across.scaleAndAddToRef(sin, this.now);
  }
}

/** Colour channel of the veil: canvas of the foremast, of the mainmast, and all that only the hull can lie under. */
const FORE = 0,
  MAIN = 1,
  REST = 2;

interface Pane {
  readonly joint?: RigJoint | undefined;
  readonly upper: boolean;
  readonly channel: number;
  readonly fan: boolean;
  readonly head: Turning;
  readonly half: Turning;
  readonly drop: Turning;
  /** Width of the foot against the head: 0 makes a triangle. */
  readonly taper: number;
  readonly dark: number;
}

function pane(corners: readonly Vec3[], dark: number, joint?: RigJoint, fan = false): Pane {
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
  const name = joint?.name ?? '';
  return {
    joint,
    upper: name.endsWith('Topgallant') || name === 'Jib1',
    channel: /^(Lateen)?Fore/.test(name) ? FORE : /^(Main|LateenYard)/.test(name) ? MAIN : REST,
    fan,
    head: new Turning(head, axis, pivot),
    half: new Turning(half, axis),
    drop: new Turning(drop, axis),
    taper: d ? Vector3.Distance(c, d) / (2 * half.length()) : 0,
    dark,
  };
}

/** Depth of a full sail: sailmaker.py cuts square canvas far deeper than fore-and-aft. */
function camberM([a, b, c, d]: readonly Vec3[]) {
  const span = Vector3.Distance(vector(a!), vector(b!));
  return d && a!.y === b!.y ? Math.min(0.24 * span, 0.36 * (a!.y - c!.y)) : Math.min(1.75, 0.12 * span);
}

/**
 * Shade thrown by canvas, masts and shrouds, without a shadow map. Once a frame their flat outlines
 * are drawn, as the sun sees them, into a small veil that the ship's shaders look up once per pixel.
 */
export class RigShade {
  /** Four planes over world axes from the ship's origin: across and down the veil, then behind each mast's canvas. */
  readonly data = new Float32Array(16);
  private readonly panes: Pane[];
  private readonly radius: number;
  private readonly centre: Vector3;
  private readonly clear = [1, 1];
  private readonly sun = new Vector3();
  private readonly inverse = new Matrix();
  private readonly across = new Vector3();
  private readonly down = new Vector3();
  private readonly normal = new Vector3();
  private readonly half = new Vector3();
  private readonly drop = new Vector3();
  private readonly corner = new Vector3();
  private readonly blank: RawTexture;
  private veil?: ReturnType<typeof createVeil> | undefined;
  private key?: DirectionalLight | undefined;
  private shown = false;

  /** Build while the root still stands at the origin, unturned. */
  constructor(
    private readonly root: TransformNode,
    plan: RigPlan,
    joints: readonly RigJoint[],
  ) {
    const canvas = plan.canvas.map(({ joint, corners }) => {
      const sheet = pane(
        corners,
        0.74,
        joints.find((j) => j.name === joint),
      );
      if (sheet.channel !== REST)
        this.clear[sheet.channel] = Math.max(this.clear[sheet.channel]!, 1.15 * camberM(corners));
      return sheet;
    });
    const masts = plan.masts.map(({ foot, head, radius }) => ({
      ...pane([head, { ...head, x: head.x + 2 * radius }, foot], 0.8),
      taper: 1,
    }));
    this.panes = [...canvas, ...masts, ...plan.shrouds.map((fan) => pane(fan, 0.62, undefined, true))];
    const points = [
      ...plan.canvas.flatMap(({ corners }) => corners),
      ...plan.masts.flatMap(({ foot, head }) => [foot, head]),
      ...plan.shrouds.flat(),
    ].map(vector);
    const low = points.reduce((a, b) => Vector3.Minimize(a, b)),
      high = points.reduce((a, b) => Vector3.Maximize(a, b));
    this.centre = Vector3.Center(low, high);
    this.radius = 1.04 * Math.max(...points.map((p) => Vector3.Distance(p, this.centre)));
    this.blank = RawTexture.CreateRGBATexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      root.getScene(),
      false,
      false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    );
  }

  update(gather: number, reef: number, shown: boolean) {
    this.key ??= this.root.getScene().lights.find((light) => light instanceof DirectionalLight);
    this.shown = false;
    if (shown && this.key) {
      const world = this.root.computeWorldMatrix(true);
      world.invertToRef(this.inverse);
      Vector3.TransformNormalToRef(this.key.direction, this.inverse, this.sun);
      this.sun.scaleInPlace(-1).normalize();
      this.shown = this.sun.y > 0.03;
      if (this.shown) this.draw(gather, reef, world);
    }
    if (this.veil) this.veil.target.refreshRate = Number(this.shown);
  }

  private draw(gather: number, reef: number, world: Matrix) {
    const { sun, across, down, normal, half, drop, corner, centre } = this;
    const { positions, forms, mesh } = (this.veil ??= createVeil(this.root, this.panes));
    Vector3.CrossToRef(Math.abs(sun.y) < 0.99 ? Vector3.UpReadOnly : Vector3.RightReadOnly, sun, across);
    across.normalize();
    Vector3.CrossToRef(sun, across, down);
    this.write(0, across, 0.5 / this.radius, centre, 0.5, world);
    this.write(4, down, 0.5 / this.radius, centre, 0.5, world);

    const behind = [false, false];
    this.panes.forEach((pane, i) => {
      const angle = pane.joint?.angle ?? 0;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      for (const part of [pane.head, pane.half, pane.drop]) part.turn(cos, sin);
      const rolled = pane.joint ? (pane.upper ? Math.max(gather, reef) : gather) : 0;
      const head = pane.head.now;
      half.copyFrom(pane.half.now);
      pane.drop.now.scaleToRef(1 - 0.93 * rolled, drop);
      if (!pane.joint && !pane.fan) {
        // Face the stick to the sun: it throws the same strip from every side.
        const radius = half.length();
        Vector3.CrossToRef(drop, sun, half);
        half.normalize().scaleInPlace(radius);
      } else {
        Vector3.CrossToRef(half, drop, normal);
        normal.normalize();
        const facing = Vector3.Dot(sun, normal);
        if (pane.channel !== REST && !behind[pane.channel]) {
          behind[pane.channel] = true;
          this.write(8 + 4 * pane.channel, normal, -Math.sign(facing) / this.clear[pane.channel]!, head, 0, world);
        }
        // Even edge-on to the sun a drawing sail has some belly to throw shade.
        const belly = 0.34 * Math.max(0, 1 - 2 * Math.abs(facing)) * half.length();
        normal.scaleAndAddToRef(belly, half);
      }
      const far = Math.max(0, head.y + 0.5 * drop.y) / Math.max(0.25, sun.y);
      const soft = 0.13 + 0.0085 * far;
      for (let k = 0; k < 4; k++) {
        const at = 4 * i + k;
        corner.copyFrom(head).subtractInPlace(centre);
        half.scaleAndAddToRef(CORNERS[k]![0] * Math.max(1, pane.taper), corner);
        drop.scaleAndAddToRef(CORNERS[k]![1], corner);
        positions[3 * at] = Vector3.Dot(corner, across) / this.radius;
        positions[3 * at + 1] = Vector3.Dot(corner, down) / this.radius;
        forms[4 * at] = pane.taper;
        forms[4 * at + 1] = soft / half.length();
        forms[4 * at + 2] = soft / drop.length();
        forms[4 * at + 3] = pane.dark;
      }
    });
    mesh.getVertexBuffer(VertexBuffer.PositionKind)!.update(positions);
    mesh.getVertexBuffer(VertexBuffer.TangentKind)!.update(forms);
  }

  /** A plane over world axes from the ship's origin, given its slope and one point in ship metres. */
  private write(at: number, slope: Vector3, scale: number, through: Vector3, value: number, world: Matrix) {
    this.data[at + 3] = value - scale * Vector3.Dot(slope, through);
    Vector3.TransformNormalToRef(slope, world, this.corner);
    this.data[at] = scale * this.corner.x;
    this.data[at + 1] = scale * this.corner.y;
    this.data[at + 2] = scale * this.corner.z;
  }

  bind(buffer: UniformBuffer) {
    buffer.updateFloatArray('rigPlanes', this.data);
    buffer.setTexture('rigVeil', this.shown ? this.veil!.target : this.blank);
  }

  dispose() {
    this.blank.dispose();
    this.veil?.dispose();
  }
}

function createVeil(root: TransformNode, panes: readonly Pane[]) {
  const scene = root.getScene();
  const positions = new Float32Array(12 * panes.length);
  const forms = new Float32Array(16 * panes.length);
  const mesh = new Mesh('rig veil', scene);
  // The veil's own pass draws it. The sea never does.
  scene.removeMesh(mesh);
  mesh.setVerticesData(VertexBuffer.PositionKind, positions, true);
  mesh.setVerticesData(VertexBuffer.TangentKind, forms, true);
  mesh.setVerticesData(
    VertexBuffer.UVKind,
    panes.flatMap(({ taper }) => CORNERS.flatMap(([across, down]) => [across * Math.max(1, taper), down])),
  );
  mesh.setVerticesData(
    VertexBuffer.UV2Kind,
    panes.flatMap(({ channel, fan }) => CORNERS.flatMap(() => [channel, Number(fan)])),
  );
  mesh.setIndices(panes.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k)));
  const material = new ShaderMaterial(
    mesh.name,
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      attribute vec4 tangent;
      attribute vec2 uv, uv2;
      varying vec4 form;
      varying vec2 at, kind;
      void main() {
        form = tangent;
        at = uv;
        kind = uv2;
        gl_Position = vec4(position, 1.);
      }`,
      fragmentSource: `precision highp float;
      varying vec4 form;
      varying vec2 at, kind;
      void main() {
        float width = mix(1., form.x, at.y);
        float cover = smoothstep(-form.y, form.y, width - abs(at.x)) * smoothstep(-form.z, form.z, min(at.y, 1. - at.y));
        if (kind.y > .5) {
          // Five shrouds spread from the hounds, with ratlines rattled down across them.
          float lane = abs(fract(2. * at.x / max(.05, width) + .5) - .5) * width / (2. * form.y);
          float rung = abs(fract(18. * at.y) - .5) * .055 / form.z;
          cover *= max(1. - smoothstep(.22, .66, lane), .6 * (1. - smoothstep(.12, .56, rung)));
        }
        vec3 channel = 1. - min(vec3(1.), abs(kind.x - vec3(0., 1., 2.)));
        gl_FragColor = vec4(1. - form.w * cover * channel, 1.);
      }`,
    },
    { attributes: ['position', 'tangent', 'uv', 'uv2'], uniforms: [], needAlphaBlending: true },
  );
  material.alphaMode = Constants.ALPHA_MULTIPLY;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  const target = new RenderTargetTexture(mesh.name, VEIL_TEXELS, scene, {
    generateMipMaps: false,
    generateDepthBuffer: false,
  });
  target.clearColor = new Color4(1, 1, 1, 1);
  target.wrapU = target.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  target.ignoreCameraViewport = true;
  target.renderParticles = false;
  target.renderSprites = false;
  target.renderList = [mesh];
  scene.customRenderTargets.push(target);
  return {
    mesh,
    target,
    positions,
    forms,
    dispose() {
      scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(target), 1);
      target.dispose();
      mesh.dispose(false, true);
    },
  };
}

export const rigShadeUniforms = {
  ubo: [{ name: 'rigPlanes', size: 4, type: 'vec4', arraySize: 4 }],
  fragment: ' uniform vec4 rigPlanes[4];',
};

export const rigShade = `
uniform sampler2D rigVeil;
#ifdef RIGGED
// Of the canvas aloft, only what is behind a mast's sails lies in their shade.
float rigShade(vec3 fromShip) {
  vec4 at = vec4(fromShip, 1.);
  vec2 veil = texture2D(rigVeil, vec2(dot(rigPlanes[0], at), dot(rigPlanes[1], at))).rg;
  veil = mix(vec2(1.), veil, clamp(4. * vec2(dot(rigPlanes[2], at), dot(rigPlanes[3], at)) - 3.4, 0., 1.));
  return veil.x * veil.y;
}
#else
// Below the rail every sail stands between the deck and the sun.
float rigShade(vec3 fromShip) {
  vec4 at = vec4(fromShip, 1.);
  vec3 veil = texture2D(rigVeil, vec2(dot(rigPlanes[0], at), dot(rigPlanes[1], at))).rgb;
  return mix(veil.x * veil.y * veil.z, 1., clamp(.7 * vLoft.y - 4.2, 0., 1.));
}
#endif`;
