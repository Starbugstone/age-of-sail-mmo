import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext, Vec3, WakeSource } from '@aos/contracts';

import { SprayHistory, sprayGLSL } from './spray';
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
    uniform mat4 viewProjection; uniform vec3 eye,emitter,stern; uniform vec2 direction,wind;
    uniform float seconds,amount,density,width,windSpeed;
    uniform vec2 airOffset;
    ${kind === 'crest' ? surfaceEffectGLSL : ''}
    ${kind === 'spray' ? sprayGLSL : ''}
    ${kind !== 'rain' ? 'varying vec2 sprayUV; varying float mist;' : ''}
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
    // Backtrack each splash to the compression and elevation at release.
    // The advancing crest can overtake airborne droplets and hide them again.
    if(id>${count}.0*(density+.04)){
      alpha=0.;gl_Position=vec4(2.,2.,2.,1.);return;
    }
    float site=floor(id*.25);
    vec2 local=mod(vec2(hash(site+12.),hash(site+23.))*92.-emitter.xz+46.,92.)-46.;
    vec2 origin=emitter.xz+local;
    float depth=depthAt((origin-shoreBounds.xy)*shoreBounds.zw);
    float seed=hash(id+8.);
    float t=fract(seconds*1.23+hash(site+41.)+.12*seed);
    float age=t/1.23;
    vec2 grid=origin-gridCentre;
    vec3 displacement,n,crests;
    surfaceBandsAt(waveSeconds-age,grid,textureSize(phaseMap,0).x>1?depth:1000.,gridSpacing(grid),displacement,n,crests);
    float fold=crests.x+.105*dot(wind,n.xz);
    float spill=smoothstep(.058,.155,fold)*smoothstep(.06,.68,depth);
    p=vec3(origin.x,0.,origin.y)+displacement;
    float launch=(2.4+2.65*seed)*(.68+.45*amount);
    p.xz+=wind*(.9*age+.19*windSpeed*age*age)+vec2(wind.y,-wind.x)*(hash(id+3.)-.5)*1.95;
    p.y+=.045+age*(launch-4.905*age);
    vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
    mist=step(.38,hash(id+73.));
    float size=mix(.11,.55+.62*age,mist)*(.62+.68*seed);
    p+=size*(right*uv.x+vec3(0.,uv.y*.76,0.));
    sprayUV=vec2(seed,hash(id+28.))+.16*uv;
    alpha=spill*smoothstep(.0,.11,t)*(1.-smoothstep(.28,1.,t))
           *(1.-smoothstep(32.,45.,length(local)))*(.58+.35*amount);`
          : `
    // Groups of drops share a launch phase, then spread into fans. Low sheets
    // peel away from the stem, fine drops leave the sheet and fly further.
    float seed=hash(id+5.), group=floor(id*.125);
    float side=mod(group,2.)<1.?1.:-1.;
    vec2 across=vec2(direction.y,-direction.x)*side;
    bool aft=mod(floor(id),4.)==1.;
    bool sheet=mod(floor(id),4.)==0.;
    float lifetime=sheet?.62:(aft?.68:1.);
    float t=fract(seconds/lifetime+hash(group+21.)+(sheet?.53:.23)*seed);
    float age=t*lifetime;
    vec4 birth=launchAt(age);
    float impact=birth.z;
    float speed=min(7.,birth.w);
    float jet=hash(group+36.);
    mist=sheet?1.:step(.57,hash(id+81.));
    float launch=(1.52+3.58*impact)*(.72+.56*seed+.24*jet);
    float outward=(.8+3.15*impact)*(.76+.58*jet+.32*seed);
    if(aft){
      p=stern;
      p.y=birth.y;
      p.xz+=across*(width*(.23+.18*seed)+.55*outward*age);
      p.xz+=direction*(width*(.34-.45*hash(id+16.))-age*(.8*speed+1.6*seed));
      launch*=.5;
    }else{
      p=emitter;
      p.y=birth.x;
      p.xz+=across*(width*(.12+.105*seed)+outward*age);
      p.xz-=direction*(.12+hash(id+16.)*1.35+age*(.92*speed+1.65*seed));
    }
    p.xz+=wind*(windSpeed*(.035+.09*mist)*age*age);
    p.y+=.1+age*(launch-4.905*age);
    vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
    float size=mix(.025+.05*seed,.22+.22*seed+.28*t,mist)*(.69+.53*impact);
    // Fine droplets stretch along their instantaneous projected velocity.
    float lateral=dot(across*outward-direction*speed,right.xz);
    vec2 velocity=vec2(lateral,launch-9.81*age);
    vec2 axis=velocity/max(.01,length(velocity));
    vec2 streak=uv+.19*(1.-mist)*dot(axis,uv)*velocity;
    if(sheet){
      // A torn sheet joins the incoming face to the outward jet. Let the
      // tallest drops detach before this connection can span a deep trough.
      float rise=clamp(p.y-emitter.y+.21,0.,.54+1.55*impact);
      vec3 foot=emitter;
      foot.xz+=across*(width*(.13+.095*seed))-direction*(.08+seed);
      foot.y-=.22;
      p.y=foot.y+rise;
      p=mix(foot,p,uv.y*.5+.5)+right*uv.x*(.39+.22*seed);
    }else{
      p+=size*(right*streak.x+vec3(0.,streak.y,0.));
    }
    sprayUV=vec2(seed,hash(id+28.))+(sheet?vec2(.13,.25):vec2(.145))*uv;
    float opacity=sheet?.88:mix(.78,.52,mist);
    alpha=smoothstep(.0,.06,t)*(1.-smoothstep(.28,1.,t))*opacity
          *smoothstep(.04,.44,impact)*smoothstep(id/${count}.0-.04,id/${count}.0,density*(.28+.72*impact));`
    }
    ${kind === 'spray' ? '' : `    alpha*=smoothstep(id/${count}.0-.04,id/${count}.0,density);`}
    gl_Position=viewProjection*vec4(p,1.);}`,
      fragmentSource:
        kind !== 'rain'
          ? `precision highp float;
        varying vec2 uv; varying float alpha; uniform vec3 airLight;
        varying vec2 sprayUV; varying float mist; uniform sampler2D foamMap;
        ${spumeGLSL}
        void main(){float fade=1.-smoothstep(.05,1.,dot(uv,uv));
          vec3 spray=texture2D(foamMap,sprayUV,-.45).rgb;
          float veil=.085+.78*smoothstep(.25,.89,spray.g+.54*spray.r+.30*spray.b);
          fade*=mix(1.,veil,mist);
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
        ...(kind === 'spray' ? ['stern', 'launchPhase', 'launches'] : []),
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
      samplers: kind === 'crest' ? ['phaseMap', 'shoreMap', 'foamMap'] : kind === 'spray' ? ['foamMap'] : [],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  const history = kind === 'spray' ? new SprayHistory() : undefined;
  if (history) mat.onBindObservable.add(() => mat.getEffect().setFloatArray4('launches', history.samples));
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
      sternHeight = 0,
    ) {
      const enabled = !ctx.reducedMotion && budget > 0;
      if (enabled && source && history) {
        const p = source.position();
        history.update(ctx.timeSec, p.x, p.z, waterHeight, sternHeight, amount, source.speedMs());
      }
      const on = enabled && (history ? history.airborne : amount > 0.02);
      mesh.setEnabled(on);
      if (!on) {
        if (!enabled) history?.reset();
        return;
      }
      batch.indexCount = budget * 6;
      emitter.copyFrom(ctx.focus);
      if (source) {
        const p = source.position(),
          h = source.headingRad();
        if (history) mat.setFloat('launchPhase', history.phase);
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
        .setFloat('density', ((history ? 1 : amount) * budget) / count)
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
