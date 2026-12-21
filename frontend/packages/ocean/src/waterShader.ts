import { CONTACT_HULLS, LAMP_GROUPS } from './wake';
import { hullSelectorGLSL } from './hullSelector';
import { hullWaterGLSL } from './hullWater';
import { bedLightGLSL, shallowBodyGLSL, shoreSurfGLSL } from './shoreWater';
import { shoreDepthGLSL } from './shore';
import { seaRoomGLSL, seaVeilGLSL } from './seaLook';
import { cloudShadowGLSL, cloudShadowLook } from './cloudShadow';
import { horizonGLSL } from './sky';
import { kelvinSpread, lanternRangeSquared, wakeTexelM, waterline } from './wakeGeometry';
import { chopTileM, packetTileM, rippleTileM, swellTileM } from './windVisuals';
import { waveGLSL } from './waves';
import { pulseGLSL } from './surfacePulses';

// GLSL ES requires a floating-point literal even when a tuning value is an integer.
function glslFloat(value: number) {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

export const spumeGLSL = `vec3 spumeLight(float day,float dusk,float overcast){
  return mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
}`;

// The filtered cloud hemisphere varies on the long waves. Medium evaluates it
// with the swell vertices; the solar, lunar and lantern glints still use each pixel's normal.
const reflectionGLSL = `uniform sampler2D cloudHemisphere;
// Octahedral lookup (art/bake_sea.py) of the drifted deck along an atlas ray (east, up, north).
vec2 hemisphereUV(vec2 deck,vec2 shift){
  vec3 q=deckRay(deck-shift);
  return vec2(q.x+q.z,q.z-q.x)/max(.000001,abs(q.x)+abs(q.z)+q.y)*.5+.5;
}
// The same two views of the drifting deck as the dome (sky.ts).
vec3 reflectedDeck(vec3 mirror,float lod){
  vec2 deck=deckPoint(vec3(mirror.x,max(0.,mirror.y),mirror.z));
  vec3 cloud=textureLod(cloudHemisphere,hemisphereUV(deck,cloudBlend<.5?cloudShift.xy:cloudShift.zw),lod).rgb;
  if(cloudBlend>.001 && cloudBlend<.999){
    vec3 other=textureLod(cloudHemisphere,hemisphereUV(deck,cloudBlend<.5?cloudShift.zw:cloudShift.xy),lod).rgb;
    cloud=mix(cloud,other,cloudBlend<.5?cloudBlend:1.-cloudBlend);
  }
  return cloud;
}
vec3 waterSky(vec3 mirror,vec3 hazeColor,float sunVisible,float dist){
  float elevation=clamp(mirror.y,0.,1.);
  #ifdef AOS_SKY_AIR
  vec3 reflected=skyAir(hazeColor,elevation)*(1.-.35*overcast);
  #else
  vec3 zenith=mix(vec3(.032,.065,.13),mix(vec3(.14,.36,.62),vec3(.39,.28,.40),dusk),day);
  vec3 reflected=mix(hazeColor,zenith,smoothstep(.0,.56,elevation))*(1.-.35*overcast);
  #endif
  #ifndef WATER_HIGH
  if(overcast<.93){
  #else
  {
  #endif
    #ifdef WATER_HIGH
    vec3 cloud=reflectedDeck(mirror,1.15+1.6*smoothstep(80.,1600.,dist)+2.*smoothstep(.55,.95,overcast));
    #else
    vec3 cloud=reflectedDeck(mirror,2.4+smoothstep(80.,1600.,dist));
    #endif
    float light=clamp(mix(cloud.b,cloud.g,dusk)/max(.06,cloud.r),0.,1.);
    vec3 deck=mix(vec3(.26,.33,.41),mix(vec3(.92,.93,.92),vec3(1.,.62,.35),dusk),light);
    float deckMask=smoothstep(.62-cover*.55,.95-cover*.43,cloud.r);
    reflected=mix(reflected,deck*(.17+.83*day),sunVisible*smoothstep(.025,.20,elevation)*deckMask*.81);
    #ifdef WATER_HIGH
    // Under the front the same cloud hemisphere reflects cold shelf light.
    vec3 shelf=mix(vec3(.065,.083,.11),vec3(.39,.43,.48),(.26+.48*(1.-cloud.r)+.26*light)*(.30+.70*day));
    reflected=mix(reflected,shelf,smoothstep(.50,.96,overcast)*smoothstep(.012,.22,elevation));
    #endif
  }
  #ifdef WATER_MEDIUM
  vec3 cloudAir=mix(hazeColor,vec3(.235,.275,.315)*(.25+.75*day),elevation*.75);
  reflected=mix(reflected,cloudAir,smoothstep(.72,.93,overcast));
  #endif
  return reflected;
}`;

const crestFoamGLSL = `float lipThreshold(float breaking,float family){
  return mix(.085,.089,breaking)+(.5-family)*.105;
}
float crestLip(float fold,float front,float threshold,float breaking){
  return smoothstep(threshold+.005,threshold+.052,fold+.15*front)
         *smoothstep(-.19,.10,front+.10)*smoothstep(.055,.38,breaking);
}`;

export const waterVertex = `precision highp float;
${pulseGLSL}
attribute vec3 position;
uniform vec4 bowPose, bowAttitude;
uniform vec3 bowDimensions;
uniform mat4 viewProjection;
uniform vec2 seaLook;
#ifdef WATER_MEDIUM
uniform float visibility;
#endif

varying vec3 surfacePos, normal;
varying float ridge, oldFold, missingVariance, seabedDepth, seaRoom;
varying vec3 hazeColor,bodyColor;
varying vec2 eyeLocal;
#ifdef WATER_MEDIUM
varying vec3 skyPacket;
varying vec2 crestLight;
varying float mediumHaze,cloudDim;
uniform vec4 cloudShadow;
uniform vec2 cloudEdge;
#else
varying float airVeil;
#endif

uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
${horizonGLSL}
#ifdef WATER_MEDIUM
${reflectionGLSL}
${shallowBodyGLSL}
${cloudShadowGLSL}
#endif
${shoreDepthGLSL}
${seaVeilGLSL}
${seaRoomGLSL}

void main(){
  #ifdef LOCAL_SURGE
  surge=vec3(0.);
  #endif
  vec3 vertex=gridVertex(position.xz);
  vec2 local=vertex.xy, p=gridCentre+local;
  eyeLocal=local-eyeOffset;
  #ifdef WATER_MEDIUM
  skyPacket=rainHaze;crestLight=vec2(0.); mediumHaze=1.;
  // The clouds' shadows are broad enough for one lookup at each vertex.
  cloudDim=cloudShadow.z>0.?cloudShade(local,0.,cloudShadow,cloudEdge,cloudShift.xy):0.;
  #endif
  vec3 base=vec3(p.x,0.,p.y);
  // By day in clear air the far sea pales into the sky through the same veil as the land.
  float veil=seaLook.y*seaVeil(length(base-cameraPosition));
  #ifndef WATER_MEDIUM
  airVeil=veil;
  #endif
  vec4 clip=viewProjection*vec4(base,1.);
  float spacing=vertex.z;
  // Skip displacement outside the guarded frustum. Coarse triangles at the far
  // clip plane can still interpolate this vertex’s horizon colour into an edge pixel.
  float guard=(3.*max(spacing,2.)+2.*amplitudeSum+3.)
            *(2.+max(length(viewProjection[0].xy),length(viewProjection[1].xy)));
  if(max(abs(clip.x),abs(clip.y))>clip.w+guard) {
    surfacePos=base;normal=vec3(0.,1.,0.); ridge=0.;oldFold=0.;missingVariance=0.;
    seabedDepth=80.;seaRoom=1.;bodyColor=rainHaze;hazeColor=horizon(base-cameraPosition);gl_Position=clip;return;
  }
  vec3 displacement;
  vec2 bedGradient;
  seabedDepth=depthAt((p-shoreBounds.xy)*shoreBounds.zw,bedGradient);
  // Texture-only legacy shores still colour the water. Displace at finite depth
  // only when the region also supplies the CPU elevation grid and ray atlas.
  float waveDepth=textureSize(phaseMap,0).x>1?seabedDepth:1000.;
  vec3 crests;
  surfaceBands(local,waveDepth,spacing,displacement,normal,crests);
  surfacePos=vec3(p.x,0.,p.y)+displacement;
  #ifdef LOCAL_SURGE
  addSurge(surfacePos,normal);
  #endif
  // White horses need sea room: the shelter the swell already reads, and the depth under it.
  seaRoom=seaRoomAt(shoreExposure,seabedDepth);
  #ifndef WATER_LOW
  // Secondary water displaced by the moving hull, after the incident waves
  // used by buoyancy. The vessel must not lift itself on its own bow wave.
  vec2 rel=surfacePos.xz-bowPose.xy;
  float L=bowDimensions.x;
  if(bowDimensions.z>0. && dot(rel,rel)<L*L){
    vec2 forward=bowPose.zw,right=vec2(forward.y,-forward.x);
    float reach=dot(rel,forward);
    float aft=${glslFloat(waterline.bow)}*L-reach;
    float side=dot(rel,right);
    float B=bowDimensions.y;
    float width=1.05+.048*B+.037*max(aft,0.);
    float q=(abs(side)-${glslFloat(waterline.bowOffsetBeam)}*B-${glslFloat(kelvinSpread)}*aft)/width;
    float profile=exp(-.5*q*q);
    float pressure=bowDimensions.z*smoothstep(.8,2.4,seabedDepth)*(1.-smoothstep(1.7,4.2,spacing));
    float immersion=surfacePos.y-bowAttitude.z-bowAttitude.x*reach+bowAttitude.y*clamp(side,-.45*B,.45*B);
    float swing=bowAttitude.w*clamp(side*.62,-1.,1.);
    float rise=pressure*smoothstep(-1.6,1.9,aft)*(1.-smoothstep(.22*L,.90*L,aft));
    float face=clamp(-dot(normal.xz,forward),-.26,.32);
    rise*=clamp(.82+face+.33*swing+.14*immersion,.15,1.25)*smoothstep(-2.6,-.54,immersion);
    // Inside the raised shoulder a trough draws the surface down the side.
    // Use the same profile derivatives to turn the sky reflection with it.
    float dip=.49*exp(-.5*(q+1.86)*(q+1.86))*smoothstep(.1*L,.38*L,aft);
    surfacePos.y+=rise*(profile-dip);
    vec2 slope=rise*(profile*q-dip*(q+1.86))/width*(right*sign(side)+${glslFloat(kelvinSpread)}*forward);
    float behind=${glslFloat(waterline.stern)}*L-reach;
    if(behind>-.18*L && behind<.48*L){
      // Short return wave off the counter, with more impulse on the
      // outside of a turn. Fade before the edge of the near patch.
      float offset=abs(side)-.23*B-.32*behind;
      float inv=1./(1.15+.05*B+.045*max(behind,0.));
      float curl=pressure*(.42-.22*swing)*exp(-.5*offset*offset*inv*inv)
                *smoothstep(-.18*L,.04*L,behind)*(1.-smoothstep(.17*L,.48*L,behind));
      surfacePos.y+=curl;
      slope+=curl*offset*inv*inv*(right*sign(side)+.32*forward);
    }
    normal=normalize(normal+vec3(slope.x,0.,slope.y));
  }
  #endif
  eyeLocal+=displacement.xz;
  ridge=crests.x;
  oldFold=crests.y;
  missingVariance=crests.z;
  vec3 ray=normalize(surfacePos-cameraPosition);
  hazeColor=horizon(ray);
  #ifdef WATER_MEDIUM
  float distanceToEye=length(surfacePos-cameraPosition);
  skyPacket=waterSky(reflect(ray,normal),hazeColor,1.-smoothstep(.40,.93,overcast),distanceToEye);
  float fogDistance=1.53*distanceToEye/visibility;
  float trans=exp(-fogDistance*fogDistance);
  mediumHaze=1.-trans*smoothstep(.10,.30,trans)*(1.-veil);
  missingVariance=smoothstep(.00035,.012,missingVariance);
  #endif
  float shoulder=mix(.32,smoothstep(-.32,.42,surfacePos.y/max(.12,amplitudeSum)),smoothstep(.45,3.8,amplitudeSum));
  vec3 light=mix(moonDir,sunDir,day);
  vec2 solar=light.xz/max(length(light.xz),.001);
  float litFace=clamp(.48+dot(normal.xz,solar)*(2.6-.60*overcast),0.,1.);
  // Reserve the high-contrast turquoise return for steep seas. A long
  // swell still turns the sky reflection without dyeing the entire face.
  float contrast=mix(.36,.78,smoothstep(1.7,4.2,amplitudeSum));
  bodyColor=mix(vec3(.013,.083,.148),vec3(.052,.336,.383),mix(.34,.51*litFace+.49*shoulder,contrast));
  // Cloud-filtered light leaves a cool, muted back on the swell.
  bodyColor=mix(bodyColor,vec3(.057,.147,.219),.51*smoothstep(.12,.87,overcast));
  #ifdef WATER_LOW
  float shallow=1.-smoothstep(.2,14.,seabedDepth+surfacePos.y);
  bodyColor=mix(bodyColor,vec3(.096,.329,.344)+vec3(.048,.055,.033)*litFace,shallow);
  #endif
  bodyColor*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  #ifdef WATER_MEDIUM
  crestLight=vec2(shoulder,day*(.34+.66*(1.-smoothstep(.40,.93,overcast)))*shoulder*(.24+.76*smoothstep(-.32,.90,dot(ray,sunDir))));
  float depth=seabedDepth+surfacePos.y;
  if(depth<20.) bodyColor=shallowBody(bodyColor,depth,ray.y,smoothstep(.13,.48,length(bedGradient*shoreBounds.zw)),.5,0.);
  #endif
  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

export const waterFragment = `precision highp float;
precision highp int;
#ifdef LOCAL_SURGE
varying vec3 surge;
#endif
${spumeGLSL}
${crestFoamGLSL}
uniform float amplitudeSum,surfPhase,breaking,visibility,windStrength,patchContrast,spumeStrength,rainAmount;
uniform vec2 windPivot,windTo,patchOffset,shortDrift,chopDrift,laceDrift,seaLook;
uniform float rippleDrift;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds,wakeActive;
uniform sampler2D wakeMap,detailMap,foamMap;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,missingVariance,seabedDepth,seaRoom;
varying vec3 hazeColor,bodyColor;
varying vec2 eyeLocal;
#ifdef WATER_MEDIUM
varying vec3 skyPacket;
varying vec2 crestLight;
varying float mediumHaze,cloudDim;
#else
varying float airVeil;
#endif

${horizonGLSL}
#ifndef WATER_MEDIUM
${reflectionGLSL}
#endif
#ifdef WATER_HIGH
${shallowBodyGLSL}
uniform vec4 cloudShadow;
uniform vec2 cloudEdge,gridCentre;
${cloudShadowGLSL}
#endif
uniform sampler2D packetMap,chopMap,shoreMap;
uniform vec4 shoreBounds;
${shoreDepthGLSL}
uniform vec2 packetDrift;
uniform int lampCount;
uniform vec4 lampBounds;
uniform vec4 lampX[${LAMP_GROUPS}],lampZ[${LAMP_GROUPS}];
uniform vec4 hullPoses[${CONTACT_HULLS}];
uniform vec4 hullSizes[${CONTACT_HULLS}];
uniform vec4 hullAttitudes[${CONTACT_HULLS}];
#ifdef SHIP_LIGHT
uniform mat4 shipLightMatrix,viewProjection;
uniform sampler2D shipMirror;
uniform highp sampler2DShadow shipDepth;
float occluded(vec3 uvz,vec2 offset){
  return 1.-textureLod(shipDepth,vec3(uvz.xy+offset,uvz.z-.0005),0.);
}
float shipShadow(){
  vec3 uvz=(shipLightMatrix*vec4(surfacePos,1.)).xyz*.5+.5;
  if(any(lessThan(uvz,vec3(0.)))||any(greaterThan(uvz,vec3(1.)))) return 0.;
  vec2 stepUV=vec2(.0031,.0015);
  return .25*(occluded(uvz,stepUV)+occluded(uvz,-stepUV)
        +occluded(uvz,vec2(stepUV.y,-stepUV.x))+occluded(uvz,vec2(-stepUV.y,stepUV.x)));
}
#endif
#ifdef WATER_HIGH
uint rainHash(uint v){
  uint state=v*747796405u+2891336453u;
  uint word=((state>>((state>>28u)+4u))^state)*277803737u;
  return (word>>22u)^word;
}
#endif
void main(){
  vec2 p=surfacePos.xz;
  vec3 view=vec3(-eyeLocal.x,cameraPosition.y-surfacePos.y,-eyeLocal.y);
  float dist=length(view); view/=max(.01,dist);
  if(dist>=visibility){gl_FragColor=vec4(hazeColor,1.);return;}
  // Look up the passing air mass in wind coordinates. Broad gust fronts break into
  // narrower downwind tails; the water remains anchored when the camera orbits.
  vec2 across=vec2(windTo.y,-windTo.x);
  vec2 oceanUV=windPivot+vec2(dot(p,windTo),dot(p,across));

  // The mesh sheds whole wave bands along rectangular rings. Resolve the light
  // and wind breaks in world metres before those edges can show in the colour.
  float distant=smoothstep(82.,380.,dist);
  vec3 field=textureLod(detailMap,oceanUV*vec2(.00062,.00195)+patchOffset,3.8).rgb;
  float gustMask=smoothstep(.33,.74,field.b)*patchContrast*(1.-.86*breaking);
  mat2 turn=mat2(.8,.6,-.6,.8);
  vec2 bend=field.rg-.5;
  vec3 swell=texture2D(packetMap,turn*oceanUV/${glslFloat(swellTileM)}+vec2(packetDrift.y,0.)+.16*bend).rgb;
  vec3 longRipple=texture2D(packetMap,oceanUV/${glslFloat(packetTileM)}+vec2(packetDrift.x,0.)+.25*bend).rgb;
  vec2 warped=oceanUV+bend*12.+(swell.rg-.5)*4.;
  mat2 crossTurn=mat2(.92,.392,-.392,.92);
  vec2 chopUV=crossTurn*warped/${glslFloat(chopTileM)}+chopDrift+(longRipple.rg-.5)*.075+(field.gr-.5)*.21;
  vec4 chop=texture2D(chopMap,chopUV);
  vec2 capUV=turn*(oceanUV+bend*3.)/3.3+shortDrift;
  // Position derivatives keep their precision as the ship travels away from the origin.
  vec2 dx=dFdx(eyeLocal),dy=dFdy(eyeLocal);
  vec2 windX=vec2(dot(dx,windTo),dot(dx,across));
  vec2 windY=vec2(dot(dy,windTo),dot(dy,across));
  vec2 capX=turn*windX/3.3;
  vec2 capY=turn*windY/3.3;
  float capFootprint=max(dot(capX,capX),dot(capY,capY));
  vec3 smallRipple=vec3(.5);
  #ifdef WATER_MEDIUM
  float capLimit=mix(.075,.035,smoothstep(.60,.95,overcast));
  if(capFootprint<capLimit)
  #else
  if(capFootprint<.10)
  #endif
  {
    #ifdef WATER_MEDIUM
    float filterWeight=1.-smoothstep(.008,capLimit,capFootprint);
    #else
    float filterWeight=1.-smoothstep(.015,.10,capFootprint);
    #endif
    smallRipple+=filterWeight*(textureGrad(detailMap,capUV,capX,capY).rgb-.5);
  }
  // Keep the metre-scale chop visible after the capillaries fall below a pixel.
  float footprintWidth=sqrt(capFootprint);
  // Fill the gap between the long chop and the centimetre-scale capillaries.
  // The short gravity waves run downwind, stretched across the wind. Their
  // crests bend with the longer waves, leaving wider smooth patches between groups.
  float nearWater=(1.-smoothstep(72.,185.,dist))*(1.-smoothstep(.036,.235,footprintWidth));
  vec3 ripples=vec3(0.);
  float fibres=0.;
  #ifndef WATER_LOW
  if(nearWater>0.){
    vec2 scale=vec2(1.,.69)/${glslFloat(rippleTileM)};
    vec2 group=oceanUV+bend*3.1+(longRipple.rg-.5)*.81+(chop.rg-.5)*.21;
    vec2 uv=group*scale+vec2(rippleDrift,.0);
    vec4 shortWave=textureGrad(chopMap,uv,windX*scale,windY*scale);
    ripples=nearWater*(shortWave.rgb-.5);
    fibres=nearWater*(shortWave.a-.475);
  }
  #endif
  // Resolve the moving hull before building the fine slopes so the GPU
  // needn't keep both sets of intermediate values through the contact test.
  float swirl=.29*smallRipple.b+.26*field.r+.20*longRipple.r+.25*chop.b+.26*ripples.b;
  float broken=smoothstep(.35,.68,swirl);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  vec4 wake=vec4(0.);
  float contact=0., hullShade=0., waterlineShade=0., wakeSpill=0., wash=0.;
  vec2 pressureSlope=vec2(0.);
  #ifdef WATER_MEDIUM
  // In diffuse daylight the sky has no glint to turn. Fade the pressure slope
  // continuously as the cloud closes, and restore it under the moon and lantern.
  float wakeGloss=1.-day*smoothstep(.72,.93,overcast);
  #else
  const float wakeGloss=1.;
  #endif
  if(all(greaterThanEqual(p,wakeActive.xy))&&all(lessThanEqual(p,wakeActive.zw))){
    vec2 eddy=(longRipple.rg-.5)*(1.4+2.6*field.b)+(chop.rg-.5)*.8+ripples.rg*.56;
    vec2 sampleUV=wakeUV+eddy*wakeBounds.zw;
    wake=texture2D(wakeMap,sampleUV);
    #ifndef WATER_LOW
    if(wake.a>.004 && wakeGloss>0.){
      vec2 texel=1./vec2(textureSize(wakeMap,0));
      vec2 rise=vec2(textureLod(wakeMap,sampleUV+vec2(texel.x,0.),0.).a-textureLod(wakeMap,sampleUV-vec2(texel.x,0.),0.).a,
                     textureLod(wakeMap,sampleUV+vec2(0.,texel.y),0.).a-textureLod(wakeMap,sampleUV-vec2(0.,texel.y),0.).a);
      float gradient=length(rise);
      // Only the narrow pressure maximum spills. Modulate with several scales
      // of chop so a single packet can't turn the ridge into a row of dots.
      float tip=1.-smoothstep(.13,.89,gradient/max(.04,wake.a));
      wakeSpill=wakeGloss*wake.a*tip*(.16+.84*broken);
      vec2 slope=rise*(2.55/(2.*${glslFloat(wakeTexelM)}));
      pressureSlope=-slope*min(1.,.4/max(.001,length(slope)))*smoothstep(.004,.08,wake.a);
    }
    #endif
    if(wake.g>0.){
      ivec2 cell=ivec2(wakeUV*vec2(textureSize(wakeMap,0)));
      int slots=int(texelFetch(wakeMap,clamp(cell,ivec2(0),textureSize(wakeMap,0)-1),0).g*255.+.5);${hullSelectorGLSL}
      if(index>=0 && index<${CONTACT_HULLS} && hullSizes[index].x>0.){${hullWaterGLSL}
      }
    }
  }

  float depth=seabedDepth+surfacePos.y;
  float depthFootprint=fwidth(depth);
  #ifdef WATER_HIGH
  // One sounding serves the wind shadow, bed light and shore break.
  vec2 bedGradient=vec2(0.);
  if(dist<450. && abs(seabedDepth)<20.)
    depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw,bedGradient)+surfacePos.y;
  float onshore=-dot(bedGradient*shoreBounds.zw,windTo);
  float lee=smoothstep(.03,.24,-onshore)*(1.-smoothstep(3.,20.,depth))*(1.-smoothstep(320.,450.,dist));
  gustMask*=1.-.85*lee;
  #endif

  float chopWeight=.46+.22*smoothstep(.02,.24,footprintWidth)+.04*breaking;
  chopWeight*=1.-.52*smoothstep(.72,.95,overcast)*smoothstep(.015,.24,footprintWidth);
  // In a breeze the far water keeps the broad travelling faces. The unresolved chop gives way to them.
  chopWeight*=1.-.25*seaLook.x*distant;
  // The alpha channels carry streamers at two scales. Break up the cat's
  // paws with the wider gust envelope and smooth the lee of each swell.
  // Only short waves steepen in these lanes, leaving the long facets intact.
  float front=dot(normal.xz,windTo);
  float shelter=smoothstep(-.19,.14,front);
  float lanes=smoothstep(.22,.74,chop.a+.30*(field.b-.5)+.46*fibres);
  float windSea=smoothstep(.06,.42,breaking);
  float roughness=windSea*(lanes-.5+.45*(.5-shelter));
  vec2 slope=(longRipple.rg-.5)*(.34+.10*breaking)
             +((chop.rg-.5)*crossTurn)*chopWeight;
  slope+=(((smallRipple.rg-.5)*vec2(1.,-1.))*turn)*(.38+.34*roughness);
  slope+=ripples.rg*vec2(1.,.69)*(.62+.31*(chop.b-.5)+.42*roughness);
  slope+=distant*(.20*(longRipple.rg-.5)+(.39+.30*seaLook.x)*((swell.rg-.5)*turn));
  vec2 faceSlope=windTo*slope.x+across*slope.y;
  #ifdef WATER_HIGH
  // Smooth wind-driven facets without changing swell displacement or rain.
  faceSlope*=1.-.58*lee;
  // Small expanding pressure rings from raindrops. The jitter and maximum radius
  // keep every ring inside its cell. Fade before the ring is narrower than a pixel.
  if(rainAmount>.02 && breaking<.72 && footprintWidth<.055){
    vec2 grid=turn*p/.84;
    uvec2 cell=uvec2(ivec2(floor(grid)));
    uint bits=rainHash(cell.x^rainHash(cell.y));
    vec2 seed=vec2(bits & 65535u,bits>>16u)/65535.;
    vec2 offset=fract(grid)-(.44+.12*seed);
    float radius=length(offset);
    float age=fract(surfPhase*1.9098593+seed.x+seed.y);
    float ring=(radius-.045-.235*age)/(.046+.039*age);
    float edge=clamp(ring,-1.,1.)*max(0.,1.-abs(ring)*.55);
    faceSlope+=((offset/max(.01,radius))*turn)*edge*(1.-age)*min(1.,rainAmount*3.)*.43
               *(1.-smoothstep(.015,.055,footprintWidth));
  }
  #endif
  float breeze=smoothstep(.12,1.06,windStrength);
  // A sailing breeze arrives in patches: smoother water between the gusts, riffled water inside them.
  float rippleStrength=(.24+.84*smoothstep(.08,1.08,breeze))*(1.-.30*seaLook.x)+(.25+.55*seaLook.x)*gustMask;
  #ifdef WATER_LOW
  // Low omits the short gravity-wave lookup. Recover facet contrast from
  // the existing filtered ripples at the reduced render resolution.
  rippleStrength*=1.+.34*(1.-smoothstep(.06,.36,footprintWidth));
  #endif
  rippleStrength*=1.+.45*breaking*(.5-shelter);
  // Grazing pixels cover several facets. Average the long-wave face as that
  // footprint grows, while the filtered chop still turns the reflected light.
  float unresolvedFace=smoothstep(.04,.40,footprintWidth);
  vec3 waveN=normalize(mix(normal,vec3(0.,1.,0.),.57*unresolvedFace));
  #ifndef WATER_LOW
  if(dot(pressureSlope,pressureSlope)>0.)waveN=normalize(waveN+vec3(pressureSlope.x,0.,pressureSlope.y)*wakeGloss);
  #endif
  vec3 sun=mix(moonDir,sunDir,day);
  rippleStrength*=1.-.35*wake.b-.15*wake.a;
  vec3 N=normalize(waveN+vec3(faceSlope.x,0.,faceSlope.y)*rippleStrength);
  float nv=dot(N,view);
  float variance=.004+.018*breeze+.034*breeze*unresolvedFace;
  float facing=clamp(.5*(nv+sqrt(nv*nv+variance)),0.,1.);
  float fresnel=.04+.83*pow(1.-facing,4.2);
  // Keep the unresolved water return at grazing angles as the view opens out.
  fresnel*=1.-.17*smoothstep(110.,780.,dist)*unresolvedFace;
  #ifdef WATER_MEDIUM
  float shoulder=crestLight.x;
  #else
  float shoulder=mix(.32,smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum)),smoothstep(.45,3.8,amplitudeSum));
  #endif
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  // The sky still mirrors its clouds inside a cloud's shadow. Only the sun's own light is lost there.
  float skyOpen=sunVisible;
  #ifdef WATER_HIGH
  float cloudDim=cloudShadow.z>0.?cloudShade(p-gridCentre,0.,cloudShadow,cloudEdge,cloudShift.xy):0.;
  #elif defined(WATER_LOW)
  const float cloudDim=0.;
  #endif
  sunVisible*=1.-${cloudShadowLook.seaDirect}*cloudDim;
  vec3 deep=bodyColor;
  #ifdef WATER_HIGH
  if(depth<20.){
    float rock=smoothstep(.13,.48,length(bedGradient*shoreBounds.zw));
${bedLightGLSL}
  }
  #elif defined(WATER_MEDIUM)
  vec2 bedGradient=vec2(0.);
  if(dist<450. && abs(seabedDepth)<5.) depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw,bedGradient)+surfacePos.y;
  #endif
  #ifndef WATER_LOW
  // Backlit steep faces transmit more, while thin crests admit skylight from every direction.
  #ifdef WATER_MEDIUM
  float through=crestLight.y*(1.-${cloudShadowLook.seaDirect}*cloudDim)*smoothstep(-.025,.22,ridge+.14*dot(N.xz,sun.xz));
  #else
  float crest=shoulder*smoothstep(-.025,.22,ridge+.14*dot(N.xz,sun.xz));
  float through=day*(.34+.66*sunVisible)*crest*(.24+.76*smoothstep(-.32,.90,-dot(view,sunDir)));
  #endif
  // A thin window opens on the face below a compressed crest. Vary its
  // depth with the crossing chop so the whole ridge never glows as one band.
  vec2 facetSlope=N.xz-waveN.xz;
  float faceTurn=clamp(.5+2.35*dot(waveN.xz+.38*facetSlope,view.xz),0.,1.);
  deep*=mix(vec3(.58,.65,.79),vec3(1.04,1.05,1.),shoulder);
  float window=shoulder*smoothstep(.012,.205,ridge+.12*(chop.b-.5)+.075*ripples.b);
  float scatterGain=mix(.31,1.,smoothstep(.24,.74,breaking));
  // A low sun reaches under the shoulders of a breeze swell as it does in a steep sea.
  scatterGain*=1.+3.*seaLook.x*dusk*sunVisible;
  // Keep the near crest translucent, even when its broad face is in shade.
  float thinTip=smoothstep(.075,.21,ridge)*nearWater;
  scatterGain*=mix(1.,.36+.45*thinTip,smoothstep(.28,.61,breaking));
  float skylight=scatterGain*window*(.24+.76*faceTurn)*(.18+.82*day);
  deep+=vec3(.015,.158,.173)*skylight*(1.-.51*overcast);
  deep+=mix(vec3(.04,.235,.195),vec3(.21,.17,.061),dusk)
       *scatterGain*through*(.58+.42*faceTurn+.30*window);
  // Sloping windlets alternately reveal the darker body and the light
  // scattered through the shoulder, even outside the direct solar path.
  float tilt=dot(facetSlope,sun.xz-.48*view.xz);
  deep*=1.+nearWater*clamp(tilt*1.64,-.33,.42)*(.45+.55*sunVisible);
  #endif
  // Break up the band at the chart's depth contours with stationary
  // patches of darker sediment. Never feed optical depth into navigation.
  if(depth<20.){
    float siltPatch=textureGrad(detailMap,p/151.,dx/151.,dy/151.).b;
    float shoal=(1.-smoothstep(1.,20.,depth))*(1.-smoothstep(380.,670.,dist));
    deep=mix(deep,vec3(.047,.16,.205)*(.22+.78*day),shoal*(.14+.48*smoothstep(.22,.74,siltPatch)));
  }
  float openWater=distant*smoothstep(4.,20.,depth);
  float facet=.80*(swell.r-.5)+.53*(longRipple.g-.5);
  // The gust shade below already darkens the bright air patches. In a breeze the travelling
  // swell facet carries the distant light and dark instead.
  facet+=.60*seaLook.x*(swell.r-.5);
  float waveLight=clamp(.47+facet*(.32+.68*breeze)+(.67-.40*seaLook.x)*(field.b-.5),0.,1.);
  vec3 sea=mix(vec3(.022,.102,.171),vec3(.068,.295,.355),waveLight);
  sea=mix(sea,vec3(.061,.155,.224),.42*smoothstep(.12,.87,overcast));
  sea*=mix(vec3(.45,.43,.57),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  deep=mix(deep,sea,openWater*.96);

  #ifdef WATER_MEDIUM
  // Retain the broad cloud reflection from the vertices but turn the sky
  // gradient on each gravity-capillary facet, especially at grazing angles.
  vec3 reflected=skyPacket;
  vec3 skyNormal=normalize(mix(waveN,N,.81));
  vec3 mirror=reflect(-view,skyNormal);
  float cloudFill=smoothstep(.72,.93,overcast);
  vec3 fineSky=skyAir(hazeColor,max(0.,mirror.y))*(1.-.35*overcast);
  reflected=mix(reflected,fineSky,(.43+.23*unresolvedFace)*(1.-cloudFill));
  reflected*=1.+.21*cloudFill*clamp(dot(N.xz,view.xz)*3.,-1.,1.);
  #else
  vec3 skyNormal=normalize(mix(waveN,N,mix(.77,.85,unresolvedFace)));
  vec3 mirror=reflect(-view,skyNormal);
  vec3 reflected=waterSky(mirror,hazeColor,skyOpen,dist);
  #endif
  fresnel+=distant*(1.-fresnel)*(.035+.12*(1.-day));
  #ifndef WATER_LOW
  // The grazing side of each small crest briefly reflects the bright horizon.
  // Break this light into slivers as the facet turns away from the eye.
  float rimTilt=-dot(facetSlope,view.xz);
  float sheen=nearWater*smoothstep(.072,.245,rimTilt)*(.56+.44*shoulder);
  reflected=mix(reflected,hazeColor,sheen*.78);
  fresnel+=sheen*(1.-fresnel)*.61;
  #endif
  #ifdef WATER_MEDIUM
  // Ground the hull and the banks at grazing angles without a mirror pass.
  float bankShade=(1.-smoothstep(.4,7.,depth))*(1.-smoothstep(230.,430.,dist));
  reflected=mix(reflected,deep,.38*bankShade+.31*hullShade);
  #endif
  float shade=0.;
  #ifdef SHIP_LIGHT
  vec2 fromShip=p-gridCentre;
  float rangeM=length(fromShip);
  if(rangeM<85.){
    float reach=1.-smoothstep(48.,85.,rangeM);
    shade=shipShadow()*reach*sunVisible*day;
    deep*=1.-.28*shade;
    sunVisible*=1.-.77*shade;
  }
  if(dist<430.){
    // Project the mean-water hit into the reflected camera, then bend it by the local facet.
    vec4 projected=viewProjection*vec4(p.x,0.,p.y,1.);
    vec2 shift=(viewProjection*vec4(N.x,0.,N.z,0.)).xy;
    float proximity=smoothstep(12.,65.,rangeM);
    vec2 uv=.5+.5*projected.xy/max(.01,projected.w)
            +shift*mix(min(.16,.42*rangeM/max(1.,dist)),.085,proximity);
    if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
      vec4 image=textureLod(shipMirror,uv,0.);
      // Distant facades have a much smaller reflected footprint than
      // the ship. Filter across adjacent texels and retain some sky.
      vec2 tap=vec2(.0024,.0011)*proximity;
      image=.5*image+.25*(textureLod(shipMirror,uv+tap,0.)+textureLod(shipMirror,uv-tap,0.));
      float coverage=(1.-smoothstep(230.,430.,dist))*image.a*(1.-.55*breaking)*(.85-.26*proximity);
      reflected=mix(reflected,image.rgb/max(.32,image.a),coverage);
      fresnel=mix(fresnel,max(.27,fresnel),coverage);
      sunVisible*=1.-coverage;
    }
  }
  #endif
  vec3 bubbles=mix(vec3(.12,.52,.49),vec3(.25,.35,.23),dusk)*(.085+.915*day)*(1.-.32*overcast);
  float aeration=.58+.42*smoothstep(.04,.36,breaking);
  deep=mix(deep,bubbles,aeration*wake.b*(.60+.28*broken));
  deep*=vec3(1.+.14*dusk,1.-.05*dusk,1.-.12*dusk);
  #ifndef WATER_LOW
  float ridgeSky=smoothstep(.0,.17,ridge)*shoulder;
  reflected*=mix(.91,1.07,faceTurn)+.082*ridgeSky;
  #endif
  // Shaded water gives back less of its own colour and a little less of the bright sky.
  deep*=mix(vec3(1.),${cloudShadowLook.seaBody},cloudDim);
  reflected*=1.-${cloudShadowLook.seaSky}*cloudDim;
  vec3 color=mix(deep,reflected,fresnel);
  // Under a low ceiling even the sky reflection is dark. Let a raised
  // shoulder catch diffuse light while the hollow beneath stays in shade.
  float heavySea=seaRoom*smoothstep(.33,.51,breaking);
  float relief=heavySea*(1.-openWater)*(.36+.64*overcast);
  color*=1.+relief*(.85*shoulder-.47);
  color+=vec3(.036,.122,.136)*relief*day*shoulder*smoothstep(.005,.15,ridge);
  #ifdef WATER_HIGH
  // Near the horizon a single pixel covers several wind ripples. Average
  // the most oblique reflections toward the half-sky, half-water return
  // of a broad face. The sun and moon keep their separate glints below.
  vec3 horizonFace=.5*deep+(.5-.175*overcast)*hazeColor;
  float coarse=unresolvedFace*breeze*clamp(3.*distant-.18,0.,1.);
  float deviation=.51-fresnel;
  float spread=deviation*deviation;
  color=mix(color,horizonFace,coarse*(.4*spread/(spread+.04)));
  #endif
  color*=1.-(.26+.06*seaLook.x)*gustMask;
  // Unresolved slopes retain variance even when every texture sample has reached its mean mip.
  if(overcast<.93){
    vec2 grad=fwidth(N.xz);
    float aa=min(.004,.075*dot(grad,grad));
    // Extinguish each path at its own horizon. Blending the two directions
    // sweeps a false moving highlight across the sea at sunrise.
    float grazingFootprint=smoothstep(.04,.8,footprintWidth);
    float a2=.0025+.0025*(1.-unresolvedFace)+.004*windStrength+.005*gustMask+.014*smoothstep(60.,1400.,dist)
             +.006*(1.-breeze)*grazingFootprint+aa;
    float solar=day*smoothstep(-.012,.052,sunDir.y);
    float lunar=(1.-day)*smoothstep(-.012,.09,moonDir.y);
    for(int source=0;source<2;source++){
      float power=source==0?solar:lunar;
      if(power<=0.)continue;
      vec3 disc=source==0?sunDir:moonDir;
      vec3 halfVector=normalize(view+disc);
      // The sky-facing facet carries a broad gleam. A finer windlet can
      // catch the disc inside it, until its projected slope is unresolved.
      float fine=dot(N,halfVector);
      float nh=max(mix(fine,dot(skyNormal,halfVector),windSea*day*.72),0.);
      float denom=1.-nh*nh+a2*nh*nh;
      float glitter=.048*a2/(denom*denom+.000003);
      vec3 gleam=source==0?mix(vec3(1.,.98,.83),vec3(1.,.53,.145),dusk):vec3(.51,.68,.94);
      float sparks=0.;
      #ifndef WATER_LOW
      fine=max(fine,0.);
      float pin=.001+.24*a2+.46*aa;
      float rolloff=1.-fine*fine+pin;
      #ifdef WATER_MEDIUM
      float powerFine=.006*windSea*day*nearWater;
      #else
      float powerFine=.012*(1.-grazingFootprint);
      #endif
      sparks=powerFine*pin/(rolloff*rolloff);
      #endif
      float glint=(glitter/(1.+.44*glitter)+sparks/(1.+.66*sparks))*(.51+.58*fresnel)*sunVisible*power;
      // The backs of the travelling swell and the aerated wake interrupt the path of light.
      glint*=(1.+.55*seaLook.x*(1.3*smoothstep(-.10,.10,facet)-.8))*(1.-.80*seaLook.x*min(1.,1.3*wake.b+wake.r));
      // Compress intensity before tinting to preserve the gold in the sun path.
      color+=gleam*glint/(1.+glint*(.48+.38*(1.-smoothstep(1.,14.,depth))));
    }
    // Roll the peaks towards display white instead of clipping the core
    // of the reflection to a flat stripe. Leave the dimmer sky untouched.
    vec3 peak=max(color-.80,vec3(0.));
    color=min(color,vec3(.80))+peak/(1.+5.*peak);
  }
  // Only short sections of a long crest spill at once. Cross-seas move
  // through the broad wind patches, keeping gaps even in a steep swell.
  float section=smoothstep(.33,.69,.34*longRipple.g+.21*swell.g+.16*chop.a+.29*field.b+.24*(swell.r-.5));
  float family=mix(field.b,section,.46);
  float threshold=lipThreshold(breaking,family);
  // The long fold drives the breaker. Crossing windlets cut gaps through
  // the fresh lip, exposing a narrower bright rim over the aerated face.
  float tear=.25*(chop.b-.5)+.28*(longRipple.r-.5)+.23*ripples.b+.29*fibres+.18*(chop.g-.5);
  float runs=smoothstep(-.17,.13,tear+.10*(lanes-.5));
  float lip=crestLip(ridge+.068*(swirl-.5)+.074*tear,front,threshold,breaking)*(.36+.56*runs);
  float collapse=ridge+.19*front+.082*(longRipple.b-.5)+.115*tear-threshold;
  float fragments=smoothstep(.24,.68,.44*longRipple.b+.33*chop.b+.23*swell.g+.12*tear);
  float breakUp=(.08+.92*section)*(.24+.94*fragments);
  float stormWeight=smoothstep(.26,.65,breaking);
  // Carry a spilling edge across the highest compressed shoulders, leaving
  // the lower crossing waves and the gaps between breakers clear.
  float breaker=heavySea*smoothstep(.57,.84,shoulder)*smoothstep(.06,.145,ridge+.05*tear);
  breakUp+=breaker*(.45+.65*runs);
  // Only steep, actively folding sections throw a second torn edge.
  float spillPatch=smoothstep(.032,.105,collapse)*runs*fragments*stormWeight;
  breakUp+=.62*spillPatch*(.38+.62*section);
  lip*=breakUp*(.86+.14*stormWeight);
  #ifdef LOCAL_SURGE
  // Redistribute the existing lace and reflection along advancing wave fronts.
  hullShade=max(hullShade,surge.y*.92);
  waterlineShade=max(waterlineShade,surge.y*.68);
  lip+=smoothstep(.17,.95,surge.x+.14*tear)*(.41+.95*runs+.54*fragments);
  lip+=min(1.05,surge.z)*(.12+.96*fragments)*(.35+1.15*section);
  #endif
  float spilling=breakUp*smoothstep(.075,.52,breaking)*(1.-smoothstep(.11,.72,footprintWidth));
  float rim=spilling*smoothstep(-.025,.009,collapse)*(1.-smoothstep(.012,.065,collapse));
  rim*=.50+.32*stormWeight;
  float boil=spilling*smoothstep(-.074,.039,collapse)*smoothstep(-.14,.12,front+.06)*(.67+.41*runs);
  #ifdef LOCAL_SURGE
  boil+=surge.z*(.6+.89*fragments);
  #endif
  // Unresolved slope energy supplies distant wind breaks, clustered by the broad air field.
  #ifdef WATER_MEDIUM
  float unresolved=missingVariance;
  #else
  float unresolved=smoothstep(.00035,.012,missingVariance);
  #endif
  float crestPatch=smoothstep(.08,.70,longRipple.b+.20*(chop.b-.5))*(.60+.40*family);
  float holes=smoothstep(.29,.69,.70*chop.b+.30*chop.r);
  float strands=smoothstep(.41,.70,chop.a);
  // At Force 4 white horses come in families, with long stretches of unbroken water between.
  // In the lee of land and over a shoaling bed the wind sea is young, and the families thin out.
  float capGroup=1.+9.*seaLook.x*seaRoom*smoothstep(.62,.74,family);
  float whitecaps=unresolved*smoothstep(.10,.74,breaking)*capGroup*crestPatch*(.12+.55*holes+.28*strands);
  // Short, wind-aligned flecks spread beside active breakers as the wind tears them off.
  whitecaps+=unresolved*spumeStrength*strands*(.26+.30*crestPatch)*smoothstep(.25,.68,.67*longRipple.r+.33*chop.b);
  // Crossed packets carry the crests where the geometric folds have faded.
  float breaks=smoothstep(.08,.63,breaking)*capGroup;
  float tips=smoothstep(.18,.70,longRipple.b+.37*(chop.b-.5)+.25*(swell.b-.14));
  float rolls=smoothstep(.23,.82,swell.b+.35*(longRipple.r-.5)+.46*(chop.b-.5));
  float distantFoam=(tips+.77*rolls)*(.085+.71*holes+.26*strands)*(.17+1.25*family)*breaks;
  distantFoam*=smoothstep(.1,3.,depth);
  whitecaps=mix(whitecaps,distantFoam,smoothstep(65.,270.,dist));
  whitecaps*=1.+relief*(1.55*shoulder-.75);
  #ifdef WATER_MEDIUM
  color+=.035*wake.a*(1.-wakeGloss)*skyPacket;
  #endif
