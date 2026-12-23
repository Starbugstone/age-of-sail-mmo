import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { filmGradeGLSL } from './filmGrade';
import type { Strike } from './lightning';

const JOINTS = 40;
const FORKS = 4;

/** The bolt: a main channel and a few forks, drawn only while a strike lasts. */
export function createLightningBolt(scene: Scene) {
  const mesh = new Mesh('lightning', scene);
  const positions: number[] = [],
    indices: number[] = [];
  for (let fork = 0; fork < FORKS; fork++)
    for (let joint = 0; joint <= JOINTS; joint++) {
      const base = positions.length / 3;
      positions.push(joint / JOINTS, -1, fork, joint / JOINTS, 1, fork);
      if (joint < JOINTS) indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  const material = new ShaderMaterial(
    'lightning',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 viewProjection;
      uniform vec3 foot,across;
      uniform float seed;
      varying float side,faint;
      float hash(float n){return fract(sin(n*12.9898+seed*4.1414)*43758.5453)-.5;}
      float knot(float x,float k){float i=floor(x);return mix(hash(i+k),hash(i+1.+k),x-i);}
      float bend(float s,float k){return 620.*knot(s*4.,k)+300.*knot(s*11.,k+60.)+130.*knot(s*27.,k+140.);}
      void main(){
        float s=position.x,fork=position.z,top=1700.;
        float sway=bend(s,0.),height=top*(1.-s),width=mix(17.,7.,s);
        faint=1.;
        if(fork>.5){
          float from=.16+.19*fork+.2*hash(fork*31.);
          float reach=.24+.22*(hash(fork*17.)+.5);
          float at=from+reach*s;
          float lean=hash(fork*53.)>0.?1.:-1.;
          sway=bend(from,0.)+lean*s*reach*1500.+.7*(bend(s*.6,fork*300.)-bend(0.,fork*300.));
          height=top*(1.-at);
          width=7.*(1.-.8*s);
          faint=.55*(1.-s);
        }
        side=position.y;
        vec3 p=foot+across*(sway+side*width*2.6)+vec3(0.,height,0.);
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: `precision highp float;
      uniform float strength;
      varying float side,faint;
      ${filmGradeGLSL}
      void main(){
        float r=side*side;
        vec3 light=vec3(1.5,1.55,1.8)*smoothstep(.20,.0,r)+vec3(.30,.34,.62)*(1.-r)*(1.-r);
        gl_FragColor=vec4(filmGrade(light)*strength*faint,1.);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'foot', 'across', 'seed', 'strength'],
      needAlphaBlending: true,
    },
  );
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  mesh.material = material;
  mesh.setEnabled(false);
  const foot = new Vector3(),
    across = new Vector3();
  return {
    update(strike: Strike, eye: Vector3) {
      mesh.setEnabled(strike.bolt > 0.01);
      if (!mesh.isEnabled()) return;
      const x = Math.sin(strike.bearing),
        z = Math.cos(strike.bearing);
      foot.set(eye.x + x * strike.distanceM, 0, eye.z + z * strike.distanceM);
      across.set(z, 0, -x);
      material
        .setVector3('foot', foot)
        .setVector3('across', across)
        .setFloat('seed', strike.seed)
        .setFloat('strength', strike.bolt);
    },
    dispose() {
      mesh.dispose(false, true);
    },
  };
}
