import { CONTACT_HULLS, LAMP_GROUPS } from './wake';
import { shoreDepthGLSL } from './shore';
import { horizonGLSL } from './sky';
import { kelvinSpread, lanternRangeSquared, surfRadiansPerMetre, wakeTexelM, waterline } from './wakeGeometry';
import { waveGLSL } from './waves';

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
uniform vec2 cloudTurn;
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
    vec2 flatRay=vec2(dot(mirror.xz,cloudTurn),dot(mirror.zx,cloudTurn*vec2(1.,-1.)));
    flatRay/=max(.001,abs(flatRay.x)+abs(flatRay.y)+elevation);
    vec2 uv=vec2(flatRay.x+flatRay.y,flatRay.y-flatRay.x)*.5+.5;
    #ifdef WATER_HIGH
    vec3 cloud=textureLod(cloudHemisphere,uv,1.15+1.6*smoothstep(80.,1600.,dist)+2.*smoothstep(.55,.95,overcast)).rgb;
    #else
    vec3 cloud=textureLod(cloudHemisphere,uv,2.4+smoothstep(80.,1600.,dist)).rgb;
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
  return mix(.094,.108,breaking)+(.5-family)*.12;
}
float crestLip(float fold,float front,float threshold,float breaking){
  return smoothstep(threshold+.012,threshold+.055,fold+.13*front)
         *smoothstep(-.19,.10,front+.10)*min(1.,2.05*breaking);
}`;

const shallowsGLSL = `vec3 shallowBody(vec3 deep,float depth,float viewY,float rock,float bed,float shafts){
    float path=max(0.,depth)*inversesqrt(.437+.563*clamp(viewY*viewY,0.,1.));
    vec3 transmission=exp2(-path*vec3(.45,.19,.125));
    vec3 sand=mix(vec3(.50,.45,.37),vec3(.80,.73,.60),bed);
    vec3 limestone=mix(vec3(.14,.164,.143),vec3(.35,.34,.31),bed);
    vec3 bottom=mix(sand,limestone,rock);
    vec3 light=mix(vec3(.15,.23,.34),vec3(.94,1.,.98),day)*(1.-.40*overcast);
    vec3 lagoon=vec3(.045,.36,.37)*light;
    return mix(mix(lagoon,(bottom+shafts)*light,transmission),deep,smoothstep(4.,20.,depth));
}`;

export const waterVertex = `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec2 windTo,patchOffset;
uniform float breaking;
uniform sampler2D detailMap;
#ifdef WATER_MEDIUM
uniform sampler2D packetMap;
uniform vec2 packetDrift;
uniform float visibility;
#endif

varying vec3 surfacePos, normal;
varying float ridge, oldFold, missingVariance, seabedDepth;
varying vec3 hazeColor,field,bodyColor;
varying vec2 eyeLocal;
#ifdef WATER_MEDIUM
varying vec3 packet,skyPacket;
varying vec2 crestLight;
varying float mediumHaze;
#endif

uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
${horizonGLSL}
#ifdef WATER_MEDIUM
${reflectionGLSL}
${shallowsGLSL}
#endif
${shoreDepthGLSL}

