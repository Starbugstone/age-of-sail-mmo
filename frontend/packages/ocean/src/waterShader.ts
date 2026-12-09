import { CONTACT_HULLS } from './wake';
import { shoreDepthGLSL } from './shore';
import { horizonGLSL } from './sky';
import { waveGLSL } from './waves';

export const waterVertex = `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec2 windTo,patchOffset;
uniform float breaking;
uniform sampler2D detailMap;

varying vec3 surfacePos, normal;
varying float ridge, oldFold, missingVariance, seabedDepth;
varying vec3 hazeColor,field,bodyColor;

uniform vec3 cameraPosition;
uniform vec4 shoreBounds;
uniform sampler2D shoreMap;
${waveGLSL}
${horizonGLSL}
${shoreDepthGLSL}

void main(){
  vec3 vertex=gridVertex(position.xz);
  vec2 local=vertex.xy, p=gridCentre+local;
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
  float depth=seabedDepth+surfacePos.y;
  float shallow=1.-smoothstep(.2,14.,depth);
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec2 solar=mix(moonDir,sunDir,day).xz/max(length(mix(moonDir,sunDir,day).xz),.0001);
  float litFace=clamp(.5+sunVisible*dot(normal.xz,solar)*(2.3-.48*breaking),0.,1.);
  bodyColor=mix(vec3(.012,.073,.12),vec3(.065,.255,.31),.72*litFace+.28*shoulder);
  bodyColor=mix(bodyColor,vec3(.09,.43,.42)+vec3(.04,.08,.04)*litFace,shallow);
  // Light through a thinning shoulder is strongest looking into the light, beneath the foam.
  #ifdef WATER_HIGH
  float through=day*sunVisible*smoothstep(.14,.37,ridge)*shoulder*smoothstep(.3,.94,dot(ray,sunDir));
  bodyColor+=vec3(.045,.20,.135)*through;
  #endif
  bodyColor*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);


  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

export const waterFragment = `precision highp float;
uniform float amplitudeSum,surfPhase,breaking,visibility,windStrength,patchContrast,spumeStrength;
uniform vec2 windTo,shortDrift,chopDrift,laceDrift;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds;
uniform sampler2D wakeMap,detailMap,foamMap;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,missingVariance,seabedDepth;
varying vec3 hazeColor,field,bodyColor;

