import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, Vec3, WakeSource } from '@aos/contracts';

import { spumeGLSL } from './waterShader';
import { waterline } from './wakeGeometry';
import { surfaceEffectGLSL, surfaceUniforms } from './surfaceEffects';
import { windBudget, type SurfaceWind } from './windVisuals';

function dropletMesh(scene: Scene, name: string, count: number) {
  const mesh = new Mesh(name, scene);
  const pos: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < count; i++) {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      pos.push(x!, y!, i + 0.5);
    const k = 4 * i;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const geo = new VertexData();
  geo.positions = pos;
  geo.indices = indices;
  geo.applyToMesh(mesh);
  // A capped draw covers only part of the index buffer; Babylon sorts that submesh by its own bounds.
  const batch = mesh.subMeshes[0]!;
  batch.setBoundingInfo(mesh.getBoundingInfo());
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  return mesh;
}

const dropletFragment = `precision highp float; varying vec2 uv; varying float alpha;
      uniform float light;void main(){gl_FragColor=vec4(vec3(.69,.78,.82)*light,alpha*max(0.,1.-dot(uv,uv)));}`;

/** Fixed transparent quads. Rain wraps in a world-space volume about the observer, bow droplets
 * follow a short ballistic arc. The seed and birth phase are vertex attributes. */
