import { CONTACT_HULLS } from './wake';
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
varying vec3 hazeColor,field;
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
    seabedDepth=80.;field=vec3(.5);hazeColor=rainHaze;gl_Position=clip;return;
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
varying vec3 hazeColor,field;
varying vec3 breakerPhase;
uniform vec3 sunDir,moonDir;
uniform float day,dusk,overcast,cloudOffset,cover;
uniform sampler2D clouds;
uniform vec4 hullPoses[${CONTACT_HULLS}];
uniform vec3 hullSizes[${CONTACT_HULLS}];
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
  vec3 smallRipple=texture2D(detailMap,turn*warped*.12+shortDrift).rgb;
  float fine=1.-smoothstep(20.,115.,dist);
  vec2 slope=(longRipple.rg-.5)*(.46+.16*breaking)+((smallRipple.rg-.5)*turn)*(.39*fine);
  vec2 faceSlope=windTo*slope.x+across*slope.y;
  vec3 N=normalize(normal+vec3(faceSlope.x,0.,faceSlope.y)*(.035+.99*smoothstep(.15,1.35,windStrength)+.30*gustMask));
  vec3 sun=mix(moonDir,sunDir,day);

  float facing=clamp(dot(N,view),0.,1.);
  float fresnel=.028+.79*pow(1.-facing,5.);
  float depth=seabedDepth+surfacePos.y;
  float shallow=1.-smoothstep(.2,14.,depth);
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec2 solar=sun.xz/max(length(sun.xz),.0001);
  float litFace=clamp(.5+sunVisible*dot(normal.xz,solar)*(2.3-.48*breaking),0.,1.);
  vec3 deep=mix(vec3(.012,.073,.12),vec3(.065,.255,.31),.72*litFace+.28*shoulder);
  deep=mix(deep,vec3(.09,.43,.42)+vec3(.04,.08,.04)*litFace,shallow);
  // Light through a thinning shoulder is strongest looking into the light, beneath the foam.
  #ifdef WATER_HIGH
  float through=day*sunVisible*smoothstep(.14,.37,ridge)*shoulder*smoothstep(.3,.94,dot(-view,sunDir));
  deep+=vec3(.045,.20,.135)*through;
  #endif
  deep*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  vec3 mirror=reflect(-view,normalize(mix(normal,N,.46)));
  float elevation=clamp(mirror.y,0.,1.);
  vec3 zenith=mix(vec3(.032,.065,.13),mix(vec3(.14,.36,.62),vec3(.39,.28,.40),dusk),day);
  vec3 reflected=mix(hazeColor,zenith,smoothstep(.0,.56,elevation))*(1.-.35*overcast);
  if(overcast<.93){
    float angle=dot(mirror.xz,mirror.xz)>.000001?atan(mirror.x,mirror.z):0.;
    vec2 uv=vec2(angle*.15915494+cloudOffset,asin(elevation)*.63661977);
    #ifdef WATER_HIGH
    float cloudMip=1.6;
    #else
    float cloudMip=3.2;
    #endif
    vec3 cloud=textureLod(clouds,uv,cloudMip+smoothstep(80.,1600.,dist)).rgb;
    float light=clamp(mix(cloud.b,cloud.g,dusk)/max(.06,cloud.r),0.,1.);
    vec3 deck=mix(vec3(.26,.33,.41),mix(vec3(.92,.93,.92),vec3(1.,.62,.35),dusk),light);
    reflected=mix(reflected,deck*(.17+.83*day),sunVisible*smoothstep(.62-cover*.55,.95-cover*.43,cloud.r)*.90);
  }
  deep*=vec3(1.+.14*dusk,1.-.05*dusk,1.-.12*dusk);
  vec3 color=mix(deep,reflected,fresnel)*(1.-.26*gustMask);
  // Unresolved slopes retain variance even when every texture sample has reached its mean mip.
  vec2 grad=fwidth(N.xz);
  float aa=min(.004,.075*dot(grad,grad));
  if(overcast<.93){
    vec3 disc=vec3(sun.xz,max(sun.y,.11));
    vec3 halfVector=normalize(view+disc);
    float nh=max(dot(N,halfVector),0.);
    float a2=.004+.005*windStrength+.008*gustMask+.019*smoothstep(60.,1400.,dist)+aa;
    float denom=1.-nh*nh+a2*nh*nh;
    float glitter=.048*a2/(denom*denom+.000016);
    vec3 gleam=mix(vec3(.61,.76,1.),mix(vec3(1.,.98,.83),vec3(1.,.53,.145),dusk),day);
    color+=gleam*(glitter/(1.+.52*glitter))*(.45+.62*fresnel)*sunVisible;
  }
  float swirl=longRipple.b*.60+smallRipple.b*.40;
  float broken=smoothstep(.35,.68,swirl);
  float family=field.b;
  float threshold=mix(.135,.095,breaking)+(.5-family)*.17;
  float front=dot(normal.xz,windTo);
  float lip=smoothstep(threshold+.018,threshold+.068,ridge+.16*front+(swirl-.5)*.14)
            *smoothstep(-.19,.10,front+.10)*min(1.,2.05*breaking);
  // Unresolved slope energy supplies distant wind breaks, clustered by the broad air field.
  float unresolved=smoothstep(.00035,.012,missingVariance);
  vec3 bandAA=1.-smoothstep(vec3(.4),vec3(2.4),fwidth(breakerPhase));
  vec3 trains=sin(breakerPhase)*bandAA;
  float crestLine=.48*trains.x+.22*trains.y+.30*trains.z;
  float whitecaps=smoothstep(.43,.75,crestLine+(swirl-.5)*.24)
                 *smoothstep(.1,.68,breaking)*(.06+.50*unresolved)*(.48+.52*family);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  vec2 wake=vec2(0.);
  float contact=0.;
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.)))){
    vec2 eddy=(longRipple.rg-.5)*(.85+1.6*field.b);
    wake.r=texture2D(wakeMap,wakeUV+eddy*wakeBounds.zw).r;
    int index=int(texelFetch(wakeMap,clamp(ivec2(wakeUV*vec2(textureSize(wakeMap,0))),ivec2(0),textureSize(wakeMap,0)-1),0).g*255.+.5)-1;
    if(index>=0 && index<${CONTACT_HULLS}){
      vec4 hullPose=hullPoses[index]; vec3 hullSize=hullSizes[index];
      vec2 relative=p-hullPose.xy;
      float along=dot(relative,hullPose.zw)/max(.1,hullSize.x);
      float across=abs(dot(relative,vec2(hullPose.w,-hullPose.z)));
      float v=clamp(.53-along,0.,1.);
      float beam=hullSize.y*(.045+.52*sin(v*2.35));
      float side=across-beam;
      float speed=smoothstep(.15,3.8,hullSize.z);
      float bow=1.-smoothstep(.0,.32,v);
      float ends=smoothstep(-.55,-.42,along)*(1.-smoothstep(.48,.56,along));
      float width=.24+.8*bow+.36*speed;
      contact=ends*(1.-smoothstep(.04,width,abs(side+.19*(swirl-.5))))*(.18+.63*speed+.22*breaking);
      color*=1.-.19*ends*(1.-smoothstep(.05,.4,abs(side)));
  // The stern windows are a small area light. The reflected streak bends over passing faces.
  if(day<.96){
    vec2 stern=hullPose.xy-hullPose.zw*hullSize.x*.44;
    vec2 toLamp=stern-p;
    float range=dot(toLamp,toLamp);
    if(range<1000.){
      vec3 lamp=normalize(vec3(toLamp.x,3.8-surfacePos.y,toLamp.y));
      float nh=max(0.,dot(N,normalize(view+lamp)));
      float lobe=.07/(1.03-nh*nh);
      color+=vec3(1.,.46,.11)*(1.-day)*lobe*lobe/(1.+range*.05);
    }
  }
    }
  }
  color=mix(color,vec3(.11,.49,.48)*(.25+.75*day)*(1.-.3*overcast),
            wake.r*(.30+.19*broken));
  float shorePhase=3.1*depth-surfPhase+5.*swirl;
  float collarWidth=clamp(2.+1.8*length(vec2(dFdx(seabedDepth),dFdy(seabedDepth))),2.,6.);
  float wet=smoothstep(-.12,.15,seabedDepth)*smoothstep(-.16,.14,depth)*(1.-smoothstep(.32,collarWidth,depth));
  float surf=wet*(1.-smoothstep(80.,400.,dist))*(.67+.29*cos(shorePhase)*(1.-smoothstep(.6,2.8,fwidth(shorePhase))));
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
  foam=lip*(.29+.48*smoothstep(.35,.68,swirl+.47*(lace.b-.5))+.28*lace.r+.16*lace.g)+whitecaps;
  #ifdef WATER_HIGH
  float residue=smoothstep(threshold-.035,threshold+.075,oldFold)*breaking;
  foam+=residue*(1.-.6*lip)*(.18+.41*lace.r+.26*lace.g)
      *smoothstep(.26,.66,swirl+.42*(lace.b-.5));
  // Torn windrows wander with the swell. Missing crests feed spindrift in the distance.
  vec2 filament=oceanUV*vec2(.003,.019)+streakDrift
              +(field.rg-.5)*.38+(longRipple.rg-.5)*.068;
  float fibres=texture2D(detailMap,filament).b;
  float threads=smoothstep(.44,.77,fibres)*smoothstep(.37,.69,swirl+.18*(family-.5));
  foam+=threads*(.12*smoothstep(.43,1.35,windStrength)*(.3+.7*shoulder)
              +spumeStrength*(.36*residue+.19*lip+.13*unresolved));
  #endif
  #endif
  foam+=contact*(.64+.47*churn)+surf*(.46+.47*broken)+wake.r*churn*(.67+.40*broken);
  vec3 spume=mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
  color=mix(color,spume,min(.96,foam));
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans);
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