uniform vec3 sunDir,moonDir;
uniform float day,dusk,overcast,cloudOffset,cover;
uniform sampler2D cloudHemisphere,packetMap,chopMap;
uniform vec2 cloudTurn,packetDrift;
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
  vec3 longRipple=texture2D(packetMap,oceanUV/154.+packetDrift+(field.rg-.5)*.24).rgb;
  mat2 crossTurn=mat2(.92,.392,-.392,.92);
  vec2 chopUV=crossTurn*warped/19.7+chopDrift+(longRipple.rg-.5)*.08;
  vec4 chop=texture2D(chopMap,chopUV);
  vec2 capUV=turn*warped/3.3+shortDrift;
  vec2 capX=dFdx(capUV),capY=dFdy(capUV);
  float capFootprint=max(dot(capX,capX),dot(capY,capY));
  vec3 smallRipple=vec3(.5);
  if(capFootprint<.10) smallRipple=mix(textureGrad(detailMap,capUV,capX,capY).rgb,vec3(.5),smoothstep(.015,.10,capFootprint));
  // Keep the metre-scale chop visible after the capillaries fall below a pixel.
  float footprintWidth=sqrt(capFootprint);
  float chopWeight=.52+.22*smoothstep(.02,.24,footprintWidth)+.06*breaking;
  vec2 slope=(longRipple.rg-.5)*(.41+.13*breaking)
             +((chop.rg-.5)*crossTurn)*chopWeight+((smallRipple.rg-.5)*turn)*.42;
  vec2 faceSlope=windTo*slope.x+across*slope.y;
  float breeze=smoothstep(.12,1.06,windStrength);
  float rippleStrength=mix(.14,.20,clamp(gustMask,0.,1.))+.97*breeze+.22*gustMask;
  // Grazing pixels cover several facets. Average the long-wave face as that
  // footprint grows, while the filtered chop still turns the reflected light.
  float unresolvedFace=smoothstep(.04,.40,footprintWidth);
  vec3 waveN=normalize(mix(normal,vec3(0.,1.,0.),.90*unresolvedFace));
  vec3 N=normalize(waveN+vec3(faceSlope.x,0.,faceSlope.y)*rippleStrength);
  vec3 sun=mix(moonDir,sunDir,day);

  float nv=dot(N,view);
  float facing=clamp(.5*(nv+sqrt(nv*nv+(.01+.07*breeze)*unresolvedFace)),0.,1.);
  float fresnel=.028+.79*pow(1.-facing,5.);
  float depth=seabedDepth+surfacePos.y;
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec3 deep=bodyColor;
  vec3 mirror=reflect(-view,normalize(mix(waveN,N,mix(.58,.71,unresolvedFace))));
  float elevation=clamp(mirror.y,0.,1.);
  vec3 zenith=mix(vec3(.032,.065,.13),mix(vec3(.14,.36,.62),vec3(.39,.28,.40),dusk),day);
  vec3 reflected=mix(hazeColor,zenith,smoothstep(.0,.56,elevation))*(1.-.35*overcast);
  if(overcast<.93){
    vec2 flatRay=vec2(dot(mirror.xz,cloudTurn),dot(mirror.zx,cloudTurn*vec2(1.,-1.)));
    flatRay/=max(.001,abs(flatRay.x)+abs(flatRay.y)+elevation);
    vec2 uv=vec2(flatRay.x+flatRay.y,flatRay.y-flatRay.x)*.5+.5;
    #ifdef WATER_HIGH
    vec3 cloud=textureLod(cloudHemisphere,uv,1.15+1.6*smoothstep(80.,1600.,dist)).rgb;
    #else
    vec3 cloud=textureLod(cloudHemisphere,uv,2.4+smoothstep(80.,1600.,dist)).rgb;
    #endif
    float light=clamp(mix(cloud.b,cloud.g,dusk)/max(.06,cloud.r),0.,1.);
    vec3 deck=mix(vec3(.26,.33,.41),mix(vec3(.92,.93,.92),vec3(1.,.62,.35),dusk),light);
    reflected=mix(reflected,deck*(.17+.83*day),sunVisible*smoothstep(.025,.20,elevation)*smoothstep(.62-cover*.55,.95-cover*.43,cloud.r)*.81);
  }
  deep*=vec3(1.+.14*dusk,1.-.05*dusk,1.-.12*dusk);
  vec3 color=mix(deep,reflected,fresnel)*(1.-.26*gustMask);
  // Unresolved slopes retain variance even when every texture sample has reached its mean mip.
  vec2 grad=fwidth(N.xz);
  float aa=min(.004,.075*dot(grad,grad));
  if(overcast<.93){
    vec3 disc=vec3(sun.x,max(sun.y,.11),sun.z);
    vec3 halfVector=normalize(view+disc);
    float nh=max(dot(N,halfVector),0.);
    float grazingFootprint=smoothstep(.04,.8,footprintWidth);
    float a2=.004+.005*(1.-unresolvedFace)+.005*windStrength+.008*gustMask+.019*smoothstep(60.,1400.,dist)
             +.006*(1.-breeze)*grazingFootprint+aa;
    float denom=1.-nh*nh+a2*nh*nh;
    float glitter=.048*a2/(denom*denom+.000016);
    vec3 gleam=mix(vec3(.61,.76,1.),mix(vec3(1.,.98,.83),vec3(1.,.53,.145),dusk),day);
    color+=gleam*(glitter/(1.+.52*glitter))*(.45+.62*fresnel)*sunVisible;
  }
  float swirl=.29*smallRipple.b+.26*field.r+.20*longRipple.r+.25*chop.b;
  float broken=smoothstep(.35,.68,swirl);
  float family=field.b;
  float threshold=mix(.135,.095,breaking)+(.5-family)*.17;
  float front=dot(normal.xz,windTo);
  float lip=smoothstep(threshold+.018,threshold+.068,ridge+.16*front+(swirl-.5)*.14)
            *smoothstep(-.19,.10,front+.10)*min(1.,2.05*breaking);
  // Unresolved slope energy supplies distant wind breaks, clustered by the broad air field.
  float unresolved=smoothstep(.00035,.012,missingVariance);
  float crestPatch=smoothstep(.08,.70,longRipple.b+.20*(chop.b-.5))*(.60+.40*family);
  float holes=smoothstep(.29,.69,.70*chop.b+.30*chop.r);
  float strands=smoothstep(.41,.70,chop.a);
  float whitecaps=unresolved*smoothstep(.10,.74,breaking)*crestPatch*(.13+.47*holes+.21*strands);
  // Short, wind-aligned flecks spread beside active breakers as the wind tears them off.
  whitecaps+=unresolved*spumeStrength*strands*(.26+.30*crestPatch)*smoothstep(.25,.68,.67*longRipple.r+.33*chop.b);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  vec2 wake=vec2(0.);
  float contact=0.;
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.)))){
    vec2 eddy=(longRipple.rg-.5)*(.85+1.6*field.b);
    wake=texture2D(wakeMap,wakeUV+eddy*wakeBounds.zw).rg;
    int index=-1;
    if(wake.g>0.){
      ivec2 cell=ivec2(wakeUV*vec2(textureSize(wakeMap,0)));
      index=int(texelFetch(wakeMap,clamp(cell,ivec2(0),textureSize(wakeMap,0)-1),0).g*255.+.5)-1;
    }
    if(index>=0 && index<${CONTACT_HULLS}){
      vec4 hullPose=hullPoses[index]; vec3 hullSize=hullSizes[index];
      vec2 relative=p-hullPose.xy;
      float along=dot(relative,hullPose.zw)/max(.1,hullSize.x);
      float across=abs(dot(relative,vec2(hullPose.w,-hullPose.z)));
      float v=clamp(.53-along,0.,1.);
      float beam=hullSize.y*(.045+.52*sin(v*2.35));
      float side=across-beam;
      float speed=smoothstep(.15,6.,hullSize.z);
      float bow=1.-smoothstep(.0,.32,v);
      float ends=smoothstep(-.55,-.42,along)*(1.-smoothstep(.48,.56,along));
      float width=.24+.8*bow+(.36+.55*bow)*speed;
      contact=ends*(1.-smoothstep(.04,width,abs(side+.19*(swirl-.5))))*(.18+.63*speed+.22*breaking);
      color*=1.-.19*ends*(1.-smoothstep(.05,.4,abs(side)));
    }
  }
  // Lamp reach is measured from the stern, independently of the contact-mask cells.
  if(day<.96){
    for(int i=0;i<${CONTACT_HULLS};i++){
      vec4 pose=hullPoses[i];float lengthM=hullSizes[i].x;
      vec2 toLamp=pose.xy-.44*lengthM*pose.zw-p;
      float range=dot(toLamp,toLamp);
      if(lengthM>0. && range<1000.){
        vec3 lamp=normalize(vec3(toLamp.x,3.8-surfacePos.y,toLamp.y));
        float nh=max(0.,dot(N,normalize(view+lamp)));
        float lobe=.07/(1.03-nh*nh);
        color+=vec3(1.,.46,.11)*(1.-day)*lobe*lobe*(1.-smoothstep(484.,1000.,range))/(1.+range*.05);
      }
    }
  }
  color=mix(color,vec3(.11,.49,.48)*(.25+.75*day)*(1.-.3*overcast),
            wake.r*(.30+.19*broken));
  float depthFootprint=fwidth(depth);
  float surf=0.;
  if(dist<400. && depth<6. && seabedDepth>-.12){
    float shorePhase=3.1*depth-surfPhase+5.*swirl;
    float collarWidth=clamp(2.+1.8*depthFootprint,2.,6.);
    float wet=smoothstep(-.12,.15,seabedDepth)*smoothstep(-.16,.14,depth)*(1.-smoothstep(.32,collarWidth,depth));
    surf=wet*(1.-smoothstep(80.,400.,dist))*(.67+.29*cos(shorePhase)*(1.-smoothstep(.6,2.8,3.1*depthFootprint)));
  }
  float foam=lip*(.29+.70*broken)+whitecaps;
  float churn=.42+.55*broken;
  #ifndef WATER_LOW
  // About 1.7 m per tile with ten primary and twenty-four fine bubbles across it.
  vec2 laceUV=warped*.58+laceDrift+longRipple.rg*.07+.55*(chop.rg-.5);
  float coarseLace=mix(.63,1.20,smoothstep(.20,.79,chop.b));
  vec2 laceX=dFdx(laceUV),laceY=dFdy(laceUV);
  float footprint=max(dot(laceX,laceX),dot(laceY,laceY));
  #ifdef WATER_HIGH
  float residue=smoothstep(threshold-.035,threshold+.075,oldFold)*breaking;
  #else
  float residue=0.;
  #endif
  if(lip>0. || wake.r>0. || contact>0. || residue>0.){
    vec3 lace=vec3(.15,.16,.34);
    if(footprint<.08 && (lip>.005 || wake.r>.01 || contact>.01 || oldFold>threshold-.035)) lace=mix(textureGrad(foamMap,laceUV,laceX,laceY).rgb,lace,smoothstep(.018,.08,footprint));
    churn=(.24+.50*smoothstep(.27,.65,lace.b)+.34*lace.r+.21*lace.g)*coarseLace;
    foam=lip*(.29+.48*smoothstep(.35,.68,swirl+.47*(lace.b-.5))+.28*lace.r+.16*lace.g)*coarseLace+whitecaps;
    foam+=residue*(1.-.6*lip)*(.18+.41*lace.r+.26*lace.g)*smoothstep(.26,.66,swirl+.42*(lace.b-.5));
  }
  #ifdef WATER_HIGH
  // Torn windrows wander with the swell. Missing crests feed spindrift in the distance.
  float threads=smoothstep(.13,.64,longRipple.b)*smoothstep(.42,.68,swirl+.22*(family-.5));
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
