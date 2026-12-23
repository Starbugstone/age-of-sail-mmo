import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { scheduleHash, type FrameContext, type Vec2 } from '@aos/contracts';

const BANKS = 7;
/** Cards standing one behind another in a bank, so it has depth as the ship passes. */
const LAYERS = 3;
const CELL_M = 1150;
const RANGE_M = 1900;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** 0–1: how much mist lies on the water. It gathers before sunrise in light airs and the sun burns it off. */
export function dawnMist(solarHour: number, windMs: number, precipitation: number): number {
  return (
    smooth(4.3, 5.6, solarHour) * (1 - smooth(7.2, 8.6, solarHour)) * (1 - smooth(4.5, 8, windMs)) * (1 - precipitation)
  );
}

/** Banks lie in the same place for every captain of the same morning. Some mornings have more than others. */
export function mistCells(pos: Vec2, utcSec: number, out: Float64Array): number {
  const day = Math.floor(utcSec / 86400);
  const cx = Math.floor(pos.x / CELL_M),
    cz = Math.floor(pos.z / CELL_M);
  let n = 0;
  for (let z = cz - 2; z <= cz + 2; z++)
    for (let x = cx - 2; x <= cx + 2 && n < out.length / 4; x++) {
      const h = scheduleHash(`mist/${day}/${x}/${z}`);
      if (h % 100 >= 55) continue;
      const bx = (x + 0.1 + ((h >>> 7) % 80) / 100) * CELL_M,
        bz = (z + 0.1 + ((h >>> 14) % 80) / 100) * CELL_M;
      if (Math.hypot(bx - pos.x, bz - pos.z) > RANGE_M) continue;
      out[4 * n] = bx;
      out[4 * n + 1] = bz;
      out[4 * n + 2] = 300 + ((h >>> 21) % 340);
      out[4 * n + 3] = (h >>> 5) % 97;
      n++;
    }
  return n;
}

/** Low banks of mist on the sea at first light, one draw of soft cards seen from far off. */
export function createFogBanks(scene: Scene) {
  const mesh = new Mesh('dawn mist', scene);
  const positions: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < BANKS * LAYERS; i++) {
    positions.push(-1, 0, i, 1, 0, i, 1, 1, i, -1, 1, i);
    const k = 4 * i;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  mesh.setEnabled(false);
  const mat = new ShaderMaterial(
    'dawn mist',
    scene,
    {
      vertexSource: `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection; uniform vec3 eye; uniform vec4 banks[${BANKS}];
varying vec2 at; varying float veil,seed;
void main(){
  float card=position.z+.5,layer=mod(floor(card),${LAYERS.toFixed(1)});
  vec4 bank=banks[int(card/${LAYERS.toFixed(1)})];
  vec2 away=bank.xy-eye.xz; float range=max(1.,length(away)); away/=range;
  range+=(layer-1.)*130.;
  float tall=(38.+.075*bank.z)*(1.+.3*layer);
  vec2 at0=eye.xz+away*range+vec2(away.y,-away.x)*(position.x+.3*sin(bank.w+layer*2.4))*bank.z;
  vec3 p=vec3(at0.x,position.y*tall-3.,at0.y);
  at=vec2(position.x,position.y); seed=bank.w+layer*19.;
  // It thins away as the ship comes up to it, so no card is ever sailed through.
  veil=smoothstep(170.,480.,range)*(1.-smoothstep(1350.,${RANGE_M}.,range))*step(1.,bank.z);
  gl_Position=viewProjection*vec4(p,1.);
}`,
      fragmentSource: `precision highp float;
uniform vec3 color; uniform float amount,drift;
varying vec2 at; varying float veil,seed;
float hash(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*4375.85);}
float noise(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
void main(){
  vec2 p=vec2(at.x*3.1+seed+drift,at.y*1.4+seed);
  float wisp=.62*noise(p)+.38*noise(p*vec2(2.7,2.1)+7.);
  float top=.30+.62*wisp;
  float body=(1.-smoothstep(top*.35,top,at.y))*smoothstep(0.,.10,at.y);
  float ends=1.-smoothstep(.35,1.,abs(at.x)+.25*(wisp-.5));
  gl_FragColor=vec4(color,body*ends*veil*amount*.55);
}`,
    },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'eye', 'banks', 'color', 'amount', 'drift'],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  const cells = new Float64Array(4 * BANKS),
    banks = new Float32Array(4 * BANKS),
    color = new Vector3(),
    laid = new Vector2(Infinity, Infinity);
  let count = 0;
  mat.onBindObservable.add(() => mat.getEffect().setFloatArray4('banks', banks));
  return {
    update(ctx: FrameContext, pos: Vec2, origin: Vec2, utcSec: number, amount: number) {
      mesh.setEnabled(amount > 0.02);
      if (amount <= 0.02) return;
      if (Math.hypot(pos.x - laid.x, pos.z - laid.y) > 120) {
        laid.set(pos.x, pos.z);
        count = mistCells(pos, utcSec, cells);
      }
      for (let i = 0; i < BANKS; i++) {
        const o = 4 * i;
        banks[o] = cells[o]! - origin.x;
        banks[o + 1] = cells[o + 1]! - origin.z;
        banks[o + 2] = i < count ? cells[o + 2]! : 0;
        banks[o + 3] = cells[o + 3]!;
      }
      // The air at the horizon as it is seen, a little nearer to white.
      const { r, g, b } = scene.clearColor;
      color.set(r, g, b);
      if (ctx.whiteLight) Vector3.LerpToRef(color, ctx.whiteLight, 0.22, color);
      mat
        .setVector3('eye', ctx.camera.globalPosition)
        .setVector3('color', color)
        .setFloat('amount', amount)
        .setFloat('drift', ctx.reducedMotion ? 0 : (ctx.timeSec % 4000) * 0.006);
    },
    dispose() {
      mesh.dispose(false, true);
    },
  };
}
