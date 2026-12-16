import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Scene } from '@babylonjs/core/scene';

// One position quad and one 16-float instance per panel or rope span. For a panel
// each column carries a corner in world space, plus one component of the UV rect.
// Rope spans instead carry two endpoints, width, opacity and a dyed colour.
const vertexSource = `precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform vec3 cameraPosition, sunlight;
uniform float pixelAngle;
varying vec4 tint;
varying vec2 uv;
varying float panel;

void main(){
  #ifdef INSTANCES
  vec3 a=world0.xyz,b=world1.xyz;
  vec3 p=mix(a,b,position.x);
  panel=world3.w;
  if(panel>0.){
    vec3 c=world2.xyz,d=world3.xyz;
    vec2 st=vec2(position.x,.5+.5*position.y);
    p=mix(p,mix(c,d,st.x),st.y);
    uv=vec2(world0.w,world1.w)+st*vec2(world2.w,world3.w);
    vec3 normal=cross(b+d-a-c,c+d-a-b);
    normal*=inversesqrt(max(1.e-9,dot(normal,normal)));
    vec3 viewDir=normalize(cameraPosition-p);
    float diffuse=abs(dot(normal,sunlight));
    float spec=pow(abs(dot(normal,normalize(viewDir+sunlight))),12.);
    tint=vec4(vec3(.69+.37*diffuse)+vec3(.18,.22,.24)*spec,abs(dot(normal,viewDir)));
  }else{
    vec3 side=cross(b-a,cameraPosition-p);
    side*=inversesqrt(max(.0000001,dot(side,side)));
    float pixel=length(cameraPosition-p)*pixelAngle;
    float width=max(pixel*.96,world0.w);
    p+=side*position.y*width;
    tint=vec4(world2.rgb,world1.w*min(1.,world0.w/width));
    uv=vec2(position.x*2.-1.,position.y);
  }
  gl_Position=viewProjection*vec4(p,1.);
  #else
  gl_Position=vec4(0.);
  #endif
}`;

const fragmentSource = `precision highp float;
varying vec4 tint;
varying vec2 uv;
varying float panel;
uniform float darkness, spread, floating, opacity, tow;

// Filter the two directions of twine independently. Below pixel resolution
// preserve the average coverage instead of letting the diamonds flicker.
float cord(float p, float radius) {
  float pixel=max(.001,fwidth(p));
  float d=abs(fract(p+.5)-.5);
  float mask=1.-smoothstep(radius-.58*pixel,radius+.58*pixel,d);
  return mix(mask,2.*radius,smoothstep(.33,.9,pixel));
}
float weave(vec2 grid, float radius){
  float a=cord(grid.x-grid.y,radius);
  float b=cord(grid.x+grid.y,radius);
  return a+b-.82*a*b;
}
void main(){
  vec3 colour;
  float alpha;
  if(panel>0.){
    float u=uv.x*6.2831853;
    float v=uv.y;
    float pleat=cos(10.*u+1.3*v+.7*sin(3.*u+v));
    float ridge=sin(5.*u-.7*v);
    float water=floating*smoothstep(.0,.19,v);
    float gathered=(1.-spread)*(1.-smoothstep(.06,.68,v));
    vec2 grid=uv+vec2(.004*sin(7.*u+4.*v)*v,.009*sin(13.*u+2.*v));
    float tied=weave(grid*vec2(36.,15.),.075+.037*gathered);
    float loose=weave(grid*vec2(218.,17.),.078);
    float knots=mix(tied,loose,spread);
    float seams=cord(10.*uv.x,.017);
    float binding=1.-smoothstep(.003,.016,v);
    float edge=max(seams*.52,binding);
    float fibre=.89+.15*pleat+.09*ridge+.06*sin(31.*u+v*7.);
    vec3 hemp=mix(vec3(.47,.35,.22),vec3(.81,.68,.44),.5+.45*pleat);
    vec3 damp=mix(vec3(.35,.52,.46),vec3(.055,.25,.31),smoothstep(.04,.31,v));
    colour=mix(hemp,damp,water)*tint.rgb*fibre;
    colour=mix(colour,vec3(.28,.205,.135),edge*.56);
    float bunch=.06+.20*gathered+.08*(1.-tint.a)+.11*spread;
    alpha=mix(bunch,.96,max(knots,edge));
    alpha*=1.-floating*smoothstep(.048,.37,v);
    if(tow>0.){
      float aft=1.-abs(2.*uv.x-1.);
      float across=(1.-v)*sign(uv.x-.5);
      vec2 warp=vec2(across, aft+.18*v*(1.-aft));
      warp.y+=.008*sin(warp.x*12.+aft*4.)*(1.-aft);
      float diamond=weave(warp*vec2(9.,19.),.078);
      float seam=cord(3.*across,.019);
      float thread=max(diamond,seam);
      float wet=smoothstep(.0,.93,v)*(.35+.65*aft);
      vec3 twine=mix(vec3(.81,.64,.39),vec3(.39,.55,.44),wet);
      colour=mix(colour,mix(vec3(.035,.18,.19),twine,thread)*fibre*tint.rgb,tow);
      alpha=mix(alpha,mix(.24,.99,thread)*(1.-.24*wet),tow);
    }
  }else{
    float edge=smoothstep(.15,1.,abs(uv.y));
    colour=tint.rgb*(1.12-.46*edge-.22*uv.y);
    alpha=tint.a*(1.-edge)*(1.-.17*uv.x*uv.x);
  }
  colour*=mix(vec3(1.),vec3(.32,.44,.55),darkness);
  gl_FragColor=vec4(colour,alpha*opacity);
}`;

export function netMaterial(scene: Scene) {
  const material = new ShaderMaterial(
    'tarred hemp and wet twine',
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position'],
      uniforms: [
        'viewProjection',
        'cameraPosition',
        'sunlight',
        'pixelAngle',
        'darkness',
        'spread',
        'floating',
        'tow',
        'opacity',
      ],
      needAlphaBlending: true,
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  return material;
}
