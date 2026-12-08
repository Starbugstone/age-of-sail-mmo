import { shoreDepthGLSL } from './shore';
import { skyGLSL } from './sky';
import { waveGLSL } from './waves';

export const waterVertex = `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;

uniform float seconds;
varying vec3 surfacePos, normal;
varying float ridge, oldFold, seabedDepth;
varying vec3 skyReflection, hazeColor;
uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
#define REFLECTION
${skyGLSL}
${shoreDepthGLSL}

void main(){
  vec2 local=gridPoint(position.xz), p=gridCentre+local;
  vec3 displacement;
  seabedDepth=depthAt((p-shoreBounds.xy)*shoreBounds.zw);
  // Texture-only legacy shores still colour the water. Displace at finite depth
  // only when the region also supplies the CPU elevation grid and ray atlas.
  float waveDepth=textureSize(phaseMap,0).x>1?seabedDepth:1000.;
  vec2 crests;
  surfaceBands(local,waveDepth,gridSpacing(local),displacement,normal,crests);
  surfacePos=vec3(p.x,0.,p.y)+displacement;
  ridge=crests.x;
  oldFold=crests.y;
  vec3 ray=normalize(surfacePos-cameraPosition);
  vec3 mirror=reflect(ray,normal);
  mirror.y=max(.012,mirror.y);
  skyReflection=skyColor(normalize(mirror),true);
  hazeColor=horizon(ray);

  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

export const waterFragment = `precision highp float;
uniform float amplitudeSum,surfPhase,seconds,breaking,visibility,detail,windStrength,patchContrast,spumeStrength,windrows;
uniform vec2 windTo,patchOffset;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds;
uniform sampler2D wakeMap,detailMap,foamMap,clouds;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,seabedDepth;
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
  #ifdef WATER_LOW
  float tails=field.b;
  #else
  float tails=texture2D(detailMap,(lane-vec2(19.,0.))*vec2(.0012,.008)+field.rg*.021).b;
  #endif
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
  // The longest texture band carries relief through the geometry LOD. Rotate each sampled
  // slope back into world space before adding it. All bands use mipmaps in screen space.
  vec2 oceanUV=vec2(dot(p,windTo),dot(p,across));
  vec2 slip=vec2(dot(drift,windTo),dot(drift,across));
  #ifdef WATER_HIGH
  vec3 rolls=texture2D(detailMap,(oceanUV+slip*.18)*vec2(.0023,.0017)).rgb;
  vec2 warped=oceanUV+(rolls.rg-.5)*1.8+(field.rg-.5)*3.;
  #else
  vec3 rolls=field;
  vec2 warped=oceanUV;
  #endif
  vec3 longRipple=texture2D(detailMap,(warped+slip*.14)*vec2(.013,.009)).rgb;
  mat2 turn=mat2(.8,.6,-.6,.8);
  vec2 crossUV=turn*(warped+slip*.09);
  vec3 smallRipple=texture2D(detailMap,crossUV*.048).rgb;
  vec2 slope=(rolls.rg-.5)*(.23+.35*breaking)+(longRipple.rg-.5)*.49+((smallRipple.rg-.5)*turn)*.26;
  #ifdef WATER_HIGH
  slope+=(texture2D(detailMap,(warped+slip*.06)*.14).rg-.5)*.12;
  #endif
  vec2 faceSlope=windTo*slope.x+across*slope.y;
  vec3 N=normalize(normal+vec3(faceSlope.x,0.,faceSlope.y)*(.62+.62*windStrength+.66*gustMask));
  vec3 sun=mix(moonDir,sunDir,day);
  vec3 halfVector=normalize(view+sun);
  float facing=clamp(dot(N,view),0.,1.);
  float fresnel=.028+.79*pow(1.-facing,5.);
  float depth=seabedDepth+surfacePos.y;
  float shallow=1.-smoothstep(.2,14.,depth);
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  float litFace=clamp(.5+dot(N.xz,normalize(sun.xz))*(2.3-.48*breaking),0.,1.);
  vec3 deep=mix(vec3(.012,.073,.12),vec3(.065,.255,.31),.72*litFace+.28*shoulder);
  deep=mix(deep,vec3(.09,.43,.42)+vec3(.04,.08,.04)*litFace,shallow);
  // Light through a thinning shoulder is strongest looking into the light, beneath the foam.
  #ifdef WATER_HIGH
  float through=shoulder*smoothstep(.025,.19,ridge)*(.30+.70*max(0.,dot(-view,sun)));
  deep+=vec3(.045,.20,.135)*through;
  #endif
  deep*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  vec3 reflected=skyReflection;
  #ifdef WATER_HIGH
  {
    vec3 ray=reflect(-view,N);
    vec2 uv=vec2(atan(ray.x,ray.z)*.15915494+seconds*.000035,asin(clamp(ray.y,0.,1.))*.63661977);
    vec3 skyPatch=textureLod(clouds,uv,3.+2.5*smoothstep(90.,1200.,dist)).rgb;
    float cloudLight=skyPatch.b-.48*skyPatch.r;
    reflected=max(vec3(0.),reflected+vec3(.32,.33,.32)*cloudLight*(.3+.7*day)*(.6+.4*overcast));
  }
  #endif
  vec3 color=mix(deep,reflected,fresnel)*(1.-.31*gustMask);
  // Broaden the solar highlight by unresolved normal variation across this pixel.

  float rough=.05+.055*gustMask+.036*overcast+.014*(1.-day);
  float nh=max(dot(N,halfVector),0.), a2=rough*rough;
  #ifdef WATER_HIGH
  vec3 dx=dFdx(N),dy=dFdy(N);
  a2+=min(.035,.22*(dot(dx,dx)+dot(dy,dy)));
  #endif
  float denom=(1.-nh*nh)+a2*nh*nh;
  float glitter=.014*a2/(denom*denom+.000005);
  vec3 gleam=mix(vec3(.68,.81,1.),mix(vec3(1.,.96,.79),vec3(1.,.57,.225),dusk),day);
  color+=gleam*glitter*(.32+.68*fresnel)*(1.-overcast*.92);
  float swirl=longRipple.b*.60+smallRipple.b*.40;
  float broken=smoothstep(.35,.68,swirl);
  // A crest breaks in patches. At distance the broad roll texture carries the unresolved chop.
  #ifdef WATER_HIGH
  float family=texture2D(detailMap,(warped+slip*.07)*vec2(.0031,.0049)+vec2(.37,.11)).b;
  #else
  float family=field.b;
  #endif
  float chop=(rolls.g-.5)*breaking*.23;
  float threshold=mix(.16,.095,breaking)+(.5-family)*.22;
  // Coarse sheets split into porous lace as a breaker spills down its back.
  #ifdef WATER_LOW
  vec3 bubbles=smallRipple;
  #else
  vec3 bubbles=texture2D(foamMap,(warped+slip*.065)*vec2(.041,.062)+longRipple.rg*.016).rgb;
  #endif
  float lip=smoothstep(threshold-.02,threshold+.12,ridge+chop+(swirl-.5)*.11+(bubbles.b-.5)*.11)*breaking;
  float residue=smoothstep(threshold-.035,threshold+.075,oldFold+chop)*breaking;
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  float wake=0.;
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.))))wake=texture2D(wakeMap,wakeUV).r;
  float shorePhase=3.1*depth-surfPhase+5.*swirl;
  float wet=smoothstep(.0,.22,seabedDepth)*smoothstep(.0,.2,depth)*(1.-smoothstep(.4,2.4,depth));
  float surf=wet*(1.-smoothstep(80.,400.,dist))*(.48+.45*cos(shorePhase)*(1.-smoothstep(.6,2.8,fwidth(shorePhase))));
  float cell=1.-smoothstep(.018,.15,abs(smallRipple.b-.5));
  float churn=smoothstep(.22,.62,.48*wake+.5*swirl+.3*smallRipple.b);
  #ifdef WATER_HIGH
  float flakes=smallRipple.b;
  flakes=texture2D(foamMap,(oceanUV+slip*.045)*vec2(.127,.219)+rolls.rb*.041).b;
  float sheet=smoothstep(.42,.79,bubbles.b+.15*lip+.16*(broken-.5)+.37*(flakes-.5));
  float froth=clamp(.055+.56*sheet+(.56*bubbles.r+.34*bubbles.g)*(.30+1.04*flakes),0.,1.);
  float foam=lip*froth+residue*(.16*bubbles.r+.12*bubbles.g)*(.24+1.2*flakes);
  #else
  float foam=lip*(.32+.68*broken);
  #endif
  foam+=surf*(.46+.47*cell)+wake*churn*(.51+.39*broken+.19*cell);
  #ifdef WATER_HIGH
  if(spumeStrength>0.){
    vec2 filament=(warped+slip*.065)*vec2(.005,.051)+longRipple.rg*.035;
    float fibres=texture2D(detailMap,filament).b;
    float threads=smoothstep(.36,.69,fibres)*smoothstep(.28,.65,tails);
    foam+=spumeStrength*threads*(.035+.52*residue+.17*lip)*(.42+.58*froth);
  }
  if(windrows>.5 && windStrength>.43){
    float rows=texture2D(detailMap,(warped+slip*.055)*vec2(.00091,.013)+field.rg*.075).b;
    foam+=smoothstep(.43,1.35,windStrength)*.21*smoothstep(.51,.76,rows)*smoothstep(.24,.62,tails);
  }
  #endif
  vec3 spume=mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
  color=mix(color,spume,min(.96,foam));
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans);
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
