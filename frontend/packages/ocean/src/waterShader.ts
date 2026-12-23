import { CONTACT_HULLS, LAMP_GROUPS } from './wake';
import { hullSelectorGLSL } from './hullSelector';
import { hullNoiseGLSL, hullWaterGLSL } from './hullWater';
import {
  bedLightGLSL,
  bedLiteGLSL,
  lappingFoamGLSL,
  ledgeVertexGLSL,
  opticalDepth,
  seabedGLSL,
  shallowBodyGLSL,
  shoreSurfGLSL,
} from './shoreWater';
import { shoreDepthGLSL } from './shore';
import { seaRoomGLSL, seaVeilGLSL, skylineVeilGLSL } from './seaLook';
import { cloudShadowGLSL, cloudShadowLook } from './cloudShadow';
import { horizonGLSL } from './sky';
import { surfFragmentGLSL, surfFragmentLiteGLSL, surfGLSL, surfVertexGLSL } from './surf';
import { kelvinSpread, lanternRangeSquared, loft, wakeTexelM, waterline } from './wakeGeometry';
import { chopTileM, laceTileM, packetTileM, rippleTileM, swellTileM } from './windVisuals';
import { farSwellGLSL, waveGLSL } from './waves';
import { pulseGLSL } from './surfacePulses';
import {
  lampPathGLSL,
  landRangeGLSL,
  stillFragmentGLSL,
  stillnessGLSL,
  stillVertexGLSL,
  worldFragmentGLSL,
} from './stillWater';

