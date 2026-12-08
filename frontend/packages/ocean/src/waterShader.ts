import { shoreDepthGLSL } from './shore';
import { skyGLSL } from './sky';
import { waveGLSL } from './waves';

export const waterVertex = `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec2 windTo,patchOffset;
uniform sampler2D detailMap;

varying vec3 surfacePos, normal;
varying float ridge, oldFold, missingVariance, seabedDepth;
varying vec3 skyReflection,hazeColor,field;
varying vec3 breakerPhase;
uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
#define REFLECTION
${skyGLSL}
${shoreDepthGLSL}

void main(){
  vec2 local=gridPoint(position.xz), p=gridCentre+local;
  vec3 base=vec3(p.x,0.,p.y);
  vec4 clip=viewProjection*vec4(base,1.);
  float spacing=gridSpacing(local);
  // A vertex whose entire incident cells and wave envelope miss the frustum
  // can keep its undisplaced clip position. No affected triangle reaches a pixel.
  float guard=(3.*max(spacing,2.)+2.*amplitudeSum+3.)
            *(2.+max(length(viewProjection[0].xy),length(viewProjection[1].xy)));
  if(max(abs(clip.x),abs(clip.y))>clip.w+guard) {
    breakerPhase=vec3(0.);surfacePos=base;normal=vec3(0.,1.,0.); ridge=0.;oldFold=0.;missingVariance=0.;
    seabedDepth=80.;field=vec3(.5);skyReflection=vec3(0.);hazeColor=rainHaze;gl_Position=clip;return;
  }
  // Interpolation of unwrapped linear phase is exact on every triangle.
  breakerPhase=vec3(dot(waveK[4].xy,local),dot(waveK[6].xy,local),dot(waveK[10].xy,local))
    +vec3(waveK[4].w,waveK[6].w,waveK[10].w)-waveSeconds*vec3(waveK[4].z,waveK[6].z,waveK[10].z);
  vec3 displacement;
  seabedDepth=depthAt((p-shoreBounds.xy)*shoreBounds.zw);
  // Texture-only legacy shores still colour the water. Displace at finite depth
  // only when the region also supplies the CPU elevation grid and ray atlas.
  float waveDepth=textureSize(phaseMap,0).x>1?seabedDepth:1000.;
  vec3 crests;
  surfaceBands(local,waveDepth,spacing,displacement,normal,crests);
  surfacePos=vec3(p.x,0.,p.y)+displacement;
  ridge=crests.x;
  oldFold=crests.y;
  missingVariance=crests.z;
  vec3 ray=normalize(surfacePos-cameraPosition);
  vec3 mirror=reflect(ray,normal);
  mirror.y=max(.012,mirror.y);
  vec3 zenith=mix(vec3(.045,.07,.13),mix(vec3(.18,.39,.62),vec3(.39,.34,.45),dusk),day);
  float elevation=clamp(mirror.y,0.,1.);
  skyReflection=mix(horizon(mirror),mix(zenith,rainHaze,overcast),1.-exp(-5.*elevation));
  #ifdef WATER_HIGH
  // Only the broad geometric normal steers the cloud deck; wind ripples steer the glitter.
  if(overcast<.93){
    float angle=dot(mirror.xz,mirror.xz)>1.e-7?atan(mirror.x,mirror.z):0.;
    vec2 uv=vec2(angle*.15915494+cloudOffset,asin(elevation)*.63661977);
    vec3 cloud=textureLod(clouds,uv,4.+1.5*smoothstep(100.,1000.,length(surfacePos-cameraPosition))).rgb;
    float light=clamp(mix(cloud.b,cloud.g,dusk)/max(.08,cloud.r),0.,1.)*smoothstep(.05,.25,cloud.r);
    vec3 deck=mix(vec3(.29,.36,.46),mix(vec3(.88,.9,.88),vec3(1.,.62,.36),dusk),light);
    skyReflection=mix(skyReflection,deck*(.27+.73*day),(1.-smoothstep(.4,.93,overcast))*smoothstep(.24,.81,cloud.r)*.72);
  }
  #endif
  vec2 airUV=vec2(dot(surfacePos.xz,windTo),dot(surfacePos.xz,vec2(windTo.y,-windTo.x)));
  field=textureLod(detailMap,airUV*vec2(.00062,.00195)+patchOffset,max(1.,log2(max(1.,spacing)))).rgb;
  hazeColor=horizon(ray);

  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

export const waterFragment = `precision highp float;
uniform float amplitudeSum,surfPhase,breaking,visibility,windStrength,patchContrast,spumeStrength;
uniform vec2 windTo,patchOffset,longDrift,shortDrift,laceDrift,streakDrift;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds;
uniform sampler2D wakeMap,detailMap,foamMap;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,missingVariance,seabedDepth;
varying vec3 skyReflection,hazeColor,field;
varying vec3 breakerPhase;
uniform vec3 sunDir,moonDir;
uniform float day,dusk,overcast;
void main(){
  vec2 p=surfacePos.xz;
  vec3 view=cameraPosition-surfacePos;
  float dist=length(view); view/=max(.01,dist);
  if(dist>=visibility){gl_FragColor=vec4(hazeColor,1.);return;}
  // Look up the passing air mass in wind coordinates. Broad gust fronts break into
  // narrower downwind tails; the water remains anchored when the camera orbits.
  vec2 across=vec2(windTo.y,-windTo.x);
  vec2 oceanUV=vec2(dot(p,windTo),dot(p,across));

  float gustMask=smoothstep(.33,.74,field.b)*patchContrast*(1.-.86*breaking);

  vec2 warped=oceanUV+(field.rg-.5)*3.;
  mat2 turn=mat2(.8,.6,-.6,.8);
  vec3 longRipple=texture2D(detailMap,warped*vec2(.010,.008)+longDrift).rgb;
  vec3 smallRipple=texture2D(detailMap,turn*warped*.036+shortDrift).rgb;
  vec2 slope=(longRipple.rg-.5)*(.53+.13*breaking)+((smallRipple.rg-.5)*turn)*.26;
  vec2 faceSlope=windTo*slope.x+across*slope.y;
  vec3 N=normalize(normal+vec3(faceSlope.x,0.,faceSlope.y)*(.62+.62*windStrength+.66*gustMask));
  vec3 sun=mix(moonDir,sunDir,day);

  float facing=clamp(dot(N,view),0.,1.);
  float fresnel=.028+.79*pow(1.-facing,5.);
  float depth=seabedDepth+surfacePos.y;
  float shallow=1.-smoothstep(.2,14.,depth);
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec2 solar=sun.xz/max(length(sun.xz),.0001);
  float litFace=clamp(.5+sunVisible*dot(N.xz,solar)*(2.3-.48*breaking),0.,1.);
  vec3 deep=mix(vec3(.012,.073,.12),vec3(.065,.255,.31),.72*litFace+.28*shoulder);
  deep=mix(deep,vec3(.09,.43,.42)+vec3(.04,.08,.04)*litFace,shallow);
  // Light through a thinning shoulder is strongest looking into the light, beneath the foam.
  #ifdef WATER_HIGH
  float through=shoulder*smoothstep(.025,.19,ridge)*(.46+.54*sunVisible*max(0.,dot(-view,sun)));
  deep+=vec3(.045,.20,.135)*through;
  #endif
  deep*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  vec3 reflected=skyReflection;
  vec3 color=mix(deep,reflected,fresnel)*(1.-.31*gustMask);
  // Broaden the solar highlight by unresolved normal variation across this pixel.

  #ifdef WATER_HIGH
  vec3 dx=dFdx(N),dy=dFdy(N);
  #endif
  if(overcast<.93){
  vec3 halfVector=normalize(view+sun);
  float rough=.05+.055*gustMask+.036*overcast+.014*(1.-day);
  float nh=max(dot(N,halfVector),0.), a2=rough*rough;
  #ifdef WATER_HIGH
  a2+=min(.035,.22*(dot(dx,dx)+dot(dy,dy)));
  #endif
  float denom=(1.-nh*nh)+a2*nh*nh;
  float glitter=.014*a2/(denom*denom+.000005);
  vec3 gleam=mix(vec3(.68,.81,1.),mix(vec3(1.,.96,.79),vec3(1.,.57,.225),dusk),day);
  color+=gleam*glitter*(.32+.68*fresnel)*(1.-overcast*.92);
  }
  float swirl=longRipple.b*.60+smallRipple.b*.40;
  float broken=smoothstep(.35,.68,swirl);
  float family=field.b;
  float threshold=mix(.135,.095,breaking)+(.5-family)*.17;
  float lip=smoothstep(threshold-.025,threshold+.11,ridge+(swirl-.5)*.11)*min(1.,2.05*breaking);
  // Unresolved slope energy supplies distant wind breaks, clustered by the broad air field.
  float unresolved=smoothstep(.00035,.012,missingVariance);
  vec3 bandAA=1.-smoothstep(vec3(.4),vec3(2.4),fwidth(breakerPhase));
  vec3 trains=sin(breakerPhase)*bandAA;
  float crestLine=.48*trains.x+.22*trains.y+.30*trains.z;
  float whitecaps=smoothstep(.43,.75,crestLine+(swirl-.5)*.24)
                 *smoothstep(.1,.68,breaking)*(.06+.50*unresolved)*(.48+.52*family);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  vec2 wake=vec2(0.);
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.))))wake=texture2D(wakeMap,wakeUV).rg;
  color*=1.-.19*wake.g;
  float shorePhase=3.1*depth-surfPhase+5.*swirl;
  float wet=smoothstep(.0,.22,seabedDepth)*smoothstep(.0,.2,depth)*(1.-smoothstep(.4,2.4,depth));
  float surf=wet*(1.-smoothstep(80.,400.,dist))*(.48+.45*cos(shorePhase)*(1.-smoothstep(.6,2.8,fwidth(shorePhase))));
  float foam=lip*(.29+.70*broken)+whitecaps;
  float churn=.42+.55*broken;
  #ifndef WATER_LOW
  // About 1.7 m per tile with ten primary and twenty-four fine bubbles across it.
  vec2 laceUV=warped*.58+laceDrift+longRipple.rg*.07;
  vec2 laceX=dFdx(laceUV),laceY=dFdy(laceUV);
  float footprint=max(dot(laceX,laceX),dot(laceY,laceY));
  vec3 lace=vec3(.15,.16,.34);
  if(footprint<.08) lace=mix(textureGrad(foamMap,laceUV,laceX,laceY).rgb,lace,smoothstep(.018,.08,footprint));
  churn=.24+.50*smoothstep(.27,.65,lace.b)+.34*lace.r+.21*lace.g;
  #ifdef WATER_HIGH
  float residue=smoothstep(threshold-.035,threshold+.075,oldFold)*breaking;
  foam=lip*(.22+.54*smoothstep(.32,.68,swirl+.45*(lace.b-.5))+.28*lace.r+.18*lace.g)
      +residue*(.22*lace.r+.13*lace.g)+whitecaps;
  // Torn windrows wander with the swell. Missing crests feed spindrift in the distance.
  vec2 filament=oceanUV*vec2(.003,.019)+streakDrift
              +(field.rg-.5)*.38+(longRipple.rg-.5)*.068;
  float fibres=texture2D(detailMap,filament).b;
  float threads=smoothstep(.44,.77,fibres)*smoothstep(.37,.69,swirl+.18*(family-.5));
  foam+=threads*(.12*smoothstep(.43,1.35,windStrength)*(.3+.7*shoulder)
              +spumeStrength*(.36*residue+.19*lip+.13*unresolved));
  #endif
  #endif
  foam+=surf*(.46+.47*broken)+wake.r*churn*(.67+.40*broken);
  vec3 spume=mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
  color=mix(color,spume,min(.96,foam));
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans);
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