void main(){
  vec3 vertex=gridVertex(position.xz);
  vec2 local=vertex.xy, p=gridCentre+local;
  eyeLocal=local-eyeOffset;
  #ifdef WATER_MEDIUM
  packet=vec3(.5);skyPacket=rainHaze;crestLight=vec2(0.); mediumHaze=1.;
  #endif
  vec3 base=vec3(p.x,0.,p.y);
  vec4 clip=viewProjection*vec4(base,1.);
  float spacing=vertex.z;
  // Skip displacement outside the guarded frustum. Coarse triangles at the far
  // clip plane can still interpolate this vertex’s horizon colour into an edge pixel.
  float guard=(3.*max(spacing,2.)+2.*amplitudeSum+3.)
            *(2.+max(length(viewProjection[0].xy),length(viewProjection[1].xy)));
  if(max(abs(clip.x),abs(clip.y))>clip.w+guard) {
    surfacePos=base;normal=vec3(0.,1.,0.); ridge=0.;oldFold=0.;missingVariance=0.;
    seabedDepth=80.;field=vec3(.5);bodyColor=rainHaze;hazeColor=horizon(base-cameraPosition);gl_Position=clip;return;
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
  eyeLocal+=displacement.xz;
  ridge=crests.x;
  oldFold=crests.y;
  missingVariance=crests.z;
  vec3 ray=normalize(surfacePos-cameraPosition);
  vec2 airUV=vec2(dot(surfacePos.xz,windTo),dot(surfacePos.xz,vec2(windTo.y,-windTo.x)));
  field=textureLod(detailMap,airUV*vec2(.00062,.00195)+patchOffset,max(1.,log2(max(1.,spacing)))).rgb;
  #ifdef WATER_MEDIUM
  packet=textureLod(packetMap,airUV/154.+packetDrift+(field.rg-.5)*.24,
                    max(0.,log2(max(1.,spacing*2.50)))).rgb;
  #endif
  hazeColor=horizon(ray);
  #ifdef WATER_MEDIUM
  float distanceToEye=length(surfacePos-cameraPosition);
  skyPacket=waterSky(reflect(ray,normal),hazeColor,1.-smoothstep(.40,.93,overcast),distanceToEye);
  float fogDistance=1.53*distanceToEye/visibility;
  float trans=exp(-fogDistance*fogDistance);
  mediumHaze=1.-trans*smoothstep(.10,.30,trans);
  missingVariance=smoothstep(.00035,.012,missingVariance);
  #endif
  float shoulder=smoothstep(-.32,.42,surfacePos.y/max(.12,amplitudeSum));
  vec3 light=mix(moonDir,sunDir,day);
  vec2 solar=light.xz/max(length(light.xz),.001);
  float litFace=clamp(.48+dot(normal.xz,solar)*(2.6-.60*overcast),0.,1.);
  bodyColor=mix(vec3(.008,.055,.116),vec3(.042,.326,.398),.51*litFace+.49*shoulder);
  #ifdef WATER_LOW
  float shallow=1.-smoothstep(.2,14.,seabedDepth+surfacePos.y);
  bodyColor=mix(bodyColor,vec3(.10,.43,.42)+vec3(.06,.08,.04)*litFace,shallow);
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
${spumeGLSL}
${crestFoamGLSL}
uniform float amplitudeSum,surfPhase,breaking,visibility,windStrength,patchContrast,spumeStrength,rainAmount;
uniform vec2 windTo,shortDrift,chopDrift,laceDrift;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds,wakeActive;
uniform sampler2D wakeMap,detailMap,foamMap;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,missingVariance,seabedDepth;
varying vec3 hazeColor,field,bodyColor;
varying vec2 eyeLocal;
#ifdef WATER_MEDIUM
varying vec3 packet,skyPacket;
varying vec2 crestLight;
varying float mediumHaze;
#endif

${horizonGLSL}
#ifndef WATER_MEDIUM
${reflectionGLSL}
#endif
#ifdef WATER_HIGH
${shallowsGLSL}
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
#ifdef SHIP_LIGHT
uniform mat4 shipLightMatrix,viewProjection;
uniform sampler2D shipMirror;
uniform highp sampler2DShadow shipDepth;
uniform vec2 gridCentre;
float occluded(vec3 uvz,vec2 offset){
  return 1.-textureLod(shipDepth,vec3(uvz.xy+offset,uvz.z-.0005),0.);
}
float shipShadow(){
  vec3 uvz=(shipLightMatrix*vec4(surfacePos,1.)).xyz*.5+.5;
  if(any(lessThan(uvz,vec3(0.)))||any(greaterThan(uvz,vec3(1.)))) return 0.;
  vec2 stepUV=vec2(.0016,.0007);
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
  vec2 oceanUV=vec2(dot(p,windTo),dot(p,across));

  float gustMask=smoothstep(.33,.74,field.b)*patchContrast*(1.-.86*breaking);

  vec2 warped=oceanUV+(field.rg-.5)*3.;
  mat2 turn=mat2(.8,.6,-.6,.8);
  #ifdef WATER_MEDIUM
  vec3 longRipple=packet;
  #else
  vec3 longRipple=texture2D(packetMap,oceanUV/154.+packetDrift+(field.rg-.5)*.24).rgb;
  #endif
  mat2 crossTurn=mat2(.92,.392,-.392,.92);
  vec2 chopUV=crossTurn*warped/19.7+chopDrift+(longRipple.rg-.5)*.075+(field.gr-.5)*.21;
  vec4 chop=texture2D(chopMap,chopUV);
  vec2 capUV=turn*warped/3.3+shortDrift;
  // Position derivatives keep their precision as the ship travels away from the origin.
  vec2 dx=dFdx(eyeLocal),dy=dFdy(eyeLocal);
  vec2 capX=turn*vec2(dot(dx,windTo),dot(dx,across))/3.3;
  vec2 capY=turn*vec2(dot(dy,windTo),dot(dy,across))/3.3;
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
  float chopWeight=.46+.22*smoothstep(.02,.24,footprintWidth)+.04*breaking;
  chopWeight*=1.-.52*smoothstep(.72,.95,overcast)*smoothstep(.015,.24,footprintWidth);
  vec2 slope=(longRipple.rg-.5)*(.34+.10*breaking)
             +((chop.rg-.5)*crossTurn)*chopWeight+((smallRipple.rg-.5)*turn)*.38;
  vec2 faceSlope=windTo*slope.x+across*slope.y;
  #ifdef WATER_HIGH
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
  float rippleStrength=.16+.83*breeze+.27*gustMask;
  float shelter=smoothstep(-.19,.14,dot(normal.xz,windTo));
  rippleStrength*=1.+.45*breaking*(.5-shelter);
  // Grazing pixels cover several facets. Average the long-wave face as that
  // footprint grows, while the filtered chop still turns the reflected light.
  float unresolvedFace=smoothstep(.04,.40,footprintWidth);
  vec3 waveN=normalize(mix(normal,vec3(0.,1.,0.),.57*unresolvedFace));
  float swirl=.29*smallRipple.b+.26*field.r+.20*longRipple.r+.25*chop.b;
  float broken=smoothstep(.35,.68,swirl);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  vec4 wake=vec4(0.);
  float contact=0., hullShade=0., wakeSpill=0.;
  vec2 pressureSlope=vec2(0.);
  #ifdef WATER_MEDIUM
  // In diffuse daylight the sky has no glint to turn. Fade the pressure slope
  // continuously as the cloud closes, and restore it under the moon and lantern.
  float wakeGloss=1.-day*smoothstep(.72,.93,overcast);
  #else
  const float wakeGloss=1.;
  #endif
  if(all(greaterThanEqual(p,wakeActive.xy))&&all(lessThanEqual(p,wakeActive.zw))){
    vec2 eddy=(longRipple.rg-.5)*(1.4+2.6*field.b)+(chop.rg-.5)*.8;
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
      wakeSpill=wake.a*tip*(.16+.84*broken);
      vec2 slope=rise*(2.55/(2.*${glslFloat(wakeTexelM)}));
      pressureSlope=-slope*min(1.,.4/max(.001,length(slope)))*smoothstep(.004,.08,wake.a);
    }
    #endif
    int index=-1;
    if(wake.g>0.){
      ivec2 cell=ivec2(wakeUV*vec2(textureSize(wakeMap,0)));
      index=int(texelFetch(wakeMap,clamp(cell,ivec2(0),textureSize(wakeMap,0)-1),0).g*255.+.5)-1;
    }
    if(index>=0 && index<${CONTACT_HULLS}){
      vec4 hullPose=hullPoses[index]; vec4 hullSize=hullSizes[index];
      float lengthM=max(.1,hullSize.x);
      vec2 relative=p-hullPose.xy;
      float along=dot(relative,hullPose.zw)*hullSize.w;
      float across=abs(dot(relative,vec2(hullPose.w,-hullPose.z)));
      float sternDistance=(${glslFloat(waterline.stern)}-along)*lengthM;
      if(sternDistance>-.8 && sternDistance<4.){
        float aftFlow=across/hullSize.y+.14*(swirl-.5);
        float jet=smoothstep(-.8,.55,sternDistance)*(1.-smoothstep(.8,4.,sternDistance));
        contact=hullSize.z*jet*(1.-smoothstep(.15,.55,aftFlow))*(.63+.49*broken);
      }
      if(along>${glslFloat(waterline.stern)}-.035 && along<${glslFloat(waterline.bow)}+.021){
        float station=min(1.,abs(along)/(along>0.?${glslFloat(waterline.bow)}:${glslFloat(-waterline.stern)}));
        float square=station*station;
        vec2 taper=along>0.?vec2(${waterline.foreTaper.map(glslFloat).join(',')}):vec2(${waterline.aftTaper.map(glslFloat).join(',')});
        float beam=hullSize.y*(${glslFloat(waterline.halfBeam)}-square*(taper.x+taper.y*square*square));
        float side=across-beam;
        float speed=hullSize.z;
        float bow=smoothstep(.14,.43,along);
        float ends=smoothstep(${glslFloat(waterline.stern)}-.035,${glslFloat(waterline.stern)}+.015,along)*(1.-smoothstep(${glslFloat(waterline.bow)}-.019,${glslFloat(waterline.bow)}+.021,along));
        float peel=smoothstep(.04,.44,-along);
        float width=.32+.58*bow+(.6+1.6*bow+1.4*peel)*speed+.52*breaking;
        float skirt=smoothstep(-1.65,-.48,side)*(1.-smoothstep(.0,width,side+1.34*(swirl-.5)+.46*(chop.b-.5)));
        contact=max(contact,ends*skirt*(.08+(.33+.52*bow+.35*peel)*speed+.29*breaking)*(.55+.84*broken));
        vec2 toSun=mix(moonDir,sunDir,day).xz;
        float lee=dot(relative,vec2(hullPose.w,-hullPose.z))*dot(toSun,vec2(hullPose.w,-hullPose.z));
        float shadeWidth=1.5+3.1*smoothstep(-.1,2.,-lee);
        hullShade=ends*(1.-smoothstep(-.25,shadeWidth,side+.46*(swirl-.5)));
        #ifndef WATER_LOW
        // Water piles against the stem and peels away from the hull. The pressure
        // ridge joins the history field astern, even while the ship is turning.
        float aft=(${glslFloat(waterline.bow)}-along)*lengthM;
        float arm=across-${glslFloat(waterline.bowOffsetBeam)}*hullSize.y-${glslFloat(kelvinSpread)}*aft;
        float widthM=.1*hullSize.y+.032*max(aft,0.);
        float offset=arm/widthM+.75*(swirl-.5)+.32*(chop.b-.5);
        if(abs(offset)<3.5 && speed>.001){
          float shoulder=exp(-.5*offset*offset)*(1.-smoothstep(3.,3.5,abs(offset)));
          float train=speed*smoothstep(-.3,1.8,aft)*smoothstep(${glslFloat(waterline.stern)},${glslFloat(waterline.stern)}+.105,along);
          vec2 right=vec2(hullPose.w,-hullPose.z);
          pressureSlope+=train*offset*shoulder*(.26+.18*broken)
                        *(right*sign(dot(relative,right))+${glslFloat(kelvinSpread)}*hullPose.zw);
          contact+=train*shoulder*(.38+.72*broken)*(1.-.7*smoothstep(.34,.95,aft*hullSize.w));
        }
        #endif
      }
    }
    #ifndef WATER_LOW
    waveN=normalize(waveN+vec3(pressureSlope.x,0.,pressureSlope.y)*wakeGloss);
    #endif
  }
  vec3 sun=mix(moonDir,sunDir,day);
  rippleStrength*=1.-.45*wake.b-.24*wake.a;
  vec3 N=normalize(waveN+vec3(faceSlope.x,0.,faceSlope.y)*rippleStrength);
  float nv=dot(N,view);
  float variance=.004+.018*breeze+.034*breeze*unresolvedFace;
  float facing=clamp(.5*(nv+sqrt(nv*nv+variance)),0.,1.);
  float fresnel=.04+.83*pow(1.-facing,4.2);
  float depth=seabedDepth+surfacePos.y;
  #ifdef WATER_MEDIUM
  float shoulder=crestLight.x;
  #else
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  #endif
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec3 deep=bodyColor;
  float depthFootprint=fwidth(depth);
  #ifdef WATER_HIGH
  // The same terrain triangle gives the optical path and its world-space slope.
  vec2 bedGradient=vec2(0.);
  if(dist<450. && abs(seabedDepth)<20.)
    depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw,bedGradient)+surfacePos.y;
  if(depth<20.){
    float rock=smoothstep(.13,.48,length(bedGradient*shoreBounds.zw));
    float bed=.50, shafts=0.;
    // The blue capillary channel is isotropic density, independent of the two slope channels.
    vec2 bedUV=(p+N.xz*min(max(depth,0.),5.)*.46)/26.;
    bed=textureGrad(detailMap,bedUV,dx/26.,dy/26.).b;
    vec2 fold=chop.rg-.5+(smallRipple.gr-.5)*.55;
    float focus=max(1.-smoothstep(.017,.117,abs(fold.x)),1.-smoothstep(.012,.077,abs(fold.y)));
    shafts=focus*.28*(1.-rock)*(1.-smoothstep(.7,5.,depth))*sunVisible*day;
    deep=shallowBody(deep,depth,view.y,rock,bed,shafts);
  }
  #elif defined(WATER_MEDIUM)
  if(dist<450. && abs(seabedDepth)<5.) depth=depthAt((p-shoreBounds.xy)*shoreBounds.zw)+surfacePos.y;
  #endif
  #ifndef WATER_LOW
  // Backlit steep faces transmit more, while thin crests admit skylight from every direction.
  #ifdef WATER_MEDIUM
  float through=crestLight.y*smoothstep(-.025,.22,ridge+.14*dot(N.xz,sun.xz));
  #else
  float crest=shoulder*smoothstep(-.025,.22,ridge+.14*dot(N.xz,sun.xz));
  float through=day*(.34+.66*sunVisible)*crest*(.24+.76*smoothstep(-.32,.90,-dot(view,sunDir)));
  #endif
  float thickness=smoothstep(-.05,.17,ridge)*shoulder;
  deep*=.78+.22*shoulder;
  deep+=mix(vec3(.045,.29,.206),vec3(.21,.17,.061),dusk)
       *(through+.36*day*thickness);
  #endif
  #ifdef WATER_MEDIUM
  vec3 reflected=skyPacket;
  #else
  vec3 mirror=reflect(-view,normalize(mix(waveN,N,mix(.77,.85,unresolvedFace))));
  vec3 reflected=waterSky(mirror,hazeColor,sunVisible,dist);
  #endif
  float shade=0.;
  #ifdef SHIP_LIGHT
  vec2 fromShip=p-gridCentre;
  float rangeM=length(fromShip);
  if(rangeM<85.){
    float reach=1.-smoothstep(48.,85.,rangeM);
    shade=shipShadow()*reach*sunVisible*day;
    // Project the mean-water hit into the reflected camera, then bend it by the local facet.
    vec4 projected=viewProjection*vec4(p.x,0.,p.y,1.);
    vec2 shift=(viewProjection*vec4(N.x,0.,N.z,0.)).xy;
    vec2 uv=.5+.5*projected.xy/max(.01,projected.w)
            +shift*min(.23,.52*rangeM/max(1.,dist));
    if(all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
      vec4 ship=textureLod(shipMirror,uv,0.);
      float coverage=reach*ship.a*(1.-.55*breaking);
      reflected=mix(reflected,ship.rgb*.80,coverage);
      fresnel=mix(fresnel,max(.23,fresnel),coverage);
      sunVisible*=1.-coverage;
    }
    deep*=1.-.51*shade;
    sunVisible*=1.-shade;
  }
  #endif
  vec3 bubbles=mix(vec3(.10,.43,.42),vec3(.25,.35,.23),dusk)*(.085+.915*day)*(1.-.32*overcast);
  deep=mix(deep,bubbles,wake.b*(.60+.28*broken));
  deep*=vec3(1.+.14*dusk,1.-.05*dusk,1.-.12*dusk);
  vec3 color=mix(deep,reflected,fresnel)*(1.-.26*gustMask);
  // Unresolved slopes retain variance even when every texture sample has reached its mean mip.
  if(overcast<.93){
    vec2 grad=fwidth(N.xz);
    float aa=min(.004,.075*dot(grad,grad));
    vec3 disc=vec3(sun.x,max(sun.y,.11),sun.z);
    vec3 halfVector=normalize(view+disc);
    float nh=max(dot(N,halfVector),0.);
    float grazingFootprint=smoothstep(.04,.8,footprintWidth);
    float a2=.0025+.0025*(1.-unresolvedFace)+.004*windStrength+.005*gustMask+.014*smoothstep(60.,1400.,dist)
             +.006*(1.-breeze)*grazingFootprint+aa;
    float denom=1.-nh*nh+a2*nh*nh;
    float glitter=.043*a2/(denom*denom+.000003);
    vec3 gleam=mix(vec3(.61,.76,1.),mix(vec3(1.,.98,.83),vec3(1.,.53,.145),dusk),day);
    color+=gleam*(glitter/(1.+.4*glitter))*(.51+.58*fresnel)*sunVisible;
  }
  float family=field.b;
  float threshold=lipThreshold(breaking,family);
  float front=dot(normal.xz,windTo);
  float lip=crestLip(ridge+(swirl-.5)*.19+(chop.b-.5)*.044,front,threshold,breaking);
  // Unresolved slope energy supplies distant wind breaks, clustered by the broad air field.
  #ifdef WATER_MEDIUM
  float unresolved=missingVariance;
  #else
  float unresolved=smoothstep(.00035,.012,missingVariance);
  #endif
  float crestPatch=smoothstep(.08,.70,longRipple.b+.20*(chop.b-.5))*(.60+.40*family);
  float holes=smoothstep(.29,.69,.70*chop.b+.30*chop.r);
  float strands=smoothstep(.41,.70,chop.a);
  float whitecaps=unresolved*smoothstep(.10,.74,breaking)*crestPatch*(.13+.47*holes+.21*strands);
  // Short, wind-aligned flecks spread beside active breakers as the wind tears them off.
  whitecaps+=unresolved*spumeStrength*strands*(.26+.30*crestPatch)*smoothstep(.25,.68,.67*longRipple.r+.33*chop.b);
  color*=1.-(.34+.23*sunVisible)*hullShade;
  #ifdef WATER_MEDIUM
  color+=.035*wake.a*(1.-wakeGloss)*skyPacket;
  #endif
  float surf=0.;
  if(dist<450. && depth<3. && depth>-.36){
    float aaDepth=min(.30,depthFootprint*.5);
    float collar=smoothstep(-.18-aaDepth,-.05,depth)*(1.-smoothstep(.18,.45+aaDepth,depth));
    float phase=${glslFloat(surfRadiansPerMetre)}*depth+surfPhase+3.1*(longRipple.r-.5)+.74*(chop.b-.5);
    float peak=max(0.,cos(phase));
    float resolved=1.-smoothstep(.55,2.4,${glslFloat(surfRadiansPerMetre)}*depthFootprint);
    float breaker=mix(.16,peak*peak*peak,resolved)*smoothstep(.08,.38,depth)*(1.-smoothstep(1.12,2.50,depth));
    surf=(collar*(.57+.40*broken)+breaker*(.38+.45*broken))*(1.-smoothstep(350.,450.,dist));
  }
  float foam=lip*(.29+.70*broken)+whitecaps;
  float churn=.55+.65*broken;
  float erosion=1.;
  #ifndef WATER_LOW
  // Metre-scale holes remain readable from the chase camera. High resolves the fine bubble walls inside them.
  vec2 laceWarp=(field.rg-.5)*.93+longRipple.rg*.11+.16*(chop.rg-.5);
  vec2 laceUV=oceanUV*.31+laceDrift+laceWarp;
  float coarseLace=mix(.63,1.20,smoothstep(.20,.79,chop.b));
  vec2 laceX=.31*vec2(dot(dx,windTo),dot(dx,across))+dFdx(laceWarp);
  vec2 laceY=.31*vec2(dot(dy,windTo),dot(dy,across))+dFdy(laceWarp);
  float footprint=max(dot(laceX,laceX),dot(laceY,laceY));
  #ifdef WATER_HIGH
  float residue=smoothstep(threshold-.035,threshold+.075,oldFold)*breaking;
  #else
  float residue=0.;
  #endif
  #ifdef WATER_HIGH
  float foamSignal=max(max(lip,whitecaps),residue);
  #else
  float foamSignal=lip;
  #endif
  if(max(foamSignal,max(surf,max(contact,max(wake.r,wakeSpill))))>.01 && footprint<.08){
    vec3 lace=mix(textureGrad(foamMap,laceUV,laceX,laceY).rgb,vec3(.15,.16,.34),smoothstep(.018,.08,footprint));
    float pockets=smoothstep(.24,.70,lace.b+.23*(chop.b-.5));
    churn=(.23+.82*pockets+.64*lace.r+.21*lace.g)*coarseLace;
    #ifdef WATER_HIGH
    // Per-pixel bubble walls cut holes in every form of aerated water.
    if(footprint<.032){
      float porous=lace.b+.55*lace.r+.42*lace.g;
      erosion=mix(smoothstep(.16,.43,porous),1.,smoothstep(.003,.032,footprint));
    }
    #endif
    surf*=.27+.92*pockets+.53*lace.r;
    foam=lip*(.29+.48*smoothstep(.35,.68,swirl+.47*(lace.b-.5))+.28*lace.r+.16*lace.g)*coarseLace+whitecaps;
    #ifdef WATER_MEDIUM
    // Restore the bright bubble walls where the storm lip spills close to the camera.
    float spill=smoothstep(.48,.88,breaking)*(1.-smoothstep(.007,.045,footprint));
    float walls=smoothstep(.20,.64,lace.r+.60*lace.g+.38*lace.b);
    foam+=spill*lip*(.65*walls-.10);
    #endif
    foam+=residue*(1.-.6*lip)*(.09+.45*lace.r+.29*lace.g+.19*strands)*smoothstep(.26,.66,swirl+.42*(lace.b-.5));
  }
  #ifdef WATER_HIGH
  else foam+=residue*(1.-.6*lip)*.23*smoothstep(.26,.66,swirl);
  #endif
  #ifdef WATER_HIGH
  // Torn windrows wander with the swell. Missing crests feed spindrift in the distance.
  float threads=smoothstep(.13,.64,longRipple.b)*smoothstep(.42,.68,swirl+.22*(family-.5));
  foam+=threads*(.12*smoothstep(.43,1.35,windStrength)*(.3+.7*shoulder)
              +spumeStrength*(.36*residue+.19*lip+.13*unresolved));
  #endif
  #endif
  float froth=wake.r*(.24+1.10*churn)*(.64+.82*broken)+wakeSpill*(.06+.9*churn);
  foam+=contact*(.42+.80*churn)+surf*(.61+.28*broken)+froth;
  vec3 spume=spumeLight(day,dusk,overcast);
  float diffuse=.79+.16*max(0.,dot(N,sun))+.13*shoulder;
  spume*=diffuse*(1.-vec3(.31,.22,.15)*shade);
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
  #ifdef WATER_HIGH
  // Dense breakers keep a base of aerated water visible beneath their porous surface.
  float pocket=1.-erosion;
  color=mix(color,bubbles,min(.52,foam*.63)*pocket);
  erosion+=pocket*.60*smoothstep(.32,.85,foam);
  #endif
  color=mix(color,spume,min(.96,foam*erosion));
  #ifdef WATER_MEDIUM
  float haze=mediumHaze;
  #else
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans);
  #endif
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
