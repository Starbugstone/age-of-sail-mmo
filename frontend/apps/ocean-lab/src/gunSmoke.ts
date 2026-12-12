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
}

/** One billboard draw per volley: a brief flash at each gun, then smoke that swells and drifts downwind. */
export function createGunSmoke(scene: Scene, name: string) {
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
      uniform float seconds, spread, reach;
      varying vec2 uv; varying float alpha, heat, shade;
      float hash(float n){return fract(sin(n*37.217)*4387.132);}
      void main(){
        float id=position.z, a=hash(id), b=hash(id+11.), c=hash(id+23.);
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
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv; varying float alpha, heat, shade;
      uniform float light, powder;
      void main(){
        float soft=max(0.,1.-dot(uv,uv));
        vec3 smoke=mix(vec3(.2,.17,.14),vec3(.9,.89,.86),powder)*shade*light;
        vec3 colour=mix(smoke,vec3(1.7,.83,.3),heat*powder);
        gl_FragColor=vec4(colour,alpha*soft*soft*(1.+2.5*heat*powder));
      }`,
    },
    {
      attributes: ['position'],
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
    update(effect: GunSmoke | null, eye: Vector3, drift: Vec2, light: number, low: boolean) {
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
        .setFloat('light', light)
        .setFloat('powder', effect.powder);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
