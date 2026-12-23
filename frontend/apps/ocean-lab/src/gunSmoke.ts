import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec2, Vec3 } from '@aos/contracts';

const PUFFS = 36;
/** Seconds until the last puff of a volley has thinned to nothing. */
export const GUN_SMOKE_SEC = 4.6;

export interface GunSmoke {
  /** Where the smoke starts, in world metres. */
  readonly at: Vec3;
  /** Unit direction the guns or splinters fly, on the water plane. */
  readonly out: Vec2;
  /** Unit direction of the line the puffs start on. */
  readonly along: Vec2;
  readonly age: number;
  /** Length of that line and the reach of the first jet, metres. */
  readonly spreadM: number;
  readonly reachM: number;
  /** 1 is a powder flash followed by white smoke; 0 is a dark burst of splinters and dust. */
  readonly powder: number;
  /** A strike against wet hide throws a fan of spray and ink instead of wood. */
  readonly wet?: boolean;
}

/** One billboard draw per volley: a brief flash at each gun, then smoke that swells and drifts downwind. */
export function createGunSmoke(scene: Scene, name: string, singleGun = false) {
  const mesh = new Mesh(name, scene);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < PUFFS; i++) {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      positions.push(x!, y!, i + 0.5);
    const k = 4 * i;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const geo = new VertexData();
  geo.positions = positions;
  geo.indices = indices;
  geo.applyToMesh(mesh);
  // A capped draw covers only part of the index buffer; Babylon sorts that submesh by its own bounds.
  mesh.subMeshes[0]!.setBoundingInfo(mesh.getBoundingInfo());
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  const mat = new ShaderMaterial(
    name,
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 viewProjection;
      uniform vec3 emitter, eye;
      uniform vec2 outward, along, drift;
      uniform float seconds, spread, reach, powder, wet;
      varying vec2 uv; varying float alpha, heat, shade;
      #ifdef SINGLE_GUN
      varying float shard;
      #endif
      float hash(float n){return fract(sin(n*37.217)*4387.132);}
      void main(){
        float id=position.z, a=hash(id), b=hash(id+11.), c=hash(id+23.);
        #ifdef SINGLE_GUN
        // The range already staggers its guns. Form a hot jet followed by eddies of smoke.
        float t=seconds-.08*b;
        float age=max(t,0.);
        float life=clamp(t/mix(.45+.8*c,2.4+1.6*c,powder),0.,1.);
        float push=1.-exp(-8.*age);
        float plume=(.32+.68*c)*reach*push;
        vec3 p=emitter;
        p.xz+=outward*plume+along*(a-.5)*(spread+push*(1.+3.*life))+drift*age;
        p.y+=push*(.35+2.25*b)+age*(.5+1.15*c);
        float r=(.68+3.1*sqrt(life))*(.48+.85*hash(id+51.));
        float angle=6.28*a+.65*age;
        shard=(1.-step(.5,powder))*step(.46,b);
        vec2 halfSize=vec2(r);
        if(wet>.5){
          // A dark core, then brighter droplets fanning out and falling back.
          float drop = step(.26,b);
          shard = 2.+drop;
          float flight=age*(1.-.24*age);
          p.xz=emitter.xz+flight*(outward*(2.5+5.*c)+along*(a-.5)*12.)+drift*age*.24;
          p.y=emitter.y+age*(1.9+6.6*b-4.905*age);
          halfSize=mix(vec2(.8+1.25*age),vec2(.1+.22*c,.2+.43*a),drop);
          angle=(a-.5)*-2.2*(1.-.76*age);
        } else if(shard>.5){
          p.xz=emitter.xz+age*(outward*(2.+6.*c)+along*(a-.5)*16.);
          p.y=emitter.y+age*(3.+7.*b-9.8*age);
          halfSize=vec2(.17+.34*c,.05+.04*a);
          angle+=age*8.;
        }
        uv=position.xy;
        vec2 offset=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*(uv*halfSize);
        p+=normalize(cross(vec3(0.,1.,0.),eye-p))*offset.x+vec3(0.,offset.y,0.);
        alpha=smoothstep(0.,.024,t)*(1.-life)*(1.-.6*life)*mix(.28,.62,powder);
        if(shard>.5)alpha=smoothstep(0.,.03,t)*(1.-smoothstep(.55,1.,age));
        if(wet>.5)alpha=smoothstep(0.,.05,t)*(1.-smoothstep(.38,1.15,age));
        heat=1.-smoothstep(.10,.30,t);
        shade=.58+.42*a;
        #else
        // Guns along the side fire in a ragged ripple, not all at once.
        float t=seconds-.3*b;
        float life=clamp(t/(2.6+1.7*c),0.,1.);
        float push=1.-exp(-3.2*max(t,0.));
        vec3 p=emitter;
        p.xz+=along*(a-.5)*spread+outward*push*reach*(.35+.65*c)+drift*max(t,0.);
        p.y+=push*(.3+1.5*c)+.45*b*max(t,0.);
        float r=(.92+3.6*sqrt(life))*(.7+.6*c);
        uv=position.xy;
        vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p));
        p+=right*uv.x*r+vec3(0.,uv.y*r,0.);
        alpha=step(0.,t)*smoothstep(0.,.009,life)*(1.-life)*(1.-life)*.8;
        heat=1.-smoothstep(0.,.16,t);
        shade=.55+.45*a;
        #endif
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv; varying float alpha, heat, shade;
      uniform float powder; uniform vec3 light;
      #ifdef SINGLE_GUN
      varying float shard;
      #endif
      void main(){
        float soft=max(0.,1.-dot(uv,uv));
        #ifdef SINGLE_GUN
        if(shard>1.5){
          float drop=step(2.5,shard);
          vec3 spray=mix(vec3(.08,.09,.19),vec3(.69,.94,1.),drop);
          gl_FragColor=vec4(spray*shade*light,alpha*soft*mix(.58,.98,drop));
          return;
        }
        if(shard>.5){
          gl_FragColor=vec4(vec3(.68,.4,.19)*shade*light,alpha*step(.08,soft));
          return;
        }
        soft*=.86+.14*sin(uv.x*10.+shade)*cos(uv.y*8.-shade);
        vec3 smoke=mix(vec3(.48,.35,.23),vec3(1.,.985,.97),powder)*shade*light;
        vec3 flame=mix(vec3(1.48,.44,.08),vec3(1.8,1.33,.79),soft*heat);
        gl_FragColor=vec4(mix(smoke,flame,heat*powder),alpha*soft*soft*(1.+2.*heat*powder));
        #else
        vec3 smoke=mix(vec3(.2,.17,.14),vec3(.97,.96,.93),powder)*shade*light;
        vec3 colour=mix(smoke,vec3(1.7,.83,.3),heat*powder);
        gl_FragColor=vec4(colour,alpha*soft*soft*(1.+2.5*heat*powder));
        #endif
      }`,
    },
    {
      attributes: ['position'],
      defines: singleGun ? ['#define SINGLE_GUN'] : [],
      uniforms: [
        'viewProjection',
        'emitter',
        'eye',
        'outward',
        'along',
        'drift',
        'seconds',
        'spread',
        'reach',
        'light',
        'powder',
        'wet',
      ],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.setEnabled(false);
  const emitter = new Vector3();
  return {
    update(effect: GunSmoke | null, eye: Vector3, drift: Vec2, light: Vector3, low: boolean) {
      const on = !!effect && effect.age >= 0 && effect.age < GUN_SMOKE_SEC;
      mesh.setEnabled(on);
      if (!on) return;
      mesh.subMeshes[0]!.indexCount = (low ? 14 : PUFFS) * 6;
      mat
        .setVector3('eye', eye)
        .setVector3('emitter', emitter.copyFromFloats(effect.at.x, effect.at.y, effect.at.z))
        .setVector2('outward', { x: effect.out.x, y: effect.out.z })
        .setVector2('along', { x: effect.along.x, y: effect.along.z })
        .setVector2('drift', { x: drift.x, y: drift.z })
        .setFloat('seconds', effect.age)
        .setFloat('spread', effect.spreadM)
        .setFloat('reach', effect.reachM)
        .setVector3('light', light)
        .setFloat('powder', effect.powder)
        .setFloat('wet', effect.wet ? 1 : 0);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
