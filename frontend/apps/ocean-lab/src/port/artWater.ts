import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { chopUrl, filmGradeGLSL, type createEnvironment } from '@aos/ocean';

/** Sheltered harbour ripples in the colours of the open sea: two reads of its own chop, or three when `rich`. */
export function harbourWater(
  scene: Scene,
  sky: ReturnType<typeof createEnvironment>,
  rich: boolean,
  district?: TransformNode,
) {
  const mesh = CreateGround('Velastra • harbour basin', { width: 1700, height: 1700 }, scene);
  mesh.position.y = -1.6;
  mesh.isPickable = false;
  const chop = new Texture(chopUrl, scene);
  chop.anisotropicFilteringLevel = 2;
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
    uniform sampler2D chop;
    #ifdef HARBOUR_MIRROR
    uniform sampler2D harbour;
    #endif
    uniform float t,daylight,lamps;
    uniform vec3 eye,horizon,sunDir,sunColour;
    ${filmGradeGLSL}
    void main(){
      vec2 p=basin;
      vec3 toEye=eye-vec3(p.x,-1.6,p.y);
      float dist=length(toEye);
      vec3 v=toEye/dist;
      vec3 broad=texture2D(chop,mat2(.92,.39,-.39,.92)*p/27.+t*vec2(.004,.007)).rgb-.5;
      vec3 near=texture2D(chop,p/9.1+.05*broad.xy-t*vec2(.013,-.017)).rgb-.5;
      #ifdef HARBOUR_RICH
      vec3 fine=texture2D(chop,mat2(.6,.8,-.8,.6)*p/3.4+t*vec2(.031,.022)).rgb-.5;
      #else
      vec3 fine=.7*near.yzx;
      #endif
      vec2 slope=.30*broad.xy+.34*near.xy+.20*fine.xy;
      vec3 n=normalize(vec3(slope.x,1.,slope.y));
      float fresnel=.03+.97*pow(1.-max(0.,dot(n,v)),5.);
      float light=.18+.82*daylight;
      vec3 water=mix(vec3(.016,.125,.165),vec3(.055,.335,.355),clamp(.46+.9*broad.z+.9*near.z+.5*fine.z,0.,1.))*light;
      // The water takes the colour of the light that falls into it.
      water*=mix(vec3(1.),horizon/max(.02,dot(horizon,vec3(.3,.59,.11))),.6);
      vec3 bounce=reflect(-v,n);
      vec3 sky=mix(horizon,horizon*vec3(.42,.62,.93),smoothstep(.02,.75,bounce.y));
      // Quay and hull stand between the water beside them and the sky.
      float hull=length(vec2(max(0.,abs(p.x+2.*slope.x)-13.),p.y+13.+5.*slope.y));
      float wall=max(smoothstep(-8.6,-5.4,p.y+7.*slope.y),1.-smoothstep(2.6,7.2,hull));
      // Behind the quay's edge this is a canal, with a strip of open sky over the middle.
      float canal=step(-5.,p.y);
      wall*=1.-.45*canal;
      sky=mix(sky,vec3(.115,.10,.085)*(.35+light),.80*wall);
      water*=1.-.35*wall;
      // Between its walls it mirrors sunlit stone and that sky, and at night the lamps above.
      sky+=canal*(sunColour*vec3(.30,.25,.19)+lamps*vec3(.46,.26,.11));
      vec3 col=mix(water,sky,min(.86,max(fresnel,canal*(.22+.5*slope.x+.5*slope.y))));
      float toSun=max(0.,dot(bounce,sunDir));
      col+=sunColour*(1.6*pow(toSun,420.)+.14*pow(toSun,24.))*(1.-.75*wall);
      // The lamp posts of the quay, drawn out over the ripples.
      float post=mod(p.x-2.+7.5,15.)-7.5;
      col+=lamps*vec3(1.,.55,.20)*.55*exp(-.42*pow(post+9.*slope.x,2.)-.11*abs(p.y+5.))*step(p.y,-5.)*(.55+2.4*max(0.,near.y+fine.x));
      col+=vec3(.55,.62,.60)*light*smoothstep(-5.75,-5.32,p.y+1.1*near.z)*(1.-canal)*.55;
      col=mix(col,horizon,smoothstep(60.,850.,dist)*.85);
      #ifdef HARBOUR_MIRROR
      vec2 uv=.5+.5*screen.xy/screen.w + .43*slope;
      vec4 image=texture2D(harbour,clamp(uv,0.,1.));
      col=mix(col,image.rgb*vec3(.77,.85,.85),image.a*(.37+.4*fresnel));
      #endif
      gl_FragColor=vec4(filmGrade(col),1.);
    }`,
    },
    {
      attributes: ['position'],
      uniforms: ['worldViewProjection', 't', 'daylight', 'lamps', 'eye', 'horizon', 'sunDir', 'sunColour'],
      samplers: ['chop', 'harbour'],
    },
  );
  material.setTexture('chop', chop);
  if (rich) material.setDefine('HARBOUR_RICH', true);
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
  mesh.material = material;
  const colour = new Vector3();
  return {
    reflect(ship: TransformNode) {
      if (mirror && district) mirror.renderList = [...district.getChildMeshes(), ...ship.getChildMeshes()];
    },
    update(t: number, eye: Vector3) {
      const { key, lampLevel, lightDirection, directDaylight = 1 } = sky,
        { fogColor } = scene;
      material
        .setFloat('t', t)
        .setFloat('daylight', directDaylight)
        .setFloat('lamps', lampLevel)
        .setVector3('eye', eye)
        .setVector3('sunDir', lightDirection)
        .setVector3('horizon', colour.set(fogColor.r, fogColor.g, fogColor.b))
        .setVector3('sunColour', colour.set(key.diffuse.r, key.diffuse.g, key.diffuse.b).scaleInPlace(key.intensity));
    },
    dispose() {
      mirror?.dispose();
      chop.dispose();
      mesh.dispose();
      material.dispose();
    },
  };
}
