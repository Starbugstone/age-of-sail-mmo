import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { filmGradeGLSL } from '@aos/ocean';

/** Sheltered harbour ripples, separate from the open-sea simulation. */
export function harbourWater(scene: Scene, daylight: number, district?: TransformNode) {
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
    varying vec4 screen;
    void main(){basin=position.xz; screen=worldViewProjection*vec4(position,1.);gl_Position=screen;}`,
      fragmentSource: `precision highp float;
    varying vec2 basin;
    varying vec4 screen;
    #ifdef HARBOUR_MIRROR
    uniform sampler2D harbour;
    #endif
    uniform float t,daylight;
    uniform vec3 eye;
    ${filmGradeGLSL}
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
      float waves=(.36*a+.33*b+.18*c+.13*d)*(1.-smoothstep(13.,140.,dist));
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
      col*=mix(vec3(.16,.24,.34),vec3(1.),daylight);
      #ifdef HARBOUR_MIRROR
      vec2 uv=.5+.5*screen.xy/screen.w + vec2(.25*n.x,.43*n.z+.01*waves);
      vec4 image=texture2D(harbour,clamp(uv,0.,1.));
      col=mix(col,image.rgb*vec3(.77,.85,.85),image.a*(.37+.4*fresnel));
      #endif
      gl_FragColor=vec4(filmGrade(col),1.);
    }`,
    },
    { attributes: ['position'], uniforms: ['worldViewProjection', 't', 'daylight', 'eye'], samplers: ['harbour'] },
  );
  // The directory camera sees the entire harbour. The walking camera usually
  // points inland, so it only pays for the basic ripple shader.
  const mirror = district && new MirrorTexture('Basin reflection', { width: 512, height: 288 }, scene, false);
  if (mirror && district) {
    mirror.mirrorPlane = new Plane(0, -1, 0, mesh.position.y);
    mirror.clearColor = new Color4(0, 0, 0, 0);
    mirror.renderList = district.getChildMeshes();
    mirror.renderParticles = false;
    scene.customRenderTargets.push(mirror);
    material.setTexture('harbour', mirror).setDefine('HARBOUR_MIRROR', true);
  }
  material.setFloat('daylight', daylight);
  mesh.material = material;
  return {
    reflect(ship: TransformNode) {
      if (mirror && district) mirror.renderList = [...district.getChildMeshes(), ...ship.getChildMeshes()];
    },
    update(t: number, eye: Vector3, level = daylight) {
      material.setFloat('t', t).setVector3('eye', eye).setFloat('daylight', level);
    },
    dispose() {
      mirror?.dispose();
      mesh.dispose();
      material.dispose();
    },
  };
}
