import { surfRadiansPerMetre } from './wakeGeometry';

/** Metres across one tile of the seabed and of the light focused on it (art/bake_bed.py). */
const bedTileM = 46,
  netTileM = 13;

// Medium shades the chart at vertices. High also resolves patches of pale
// sediment between the rock shelves and moving light on the bed.
export const shallowBodyGLSL = `vec3 shallowBody(vec3 deep,float depth,float viewY,float rock,float bed,float grain,float shafts){
    float path=max(0.,depth)*inversesqrt(.437+.563*clamp(viewY*viewY,0.,1.));
    vec3 transmission=exp2(-path*vec3(.46,.105,.09));
    vec3 sand=mix(vec3(.41,.44,.35),vec3(.91,.83,.66),bed);
    vec3 limestone=mix(vec3(.18,.24,.22),vec3(.56,.55,.44),bed);
    vec3 bottom=mix(sand,limestone,rock)*grain;
    vec3 light=mix(vec3(.13,.21,.31),vec3(.96,1.,.98),day)*(1.-.44*overcast);
    // Sand returns more diffuse light through the green water than wet stone.
    float bank=bed*(1.-.68*rock);
    vec3 scatter=mix(mix(seaLit,vec3(.03,.36,.40),.6),vec3(.10,.55,.53),bank);
    vec3 shallows=mix(scatter,bottom+shafts,transmission)*light;
    return mix(shallows,deep,smoothstep(1.2+3.4*bank,21.+7.*bank,depth));
}`;

/** The bed under a pixel, seen along the eye's ray as the surface bends it. */
export const seabedGLSL = `
uniform sampler2D seabedMap;
vec2 underwater(vec2 p,vec3 view,vec2 facet,float depth){
  vec2 bent=.75*view.xz;
  return p+(facet*.62-bent*inversesqrt(1.-dot(bent,bent)))*clamp(depth,0.,9.);
}
vec3 seabedAt(vec2 under,vec2 dx,vec2 dy){
  return textureGrad(seabedMap,under/${bedTileM}.,dx/${bedTileM}.,dy/${bedTileM}.).rgb;
}
float lightNet(vec2 under,vec2 dx,vec2 dy){
  return textureGrad(seabedMap,under/${netTileM}.,dx/${netTileM}.,dy/${netTileM}.).b;
}`;

/** Rock lies under steep land and sand under flat land: zero on a beach, one below a cliff. */
export const ledgeVertexGLSL = `
  ledge=1.;
  if(abs(seabedDepth)<29.){
    vec2 toLand=-bedGradient*shoreBounds.zw;
    toLand*=inversesqrt(max(.000001,dot(toLand,toLand)));
    float inland=-depthAt((p+toLand*(4.*max(seabedDepth,0.)+64.)-shoreBounds.xy)*shoreBounds.zw);
    ledge=smoothstep(4.,17.,inland);
  }`;

/** Depth as the light sees it: the shelf off a beach stays shallow for twice as far as the bed under a cliff. */
export const opticalDepth = 'depth*(.46+.54*max(ledge,smoothstep(8.,26.,depth)))';

export const bedLightGLSL = `
    float clear=${opticalDepth};
    vec2 under=underwater(p,view,N.xz,clear);
    float silt=textureGrad(detailMap,under/92.,dx/92.,dy/92.).b;
    vec3 bedTone=seabedAt(under,dx,dy);
    // Reefs break through the sand, and sand fills the pockets of a ledge.
    float rock=smoothstep(.38,.62,ledge*.80+.55*(silt-.36)+.30*(bedTone.g-.5));
    float grain=mix(.70+.56*bedTone.r,.34+1.15*bedTone.g,rock);
    float bed=smoothstep(.15,.77,silt);
    // Two crossing nets of focused light, bent by the facets overhead, slide through each other.
    float net=0.;
    if(clear<9. && footprintWidth<.26)
      net=min(lightNet(under+1.5*(chop.rg-.5)+${netTileM}.*laceDrift,dx,dy),
              lightNet(turn*under*.77+1.7*(longRipple.rg-.5)-${netTileM}.*laceDrift.yx,turn*dx,turn*dy))
          *(1.-smoothstep(.05,.26,footprintWidth));
    float band=smoothstep(.39,.73,longRipple.g+.21*(chop.b-.5)+.22*(silt-.5));
    float sunOnBed=day*sunVisible*smoothstep(.02,.38,sunDir.y);
    float shafts=sunOnBed*(.20*band*(1.-smoothstep(2.,11.,clear))
                          +1.35*net*smoothstep(.1,.9,clear)*(1.-smoothstep(3.,9.,clear)));
    deep=shallowBody(deep,clear,view.y,rock,bed,grain,shafts);`;

