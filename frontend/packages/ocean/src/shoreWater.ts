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

/** White water of the breakers (surf.ts) and of the thin sheet on the beach, ready for the foam web. */
export const shoreSurfGLSL = `
  float surf=rollWhite;
  #ifdef SURF
  if(dist<surfState.z){
    // The compression signal already includes lost wave height in the
    // shallows. Give that foam over to the breakers as the bed rises.
    float offshoreFoam=1.-(1.-smoothstep(.72,1.,dist/surfState.z))*(1.-smoothstep(1.,9.,depth));
    lip*=offshoreFoam;
    rim*=offshoreFoam;
    boil*=offshoreFoam;
    whitecaps*=offshoreFoam;
  }
  #endif`;
