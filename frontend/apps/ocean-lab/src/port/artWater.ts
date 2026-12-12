import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';

/** Sheltered harbour ripples, separate from the open-sea simulation. */
export function harbourWater(scene: Scene, daylight: number) {
  const mesh = CreateGround('Velastra • harbour basin', { width: 1700, height: 1700 }, scene);
  mesh.position.y = -1.6;
  mesh.isPickable = false;
  const material = new ShaderMaterial(
    'Velastra • reflected light',
    scene,
    {
      vertexSource: `precision highp float;
    attribute vec3 position;
    uniform mat4 worldViewProjection;
    varying vec2 basin;
    void main(){basin=position.xz; gl_Position=worldViewProjection*vec4(position,1.);}`,
      fragmentSource: `precision highp float;
    varying vec2 basin;
    uniform float t,daylight;
    uniform vec3 eye;
    void main(){
      vec2 p=basin;
      p+=.3*vec2(sin(p.y*1.6+t*.43),sin(p.x*.8+sin(p.y*.35+t)));
      p+=.07*vec2(cos(p.y*6.+t),sin(p.x*7.+t*.41));
      vec3 v=normalize(eye-vec3(p.x,-1.6,p.y));
      float dist=length(p-eye.xz);
      float a=sin(dot(p,vec2(4.,7.))+t*1.5+sin(2.4*p.y));
      float b=sin(p.x*3.-p.y*14.-t*1.8+a*.6);
      float c=sin(p.x*18.+p.y*34.+a+b+t*2.);
      float d=cos(p.x*27.-p.y*45.+b+a-t*2.7);
      float waves=(.36*a+.33*b+.18*c+.13*d)*(1.-smoothstep(8.,75.,dist));
      vec3 n=normalize(vec3(.08*a+.036*c,1.+dist*.021,.09*b+.05*d));
      float facing=max(0.,dot(n,v));
      float fresnel=pow(1.-facing,3.);
      float inShade=1.-smoothstep(-9.,-4.5,p.y+waves);
      vec3 water=mix(vec3(.053,.21,.27),vec3(.11,.50,.53),.5+.47*waves);
      water*=.62+.38*inShade;
      vec3 sky=vec3(.59,.76,.82);
      vec3 col=mix(water,sky,fresnel*.87);
      float glint=max(0.,dot(reflect(-v,n),normalize(vec3(-.72,.42,-.39))));
      col+=vec3(1.,.95,.77)*pow(glint,103.);
      col+=vec3(.19,.27,.25)*smoothstep(.59,.95,waves);
      col=mix(col,sky,smoothstep(28.,370.,dist));
      gl_FragColor=vec4(col*mix(vec3(.16,.24,.34),vec3(1.),daylight),1.);
    }`,
    },
    { attributes: ['position'], uniforms: ['worldViewProjection', 't', 'daylight', 'eye'] },
  );
  material.setFloat('daylight', daylight);
  mesh.material = material;
  return {
    update(t: number, eye: Vector3) {
      material.setFloat('t', t).setVector3('eye', eye);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