/** Medium and Low: one look at the bed in the clear water near the ship. */
export const bedLiteGLSL = `
  #ifndef WATER_HIGH
  float clear=${opticalDepth};
  if(clear<8. && dist<380.){
    vec3 bedTone=seabedAt(underwater(p,view,N.xz,clear),dx,dy);
    float rock=smoothstep(.38,.62,ledge*.80+.30*(bedTone.g-.5)+.10);
    vec3 bottom=mix(vec3(.80,.76,.60)*(.66+.56*bedTone.r),vec3(.44,.45,.37)*(.30+1.15*bedTone.g),rock)
               *mix(vec3(.13,.21,.31),vec3(.96,1.,.98),day)*(1.-.44*overcast);
    float path=max(0.,clear)*inversesqrt(.437+.563*view.y*view.y);
    deep=mix(deep,bottom,exp2(-path*vec3(.62,.30,.29))*(1.-smoothstep(240.,380.,dist)));
  }
  #endif`;

/**
 * Lapping foam along any shoal. The open sea's program keeps it: it shows until the coast's own program with
 * the breakers is ready, and without it Intel's compiler builds a slower program (docs/rendering-measurements.md).
 */
export const lappingFoamGLSL = `
  float surf=0., surfSignal=0.;
  if(dist<450. && depth<3. && depth>-.36){
    float reach=1.-smoothstep(350.,450.,dist);
    // The compression signal already includes lost wave height in the
    // shallows. Give that foam over to the local break as the bed rises.
    float offshore=1.-reach*(1.-smoothstep(.28,3.,depth));
    lip*=offshore;
    rim*=offshore;
    boil*=offshore;
    whitecaps*=offshore;

    float force=.12+.88*smoothstep(.04,.43,breaking);
    #ifdef WATER_HIGH
    // Depth increases seaward. A wind blowing up the slope feeds the break.
    force*=.54+.53*smoothstep(-.19,.16,onshore);
    #endif
    float lift=surfacePos.y/max(.55,depth);
    float group=smoothstep(.29,.69,.49*chop.b+.51*swell.r+.74*lift+.23*(broken-.5));
    float phase=${surfRadiansPerMetre}*depth+surfPhase+2.7*(swell.g-.5)+1.5*(longRipple.r-.5)+1.1*(chop.b-.5);
    float resolved=1.-smoothstep(.55,2.4,${surfRadiansPerMetre}*depthFootprint);
    // The leading edge spills shoreward. A quarter cycle later, broken
    // patches of spent wash drain back through the gaps between fronts.
    float spill=mix(.19,smoothstep(.55,.99,cos(phase)),resolved);
    float drain=mix(.34,smoothstep(-.08,.94,sin(phase)),resolved);
    float breaker=spill*smoothstep(.03,.34,depth)*(1.-smoothstep(.76,1.35+1.33*force,depth));
    float spent=drain*(.12+.31*broken)*(1.-smoothstep(.27,1.48,depth));
    float aaDepth=min(.30,depthFootprint*.5);
    float edge=smoothstep(-.18-aaDepth,-.05,depth)*(1.-smoothstep(.08,.26+.36*group+aaDepth,depth));
    float swash=edge*(.16+.86*spill+.41*drain);
    float lap=edge*(.13+.44*group)*(.22+.78*spill)*(.38+.62*broken);
    surf=reach*(lap+force*(.17+1.15*group)*(swash+1.25*breaker+spent));
    // Keep the original bubble-detail lookup threshold even on brighter wash.
    surfSignal=surf;
    #ifndef WATER_LOW
    // Broken tongues of wash collect on the windward side of a point.
    // The lee keeps open gaps between the advancing and draining fronts.
    #ifdef WATER_MEDIUM
    float onshore=-dot(bedGradient*shoreBounds.zw,windTo);
    #endif
    float exposed=smoothstep(-.12,.22,onshore);
    float tongue=smoothstep(.38,.69,.45*broken+.32*chop.b+.23*swell.g+.16*(drain-spill));
    surf*=mix(.32,1.46,tongue)+.32*exposed;
    surf+=reach*edge*exposed*tongue*(.23+.62*spill+.28*drain)*(.32+.68*force);
    #endif
  }`;

/** White water of the breakers (surf.ts) and of the thin sheet on the beach, ready for the foam web. */
export const shoreSurfGLSL = `
  float surf=rollWhite,surfSignal=surf;
  if(depth<9. && dist<surfState.z){
    // The compression signal already includes lost wave height in the
    // shallows. Give that foam over to the breakers as the bed rises.
    float offshoreFoam=1.-(1.-smoothstep(.72,1.,dist/surfState.z))*(1.-smoothstep(1.,9.,depth));
    lip*=offshoreFoam;
    rim*=offshoreFoam;
    boil*=offshoreFoam;
    whitecaps*=offshoreFoam;
  }`;