// GLSL ES requires a floating-point literal even when a tuning value is an integer.
function glslFloat(value: number) {
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

export const spumeGLSL = `vec3 spumeLight(float day,float dusk,float overcast){
  return mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
}`;

// The filtered cloud hemisphere varies on the long waves. Medium and Low evaluate it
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
  #ifndef WATER_HIGH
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
uniform vec2 windTo;
uniform vec3 seaDeep,seaLit,seaGlow;
#ifndef WATER_HIGH
uniform float visibility;
#endif

varying vec3 surfacePos, normal;
varying float ridge, oldFold, missingVariance, seabedDepth;
// Room for the whitecaps of a breeze, and the share of the open sea that reaches here.
varying vec2 haven;
#ifdef SURF
varying float ledge;
#ifdef WORLD_MIRROR
varying float worldRange;
#endif
#endif
varying vec3 hazeColor,bodyColor;
varying vec2 eyeLocal;
#ifdef WATER_HIGH
varying float airVeil;
#else
varying vec3 skyPacket;
varying float vertexHaze;
#endif
#ifdef WATER_MEDIUM
varying vec2 crestLight;
varying float cloudDim;
uniform vec4 cloudShadow;
uniform vec2 cloudEdge;
#endif

uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
${horizonGLSL}
#ifndef WATER_HIGH
${reflectionGLSL}
#endif
#ifdef WATER_MEDIUM
${shallowBodyGLSL}
${cloudShadowGLSL}
#endif
${shoreDepthGLSL}
#ifdef SURF
${surfGLSL}
#ifdef WORLD_MIRROR
${stillnessGLSL}
${landRangeGLSL}
#endif
#endif
${seaVeilGLSL}
${skylineVeilGLSL}
${seaRoomGLSL}

void main(){
  #ifdef LOCAL_SURGE
  surge=vec3(0.);
  #endif
  vec3 vertex=gridVertex(position.xz);
  vec2 local=vertex.xy, p=gridCentre+local;
  eyeLocal=local-eyeOffset;
  #ifndef WATER_HIGH
  skyPacket=rainHaze;vertexHaze=1.;
  #endif
  #ifdef WATER_MEDIUM
  crestLight=vec2(0.);
  // The clouds' shadows are broad enough for one lookup at each vertex.
  cloudDim=cloudShadow.z>0.?cloudShade(local,0.,cloudShadow,cloudEdge,cloudShift.xy):0.;
  #endif
  vec3 base=vec3(p.x,0.,p.y);
  // By day in clear air the far sea pales into the sky through the same veil as the land.
  float eyeRange=length(base-cameraPosition);
  float veil=seaLook.y*seaVeil(eyeRange);
  // A low eye reaches the skyline within a few hundred metres of haze. Thicken the last degree of it.
  veil+=(1.-veil)*seaLook.y*skylineVeil(cameraPosition.y/max(1.,eyeRange));
  #ifdef WATER_HIGH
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
    seabedDepth=80.;haven=vec2(1.);
    #ifdef SURF
    ledge=1.;
    #endif
    #ifdef WORLD_MIRROR
    worldRange=1600.;
    #endif
    bodyColor=rainHaze;hazeColor=horizon(base-cameraPosition);gl_Position=clip;return;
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
  haven=vec2(seaRoomAt(shoreExposure,seabedDepth),shoreExposure);
  #ifdef SURF
${surfVertexGLSL}
${ledgeVertexGLSL}
  #ifdef WORLD_MIRROR
${stillVertexGLSL}
  #endif
  #endif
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
    // The crest wraps round the shoulder of the hull before the free wave peels away from it.
    // On the Kelvin line alone the first ten metres would lie inside the planking.
    float ahead=clamp(1.-aft/(${glslFloat(waterline.bow)}*L),0.,1.);
    float bulk=ahead*ahead;
    float arm=max(.36+${glslFloat(waterline.halfBeam)}*B*(1.-dot(vec3(${loft.fore.join(',')}),vec3(bulk,bulk*bulk,bulk*bulk*bulk*bulk))),
                  ${glslFloat(waterline.bowOffsetBeam)}*B+${glslFloat(kelvinSpread)}*aft);
    float q=(abs(side)-arm)/width;
    float profile=exp(-.5*q*q);
    float pressure=bowDimensions.z*smoothstep(.8,2.4,seabedDepth)*(1.-smoothstep(1.7,4.2,spacing));
    float immersion=surfacePos.y-bowAttitude.z-bowAttitude.x*reach+bowAttitude.y*clamp(side,-.45*B,.45*B);
    float swing=bowAttitude.w*clamp(side*.62,-1.,1.);
    float rise=pressure*smoothstep(-1.6,1.9,aft)*(1.-smoothstep(.22*L,.90*L,aft));
    float face=clamp(-dot(normal.xz,forward),-.26,.32);
    rise*=clamp(.92+face+.33*swing+.10*immersion,.35,1.3)*smoothstep(-2.9,-1.2,immersion);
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
  #ifndef WATER_HIGH
  float distanceToEye=length(surfacePos-cameraPosition);
  skyPacket=waterSky(reflect(ray,normal),hazeColor,1.-smoothstep(.40,.93,overcast),distanceToEye);
  float fogDistance=1.53*distanceToEye/visibility;
  float trans=exp(-fogDistance*fogDistance);
  vertexHaze=1.-trans*smoothstep(.10,.30,trans)*(1.-veil);
  missingVariance=smoothstep(.00035,.012,missingVariance);
  #endif
  float swellHeight=amplitudeSum*shoreExposure;
  float shoulder=mix(.32,smoothstep(-.32,.42,surfacePos.y/max(.12,swellHeight)),smoothstep(.45,3.8,swellHeight));
  vec3 light=mix(moonDir,sunDir,day);
  vec2 solar=light.xz/max(length(light.xz),.001);
  float litFace=clamp(.48+dot(normal.xz,solar)*(2.6-.60*overcast),0.,1.);
  // Reserve the high-contrast turquoise return for steep seas. A long
  // swell still turns the sky reflection without dyeing the entire face.
  float contrast=mix(.42,.82,smoothstep(1.2,3.6,swellHeight));
  bodyColor=mix(seaDeep,seaLit,mix(.30,.51*litFace+.49*shoulder,contrast));
  // Cloud-filtered light leaves a cool, muted back on the swell.
  bodyColor=mix(bodyColor,vec3(.052,.135,.175),.55*smoothstep(.12,.87,overcast));
  // Harbour water is young and full of light: greener, and even from one face to the next.
  bodyColor=mix(bodyColor,mix(seaLit,seaGlow,.22)*(1.-.35*overcast),.46*(1.-smoothstep(.12,.80,shoreExposure)));
  #ifdef WATER_LOW
  float shallow=1.-smoothstep(.2,14.,seabedDepth+surfacePos.y);
  bodyColor=mix(bodyColor,vec3(.096,.329,.344)+vec3(.048,.055,.033)*litFace,shallow);
  #endif
  bodyColor*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  #ifdef WATER_MEDIUM
  crestLight=vec2(shoulder,day*(.34+.66*(1.-smoothstep(.40,.93,overcast)))*shoulder*(.24+.76*smoothstep(-.32,.90,dot(ray,sunDir))));
  float depth=seabedDepth+surfacePos.y;
  #ifndef SURF
  float ledge=smoothstep(.13,.48,length(bedGradient*shoreBounds.zw));
  #endif
  if(depth<28.) bodyColor=shallowBody(bodyColor,${opticalDepth},ray.y,ledge,.5,1.,0.);
  #endif
  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

// A second web, twice as wide, shears across the first and tears the outline of the foam.
// High always draws it. Medium draws it only near the breakers.
const tornWebGLSL = `
    vec2 tornUV=vec2(-laceUV.y,laceUV.x)*.5+.05*longRipple.gr;
    vec3 net=textureGrad(foamMap,tornUV,vec2(-laceX.y,laceX.x)*.5,vec2(-laceY.y,laceY.x)*.5).rgb;
    float height=.58*max(lace.r,.94*net.r)+.42*lace.g;`;

export const waterFragment = `precision highp float;
precision highp int;
#ifndef WATER_HIGH
// Some 130 soft edges a pixel. Medium and Low draw them straight, at a third of the arithmetic.
float ramp(float a,float b,float x){return clamp((x-a)/(b-a),0.,1.);}
vec2 ramp(vec2 a,vec2 b,vec2 x){return clamp((x-a)/(b-a),0.,1.);}
vec4 ramp(float a,float b,vec4 x){return clamp((x-a)/(b-a),0.,1.);}
#define smoothstep ramp
#endif
#ifdef LOCAL_SURGE
varying vec3 surge;
#endif
${spumeGLSL}
${crestFoamGLSL}
uniform float amplitudeSum,surfPhase,openBreaking,visibility,airStrength,patchContrast,spumeStrength,rainAmount;
uniform vec2 windPivot,windTo,patchOffset,shortDrift,chopDrift,laceDrift,seaLook;
uniform vec3 seaDeep,seaLit,seaGlow;
uniform float rippleDrift;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds,wakeActive;
uniform sampler2D wakeMap,detailMap,foamMap;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,missingVariance,seabedDepth;
varying vec2 haven;
#ifdef SURF
varying float ledge;
#ifdef WORLD_MIRROR
varying float worldRange;
#endif
#endif
varying vec3 hazeColor,bodyColor;
varying vec2 eyeLocal;
#ifdef WATER_HIGH
varying float airVeil;
#else
varying vec3 skyPacket;
varying float vertexHaze;
#endif
#ifdef WATER_MEDIUM
varying vec2 crestLight;
varying float cloudDim;
#endif

${horizonGLSL}
#ifdef WATER_HIGH
${reflectionGLSL}
#endif
#ifdef WATER_HIGH
${shallowBodyGLSL}
${seabedGLSL}
uniform vec4 cloudShadow;
uniform vec2 cloudEdge;
${cloudShadowGLSL}
#endif
uniform vec2 gridCentre;
uniform sampler2D packetMap,chopMap,shoreMap;
uniform vec4 shoreBounds;
${shoreDepthGLSL}
uniform highp sampler2D phaseMap;
#ifdef SURF
${surfGLSL}
#ifdef WORLD_MIRROR
${stillnessGLSL}
uniform sampler2D worldMap;
#endif
#ifndef WATER_HIGH
${seabedGLSL}
#endif
#endif
uniform vec2 packetDrift;
#ifdef WORLD_MIRROR
${lampPathGLSL}
#endif
#if defined(WORLD_MIRROR) || defined(SHIP_LIGHT)
uniform mat4 viewProjection;
#endif
#ifdef FAR_SWELL
${farSwellGLSL}
#endif
uniform int lampCount;
uniform vec4 lampBounds;
uniform vec4 lampX[${LAMP_GROUPS}],lampZ[${LAMP_GROUPS}];
uniform vec4 hullPoses[${CONTACT_HULLS}];
uniform vec4 hullSizes[${CONTACT_HULLS}];
uniform vec4 hullAttitudes[${CONTACT_HULLS}];
#ifdef SHIP_LIGHT
uniform mat4 shipLightMatrix;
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
  // Behind the land and in port the whole sea state falls with the swell: its breakers, its wind and its gusts.
  float seaRoom=haven.x,reachesHere=min(1.,1.3*haven.y);
  float breaking=openBreaking*reachesHere,windStrength=airStrength*(.22+.78*reachesHere);
  float breezeLook=seaLook.x*reachesHere;
  // Look up the passing air mass in wind coordinates. Broad gust fronts break into
  // narrower downwind tails; the water remains anchored when the camera orbits.
  vec2 across=vec2(windTo.y,-windTo.x);
  vec2 oceanUV=windPivot+vec2(dot(p,windTo),dot(p,across));

  mat2 crossTurn=mat2(.92,.392,-.392,.92);
  // The wash along the hulls comes first, while nothing else is held. In the middle of the shader the same few
  // pixels cost integrated graphics 4 ms over the whole view (docs/rendering-measurements.md).
  float contact=0.,hullShade=0.,waterlineShade=0.,wash=0.;
  vec2 pressureSlope=vec2(0.);
  // What the water closing behind the rudder leaves of the foam (x) and stirs into the water (y).
  vec2 rudder=vec2(1.,0.);
  vec2 wakeUV=(p-wakeBounds.xy)*wakeBounds.zw;
  if(all(greaterThanEqual(p,wakeActive.xy))&&all(lessThanEqual(p,wakeActive.zw))){
    ivec2 size=textureSize(wakeMap,0);
    int slots=int(texelFetch(wakeMap,clamp(ivec2(wakeUV*vec2(size)),ivec2(0),size-1),0).g*255.+.5);
    if(slots>0){${hullSelectorGLSL}
      if(index>=0 && index<${CONTACT_HULLS} && hullSizes[index].x>0.){
${hullNoiseGLSL}${hullWaterGLSL}
      }
    }
  }

  // The mesh sheds whole wave bands along rectangular rings. Resolve the light
  // and wind breaks in world metres before those edges can show in the colour.
  float distant=smoothstep(82.,380.,dist);
  vec3 field=textureLod(detailMap,oceanUV*vec2(.00062,.00195)+patchOffset,3.8).rgb;
  float gustMask=smoothstep(.33,.74,field.b)*patchContrast*(1.-.86*breaking);
  mat2 turn=mat2(.8,.6,-.6,.8);
  vec2 bend=field.rg-.5;
  vec3 swell=texture2D(packetMap,turn*oceanUV/${glslFloat(swellTileM)}+vec2(packetDrift.y,0.)+.07*bend).rgb;
  vec3 longRipple=texture2D(packetMap,oceanUV/${glslFloat(packetTileM)}+vec2(packetDrift.x,0.)+.12*bend).rgb;
  vec2 warped=oceanUV+bend*12.+(swell.rg-.5)*4.;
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
  float swirl=.29*smallRipple.b+.26*field.r+.20*longRipple.r+.25*chop.b+.26*ripples.b;
  float broken=smoothstep(.35,.68,swirl);
  vec4 wake=vec4(0.);
  float wakeSpill=0.;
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
    wake.r*=rudder.x;wake.b=max(wake.b,rudder.y);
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
      pressureSlope-=slope*min(1.,.4/max(.001,length(slope)))*smoothstep(.004,.08,wake.a);
    }
    #endif
  }

  float depth=seabedDepth+surfacePos.y;
  float depthFootprint=fwidth(depth);
  #ifdef WATER_HIGH
  #ifdef SURF
${surfFragmentGLSL}
  #else
  vec2 bedGradient=vec2(0.);
  if(dist<450. && abs(seabedDepth)<28.)
    depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw,bedGradient)+surfacePos.y;
  #endif
  // The same sounding serves the wind shadow, bed light and shore break.
  float onshore=-dot(bedGradient*shoreBounds.zw,windTo);
  float lee=smoothstep(.03,.24,-onshore)*(1.-smoothstep(3.,20.,depth))*(1.-smoothstep(320.,450.,dist));
  gustMask*=1.-.85*lee;
  #endif

  float chopWeight=.46+.22*smoothstep(.02,.24,footprintWidth)+.04*breaking;
  chopWeight*=1.-.52*smoothstep(.72,.95,overcast)*smoothstep(.015,.24,footprintWidth);
  // In a breeze the far water keeps the broad travelling faces. The unresolved chop gives way to them.
  chopWeight*=1.-.25*breezeLook*distant;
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
  vec3 swellFace=vec3(0.);
  #ifdef FAR_SWELL
  // The swell runs on past the even mesh to the horizon, so its long sets never end at a line.
  // The slow air field raises some crests and lowers others, or they would lie there like ruled lines.
  if(dist>300.) swellFace=haven.y*(.42+1.16*field.b)*farSwell(p-gridCentre,3.3*footprintWidth,max(.4,amplitudeSum));
  #endif
  slope+=distant*(.20*(longRipple.rg-.5)+(.30+.12*breezeLook)*((swell.rg-.5)*turn));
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
  float rippleStrength=(.15+.93*smoothstep(.04,1.02,breeze))*(1.-.30*breezeLook)+(.25+.55*breezeLook)*gustMask;
  #ifdef WATER_LOW
  // Low omits the short gravity-wave lookup. Recover facet contrast from
  // the existing filtered ripples at the reduced render resolution.
  rippleStrength*=1.+.34*(1.-smoothstep(.06,.36,footprintWidth));
  #endif
  rippleStrength*=1.+.45*breaking*(.5-shelter);
  // Grazing pixels cover several facets. Average the long-wave face as that
  // footprint grows, while the filtered chop still turns the reflected light.
  float unresolvedFace=smoothstep(.04,.40,footprintWidth);
  vec3 waveN=mix(normal,vec3(0.,1.,0.),.57*unresolvedFace)-1.9*vec3(swellFace.x,0.,swellFace.y);
  #ifdef SURF
  #ifdef WATER_HIGH
  waveN-=vec3(rollSlope.x,0.,rollSlope.y);
  #else
${surfFragmentLiteGLSL}
  #endif
  #endif
  waveN=normalize(waveN);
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
  float shoulder=mix(.32,smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum*haven.y)),smoothstep(.45,3.8,amplitudeSum*haven.y));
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
  float heavySea=seaRoom*smoothstep(.33,.51,breaking);
  vec3 deep=bodyColor;
  #ifdef WATER_HIGH
  #ifndef SURF
  float ledge=smoothstep(.13,.48,length(bedGradient*shoreBounds.zw));
  #endif
  if(depth<28.){
${bedLightGLSL}
  }
  #elif defined(WATER_MEDIUM)
  #ifndef SURF
  vec2 bedGradient=vec2(0.);
  if(dist<450. && abs(seabedDepth)<5.) depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw,bedGradient)+surfacePos.y;
  #endif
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
  float window=shoulder*smoothstep(.0,.215,ridge+.055*(chop.b-.5)+.045*ripples.b);
  float scatterGain=mix(.62,1.,smoothstep(.24,.74,breaking));
  // A low sun reaches under the shoulders of a breeze swell as it does in a steep sea.
  scatterGain*=1.+3.*breezeLook*dusk*sunVisible;
  // Keep the near crest translucent, even when its broad face is in shade.
  float thinTip=smoothstep(.075,.21,ridge)*nearWater;
  scatterGain*=mix(1.,.36+.45*thinTip,smoothstep(.28,.61,breaking));
  float skylight=scatterGain*window*(.24+.76*faceTurn)*(.18+.82*day);
  deep+=seaGlow*vec3(.22,.33,.35)*skylight*(1.-.62*overcast);
  deep+=mix(seaGlow*vec3(.50,.42,.33)*(1.-.35*heavySea),vec3(.31,.225,.066),dusk)
       *scatterGain*through*(.58+.42*faceTurn+.30*window);
  // Sloping windlets alternately reveal the darker body and the light
  // scattered through the shoulder, even outside the direct solar path.
  float tilt=dot(facetSlope,sun.xz-.48*view.xz);
  deep*=1.+nearWater*clamp(tilt*1.64,-.24,.36)*(.45+.55*sunVisible);
  #endif
  // Break up the band at the chart's depth contours with stationary
  // patches of darker sediment. Never feed optical depth into navigation.
  if(depth<20.){
    float siltPatch=textureGrad(detailMap,p/151.,dx/151.,dy/151.).b;
    float shoal=(1.-smoothstep(1.,20.,depth))*(1.-smoothstep(380.,670.,dist));
    // Meadows of sea grass and weed: dark, blue-green and sharp-edged against the sand.
    deep=mix(deep,mix(seaDeep,vec3(.03,.17,.19),.6)*(.22+.78*day),shoal*(.05+.62*smoothstep(.50,.66,siltPatch)));
  }
  #ifdef SURF
${bedLiteGLSL}
  // Sunlight comes through the thin wall of a wave about to break.
  vec3 glass=(seaGlow*.62+vec3(.05,.20,.19))*(.24+.76*day)*(1.-.45*overcast);
  #ifndef WATER_HIGH
  // Drowned air turns the whole breaking zone turquoise. High finds it in the charted bed.
  deep=mix(deep,.8*glass,.55*surfWave.z);
  #endif
  deep=mix(deep,glass*(1.+.9*day*sunVisible*smoothstep(-.2,.8,-dot(view,sunDir))),.80*rollFace);
  #endif
  float openWater=distant*smoothstep(4.,20.,depth)*reachesHere;
  float facet=.62*(swell.r-.5)+.62*(longRipple.g-.5);
  // The gust shade below already darkens the bright air patches. In a breeze the travelling
  // swell facet carries the distant light and dark instead.
  facet+=.24*breezeLook*(swell.r-.5);
  // Dark troughs and lit crests, from the mesh while it carries the wave and from the swells beyond it.
  // Seen from high above they would lie there like stripes, so they soften as the eye looks down.
  float swellRise=surfacePos.y/max(.4,amplitudeSum);
  #ifndef FAR_SWELL
  // Nothing carries the swell past the even mesh here: let it die out well before that edge.
  vec2 fromCentre=abs(p-gridCentre);
  swellRise*=1.-smoothstep(120.,430.,max(fromCentre.x,fromCentre.y));
  #endif
  facet+=2.1*(1.-.72*smoothstep(.10,.42,view.y))*(swellFace.z+haven.y*swellRise);
  if(openWater>0.){
    float waveLight=clamp(.50+1.12*facet*(.32+.68*breeze)+(.67-.40*breezeLook)*(field.b-.5),0.,1.);
    vec3 sea=mix(seaDeep*1.05,seaLit*1.04,waveLight);
    sea=mix(sea,vec3(.061,.155,.224),.42*smoothstep(.12,.87,overcast));
    sea*=mix(vec3(.45,.43,.57),vec3(.96,.98,1.),day)*(1.-.33*overcast);
    deep=mix(deep,sea,openWater*.96);
  }

  #ifndef WATER_HIGH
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
  float sheen=nearWater*smoothstep(.05,.42,rimTilt)*(.56+.44*shoulder);
  reflected=mix(reflected,hazeColor,sheen*.55);
  fresnel+=sheen*(1.-fresnel)*.34;
  #endif
  #ifdef WORLD_MIRROR
${stillFragmentGLSL}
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
      // Ripples too fine to resolve draw the image of a far sail out downwards.
      float blur=proximity*(.35+1.6*breeze);
      vec2 smear=vec2(.0009,.0035+.016*breeze)*proximity;
      vec4 image=.44*textureLod(shipMirror,uv,blur)
                +.28*(textureLod(shipMirror,uv+smear,blur)+textureLod(shipMirror,uv-smear,blur));
      float coverage=(1.-smoothstep(230.,430.,dist))*image.a*(1.-.55*breaking)*(.88-.22*proximity);
      reflected=mix(reflected,image.rgb/max(.32,image.a),coverage);
      fresnel=mix(fresnel,max(.15,fresnel),coverage);
      sunVisible*=1.-coverage;
      #ifdef WORLD_MIRROR
      mirrorShare*=1.-coverage;
      #endif
    }
  }
  #endif
  vec3 bubbles=mix(vec3(.12,.50,.48),vec3(.25,.35,.23),dusk)*(.085+.915*day)*(1.-.45*overcast);
  float aeration=.58+.42*smoothstep(.04,.36,breaking);
  deep=mix(deep,bubbles,aeration*wake.b*(.40+.34*broken));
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
  float relief=heavySea*(1.-openWater)*(.36+.64*overcast);
  color*=1.+relief*(.62*shoulder-.36);
  #ifndef WATER_LOW
  // The gale cuts every face into windlets. Light and shade them, or a big sea looks moulded.
  if(heavySea*overcast>.01) color*=1.+heavySea*overcast*overcast*nearWater*clamp(dot(facetSlope,.9*across-2.6*windTo),-.42,.55);
  #endif
  color+=seaGlow*vec3(.34,.23,.17)*relief*day*shoulder*smoothstep(.005,.15,ridge);
  #ifdef WATER_HIGH
  // Near the horizon a single pixel covers several wind ripples. Average
  // the most oblique reflections toward the half-sky, half-water return
  // of a broad face. The sun and moon keep their separate glints below.
  vec3 horizonFace=.5*deep+(.5-.175*overcast)*hazeColor;
  float coarse=unresolvedFace*breeze*clamp(3.*distant-.18,0.,1.);
  float deviation=.51-fresnel;
  float spread=deviation*deviation;
  color=mix(color,horizonFace,coarse*(.24*spread/(spread+.04)));
  #endif
  color*=1.-(.26+.06*breezeLook)*gustMask;
  // Unresolved slopes retain variance even when every texture sample has reached its mean mip.
  if(overcast<.93){
    vec2 grad=fwidth(N.xz);
    float aa=min(.004,.075*dot(grad,grad));
    // Each path dies out before the other begins. Blending the two directions
    // sweeps a false moving highlight across the sea at sunrise.
    float grazingFootprint=smoothstep(.04,.8,footprintWidth);
    float a2=.0045+.0040*(1.-unresolvedFace)+.004*windStrength+.005*gustMask+.014*smoothstep(60.,1400.,dist)
             +.006*(1.-breeze)*grazingFootprint+aa;
    bool solar=day>.25;
    vec3 disc=solar?sunDir:moonDir;
    float power=solar?min(1.,2.*day-.5)*smoothstep(-.012,.052,disc.y):(1.-4.*day)*smoothstep(-.012,.09,disc.y);
    if(power>0.){
      vec3 halfVector=normalize(view+disc);
      // The sky-facing facet carries a broad gleam. A finer windlet can
      // catch the disc inside it, until its projected slope is unresolved.
      float fine=dot(N,halfVector);
      float nh=max(mix(fine,dot(skyNormal,halfVector),windSea*day*.72),0.);
      float denom=1.-nh*nh+a2*nh*nh;
      float glitter=.060*a2/(denom*denom+.000003);
      vec3 gleam=solar?mix(vec3(1.,.98,.83),vec3(1.,.53,.145),dusk):vec3(.51,.68,.94);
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
      glint*=(1.+.55*breezeLook*(1.3*smoothstep(-.10,.10,facet)-.8))*(1.-.80*breezeLook*min(1.,1.3*wake.b+wake.r));
      #ifndef WATER_LOW
      // Close by, the finest ripples break each bright facet into sparks.
      glint*=mix(1.,.22+1.35*smoothstep(.40,.64,smallRipple.b),nearWater*day);
      #endif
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
  float lip=0.,rim=0.,boil=0.,whitecaps=0.,residue=0.,fragments=0.,holes=0.;
  // Below this no term of a breaking sea can rise above zero, so sheltered water skips them all.
  #ifndef LOCAL_SURGE
  if(breaking>.055)
  #endif
  {
    float section=smoothstep(.33,.69,.34*longRipple.g+.21*swell.g+.16*chop.a+.29*field.b+.24*(swell.r-.5));
    float family=mix(field.b,section,.46);
    float threshold=lipThreshold(breaking,family);
    // The long fold drives the breaker. Crossing windlets cut gaps through
    // the fresh lip, exposing a narrower bright rim over the aerated face.
    float tear=.25*(chop.b-.5)+.28*(longRipple.r-.5)+.23*ripples.b+.29*fibres+.18*(chop.g-.5);
    float runs=smoothstep(-.17,.13,tear+.10*(lanes-.5));
    lip=crestLip(ridge+.068*(swirl-.5)+.074*tear,front,threshold,breaking)*(.36+.56*runs);
    float collapse=ridge+.19*front+.082*(longRipple.b-.5)+.115*tear-threshold;
    fragments=smoothstep(.24,.68,.44*longRipple.b+.33*chop.b+.23*swell.g+.12*tear);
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
    rim=spilling*smoothstep(-.025,.009,collapse)*(1.-smoothstep(.012,.065,collapse));
    rim*=.50+.32*stormWeight;
    boil=spilling*smoothstep(-.074,.039,collapse)*smoothstep(-.14,.12,front+.06)*(.67+.41*runs);
  #ifdef LOCAL_SURGE
    boil+=surge.z*(.6+.89*fragments);
  #endif
    // Unresolved slope energy supplies distant wind breaks, clustered by the broad air field.
  #ifndef WATER_HIGH
    float unresolved=missingVariance;
  #else
    float unresolved=smoothstep(.00035,.012,missingVariance);
  #endif
    // At Force 4 white horses come in families, with long stretches of unbroken water between.
    // In the lee of land and over a shoaling bed the wind sea is young, and the families thin out.
    float capGroup=1.+9.*breezeLook*seaRoom*smoothstep(.62,.74,family);
    holes=smoothstep(.29,.69,.70*chop.b+.30*chop.r);
    float strands=smoothstep(.41,.70,chop.a);
    if(unresolved>0.){
      float crestPatch=smoothstep(.08,.70,longRipple.b+.20*(chop.b-.5))*(.60+.40*family);
      whitecaps=unresolved*smoothstep(.10,.74,breaking)*capGroup*crestPatch*(.12+.55*holes+.28*strands);
      // Short, wind-aligned flecks spread beside active breakers as the wind tears them off.
      whitecaps+=unresolved*spumeStrength*strands*(.26+.30*crestPatch)*smoothstep(.25,.68,.67*longRipple.r+.33*chop.b);
    }
    if(dist>65.){
      // Crossed packets carry the crests where the geometric folds have faded.
      float breaks=smoothstep(.08,.63,breaking)*capGroup;
      float tips=smoothstep(.18,.70,longRipple.b+.37*(chop.b-.5)+.25*(swell.b-.14));
      float rolls=smoothstep(.23,.82,swell.b+.35*(longRipple.r-.5)+.46*(chop.b-.5));
      float distantFoam=(tips+.77*rolls)*(.085+.71*holes+.26*strands)*(.17+1.25*family)*breaks;
      distantFoam*=smoothstep(.1,3.,depth);
      whitecaps=mix(whitecaps,distantFoam,smoothstep(65.,270.,dist));
    }
    #ifndef WATER_LOW
    // The old fold has passed. Leave longer, sparser scraps downwind where
    // the young waves still comb through the receding foam.
    residue=smoothstep(threshold-.057,threshold+.065,oldFold)*smoothstep(.055,.68,breaking)
           *(.56+.84*lanes)*(.28+.72*fragments);
    #endif
  }
  whitecaps*=1.+relief*(1.55*shoulder-.75);
  #ifdef WATER_MEDIUM
  color+=.035*wake.a*(1.-wakeGloss)*skyPacket;
  #endif
  #ifdef SURF
${shoreSurfGLSL}
  #else
${lappingFoamGLSL}
  #endif
  vec3 airTint=mix(bubbles,spumeLight(day,dusk,overcast),.29);
  color=mix(color,airTint,min(.58,(.31*boil+.37*wash+.26*surf)*(.65+.6*broken)));
  // Every source adds to one density of foam. The web below decides which water it covers.
  float foam=lip*(.34+.80*broken)+whitecaps+rim*(.25+.55*holes+.32*lanes);
  #ifndef WATER_LOW
  vec2 laceWarp=(field.rg-.5)*.48+longRipple.rg*.06+.10*(chop.rg-.5);
  vec2 laceUV=oceanUV/${glslFloat(laceTileM)}+laceDrift+laceWarp;
  vec2 laceX=windX/${glslFloat(laceTileM)}+dFdx(laceWarp);
  vec2 laceY=windY/${glslFloat(laceTileM)}+dFdy(laceWarp);
  float footprint=max(dot(laceX,laceX),dot(laceY,laceY));
  foam+=residue*(1.-.6*lip)*(.16+.42*broken)+.42*wash+boil*(.22+.30*fragments);
  // A gale combs spent foam into long threads down the wind, over crest and trough alike.
  float threads=smoothstep(.38,.72,chop.a+.22*(longRipple.b-.3))*(.35+.65*broken);
  foam+=threads*(.10+.74*seaRoom)*smoothstep(.62,1.2,windStrength);
  #endif
  #ifndef WATER_HIGH
  // Once all screen derivatives are known, open water without foam, shadows or
  // lanterns needs only its reflection and its atmospheric fade. Preserve the full treatment at night.
  // Foam this thin dissolves completely, so leaving here draws no edge.
  float signal=max(foam,max(surfSignal,max(contact+wash,max(wake.r,wakeSpill))));
  if(signal<.012 && waterlineShade==0. && hullShade==0. && (day>=1. || lampCount==0)){
    #ifdef WORLD_MIRROR
${worldFragmentGLSL}
    #endif
    gl_FragColor=vec4(mix(color,hazeColor,clamp(vertexHaze,0.,1.)),1.);
    return;
  }
  #endif
  // Narrow, lit bubble filaments over a cooler diffuse trail of submerged air.
  float froth=wake.r*(.72+1.15*broken)+wakeSpill*(.42+.80*broken);
  color=mix(color,bubbles,.25*wake.r*(1.-.65*broken));
  foam+=contact*(.62+.62*broken)+surf*(.61+.28*broken)+aeration*froth;
  // Overlapping sources approach a full raft gradually.
  float raft=1.-exp(-1.9*max(0.,foam));
  float coverageFoam=raft*.92;
  #ifdef WATER_LOW
  // Low tears the raft with the chop and ripples it has already fetched.
  float scraps=smoothstep(.25,.80,.55*chop.b+.45*smallRipple.b);
  coverageFoam=mix(coverageFoam,smoothstep(.52-.72*raft,1.16-.72*raft,scraps)*min(.96,7.*raft),nearWater);
  #ifdef SURF
  // The breakers alone earn one look at the foam web.
  if(rollWhite>0. && footprintWidth<.9){
    vec3 lace=textureGrad(foamMap,oceanUV/${glslFloat(laceTileM)}+laceDrift+.10*(chop.rg-.5),windX/${glslFloat(laceTileM)},windY/${glslFloat(laceTileM)}).rgb;
    float gathered=clamp(raft*(.62+.76*lace.b),0.,1.),edge=.66-.80*gathered;
    float cover=smoothstep(edge,edge+.40,.58*lace.r+.42*lace.g)*min(1.,8.*gathered)*(.62+.38*raft);
    coverageFoam=mix(coverageFoam,cover,min(1.,4.*rollWhite)*(1.-smoothstep(.35,.9,footprintWidth)));
  }
  #endif
  #endif
  #ifndef WATER_LOW
  float foamLight=.5;
  if(raft>.024 && footprint<.09){
    // At grazing angles a pixel can cover a whole web. Fade the
    // response to the coarse result before skipping the lookup.
    float detail=1.-smoothstep(.016,.09,footprint);
    vec3 lace=textureGrad(foamMap,laceUV,laceX,laceY).rgb;
    #ifdef WATER_HIGH
${tornWebGLSL}
    #else
    #ifdef SURF
${tornWebGLSL}
    #else
    float height=.58*lace.r+.42*lace.g;
    #endif
    #endif
    // Thin foam survives only on the walls of the web. A dense raft closes over all but its widest holes.
    // The slow channel gathers the raft into denser and thinner patches.
    float gathered=clamp(raft*(.62+.76*lace.b),0.,1.);
    float edge=.66-.80*gathered;
    float cover=smoothstep(edge,edge+.40,height)*min(1.,8.*gathered);
    coverageFoam=mix(coverageFoam,cover*(.62+.38*raft),detail);
    foamLight=mix(.5,smoothstep(.10,.75,height),detail);
  }
  #endif
  color*=1.-(.24+.15*sunVisible)*hullShade;
  vec3 spume=spumeLight(day,dusk,overcast);
  float diffuse=.70+.26*max(0.,dot(N,sun))+.18*shoulder;
  diffuse+=nearWater*clamp(1.05*dot(N.xz-waveN.xz,sun.xz-.62*view.xz),-.19,.11);
  #ifndef WATER_LOW
  // Shadow under a torn lip, then sunlit lace at the leading edge.
  float underLip=lip*(1.-smoothstep(.17,.61,broken))*(1.-shoulder*.5);
  color*=1.-.18*underLip;
  #endif
  spume*=diffuse*(1.-vec3(.31,.22,.15)*shade)*(1.-${cloudShadowLook.seaFoam}*cloudDim);
  spume*=1.-vec3(.32,.23,.17)*hullShade;
  #ifdef SURF
  spume*=1.-vec3(.46,.34,.28)*rollShade;
  #endif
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
  // Air still trapped under the raft shows pale green through its holes. The walls stand proud and lit.
  color=mix(color,bubbles,min(.50,.62*raft)*(1.-coverageFoam)*(.45+.75*foamLight));
  spume*=.80+.27*foamLight;
  #endif
  #ifdef WORLD_MIRROR
${worldFragmentGLSL}
  #endif
  color=mix(color,spume,coverageFoam);
  color*=1.-vec3(.46,.37,.31)*waterlineShade;
  #ifndef WATER_HIGH
  float haze=vertexHaze;
  #else
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans)*(1.-airVeil);
  #endif
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
