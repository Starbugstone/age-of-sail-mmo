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
uniform float seconds,breaking,visibility,detail,windStrength,patchContrast,spumeStrength,windrows;
uniform vec2 windTo,patchOffset;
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
  // Look up the passing air mass in wind coordinates. Broad gust fronts break into
  // narrower downwind tails; the water remains anchored when the camera orbits.
  vec2 air=p-patchOffset, across=vec2(windTo.y,-windTo.x);
  vec2 lane=vec2(dot(air,windTo),dot(air,across));
  vec3 field=texture2D(detailMap,lane*vec2(.00062,.00195)).rgb;
  float gustBody=smoothstep(.35,.68,field.b);
  float tails=texture2D(detailMap,(lane-vec2(19.,0.))*vec2(.0012,.008)+field.rg*.021).b;
  // A squall footprint has a soft broad front and trailing fingers. Stagger the
  // fronts in adjacent lanes so a still frame retains a signed direction cue.
  vec2 cells=lane/vec2(114.,45.);
  cells.x+=.47*floor(cells.y);
  vec2 tile=floor(cells), q=fract(cells)-.5;
  float jitter=fract(sin(dot(tile,vec2(17.31,41.73)))*137.19);
  q.y+=(jitter-.5)*.19+(field.r-.5)*.12;
  float taper=mix(.23,.075,smoothstep(-.3,.41,q.x));
  float front=smoothstep(-.47,-.29,q.x)*(1.-smoothstep(.0,.48,q.x))
              *(1.-smoothstep(taper*.37,taper,abs(q.y)));
  float gustMask=clamp(.59*gustBody+front*(.32+.46*tails)+.24*smoothstep(.43,.69,tails)*gustBody,0.,1.)
              *patchContrast*(1.-.86*breaking);
  vec2 drift=-patchOffset;
  // Long rolls disturb the periodic detail coordinates before the two shorter bands enter.
  vec3 rolls=texture2D(detailMap,(p+drift)*.0027).rgb;
  p+=(rolls.rg-.5)*3.2;
  vec3 longRipple=texture2D(detailMap,(p+drift*.48)*.018).rgb;
  vec2 shortBand=p+drift*.38;
  vec2 crossUV=vec2(.79*shortBand.x-.61*shortBand.y,.61*shortBand.x+.79*shortBand.y);
  vec3 smallRipple=texture2D(detailMap,crossUV*.071).rgb;
  vec2 slope=(rolls.rg-.5)*.44+(longRipple.rg-.5)*.48+(smallRipple.rg-.5)*.23;
  if(detail>.5) slope+=(texture2D(detailMap,(p.yx+drift.yx*.22)*.21).rg-.5)*.11;
  // Above a fresh breeze the swell carries the relief: more fine slope only bands the faces.
  vec3 N=normalize(normal+vec3(slope.x,0.,slope.y)*(.40+.72*min(windStrength,.95)+.80*gustMask));
  vec3 sun=mix(moonDir,sunDir,day);
  vec3 halfVector=normalize(view+sun);
  float facing=clamp(dot(N,view),0.,1.);
  float fresnel=.032+.58*pow(1.-facing,4.0);
  float depth=seabedDepth+surfacePos.y;
  float shallow=1.-smoothstep(.2,14.,depth);
  float tilt=clamp(.5+(N.z*.73-N.x*.68)*2.1,0.,1.);
  // Deep marine #173E59 towards ocean blue #327B91: teal-leaning, as in the concept sea, not ultramarine.
  vec3 deep=mix(vec3(.013,.084,.128),vec3(.03,.232,.298),tilt);
  deep=mix(deep,vec3(.087,.48,.46)+vec3(.05,.07,.00)*tilt,shallow);
  float crest=smoothstep(.018,.19,ridge)*clamp(.45+dot(-sun.xz,N.xz)*2.,0.,1.);
  deep+=vec3(.04,.17,.12)*crest;
  deep*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  vec3 sky=skyReflection;
  vec3 color=mix(deep,sky,fresnel)*(1.-.40*gustMask);
  float rough=.048+.082*gustMask+.032*overcast+.014*(1.-day)+.055*smoothstep(220.,2400.,dist);
  float nh=max(dot(N,halfVector),0.), a2=rough*rough;
  float denom=(1.-nh*nh)+a2*nh*nh;
  float glitter=.013*a2/(denom*denom+.000004);
  vec3 gleam=mix(vec3(.68,.81,1.),mix(vec3(1.,.96,.79),vec3(1.,.57,.225),dusk),day);
  color+=gleam*glitter*(.32+.68*fresnel)*(1.-overcast*.92);
  float swirl=longRipple.b*.61+smallRipple.b*.39;
  float broken=smoothstep(.36,.68,swirl);
  // Whitecaps come in families: a slow, broad field gathers them so the far sea is not an even sprinkle.
  float family=texture2D(detailMap,(surfacePos.xz+drift*.3)*.0043+vec2(.37,.11)).b;
  float whitecap=smoothstep(.079-.032*breaking,.17-.063*breaking,ridge+(.53-swirl)*.145+(family-.52)*.085)*min(1.,breaking*2.1);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  float wake=0.;
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.))))wake=texture2D(wakeMap,wakeUV).r;
  float surf=(1.-smoothstep(.05,2.4,depth))*(.48+.52*cos(3.1*depth-seconds*1.45+5.*swirl));
  float cell=1.-smoothstep(.025,.17,abs(smallRipple.b-.52));
  float churn=smoothstep(.22,.62,.48*wake+.5*swirl+.3*smallRipple.b);
  float foam=clamp((whitecap*(.20+.80*broken)+surf*.85)*(.47+.53*cell)+wake*churn*(.51+.39*broken+.19*cell),0.,.94);
  if(spumeStrength>0.){
    // Wind tears the crest into short filaments. Longer rows collect in the lanes between breakers.
    float fibres=texture2D(detailMap,lane*vec2(.006,.085)+field.rg*.032).b;
    float threads=smoothstep(.51,.77,fibres)*smoothstep(.38,.64,tails);
    foam+=spumeStrength*threads*(.12+.43*whitecap);
  }
  if(windrows>.5 && windStrength>.43){
      float rows=texture2D(detailMap,lane*vec2(.00078,.019)+field.rg*.045).b;
      foam+=smoothstep(.43,1.35,windStrength)*.28*smoothstep(.57,.77,rows)*smoothstep(.24,.62,tails);
  }
  vec3 spume=mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
  color=mix(color,spume,min(.96,foam));
  float haze=1.-exp(-pow(dist/visibility*1.35,1.4));
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
