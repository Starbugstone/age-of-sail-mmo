import { surfRadiansPerMetre } from './wakeGeometry';

// Medium shades the chart at vertices. High also resolves patches of pale
// sediment between the rock shelves and moving light on the bed.
export const shallowBodyGLSL = `vec3 shallowBody(vec3 deep,float depth,float viewY,float rock,float bed,float shafts){
    float path=max(0.,depth)*inversesqrt(.437+.563*clamp(viewY*viewY,0.,1.));
    vec3 transmission=exp2(-path*vec3(.46,.105,.09));
    vec3 sand=mix(vec3(.41,.44,.35),vec3(.91,.83,.66),bed);
    vec3 limestone=mix(vec3(.18,.24,.22),vec3(.56,.55,.44),bed);
    vec3 bottom=mix(sand,limestone,rock);
    vec3 light=mix(vec3(.13,.21,.31),vec3(.96,1.,.98),day)*(1.-.44*overcast);
    // Sand returns more diffuse light through the green water than wet stone.
    float bank=bed*(1.-.68*rock);
    vec3 scatter=mix(mix(seaLit,vec3(.03,.36,.40),.6),vec3(.10,.55,.53),bank);
    vec3 shallows=mix(scatter,bottom+shafts,transmission)*light;
    return mix(shallows,deep,smoothstep(1.2+3.4*bank,21.+7.*bank,depth));
}`;

export const bedLightGLSL = `
    // The isotropic density channel stays fixed to the chart. The ripple
    // normal shifts the apparent position more in deeper water.
    vec2 bedUV=(p+N.xz*clamp(depth,0.,6.)*.68)/92.;
    float silt=textureGrad(detailMap,bedUV,dx/92.,dy/92.).b;
    float bed=smoothstep(.15,.77,silt);
    // Broad light under a passing facet with finer, crossing caustics.
    // Suppress the latter when the filtered slopes converge to their mean.
    vec2 fold=abs(chop.rg-.5+(smallRipple.gr-.5)*.49);
    float caustic=1.-smoothstep(.012,.085,min(fold.x,fold.y));
    caustic*=1.-smoothstep(.04,.26,footprintWidth);
    float band=smoothstep(.39,.73,longRipple.g+.21*(chop.b-.5)+.22*(silt-.5));
    float sunOnBed=day*sunVisible*smoothstep(.02,.38,sunDir.y)*(1.-rock);
    float shafts=sunOnBed*(.24*band*(1.-smoothstep(2.,11.,depth))
                          +.38*caustic*(1.-smoothstep(1.,8.,depth)));
    deep=shallowBody(deep,depth,view.y,rock,bed,shafts);`;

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