export function createParticles(scene: Scene, kind: 'rain' | 'spray' | 'crest', source?: WakeSource) {
  const pool = kind === 'spray' ? 'bow' : kind;
  const count = windBudget.high[pool];
  const mesh = dropletMesh(scene, kind, count);
  const batch = mesh.subMeshes[0]!;
  const mat = new ShaderMaterial(
    kind,
    scene,
    {
      vertexSource: `precision highp float; attribute vec3 position;
    uniform mat4 viewProjection; uniform vec3 eye,emitter; uniform vec2 direction,wind;
    uniform float seconds,amount,density,width,windSpeed;
    uniform vec2 airOffset;
    ${kind === 'crest' ? surfaceEffectGLSL : ''}
    varying vec2 uv; varying float alpha;
    float hash(float n){return fract(sin(n*37.217)*4387.132);}
    void main(){float id=position.z; uv=position.xy; vec3 p;
    ${
      kind === 'rain'
        ? `
    vec3 travel=vec3(wind.x*windSpeed*.42,-21.,wind.y*windSpeed*.42);
    p=vec3(hash(id),hash(id+17.),hash(id+49.))*42.+vec3(airOffset.x,-21.*seconds,airOffset.y);
    p=eye+mod(p-eye+21.,42.)-21.;
    vec3 right=normalize(cross(normalize(eye-p),normalize(travel)));
    p+=right*uv.x*.028+travel*uv.y*.023;
    float dist=length(p-eye);
    alpha=.34*smoothstep(2.5,6.,dist)*(1.-smoothstep(16.,21.,dist));`
        : kind === 'crest'
          ? `
    // Four droplets share a world-space source; only breaking crests emit.
    float site=floor(id*.25);
    vec2 local=mod(vec2(hash(site+12.),hash(site+23.))*148.-emitter.xz+74.,148.)-74.;
    vec2 origin=emitter.xz+local;
    float depth,ridge;
    p=waterPoint(origin,depth,ridge);
    float t=fract(seconds*1.35+hash(id+21.));
    p.xz+=wind*(.26*windSpeed*t+hash(id)) + vec2(wind.y,-wind.x)*(hash(id+3.)-.5)*1.6;
    p.y+=.12+(1.-t)*t*(2.+hash(id+9.)*3.);
    vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
    p+=right*uv.x*.38+vec3(0.,uv.y*.32,0.);
    alpha=(1.-t*t)*smoothstep(.045,.15,ridge)*smoothstep(.4,2.,depth)*(1.-smoothstep(54.,73.,length(local)))*.68;`
          : `
    float t=fract(seconds*(1.1+.44*hash(id))+hash(id+21.));
    float side=hash(id+52.)>.5?1.:-1.;
    vec2 across=vec2(direction.y,-direction.x)*side;
    float seed=hash(id+5.);
    float lift=(.24+.76*amount)*(.9+2.6*hash(id+3.));
    float throwM=(.55+1.6*amount)*(.6+seed);
    p=emitter;
    p.xz+=across*(width*(.12+.10*seed)+throwM*t);
    p.xz-=direction*(.2+hash(id+16.)*1.7+t*(1.3+2.5*seed));
    p.xz+=wind*(windSpeed*.18*t*t);
    p.y+=.08+4.*lift*t*(1.-t);
    vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
    float radius=mix(.12+.045*seed,.205+.075*seed,step(.70,hash(id+81.)))*(1.+.32*t);
    p+=right*uv.x*radius+vec3(0.,uv.y*radius*(1.8-.65*t),0.);
    alpha=(1.-t*t)*(.36+.20*seed);`
    }
    alpha*=smoothstep(id/${count}.0-.04,id/${count}.0,density);
    gl_Position=viewProjection*vec4(p,1.);}`,
      fragmentSource:
        kind !== 'rain'
          ? `precision highp float;
        varying vec2 uv; varying float alpha; uniform vec3 airLight;
        ${spumeGLSL}
        void main(){float fade=1.-smoothstep(.05,1.,dot(uv,uv));
          gl_FragColor=vec4(spumeLight(airLight.x,airLight.y,airLight.z),alpha*fade);}`
          : dropletFragment,
    },
    {
      attributes: ['position'],
      uniforms: [
        'viewProjection',
        'seconds',
        'eye',
        'emitter',
        'direction',
        'width',
        'amount',
        'density',
        ...(kind === 'rain' ? ['light'] : ['airLight']),
        'wind',
        'windSpeed',
        'airOffset',
        ...(kind === 'crest' ? surfaceUniforms : []),
      ],
      samplers: kind === 'crest' ? ['phaseMap', 'shoreMap'] : [],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  const emitter = new Vector3(),
    dir = { x: 0, y: 0 };
  return {
    mat,
    update(
      ctx: FrameContext,
      budget: number,
      amount: number,
      wind: SurfaceWind,
      windSpeed: number,
      waterHeight: number,
      light: number,
    ) {
      const on = !ctx.reducedMotion && amount > 0.02 && budget > 0;
      mesh.setEnabled(on);
      if (!on) return;
      batch.indexCount = budget * 6;
      emitter.copyFrom(ctx.focus);
      if (source) {
        const p = source.position(),
          h = source.headingRad();
        dir.x = Math.sin(h);
        dir.y = Math.cos(h);
        emitter.set(
          p.x + dir.x * source.lengthM * waterline.bow,
          waterHeight,
          p.z + dir.y * source.lengthM * waterline.bow,
        );
      }
      mat
        .setVector3('eye', ctx.camera.position)
        .setVector3('emitter', emitter)
        .setVector2('direction', dir)
        .setVector2('wind', wind.down)
        .setFloat('windSpeed', windSpeed)
        .setVector2('airOffset', wind.patchOffset)
        .setFloat('seconds', kind === 'rain' ? ctx.timeSec % 2 : ctx.timeSec)
        .setFloat('amount', amount)
        .setFloat('density', (amount * budget) / count)
        .setFloat('width', source?.beamM ?? 1);
      if (kind === 'rain') mat.setFloat('light', light);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}

/** One indexed spray draw shared by the impact crown and water running off the iron. */
export function createAnchorSpray(scene: Scene) {
  const mesh = dropletMesh(scene, 'anchor spray', 32);
  const mat = new ShaderMaterial(
    'anchor droplets',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 viewProjection;
      uniform vec3 emitter, eye;
      uniform float seconds, drip, scale;
      varying vec2 uv; varying float alpha;
      float hash(float n){return fract(sin(n*37.217)*4387.132);}
      void main(){
        float id=position.z, a=id*2.39996, seed=hash(id);
        float t=seconds-.08*seed;
        vec2 radial=vec2(cos(a),sin(a));
        vec3 p=emitter;
        if(drip>.5){
          t=fract(seconds*1.7+seed)*.52;
          p.xz+=radial*(.12+.4*seed)*scale;
          p.y-=4.9*t*t;
        }else{
          p.xz+=radial*(.12+t*(1.9+seed*1.6))*scale;
          p.y+=t*(3.1+1.6*hash(id+7.))-5.8*t*t;
        }
        uv=position.xy;
        vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
        p+=scale*(right*uv.x*mix(.17,.046,drip)+vec3(0.,uv.y*mix(.22,.15,drip),0.));
        alpha=step(0.,t)*mix((1.-smoothstep(.42,.76,t))*.87,.7,drip);
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: dropletFragment,
    },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'emitter', 'eye', 'seconds', 'drip', 'scale', 'light'],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.setEnabled(false);
  const emitter = new Vector3();
  return {
    update(
      effect: { kind: 'drips' | 'impact'; at: Vec3; age: number } | null,
      camera: Vector3,
      scale: number,
      light: number,
      low: boolean,
    ) {
      mesh.setEnabled(!!effect);
      if (!effect) return;
      const drip = effect.kind === 'drips';
      mesh.subMeshes[0]!.indexCount = (drip || low ? 10 : 32) * 6;
      mat
        .setVector3('eye', camera)
        .setVector3('emitter', emitter.copyFromFloats(effect.at.x, effect.at.y, effect.at.z))
        .setFloat('seconds', effect.age)
        .setFloat('drip', Number(drip))
        .setFloat('light', light)
        .setFloat('scale', scale);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
