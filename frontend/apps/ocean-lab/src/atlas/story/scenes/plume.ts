import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec2 } from '@aos/contracts';

const PUFFS = 44;

/** Steam or ash that rises without end and leans with the wind. One draw. */
export function createPlume(scene: Scene, o: { heightM: number; widthM: number; ash: number }) {
  const mesh = new Mesh('story plume', scene);
  const data = new VertexData();
  const positions: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < PUFFS; i++) {
    // The oldest puffs come first, so that young thick smoke lies over them.
    positions.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
    const k = 4 * i;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  const mat = new ShaderMaterial(
    'story plume',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 viewProjection;
      uniform vec3 emitter, eye;
      uniform vec2 drift;
      uniform float seconds, tall, wide, strength;
      varying vec2 uv; varying float alpha, young, seed;
      float hash(float n){return fract(sin(n*37.217)*4387.132);}
      void main(){
        float id=position.z, a=hash(id), b=hash(id+11.), c=hash(id+23.);
        float age=fract(id/${PUFFS}.+seconds);
        float rise=1.-pow(1.-age,1.7);
        vec3 p=emitter;
        p.xz+=(vec2(a,b)-.5)*wide*(.7+1.5*age)+drift*tall*age*age;
        p.y+=tall*rise*(.78+.3*c);
        float r=wide*(.34+1.35*sqrt(age))*(.72+.5*b);
        float turn=6.28*a+(c-.5)*2.4*age;
        uv=position.xy;
        vec2 q=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*uv*r;
        vec3 right=normalize(cross(vec3(0.,1.,0.),eye-p)+vec3(1e-4,0.,0.));
        p+=right*q.x+vec3(0.,q.y,0.);
        alpha=strength*smoothstep(0.,.05,age)*pow(1.-age,1.35);
        young=1.-age; seed=id;
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv; varying float alpha, young, seed;
      uniform vec3 light; uniform float ash, ember;
      void main(){
        float r2=dot(uv,uv);
        if(r2>=1.) discard;
        vec2 f=sin(uv*5.3+seed*1.7+sin(uv.yx*3.9+seed));
        float edge=smoothstep(.1,1.,r2+.2*(f.x+f.y)*.5);
        float lit=.72+.34*uv.y+.1*f.x;
        vec3 tint=mix(vec3(.95,.97,.96),vec3(.17,.155,.15),ash*(.55+.45*young));
        vec3 glow=vec3(1.1,.34,.06)*ember*pow(young,9.)*(1.-edge);
        gl_FragColor=vec4(tint*lit*light+glow,alpha*(1.-edge)*(1.-r2)*.92);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: [
        'viewProjection',
        'emitter',
        'eye',
        'drift',
        'seconds',
        'tall',
        'wide',
        'strength',
        'light',
        'ash',
        'ember',
      ],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.setFloat('tall', o.heightM).setFloat('wide', o.widthM).setFloat('ash', o.ash);
  mesh.material = mat;
  const emitter = new Vector3();
  return {
    update(
      at: Vec2,
      y: number,
      timeSec: number,
      wind: Vec2,
      eye: Vector3,
      light: Vector3,
      strength: number,
      night: number,
    ) {
      mat
        .setVector3('emitter', emitter.copyFromFloats(at.x, y, at.z))
        .setVector3('eye', eye)
        .setVector3('light', light)
        .setVector2('drift', { x: wind.x, y: wind.z })
        .setFloat('seconds', timeSec / (6 + o.heightM / 7))
        .setFloat('strength', strength)
        .setFloat('ember', o.ash > 0.5 ? 0.35 + 0.65 * night : 0);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
