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
  float shoulder=smoothstep(-.32,.42,surfacePos.y/max(.12,amplitudeSum));
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec3 light=mix(moonDir,sunDir,day);
  vec2 solar=light.xz/max(length(light.xz),.001);
  float litFace=clamp(.48+dot(normal.xz,solar)*(2.6-.60*overcast),0.,1.);
  bodyColor=mix(vec3(.012,.067,.117),vec3(.058,.287,.345),.64*litFace+.36*shoulder);
  #ifdef WATER_LOW
  float shallow=1.-smoothstep(.2,14.,seabedDepth+surfacePos.y);
  bodyColor=mix(bodyColor,vec3(.10,.43,.42)+vec3(.06,.08,.04)*litFace,shallow);
  #else
  // Daylight scattered through the upper part of an oblique wave face.
  float through=day*sunVisible*shoulder*smoothstep(-.36,.91,dot(ray,sunDir));
  #ifdef WATER_HIGH
  through*=.22+.78*smoothstep(.03,.24,ridge+.16*dot(normal.xz,solar));
  #else
  through*=.46;
  #endif
  bodyColor+=vec3(.036,.195,.122)*through;
  #endif
  bodyColor*=mix(vec3(.29,.38,.54),vec3(.96,.98,1.),day)*(1.-.33*overcast);
  gl_Position=viewProjection*vec4(surfacePos,1.);
}`;

export const waterFragment = `precision highp float;
uniform float amplitudeSum,surfPhase,breaking,visibility,windStrength,patchContrast,spumeStrength,rainAmount;
uniform vec2 windTo,shortDrift,chopDrift,laceDrift;
uniform vec3 cameraPosition;
uniform vec4 wakeBounds;
uniform sampler2D wakeMap,detailMap,foamMap;
varying vec3 surfacePos,normal;
varying float ridge,oldFold,missingVariance,seabedDepth;
varying vec3 hazeColor,field,bodyColor;

