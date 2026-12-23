import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type FrameContext, type Vec3, type WakeSource, type WaveSampler } from '@aos/contracts';

import { filmGradeGLSL } from './filmGrade';
import { sampleHullWash, SprayHistory, sprayGLSL, sprayStations } from './spray';
import { spumeGLSL } from './waterShader';
import { wakeStrength, waterline } from './wakeGeometry';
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
    vec3 travel=vec3(wind.x*windSpeed*.45,-18.,wind.y*windSpeed*.45);
    p=vec3(hash(id),hash(id+17.),hash(id+49.))*36.+vec3(airOffset.x,-18.*seconds,airOffset.y);
    vec3 ray=mod(p-eye+18.,36.)-18.;
    float dist=length(ray);
    // The projection's Y row gives the lens scale and W gives forward depth.
    // Allow for extra magnification off axis (dist/depth), even at deck zoom.
    float lens=length(vec3(viewProjection[0].y,viewProjection[1].y,viewProjection[2].y));
    float depth=max(0.,dot(ray,vec3(viewProjection[0].w,viewProjection[1].w,viewProjection[2].w)));
    float metresPerNdc=depth*depth/max(.001,lens*dist);
    float rain=smoothstep(.08,.91,amount);
    float size=.72+.28*hash(id+73.);
    vec2 halfSize=size*min(mix(vec2(.012,.16),vec2(.026,.70),rain),
                           mix(vec2(.0015,.020),vec2(.0026,.085),rain)*metresPerNdc);
    vec3 right=cross(travel,ray);
    right/=max(.001,length(right));
    p=eye+ray+right*uv.x*halfSize.x+normalize(travel)*uv.y*halfSize.y;
    alpha=mix(.16,.62,rain)*size*smoothstep(2.5,6.,dist)*(1.-smoothstep(13.,18.,dist));`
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
    float gust=smoothstep(.24,.60,amount)*spill;
    float launch=(2.4+2.65*seed)*(.68+.45*amount)+1.2*gust;
    float driftRate=(.19+.13*gust)*windSpeed;
    p.xz+=wind*(.9*age+driftRate*age*age)+vec2(wind.y,-wind.x)*(hash(id+3.)-.5)*1.95;
    p.y+=.045+age*(launch-4.905*age);
    // Two wisps and two beads per site. Stretch along the projected
    // flight path, losing the stretch when looking into the wind.
    mist=step(1.,mod(id,2.));
    float range=length(eye-p);
    vec3 viewDir=(eye-p)/max(.001,range);
    vec3 right=vec3(viewDir.z,0.,-viewDir.x);
    right=length(right)>.001?normalize(right):vec3(1.,0.,0.);
    vec3 up=cross(viewDir,right);
    vec2 drift=wind*(.9+2.*driftRate*age);
    vec3 velocity=vec3(drift.x,launch-9.81*age,drift.y);
    vec2 motion=vec2(dot(right,velocity),dot(up,velocity));
    float rate=length(motion);
    vec2 axis=motion/max(1.,rate);
    float radius=mix(.018+.025*seed,.22+.16*seed+.21*t,mist)*(1.+gust*(.5+.7*mist));
    vec2 streak=radius*uv+axis*dot(axis,uv)*min(rate,6.)*mix(.006,.078,mist);
    p+=right*streak.x+up*streak.y;
    sprayUV=vec2(seed,hash(id+28.))+.31*uv;
    alpha=spill*smoothstep(2.,6.,range)*smoothstep(.0,.11,t)*(1.-smoothstep(.28,1.,t))
           *(1.-smoothstep(32.,45.,length(local)))*(.58+.35*amount);`
          : `
    // A ribbon, its thinner fork and airborne beads share a shoulder and
    // release phase. Stagger lifetimes between jets so they never cycle as one.
    float group=floor(id*.125), lane=mod(floor(id),8.);
    float seed=hash(id+5.), jet=hash(group+36.);
    float side=mod(group,2.)<1.?1.:-1.;
    vec2 across=vec2(direction.y,-direction.x)*side;
    bool aft=lane==1.;
    bool wash=washStrength>=0. && (lane==3. || lane==7.);
    bool sheet=lane==0. || lane==4. || (wash && lane==3.);
    float lifetime=(wash?.55:(aft?.63:.84))+.15*hash(group+92.);
    float t=fract(seconds/lifetime+hash(group+21.)+.085*seed);
    float age=t*lifetime;
    vec4 birth=launchAt(age);
    // A wave can hit a stopped bow. Limit stern churn to the wake strength
    // at release so a stop doesn't erase drops already in flight.
    float impact=aft?min(birth.z,smoothstep(.12,5.12,birth.w)):birth.z;
    float burst=(aft || wash)?0.:smoothstep(.64,.98,impact);
    float speed=min(7.,birth.w);
    float entry=hash(group+19.);
    float launch=(2.1+4.3*impact+4.6*burst)*(.71+.34*jet+.28*seed);
    float outward=(1.9+3.6*impact+2.2*burst)*(.84+.34*jet+.28*seed);
    float astern=speed*(.52+.25*entry)+.6*seed;
    vec3 foot=emitter;
    mist=sheet?1.:(lane==5. || (aft && jet>.4)?1.:0.);
    if(aft){
      foot=stern;
      foot.y=birth.y;
      foot.xz+=across*width*(.23+.18*seed)+direction*width*(.34-.45*hash(id+16.));
      launch*=.5;
      outward*=.48;
      astern=.8*speed+1.6*seed;
    }else{
      // The leading pair of probes follows the raked stem on each side.
      // Blend to the nominal entry as the hull probes fade out at range.
      foot.xz+=width*(across*(.105+.182*entry)-direction*(.055+.22*entry));
      float contact=smoothstep(.04,.3,washStrength);
      if(contact>0.){
        // A golden-ratio step per side spreads even the smaller Medium pool.
        float station=wash?fract(group*.309017+.11*jet)*${sprayStations - 1}.0:${sprayStations - 1}.0-entry*(1.+.72*burst);
        int segment=min(int(station),${sprayStations - 2});
        int i=segment+(side>0.?0:${sprayStations});
        vec4 plank=mix(washPoints[i],washPoints[i+1],station-float(segment));
        if(wash){
          foot=plank.xyz;
          impact=washStrength*(.34+.66*plank.w);
          launch=(1.27+2.95*impact)*(.79+.28*jet+.16*seed);
          outward=1.05+impact*(1.38+seed);
          astern=speed*(.48+.18*seed);
        }else{
          if(!sheet) contact*=1.-smoothstep(.08,.38,age);
          foot=mix(foot,plank.xyz,contact);
          if(sheet) launch*=1.+contact*(plank.w-.38)*(.25+.48*burst);
        }
      }else if(wash){
        impact=0.;
      }
    }
    // Mist rolls off the shoulder of the bow wave. Only the heavy drops climb the planking.
    if(!sheet) launch*=1.-.42*mist;
    vec2 drift=wind*windSpeed*(.044+.076*mist);
    vec2 travel=across*outward-direction*astern;
    p=foot;
    if(!sheet && !wash && !aft){
      // Detached drops keep the launch height, even over a falling trough.
      p.y=mix(foot.y,birth.x,smoothstep(.0,.18,age));
    }
    p.xz+=age*(travel+drift*age);
    p.y+=.11+age*(launch-4.905*age);
    vec3 viewDir=normalize(eye-p);
    vec3 right=normalize(cross(vec3(0.,1.,0.),viewDir));
    float opacity;
    if(sheet){
      // Short and rooted. A narrow, faster fork overtops the wider veil.
      float fork=lane==4.?1.:0.;
      float reach=clamp(p.y-foot.y,.0,.45+1.9*impact+2.7*burst);
      p.y=foot.y+reach*(.91+.19*fork);
      foot.y-=.18;
      float span=(wash?.71:(.56-.34*fork))*(.74+.54*seed+.76*burst);
      p=mix(foot,p,uv.y*.5+.5)+right*uv.x*span*(1.-.25*uv.y);
      // Vary the lean and stretch across jets. Shorter pores break up the
      // fine parallel lines while the shoulder still sets the flow direction.
      vec2 grain=vec2(.23-.11*fork,.12+.065*jet-.03*fork);
      sprayUV=vec2(seed,hash(id+28.))+grain*uv;
      sprayUV.x+=(seed-.5)*.084*uv.y;
      mist=2.;
      opacity=(wash?.84:.78)*smoothstep(.0,.21,reach)*(1.-smoothstep(.27,.58,age));
    }else{
      // Project the ballistic velocity (including drag) onto the camera
      // plane. Cap exposure length so a fast beam pass leaves no long trails.
      vec3 up=cross(viewDir,right);
      vec2 horizontal=travel+2.*drift*age;
      vec3 velocity=vec3(horizontal.x,launch-9.81*age,horizontal.y);
      vec2 motion=vec2(dot(right,velocity),dot(up,velocity));
      float rate=length(motion);
      vec2 axis=motion/max(.001,rate);
      float radius=mix(.022+.036*seed,.26+.30*seed+.62*t,mist)*(.78+.36*impact);
      vec2 streak=radius*uv+axis*dot(axis,uv)*min(.105,.014*rate);
      p+=right*streak.x+up*streak.y;
      sprayUV=vec2(seed,hash(id+28.))+.16*uv;
      opacity=mix(.91,.48,mist);
    }
    alpha=smoothstep(.0,.065,t)*(1.-smoothstep(.36,1.,t))*opacity
          *smoothstep(.04,.41,impact)*smoothstep(id/${count}.0-.04,id/${count}.0,density*(wash?1.:.34+.66*impact));`
    }
    ${kind === 'spray' ? '' : `    alpha*=smoothstep(id/${count}.0-.04,id/${count}.0,density);`}
    gl_Position=viewProjection*vec4(p,1.);}`,
      fragmentSource:
        kind !== 'rain'
          ? `precision highp float;
        varying vec2 uv; varying float alpha; uniform vec3 airLight;
        varying vec2 sprayUV; varying float mist; uniform sampler2D foamMap;
        ${spumeGLSL}
        ${filmGradeGLSL}
        void main(){
          ${
            kind === 'crest'
              ? `
          // The blue channel carries soft eddies. Keep the fine pores
          // subdued so airborne mist never takes on the surface lace.
          vec3 spray=texture2D(foamMap,sprayUV,.65).rgb;
          float veil=.035+.36*smoothstep(.16,.76,.72*spray.b+.28*spray.g);
          float rim=max(0.,1.-dot(uv,uv));
          float fade=rim*rim*mix(1.,veil,mist);`
              : `
          float fade=1.-smoothstep(.05,1.,dot(uv,uv));
          vec3 spray=texture2D(foamMap,sprayUV,mist>1.5?.25:-.45).rgb;
          float veil=.16+.40*smoothstep(.10,.85,.35*spray.g+.65*spray.b);
          if(mist>1.5){
            // Stretch the foam pores into filaments and let the rim tear
            // apart first. Keep a translucent connection to the water.
            float rim=smoothstep(-.6,.93,uv.y);
            float strands=smoothstep(.19+.37*rim,.91,.54*spray.g+.39*spray.r+.52*spray.b);
            fade=(1.-smoothstep(.12,1.,abs(uv.x)))*(1.-smoothstep(.32,1.,uv.y));
            fade*=smoothstep(-1.,-.71,uv.y)*(mix(.19,.012,rim)+.68*strands);
          }else fade*=mix(1.,veil*fade,mist);`
          }
          gl_FragColor=vec4(filmGrade(spumeLight(airLight.x,airLight.y,airLight.z)),alpha*fade);}`
          : dropletFragment,
    },
    {
      attributes: ['position'],
      uniforms: [
        'viewProjection',
        'seconds',
        'eye',
        'emitter',
        ...(kind === 'spray' ? ['stern', 'launchPhase', 'launches', 'washPoints', 'washStrength'] : []),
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
  const wash = history && new Float32Array(2 * sprayStations * 4);
  let washStrength = -1;
  if (history && wash)
    mat.onBindObservable.add(() => {
      const effect = mat.getEffect();
      effect.setFloatArray4('launches', history.samples);
      if (washStrength > 0.04) effect.setFloatArray4('washPoints', wash);
    });
  const emitter = new Vector3(),
    dir = { x: 0, y: 0 };
  return {
    mat,
    /** What the sheets of the same bow are thrown from (splash.ts). */
    get launches() {
      return history && wash && washStrength > 0.04 && mesh.isEnabled()
        ? { samples: history.samples, wash, washStrength, phase: history.phase }
        : undefined;
    },
    reset() {
      history?.reset();
      mesh.setEnabled(false);
    },
    update(
      ctx: FrameContext,
      budget: number,
      amount: number,
      wind: SurfaceWind,
      windSpeed: number,
      waterHeight: number,
      light: number,
      sternHeight = 0,
      waves?: WaveSampler,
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
        washStrength = -1;
        if (waves && wash) {
          const eye = ctx.camera.globalPosition;
          const range = Math.hypot(eye.x - p.x, eye.y, eye.z - p.z);
          washStrength = wakeStrength(source.speedMs()) * clamp((115 - range) / 45, 0, 1);
          if (washStrength > 0.04) sampleHullWash(wash, source, waves, ctx.timeSec);
        }
        mat.setFloat('washStrength', washStrength);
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
