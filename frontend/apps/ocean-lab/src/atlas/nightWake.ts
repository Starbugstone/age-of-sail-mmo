import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { scheduleHash, type FrameContext, type WaveSampler } from '@aos/contracts';

const POINTS = 18;
const SPACING_M = 4.5;
const PATCHES = 520;
/** Wave heights refreshed a frame: a point of the trail is never more than six frames old. */
const HEIGHTS_A_FRAME = 3;

/** Warm water by month, January first: the plankton that lights needs it. */
const WARM = [0, 0, 0, 0, 0.35, 0.8, 1, 1, 1, 0.7, 0.2, 0];

/** 0–1: how brightly the sea lights when it is stirred. A warm month, a dark night, and one night in three. */
export function seaSparkle(utcMs: number, solarHour: number, precipitation: number): number {
  const night = solarHour >= 12 ? (solarHour - 20) / 1.2 : (4.6 - solarHour) / 0.8;
  if (night <= 0) return 0;
  const evening = Math.floor((utcMs - 43200000) / 86400000);
  if (scheduleHash(`sparkle/${evening}`) % 3 !== 0) return 0;
  return WARM[new Date(utcMs).getUTCMonth()]! * Math.min(1, night) * (1 - precipitation);
}

/** The cold light of plankton stirred by the hull: soft patches along the track she has cut, in one additive draw. */
export function createNightWake(scene: Scene, sampler: WaveSampler) {
  const mesh = new Mesh('night wake', scene);
  const positions: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < PATCHES; i++) {
    positions.push(-1, -1, i + 0.5, 1, -1, i + 0.5, 1, 1, i + 0.5, -1, 1, i + 0.5);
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
    'night wake',
    scene,
    {
      vertexSource: `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection; uniform vec3 eye; uniform vec4 trail[${POINTS}]; uniform vec2 hull; uniform float seconds,lead;
varying vec2 uv; varying float glow,spark;
float hash(float n){return fract(sin(n*37.217)*4387.132);}
void main(){
  float id=position.z,a=hash(id),b=hash(id+11.),c=hash(id+29.);
  // Patches stay where the hull left them: each keeps its place on the water while the track grows.
  float along=fract(a+lead)*${(POINTS - 1).toFixed(1)};
  int i=min(int(along),${POINTS - 2});
  vec4 here=trail[i],next=trail[i+1];
  float t=along-float(i),age=along/${(POINTS - 1).toFixed(1)};
  vec3 p=mix(here.xyz,next.xyz,t);
  vec2 way=normalize(here.xz-next.xz+vec2(1e-4,0.));
  float side=b<.5?-1.:1.;
  // Thickest close under the hull and along the two edges of the wake.
  float edge=mix(hull.y*.42,hull.y*.62+7.5*sqrt(age),smoothstep(0.,.25,age));
  float across=side*mix(edge*(.75+.5*c),edge*c,step(.62,hash(id+47.)));
  p.xz+=vec2(way.y,-way.x)*across;
  // Most are pinpricks; one in five is the faint cloud they shine in.
  spark=step(.2,hash(id+83.));
  float size=mix(mix(1.5,2.9,c),mix(.09,.3,c*c),spark)*(1.+.9*age);
  p.xz+=way*position.y*size*mix(2.2,1.3,spark)+vec2(way.y,-way.x)*position.x*size;
  float beat=.62+.38*sin(seconds*(1.1+2.3*a)+40.*b);
  glow=min(here.w,next.w)*beat*(1.-smoothstep(.35,1.,age))*smoothstep(0.,.04,fract(a+lead))*(.35+.65*hash(id+71.));
  uv=position.xy;
  gl_Position=viewProjection*vec4(p,1.);
  // The sea between two samples stands a little above or below this plane. The hull still hides it.
  vec4 nearer=viewProjection*vec4(p+normalize(eye-p)*4.,1.);
  gl_Position.z=nearer.z/nearer.w*gl_Position.w;
}`,
      fragmentSource: `precision highp float;
uniform float amount;
varying vec2 uv; varying float glow,spark;
void main(){
  float r=dot(uv,uv);
  if(r>=1.) discard;
  float soft=(1.-r)*(1.-r);
  gl_FragColor=vec4(mix(vec3(.012,.085,.105),vec3(.24,.80,.74),spark)*soft*glow*amount,1.);
}`,
    },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'eye', 'trail', 'hull', 'seconds', 'lead', 'amount'],
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  const trail = new Float32Array(4 * POINTS),
    hull = new Vector2();
  let laid = 0,
    refresh = 0;
  mat.onBindObservable.add(() => mat.getEffect().setFloatArray4('trail', trail));
  return {
    update(
      ctx: FrameContext,
      ship: { x: number; z: number; headingRad: number; speedMs: number; lengthM: number; beamM: number },
      amount: number,
    ) {
      const on = amount > 0.02;
      if (!on) {
        mesh.setEnabled(false);
        laid = 0;
        return;
      }
      const bow = 0.38 * ship.lengthM;
      const x = ship.x + Math.sin(ship.headingRad) * bow,
        z = ship.z + Math.cos(ship.headingRad) * bow;
      const light = Math.min(1, Math.max(0, (ship.speedMs - 0.4) / 2.4));
      const step = laid ? Math.hypot(x - trail[4]!, z - trail[6]!) : Infinity;
      if (!laid || step > 60) {
        // Start, or a jump: the track lies straight astern.
        for (let i = 0; i < POINTS; i++) {
          trail[4 * i] = x - Math.sin(ship.headingRad) * SPACING_M * i;
          trail[4 * i + 1] = 0;
          trail[4 * i + 2] = z - Math.cos(ship.headingRad) * SPACING_M * i;
          trail[4 * i + 3] = light;
        }
        laid = 1;
      } else if (step >= SPACING_M) {
        trail.copyWithin(4, 0, 4 * (POINTS - 1));
        laid++;
      }
      trail[0] = x;
      trail[2] = z;
      trail[3] = light;
      if (sampler.heightAt)
        for (let n = 0; n < HEIGHTS_A_FRAME; n++) {
          refresh = (refresh + 1) % POINTS;
          const o = 4 * refresh;
          trail[o + 1] = sampler.heightAt(trail[o]!, trail[o + 2]!, ctx.timeSec) + 0.06;
        }
      mesh.setEnabled(true);
      hull.set(ship.lengthM, ship.beamM);
      mat
        .setVector3('eye', ctx.camera.globalPosition)
        .setVector2('hull', hull)
        .setFloat('seconds', ctx.reducedMotion ? 0 : ctx.timeSec % 1000)
        .setFloat('lead', (laid % (POINTS - 1)) / (POINTS - 1))
        .setFloat('amount', amount);
    },
    dispose() {
      mesh.dispose(false, true);
    },
  };
}
