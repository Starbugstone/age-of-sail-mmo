import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext } from '@aos/contracts';
import { surfaceEffectGLSL, surfaceUniforms } from './surfaceEffects';
import { HATCH_GRID, type SurfaceWind } from './windVisuals';

export function createWindAssist(scene: Scene) {
  const mesh = new Mesh('Chart wind hatches', scene);
  const geo = new VertexData();
  geo.positions = [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1];
  geo.indices = [0, 1, 2, 0, 2, 3];
  geo.applyToMesh(mesh);
  const matrices = new Float32Array(HATCH_GRID ** 2 * 16);
  // One quad per jittered chart cell. The vertex shader wraps the fixed tile around the ship.
  let seed = 193;
  const jitter = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296 - 0.5) * 15;
  };
  for (let i = 0; i < HATCH_GRID ** 2; i++) {
    const k = i * 16;
    matrices[k] = matrices[k + 5] = matrices[k + 10] = matrices[k + 15] = 1;
    matrices[k + 12] = (i % HATCH_GRID) * 24 + jitter();
    matrices[k + 14] = Math.floor(i / HATCH_GRID) * 24 + jitter();
  }
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  const mat = new ShaderMaterial(
    'Wind chart ink',
    scene,
    {
      vertexSource: `precision highp float; attribute vec3 position;
    #include<instancesDeclaration>
    uniform mat4 viewProjection; uniform vec3 focus,eye; uniform vec2 wind,drift; uniform float strength;
    varying vec2 uv; varying float opacity,farInk;
    ${surfaceEffectGLSL}
    void main(){
      float rangeM=distance(eye,focus);
      // Widen the same 12×12 tile as the strokes grow, preserving room between arrowheads.
      float spacing=clamp(rangeM/135.,1.,5.);
      float span=${HATCH_GRID * 24}.*spacing;
      vec2 seed=vec2(0.);
      #ifdef INSTANCES
      seed=world3.xz;
      #endif
      vec2 local=mod(seed*spacing+drift-focus.xz+span*.5,span)-span*.5;
      float radius=length(local);
      opacity=(1.-smoothstep(span*.32,span*.48,radius))*smoothstep(8.,20.,radius);
      float size=clamp(.0135*rangeM,1.,9.5);
      farInk=smoothstep(135.,600.,rangeM);
      uv=position.xz;
      vec2 p=focus.xz+local+size*(wind*uv.x*3.4+vec2(-wind.y,wind.x)*uv.y*1.35);
      float depth,ridge;
      vec3 s=waterPoint(p,depth,ridge);
      opacity*=smoothstep(.15,1.,depth)*strength;
      // A longer quad spans more wave crests. Give it a little clearance at tactical zoom.
      s.y+=mix(.14,.55,farInk);
      gl_Position=viewProjection*vec4(s,1.);
    }`,
      fragmentSource: `precision highp float; varying vec2 uv; varying float opacity,farInk;
    float segment(vec2 p,vec2 a,vec2 b){
      vec2 v=b-a;return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));
    }
    void main(){
      vec2 p=uv*vec2(2.5,1.);
      float d=min(segment(p,vec2(-2.2,0.),vec2(2.,0.)),segment(vec2(p.x,abs(p.y)),vec2(2.,0.),vec2(.80,.68)));
      float aa=max(.04,fwidth(d));
      float ink=1.-smoothstep(.08,.08+aa,d);
      float edge=mix(.17,.22,farInk);
      float rim=1.-smoothstep(edge,edge+aa,d);
      // Chart ink laid on the sea: legible, but quieter than the ship, wake and waypoint chevrons.
      vec2 alpha=mix(vec2(.34,.72),vec2(.59,.76),farInk);
      gl_FragColor=vec4(mix(vec3(.82,.78,.62),vec3(.055,.15,.18),ink),opacity*rim*mix(alpha.x,alpha.y,ink));
    }`,
    },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'focus', 'eye', 'wind', 'drift', 'strength', ...surfaceUniforms],
      samplers: ['phaseMap', 'shoreMap'],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.setEnabled(false);
  return {
    mat,
    update(ctx: FrameContext, wind: SurfaceWind, on: boolean) {
      mesh.setEnabled(on);
      if (on)
        mat
          .setVector3('focus', ctx.focus)
          .setVector3('eye', ctx.camera.position)
          .setVector2('wind', wind.down)
          // Static hatches (reduced motion) are the only moving-air cue left, so they print darker.
          .setFloat('strength', ctx.reducedMotion ? 1.3 : 1)
          .setVector2('drift', wind.hatchOffset);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
