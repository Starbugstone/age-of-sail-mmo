import { shoreDepthGLSL } from './shore';
import { skyGLSL } from './sky';
import { waveGLSL } from './waves';

export const waterVertex = `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec2 gridCentre;
uniform float seconds;
varying vec3 surfacePos, normal;
varying float ridge, seabedDepth;
varying vec3 skyReflection, hazeColor;
uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
#define REFLECTION
${skyGLSL}
${shoreDepthGLSL}

void main(){
  vec2 p=gridCentre+position.xz;
  vec3 displacement;
  seabedDepth=depthAt((p-shoreBounds.xy)*shoreBounds.zw);
  // Texture-only legacy shores still colour the water. Displace at finite depth
  // only when the region also supplies the CPU elevation grid and ray atlas.
  float waveDepth=textureSize(phaseMap,0).x>1?seabedDepth:1000.;
  surface(p,waveDepth,displacement,normal,ridge);
  // Distant geometry is below a pixel. Fade displacement smoothly before spacing undersamples it.
  float resolved=1.-smoothstep(220.,1500.,length(position.xz));
  surfacePos=vec3(p.x,0.,p.y)+displacement*resolved;
  normal=normalize(mix(vec3(0.,1.,0.),normal,resolved));
  ridge*=resolved;
  vec3 ray=normalize(surfacePos-cameraPosition);
  vec3 mirror=reflect(ray,normal);
  mirror.y=max(.012,mirror.y);
  skyReflection=skyColor(normalize(mirror),true);
  hazeColor=horizon(ray);

  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

export const waterFragment = `precision highp float;
uniform float seconds,breaking,visibility,detail,windStrength;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds;
uniform sampler2D wakeMap,detailMap;
varying vec3 surfacePos,normal;
varying float ridge,seabedDepth;
varying vec3 skyReflection,hazeColor;
uniform vec3 sunDir,moonDir;
uniform float day,dusk,overcast;
void main(){
  vec2 p=surfacePos.xz;
  vec3 view=cameraPosition-surfacePos;
  float dist=length(view); view/=max(.01,dist);
  vec2 drift=vec2(.73,-.48)*seconds;
  // Long rolls disturb the periodic detail coordinates before the two shorter bands enter.
  vec3 rolls=texture2D(detailMap,(p+drift)*.0027).rgb;
  p+=(rolls.rg-.5)*3.2;
  vec3 longRipple=texture2D(detailMap,(p+drift*.48)*.018).rgb;
  vec2 crossUV=vec2(.79*p.x-.61*p.y,.61*p.x+.79*p.y);
  vec3 smallRipple=texture2D(detailMap,(crossUV-drift*.38)*.071).rgb;
  vec2 slope=(rolls.rg-.5)*.44+(longRipple.rg-.5)*.48+(smallRipple.rg-.5)*.23;
  if(detail>.5) slope+=(texture2D(detailMap,(p.yx+drift*.22)*.21).rg-.5)*.11;
  vec3 N=normalize(normal+vec3(slope.x,0.,slope.y)*(.40+.72*windStrength));
  vec3 sun=mix(moonDir,sunDir,day);
  vec3 halfVector=normalize(view+sun);
  float facing=clamp(dot(N,view),0.,1.);
  float fresnel=.032+.58*pow(1.-facing,4.0);
  float depth=seabedDepth+surfacePos.y;
  float shallow=1.-smoothstep(.2,14.,depth);
  float tilt=clamp(.5+(N.z*.73-N.x*.68)*2.1,0.,1.);
  vec3 deep=mix(vec3(.014,.081,.14),vec3(.03,.219,.31),tilt);
  deep=mix(deep,vec3(.087,.48,.46)+vec3(.05,.07,.00)*tilt,shallow);
  float crest=smoothstep(.018,.19,ridge)*clamp(.45+dot(-sun.xz,N.xz)*2.,0.,1.);
  deep+=vec3(.04,.17,.12)*crest;
  deep*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  vec3 sky=skyReflection;
  vec3 color=mix(deep,sky,fresnel);
  float rough=.048+.032*overcast+.014*(1.-day)+.055*smoothstep(220.,2400.,dist);
  float nh=max(dot(N,halfVector),0.), a2=rough*rough;
  float denom=(1.-nh*nh)+a2*nh*nh;
  float glitter=.013*a2/(denom*denom+.000004);
  vec3 gleam=mix(vec3(.68,.81,1.),mix(vec3(1.,.96,.79),vec3(1.,.57,.225),dusk),day);
  color+=gleam*glitter*(.32+.68*fresnel)*(1.-overcast*.92);
  float swirl=longRipple.b*.61+smallRipple.b*.39;
  float broken=smoothstep(.36,.68,swirl);
  float whitecap=smoothstep(.079-.032*breaking,.17-.063*breaking,ridge+(.53-swirl)*.145)*min(1.,breaking*1.6);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  float wake=0.;
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.))))wake=texture2D(wakeMap,wakeUV).r;
  float surf=(1.-smoothstep(.05,2.4,depth))*(.48+.52*cos(3.1*depth-seconds*1.45+5.*swirl));
  float cell=1.-smoothstep(.025,.17,abs(smallRipple.b-.52));
  float churn=smoothstep(.22,.62,.48*wake+.5*swirl+.3*smallRipple.b);
  float foam=clamp((whitecap*(.20+.80*broken)+surf*.85)*(.47+.53*cell)+wake*churn*(.51+.39*broken+.19*cell),0.,.94);
  vec3 spume=mix(vec3(.29,.40,.48),mix(vec3(.79,.86,.84),vec3(.92,.78,.62),dusk),day);
  color=mix(color,spume,foam);
  float haze=1.-exp(-pow(dist/visibility*1.35,1.4));
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