${horizonGLSL}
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
  #ifdef WATER_HIGH
  // Small expanding pressure rings from raindrops. The jitter and maximum radius
  // keep every ring inside its cell. Fade before the ring is narrower than a pixel.
  if(rainAmount>.02 && footprintWidth<.055){
    vec2 grid=turn*p/.84;
    vec2 cell=floor(grid);
    vec2 seed=fract(sin(vec2(dot(cell,vec2(23.37,81.29)),dot(cell,vec2(54.63,27.13))))*4385.23);
    vec2 offset=fract(grid)-(.31+.38*seed);
    float radius=length(offset);
    float age=fract(surfPhase*1.9098593+seed.x+seed.y);
    float ring=(radius-.045-.235*age)/(.046+.039*age);
    float edge=clamp(ring,-1.,1.)*max(0.,1.-abs(ring)*.55);
    faceSlope+=((offset/max(.01,radius))*turn)*edge*(1.-age)*rainAmount*.32
               *(1.-smoothstep(.015,.055,footprintWidth));
  }
  #endif
  float breeze=smoothstep(.12,1.06,windStrength);
  float rippleStrength=mix(.14,.20,clamp(gustMask,0.,1.))+.97*breeze+.22*gustMask;
  // Grazing pixels cover several facets. Average the long-wave face as that
  // footprint grows, while the filtered chop still turns the reflected light.
  float unresolvedFace=smoothstep(.04,.40,footprintWidth);
  vec3 waveN=normalize(mix(normal,vec3(0.,1.,0.),.90*unresolvedFace));
  float swirl=.29*smallRipple.b+.26*field.r+.20*longRipple.r+.25*chop.b;
  float broken=smoothstep(.35,.68,swirl);
  vec2 wakeUV=(surfacePos.xz-wakeBounds.xy)*wakeBounds.zw;
  vec4 wake=vec4(0.);
  float contact=0., hullShade=0.;
  vec2 pressureSlope=vec2(0.);
  if(all(greaterThanEqual(wakeUV,vec2(0.)))&&all(lessThanEqual(wakeUV,vec2(1.)))){
    vec2 eddy=(longRipple.rg-.5)*(1.4+2.6*field.b);
    wake=texture2D(wakeMap,wakeUV+eddy*wakeBounds.zw);
    int index=-1;
    if(wake.g>0.){
      ivec2 cell=ivec2(wakeUV*vec2(textureSize(wakeMap,0)));
      index=int(texelFetch(wakeMap,clamp(cell,ivec2(0),textureSize(wakeMap,0)-1),0).g*255.+.5)-1;
    }
    if(index>=0 && index<${CONTACT_HULLS}){
      vec4 hullPose=hullPoses[index]; vec3 hullSize=hullSizes[index];
      float lengthM=max(.1,hullSize.x);
      vec2 relative=p-hullPose.xy;
      float along=dot(relative,hullPose.zw)/lengthM;
      float across=abs(dot(relative,vec2(hullPose.w,-hullPose.z)));
      // Fit the shared shipyard loft at the design waterline. Ends lie at
      // -0.434 and +0.439 lengths; half-breadth amidships is 0.47 beams.
      float station=min(1.,abs(along)/.438);
      float square=station*station;
      vec2 taper=along>0.?vec2(.20,.26):vec2(.09,.15);
      float beam=hullSize.y*(.47-square*(taper.x+taper.y*square*square));
      float side=across-beam;
      float speed=smoothstep(.15,6.,hullSize.z);
      float bow=smoothstep(.14,.43,along);
      float ends=smoothstep(-.47,-.42,along)*(1.-smoothstep(.42,.46,along));
      float width=.23+.60*bow+(.54+.84*bow)*speed;
      float skirt=smoothstep(-1.65,-.48,side)*(1.-smoothstep(.0,width,side+.58*(swirl-.5)));
      contact=ends*skirt*(.11+.53*speed+.19*breaking)*(.66+.60*broken);
      hullShade=ends*(1.-smoothstep(.04,.44,abs(side)));
      #ifndef WATER_LOW
      // Water piles against the stem and peels away from the hull. The pressure
      // ridge joins the history field astern, even while the ship is turning.
      float aft=(.439-along)*lengthM;
      float arm=across-.05*hullSize.y-.354*aft;
      float armWidth=.68+.031*max(aft,0.);
      float train=speed*smoothstep(-.3,1.8,aft)*(1.-smoothstep(.88,1.18,aft/lengthM));
      float shoulder=1.-smoothstep(.0,armWidth*2.15,abs(arm));
      vec2 right=vec2(hullPose.w,-hullPose.z);
      pressureSlope=train*shoulder*clamp(arm/armWidth,-1.,1.)*.37
                   *(right*sign(dot(relative,right))+.354*hullPose.zw);
      contact+=train*shoulder*(.10+.47*broken)*(1.-smoothstep(.26,1.07,aft/lengthM));
      #endif
    }
  }
  #ifndef WATER_LOW
  // Convert the scalar wake ridge's screen derivatives back to world slope.
  // Compute derivatives across the quad before testing the mask.
  vec2 dx=dFdx(p),dy=dFdy(p);
  vec2 dh=vec2(dFdx(wake.a),dFdy(wake.a));
  float det=dx.x*dy.y-dx.y*dy.x;
  if(wake.a>0. && abs(det)>.000001){
    vec2 gradient=(dh.x*vec2(dy.y,-dy.x)+dh.y*vec2(-dx.y,dx.x))/det;
    pressureSlope-=clamp(gradient,vec2(-.45),vec2(.45)) * 1.24;
  }
  waveN=normalize(waveN+vec3(pressureSlope.x,0.,pressureSlope.y));
  #endif
  vec3 N=normalize(waveN+vec3(faceSlope.x,0.,faceSlope.y)*rippleStrength);
  vec3 sun=mix(moonDir,sunDir,day);

  float nv=dot(N,view);
  float facing=clamp(.5*(nv+sqrt(nv*nv+(.01+.07*breeze)*unresolvedFace)),0.,1.);
  float fresnel=.028+.79*pow(1.-facing,5.);
  float depth=seabedDepth+surfacePos.y;
  float shoulder=smoothstep(-.30,.42,surfacePos.y/max(.12,amplitudeSum));
  float sunVisible=1.-smoothstep(.40,.93,overcast);
  vec3 deep=bodyColor;
  #ifndef WATER_LOW
  if(depth<20.){
    // Sand and rock seen along a refracted path. The sampled elevation supplies
    // real bathymetry; the bottom colour is a local optical approximation.
    float path=max(0.,depth)*inversesqrt(.437+.563*clamp(view.y*view.y,0.,1.));
    vec3 transmission=exp2(-path*vec3(.45,.19,.125));
    float bed=.53;
    float shafts=0.;
    #ifdef WATER_HIGH
    vec2 bedUV=(p+N.xz*min(path,5.)*.64)/39.;
    vec4 bedSample=textureGrad(chopMap,bedUV,dx/39.,dy/39.);
    bed=smoothstep(.26,.71,bedSample.b+.23*(bedSample.a-.5));
    float focus=abs(chop.r-.49+.50*(smallRipple.g-.5));
    shafts=(1.-smoothstep(.014,.092,focus))*.095*sunVisible*day;
    #endif
    vec3 bottom=mix(vec3(.23,.36,.33),vec3(.73,.67,.43),bed);
    vec3 light=mix(vec3(.15,.23,.34),vec3(.94,1.,.98),day)*(1.-.40*overcast);
    vec3 lagoon=vec3(.045,.36,.37)*light;
    deep=mix(mix(lagoon,(bottom+shafts)*light,transmission),deep,smoothstep(4.,20.,depth));
  }
  #endif
  vec3 mirror=reflect(-view,normalize(mix(waveN,N,mix(.58,.71,unresolvedFace))));
  float elevation=clamp(mirror.y,0.,1.);
  #ifdef AOS_SKY_AIR
  vec3 reflected=skyAir(hazeColor,elevation)*(1.-.35*overcast);
  #else
  vec3 zenith=mix(vec3(.032,.065,.13),mix(vec3(.14,.36,.62),vec3(.39,.28,.40),dusk),day);
  vec3 reflected=mix(hazeColor,zenith,smoothstep(.0,.56,elevation))*(1.-.35*overcast);
  #endif
  #ifdef WATER_LOW
  if(overcast<.93){
  #else
  {
  #endif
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
    float deckMask=smoothstep(.62-cover*.55,.95-cover*.43,cloud.r);
    reflected=mix(reflected,deck*(.17+.83*day),sunVisible*smoothstep(.025,.20,elevation)*deckMask*.81);
    #ifndef WATER_LOW
    // Under the front the same cloud hemisphere reflects cold shelf light.
    vec3 shelf=mix(vec3(.065,.083,.11),vec3(.39,.43,.48),(.26+.48*(1.-cloud.r)+.26*light)*(.30+.70*day));
    reflected=mix(reflected,shelf,smoothstep(.50,.96,overcast)*smoothstep(.012,.22,elevation));
    #endif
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
  color*=1.-.19*hullShade;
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
  vec3 bubbles=vec3(.12,.48,.46)*(.22+.78*day)*(1.-.32*overcast);
  color=mix(color,bubbles,wake.b*(.36+.19*broken));
  float depthFootprint=fwidth(depth);
  float surf=0.;
  if(dist<470. && depth<6. && depth>-.24){
    float width=1.40+1.65*breaking;
    // Advancing crests move towards decreasing depth; the wash drains in
    // broken sheets between them. Filtering the phase suppresses distant stripes.
    float phase=3.0*depth+surfPhase+4.4*(longRipple.r-.5)+1.4*(chop.b-.5);
    float resolved=1.-smoothstep(.45,2.4,3.*depthFootprint);
    float breaker=smoothstep(.36,.96,cos(phase));
    float wet=smoothstep(-.24,.05,depth)*(1.-smoothstep(width*.53,width*1.65,depth));
    float wash=(1.-smoothstep(.0,width*.85,depth))*(.21+.34*broken);
    surf=wet*(wash+mix(.25,breaker,resolved)*(.43+.44*broken))*(1.-smoothstep(100.,470.,dist));
  }
  float foam=lip*(.29+.70*broken)+whitecaps;
  float churn=.42+.55*broken;
  #ifndef WATER_LOW
  // Metre-scale holes remain readable from the chase camera. High resolves the fine bubble walls inside them.
  vec2 laceUV=warped*.125+laceDrift+longRipple.rg*.11+.16*(chop.rg-.5);
  float coarseLace=mix(.63,1.20,smoothstep(.20,.79,chop.b));
  vec2 laceX=dFdx(laceUV),laceY=dFdy(laceUV);
  float footprint=max(dot(laceX,laceX),dot(laceY,laceY));
  #ifdef WATER_HIGH
  float residue=smoothstep(threshold-.035,threshold+.075,oldFold)*breaking;
  #else
  float residue=0.;
  #endif
  if(lip>0. || wake.r>0. || contact>0. || residue>0. || surf>0.){
    vec3 lace=vec3(.15,.16,.34);
    if(footprint<.08) lace=mix(textureGrad(foamMap,laceUV,laceX,laceY).rgb,lace,smoothstep(.018,.08,footprint));
    float pockets=smoothstep(.24,.70,lace.b+.23*(chop.b-.5));
    churn=(.12+.68*pockets+.49*lace.r+.13*lace.g)*coarseLace;
    #ifdef WATER_HIGH
    if(footprint<.0019){
      vec2 fineUV=laceUV.yx*4.6+.12*(chop.rg-.5);
      float pores=textureGrad(foamMap,fineUV,laceX.yx*4.6,laceY.yx*4.6).g;
      churn+=(pores-.16)*.31*(1.-smoothstep(.0007,.0019,footprint));
    }
    #endif
    surf*=.27+.92*pockets+.53*lace.r;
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
  foam+=contact*(.38+.85*churn)+surf*(.61+.28*broken)+wake.r*churn*(.91+.30*broken);
  vec3 spume=mix(vec3(.29,.40,.48),mix(vec3(.90,.94,.93),vec3(.96,.82,.66),dusk),day)*(1.-.24*overcast);
  color=mix(color,spume,min(.96,foam));
  float fogDistance=1.53*dist/visibility;
  float trans=exp(-fogDistance*fogDistance);
  float haze=1.-trans*smoothstep(.10,.30,trans);
  color=mix(color,hazeColor,clamp(haze,0.,1.));
  gl_FragColor=vec4(color,1.);
}`;