${shoreSurfGLSL}
  vec3 airTint=mix(bubbles,spumeLight(day,dusk,overcast),.29);
  color=mix(color,airTint,min(.58,(.31*boil+.37*wash+.26*surf)*(.65+.6*broken)));
  float foam=lip*(.29+.70*broken)+whitecaps+rim*(.15+.45*holes+.22*lanes);
  float churn=.55+.65*broken;
  float erosion=1.;
  #ifndef WATER_LOW
  // Metre-scale holes remain readable from the chase camera. High resolves the fine bubble walls inside them.
  vec2 laceWarp=(field.rg-.5)*.93+longRipple.rg*.11+.16*(chop.rg-.5);
  vec2 laceUV=oceanUV*.31+laceDrift+laceWarp;
  float coarseLace=mix(.63,1.20,smoothstep(.20,.79,chop.b));
  vec2 laceX=.31*windX+dFdx(laceWarp);
  vec2 laceY=.31*windY+dFdy(laceWarp);
  float footprint=max(dot(laceX,laceX),dot(laceY,laceY));
  // The old fold has passed. Leave longer, sparser scraps downwind where
  // the young waves still comb through the receding foam.
  float residue=smoothstep(threshold-.057,threshold+.065,oldFold)*smoothstep(.055,.68,breaking)
                *(.56+.84*lanes)*(.28+.72*fragments);
  foam+=residue*(1.-.6*lip)*.23*smoothstep(.26,.66,swirl)+.29*wash;
  float foamSignal=max(max(lip,whitecaps),max(rim,residue));
  float signal=max(foamSignal,max(surfSignal,max(contact+wash,max(wake.r,wakeSpill))));
  #ifdef WATER_MEDIUM
  // Once all screen derivatives are known, open water without foam, shadows or
  // lanterns needs only its atmospheric fade. Preserve the full treatment at night.
  if(signal==0. && waterlineShade==0. && hullShade==0. && (day>=1. || lampCount==0)){
    gl_FragColor=vec4(mix(color,hazeColor,clamp(mediumHaze,0.,1.)),1.);
    return;
  }
  #endif
  if(signal>.01 && footprint<.08){
    // At grazing angles a pixel can cover a whole web. Fade the complete
    // shading response to the coarse result before skipping the lookup.
    float detail=smoothstep(.01,.05,signal)*(1.-smoothstep(.018,.08,footprint));
    float coarseFoam=foam, coarseChurn=churn;
    vec3 lace=textureGrad(foamMap,laceUV,laceX,laceY).rgb;
    #ifdef WATER_HIGH
    // A second, larger web shears across the first. Its gaps are large
    // enough to resolve at the chase camera and break up the wake outline.
    vec2 tornUV=vec2(-laceUV.y,laceUV.x)*.5+.07*longRipple.gr;
    vec3 net=textureGrad(foamMap,tornUV,vec2(-laceX.y,laceX.x)*.5,vec2(-laceY.y,laceY.x)*.5).rgb;
    float web=smoothstep(.23,.75,net.b+.42*net.r+.24*net.g);
    #else
    float web=smoothstep(.28,.69,chop.b+.42*(longRipple.r-.5));
    #endif
    // Break the repeating fine pattern with groups travelling at chop and swell speed.
    web=smoothstep(.24,.69,.44*web+.56*chop.b+.28*(swell.g-.5));
    float pockets=smoothstep(.24,.70,lace.b+.23*(chop.b-.5));
    churn=(.23+.82*pockets+.64*lace.r+.21*lace.g)*coarseLace;
    #ifdef WATER_HIGH
    float poreWeight=1.-smoothstep(.003,.032,footprint);
    #else
    float poreWeight=nearWater*(1.-smoothstep(.003,.032,footprint));
    #endif
    // Let the water show between the bubble walls, even where an arm,
    // hull wash and a spilling crest meet.
    float porous=lace.b+.55*lace.r+.42*lace.g+.31*ripples.b;
    erosion=mix(1.,smoothstep(.19,.60,porous),poreWeight*detail);
    surf*=mix(1.,.27+.92*pockets+.53*lace.r,detail);
    float filaments=smoothstep(.15,.83,lace.r+.54*lace.g+.35*lace.b);
    // A breeze whitecap is a torn web with water showing through it, not a solid stroke.
    float tornCap=.12+.50*pockets+.70*filaments*(.40+.60*web);
    foam=lip*(.29+.48*smoothstep(.35,.68,swirl+.47*(lace.b-.5))+.28*lace.r+.16*lace.g)*coarseLace
         +whitecaps*mix(1.,1.6*tornCap*tornCap,seaLook.x);
    #ifdef WATER_MEDIUM
    // Restore the bright bubble walls where the storm lip spills close to the camera.
    float spill=smoothstep(.48,.88,breaking)*(1.-smoothstep(.007,.045,footprint));
    float walls=smoothstep(.20,.64,lace.r+.60*lace.g+.38*lace.b);
    foam+=spill*lip*(.65*walls-.10);
    #endif
    float torn=.22+.48*web+.62*filaments;
    foam+=rim*torn*(.14+.52*holes+.25*lanes)+boil*filaments*(.16+.23*web);
    foam+=residue*(1.-.6*lip)*(.06+.52*filaments+.19*strands)*(.22+.78*web);
    foam+=wash*torn*(.34+.42*pockets);
    churn=mix(coarseChurn,churn*(.78+.49*web),detail);
    foam=mix(coarseFoam,foam,detail);
  }
  #ifdef WATER_HIGH
  // Torn windrows wander with the swell. Missing crests feed spindrift in the distance.
  float threads=smoothstep(.13,.64,longRipple.b)*smoothstep(.42,.68,swirl+.22*(family-.5));
  foam+=threads*(.12*smoothstep(.43,1.35,windStrength)*(.3+.7*shoulder)
              +spumeStrength*(.36*residue+.19*lip+.13*unresolved));
  #endif
  #endif
  // Narrow, lit bubble filaments over a cooler diffuse trail of submerged air.
  float froth=wake.r*(.19+1.17*churn)*(.42+.91*broken)+wakeSpill*(.04+1.04*churn);
  color=mix(color,bubbles,.25*wake.r*(1.-.65*broken));
  foam+=contact*(.42+.80*churn)+surf*(.61+.28*broken)+aeration*froth;
  color*=1.-(.24+.15*sunVisible)*hullShade;
  vec3 spume=spumeLight(day,dusk,overcast);
  float diffuse=.70+.26*max(0.,dot(N,sun))+.18*shoulder;
  diffuse+=nearWater*clamp(1.05*dot(N.xz-waveN.xz,sun.xz-.62*view.xz),-.19,.11);
  #ifndef WATER_LOW
  // Shadow under a torn lip, then sunlit lace at the leading edge.
  float underLip=lip*(1.-smoothstep(.17,.61,broken))*(1.-shoulder*.5);
  color*=1.-.18*underLip;
  diffuse+=.13*strands*lip+.08*churn*min(1.,froth+contact);
  #endif
  spume*=diffuse*(1.-vec3(.31,.22,.15)*shade)*(1.-${cloudShadowLook.seaFoam}*cloudDim);
  spume*=1.-vec3(.32,.23,.17)*hullShade;
  spume=mix(spume,min(spume,vec3(.95,.985,.99)),nearWater);
  // Lamp reach is measured from the stern, independently of the contact-mask cells.
  float lantern=0.;
  if(day<1. && lampCount>0 && all(greaterThanEqual(p,lampBounds.xy)) && all(lessThanEqual(p,lampBounds.zw))){
    for(int group=0;group*4<lampCount;group++){
      vec4 dx=lampX[group]-p.x,dz=lampZ[group]-p.y;
      vec4 rangeSq=dx*dx+dz*dz;
      if(all(greaterThanEqual(rangeSq,vec4(${glslFloat(lanternRangeSquared)})))) continue;
      for(int lane=0;lane<min(4,lampCount-group*4);lane++){
        float range=rangeSq[lane];
        if(range>=${glslFloat(lanternRangeSquared)}) continue;
        vec2 toLamp=vec2(dx[lane],dz[lane]);
        vec3 lamp=normalize(vec3(toLamp.x,3.8-surfacePos.y,toLamp.y));
        float nh=max(0.,dot(N,normalize(view+lamp)));
        float lobe=.07/(1.03-nh*nh);
        lantern=max(lantern,(1.-day)/(1.+range*.040));
        color+=vec3(1.,.46,.11)*(1.-day)*lobe*lobe*(1.-smoothstep(484.,${glslFloat(lanternRangeSquared)},range))/(1.+range*.05);
      }
    }
  }
  spume+=vec3(.49,.20,.045)*lantern;
  #ifndef WATER_LOW
  // Dense breakers keep a base of aerated water visible beneath their porous surface.
  float pocket=1.-erosion;
  color=mix(color,bubbles,min(.38,foam*.50)*pocket);
  erosion+=pocket*.24*smoothstep(.32,.85,foam);
  #endif
  // A soft shoulder preserves the web of bubbles in overlapping whitecaps.
  float coverageFoam=max(0.,foam);
  float excess=max(0.,coverageFoam-.62);
  coverageFoam=min(.62,coverageFoam)+excess/(1.+2.75*excess);
  color=mix(color,spume,coverageFoam*erosion);
  color*=1.-vec3(.46,.37,.31)*waterlineShade;
  #ifdef WATER_MEDIUM
  float haze=mediumHaze;
  #else
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans)*(1.-airVeil);
  #endif
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
