import { smooth, type QualityPreset } from '@aos/contracts';

/**
 * Breakers on the coast, drawn only. The charted bed falls one metre in four, so its depth is also a
 * distance from the shore: crests of equal phase follow every beach and headland without a solver.
 * Nothing here enters buoyancy, navigation or the wave sampler (docs/sea-rendering.md, Surf).
 */
export const surf = {
  /** Metres offshore for each metre of charted depth. */
  offshorePerDepth: 4,
  /** Crests stand sqrt(offshore + `shelfM`) / `pace` · 2 apart: long at sea, bunched on the beach. */
  pace: 0.45,
  shelfM: 9,
  secondsPerCrest: 5.2,
  /** Crest numbers and the bends along the coast both repeat, so clocks and chart tiles can wrap. */
  crestCycle: 64,
  latticeM: 512,
  crestAt: 0.3,
  faceFrom: 0.1,
} as const;

const { pace, shelfM, crestAt, faceFrom, latticeM, crestCycle } = surf;

/** Range at which the breakers have dissolved into the haze and the ordinary shallows. */
export const surfReachM: Record<QualityPreset, number> = { low: 560, medium: 800, high: 1000 };

/** Tallest breaker of an open coast in this sea, in metres. */
export const surfHeight = (amplitudeSum: number) => Math.min(3.1, 0.4 + 0.55 * Math.max(0, amplitudeSum));

/** Crests between the waterline and a point this far offshore. */
export const crestsOffshore = (offshoreM: number) =>
  pace * (Math.sqrt(Math.max(0, offshoreM) + shelfM) - Math.sqrt(shelfM));

/** Height of one wave over its own length: a steep front before the crest, a long back behind it. */
export function surfShape(f: number) {
  const back = 1 - Math.max(0, (f - crestAt) / (1 - crestAt));
  return smooth((f - faceFrom) / (crestAt - faceFrom)) * back * back;
}

/** The crests at a point, counted like the shader's: whole numbers fall between two waves. */
export function surfCrest(offshoreM: number, chartX: number, chartZ: number, crestsPassed: number) {
  const x = 2 * Math.PI * chartX,
    z = 2 * Math.PI * chartZ;
  return (
    crestsOffshore(offshoreM) +
    crestsPassed +
    0.4 * Math.sin(2 * x + z) +
    0.27 * Math.sin(3 * z - 2 * x + 1.7) +
    0.13 * Math.sin(6 * x + 5 * z + 0.6)
  );
}

/** How high this crest stands along this stretch of coast, zero to one. */
export function surfSection(crest: number, chartX: number, chartZ: number) {
  const x = 2 * Math.PI * chartX,
    z = 2 * Math.PI * chartZ,
    n = (crest * 2 * Math.PI) / crestCycle;
  const section =
    0.5 +
    0.28 * Math.sin(25 * n + 3 * x + 4 * z) +
    0.25 * Math.sin(11 * n - 5 * x + 7 * z + 2.1) +
    0.27 * Math.sin(18 * n + 13 * x - 9 * z + 0.8);
  return Math.min(1, Math.max(0, section));
}

const g = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

export const surfGLSL = `
// Crests that have passed, tallest breaker in metres, drawing range in metres.
uniform vec3 surfState;
// Bend of the crests along this coast and the tallest breaker of this stretch. Both change slowly.
// On Medium and Low, then how white the breaker is here and how strongly it runs up the beach.
varying vec4 surfWave;
// Openness of the coast to the sea (dispersion.ts, coastalFetch), packed for one bilinear fetch.
float surfOpen(vec2 uv){
  int n=textureSize(phaseMap,0).x;
  if(n==1)return 1.;
  vec2 grid=clamp(uv,0.,1.)*float(n-1);
  vec4 open=texelFetch(phaseMap,ivec2(grid)+ivec2(0,2*n),0);
  vec2 f=fract(grid),edge=mix(open.xz,open.yw,f.x);
  return mix(edge.x,edge.y,f.y);
}
float surfPace(float offshore){return ${g(pace / 2)}*inversesqrt(max(offshore,0.)+${g(shelfM)});}
// Crests that pass this point in one lap of the clock, with gentle bends along the coast.
float surfBend(vec2 chart){
  vec2 a=chart*6.2831853;
  return .40*sin(2.*a.x+a.y)+.27*sin(3.*a.y-2.*a.x+1.7)+.13*sin(6.*a.x+5.*a.y+.6);
}
float surfCrest(float offshore,float bend){
  return ${g(pace)}*(sqrt(max(offshore,0.)+${g(shelfM)})-${g(Math.sqrt(shelfM))})+surfState.x+bend;
}
// Every crest is high along some stretches and nearly flat along others, never the same twice running.
float surfSection(float crest,vec2 chart){
  vec2 a=chart*6.2831853;
  float n=crest*${g((2 * Math.PI) / crestCycle)};
  return clamp(.50+.28*sin(25.*n+3.*a.x+4.*a.y)+.25*sin(11.*n-5.*a.x+7.*a.y+2.1)+.27*sin(18.*n+13.*a.x-9.*a.y+.8),0.,1.);
}
float surfShape(float f){
  float back=1.-max(0.,(f-${g(crestAt)})*${g(1 / (1 - crestAt))});
  return smoothstep(${g(faceFrom)},${g(crestAt)},f)*back*back;
}
float surfSlope(float f){
  float face=clamp((f-${g(faceFrom)})*${g(1 / (crestAt - faceFrom))},0.,1.);
  float back=1.-max(0.,(f-${g(crestAt)})*${g(1 / (1 - crestAt))});
  return f<${g(crestAt)}?6.*face*(1.-face)*${g(1 / (crestAt - faceFrom))}:-2.*back*${g(1 / (1 - crestAt))};
}
// Breakers begin this far out.
float surfOuter(float height){return min(112.,38.+48.*height);}
// Height of the crest passing here and how far it has broken.
vec2 surfPower(float offshore,float height,float section){
  float own=height*(.30+.70*section);
  float outer=surfOuter(height);
  float swell=own*(1.-smoothstep(.45*outer,outer,offshore));
  float breakAt=8.+35.*own;
  return vec2(mix(min(1.05,.85*own),swell,smoothstep(0.,14.,offshore)),1.-smoothstep(.72*breakAt,1.22*breakAt,offshore));
}`;

/** Lift the drawn surface into the breakers and carry the waterline up and down the beach. */
export const surfVertexGLSL = `
  surfWave=vec4(0.);
  if(surfState.y>0. && seabedDepth<29. && seabedDepth>-6.){
    float offshore=${g(surf.offshorePerDepth)}*seabedDepth;
    vec2 chart=(p-shoreBounds.xy)*${g(1 / latticeM)};
    vec2 seaward=bedGradient*shoreBounds.zw;
    seaward*=inversesqrt(max(.000001,dot(seaward,seaward)));
    // An onshore wind heaps the breakers up. An offshore wind holds them back.
    float height=surfState.y*surfOpen((p-shoreBounds.xy)*shoreBounds.zw)*mix(.70,1.10,smoothstep(-.7,.5,-dot(seaward,windTo)));
    float bend=surfBend(chart);
    // Water laps at the calmest cove.
    surfWave=vec4(bend,height,0.,.4+.6*smoothstep(0.,.35,height));
    float crest=surfCrest(offshore,bend);
    float n=floor(crest);
    float section=surfSection(n,chart);
    vec2 power=surfPower(offshore,height,section);
    // Where the mesh is too coarse for a crest it still carries the level of the swash.
    float fine=1.-smoothstep(.22,.55,spacing*surfPace(offshore));
    float rise=fine*power.x*(surfShape(crest-n)-.28);
    #ifndef WATER_HIGH
    // The tallest breakers begin farther out than this block reaches, so their white eases in.
    surfWave.z=power.y*smoothstep(.05,.38,height)*(1.-smoothstep(23.,28.5,seabedDepth));
    float slope=surfSlope(crest-n);
    normal=normalize(normal-vec3(seaward.x,0.,seaward.y)*(fine*power.x*slope*surfPace(offshore)*step(0.,offshore)));
    #endif
    if(fine<1.){
      float beach=surfCrest(0.,bend),m=floor(beach);
      rise+=(1.-fine)*(1.-smoothstep(1.,16.,offshore))*surfPower(0.,height,surfSection(m,chart)).x*(surfShape(beach-m)-.28);
    }
    // The hull floats on the sampled sea, so no drawn breaker may wash through her.
    #ifndef WATER_LOW
    vec2 clear=p-bowPose.xy;
    if(bowDimensions.x>0.) rise*=smoothstep(.55*bowDimensions.x,1.5*bowDimensions.x,length(clear));
    #endif
    surfacePos.y+=rise;
  }`;

/** High: one sounding near a coast, then the breaker at this pixel: its slope, its white water and its glassy face. */
export const surfFragmentGLSL = `
  vec2 bedGradient=vec2(0.);
  vec2 rollSlope=vec2(0.);
  float rollWhite=0.,rollFace=0.,rollShade=0.;
  // Beyond the even part of the mesh its interpolated depth says nothing about the coast.
  if(dist<surfState.z && (dist>420. || seabedDepth*${g(surf.offshorePerDepth)}<surfOuter(surfWave.y)+12.)){
    vec2 shoreUV=(p-shoreBounds.xy)*shoreBounds.zw;
    float bed=seabedDepth;
    // The chart itself draws the waterline and any coast beyond the even mesh.
    bed=depthAt(shoreUV,bedGradient);
    if(abs(bed)<29.){
      if(dist<450.) depth=bed+surfacePos.y;
      float offshore=${g(surf.offshorePerDepth)}*bed;
      float reachFade=1.-smoothstep(.72,1.,dist/surfState.z);
      vec2 chart=(p-shoreBounds.xy)*${g(1 / latticeM)};
      vec2 seaward=bedGradient*shoreBounds.zw;
      seaward*=inversesqrt(max(.000001,dot(seaward,seaward)));
      float height=dist>420.?surfState.y*surfOpen(shoreUV):surfWave.y;
      float crest=surfCrest(offshore,surfWave.x),n=floor(crest);
      float section=surfSection(n,chart);
      vec2 power=surfPower(offshore,height,section);
      float pace=surfPace(offshore);
      float run=max(abs(dot(dx,seaward)),abs(dot(dy,seaward)));
      float blur=run*pace;
      float sharp=1.-smoothstep(.22,.75,blur);
      float f=crest-n;
      float torn=f+.15*(chop.b-.5)+.10*(longRipple.r-.5);
      // The front stands up, then spills from the crest down to its foot.
      rollSlope=seaward*(power.x*surfSlope(f)*pace*sharp*reachFade*step(0.,offshore));
      float broke=power.y,foot=${g(crestAt)}-.17*broke;
      float reach=smoothstep(foot-.03-blur,foot+.02,torn);
      float bore=reach*(1.-smoothstep(.34+.05*broke,.42+.13*broke+blur,torn));
      float body=smoothstep(.24,.66,section+.4*(field.b-.5))*smoothstep(.05,.38,height);
      float rollFoam=broke*body*mix(.30,bore,sharp);
      // A thin feather blows off the crest just before it goes.
      rollFoam+=(1.-broke)*sharp*.55*smoothstep(.30,.75,height*section)*(1.-smoothstep(20.+34.*height,30.+44.*height,offshore))
               *smoothstep(.21,.28,torn)*(1.-smoothstep(.31,.37,torn))*smoothstep(.42,.66,chop.b);
      float rollTrail=broke*body*mix(.34,reach*(1.-smoothstep(.36,1.04,torn)),sharp);
      // Heavy seas leave the whole shelf white between one breaker and the next.
      rollTrail=max(rollTrail,broke*smoothstep(1.,2.5,height)*(.42+.34*chop.b));
      rollFace=sharp*(1.-.75*broke)*smoothstep(.12,.23,f)*(1.-smoothstep(.27,.33,f))*min(1.,1.5*power.x);
      // The sheet on the sand: thick at its running edge, thin where it drains.
      float film=max(.02,.25*run);
      float sheet=bed+surfacePos.y;
      float rush=smoothstep(.10,.30,f)*(1.-smoothstep(.34,.95,f));
      float rollEdge=(.4+.6*smoothstep(0.,.35,height))*smoothstep(-.20-film,-.02,sheet)*(1.-smoothstep(.07+.10*rush,.24+.34*rush+film,sheet))
              *(.60+.75*rush)*min(1.,.35+1.1*surfState.y);
      // One density of white water, torn by the same foam map as the rest of the sea.
      float scraps=smoothstep(.30,.72,chop.b);
      rollWhite=reachFade*(rollFoam*(1.05+.55*chop.b)+rollTrail*(.10+.52*scraps)+rollEdge*(.55+.55*chop.b));
      rollFace*=reachFade;
      // The roll stands in its own shadow: dark along the foot, bright where it topples.
      rollShade=reachFade*sharp*broke*body*bore*(1.-smoothstep(foot,.36+.06*broke,torn));
    }
    if(dist>=450.) bedGradient=vec2(0.);
  }`;

/**
 * Medium and Low: the vertices carry the strength of the breaker, and the pixel only finds its place in the wave.
 * Integrated graphics pay for each term here over the whole view (docs/rendering-measurements.md).
 */
export const surfFragmentLiteGLSL = `
  float rollWhite=0.,rollShade=0.,rollFace=0.;
  // Sheltered water has no breakers to look for.
  if(surfWave.y>.05){
    float crest=surfCrest(${g(surf.offshorePerDepth)}*seabedDepth,surfWave.x),n=floor(crest);
    float roll=crest-n,torn=roll+.22*(chop.b-.5);
    // A crest breaks along some stretches and runs in green between them.
    float body=0.;
    if(surfWave.z>0.) body=surfWave.z*smoothstep(.24,.66,surfSection(n,(p-shoreBounds.xy)*${g(1 / latticeM)})+.4*(field.b-.5));
    float rollLip=smoothstep(.10,.20,torn),reach=rollLip*(1.-smoothstep(.36,1.04,torn));
    // The tumbling front closes into solid white. The trail behind it tears into lace.
    float bore=rollLip*(1.-smoothstep(.36,.56,torn));
    rollWhite=body*(1.5*reach*reach*(.7+.6*chop.b)+.8*bore);
    rollShade=body*bore*(1.-smoothstep(.16,.40,torn));
    rollFace=min(1.,3.*(surfWave.y-.05))*(1.-surfWave.z)*smoothstep(.12,.23,roll)*(1.-smoothstep(.27,.33,roll))*max(0.,1.-.045*seabedDepth);
  }
  if(seabedDepth<1.8){
    // The sheet on the sand: thick at its running edge, thin where it drains.
    float sheet=seabedDepth+surfacePos.y;
    rollWhite+=surfWave.w*smoothstep(-.24,-.02,sheet)*(1.-smoothstep(.14,.70,sheet))*(.75+.6*chop.b);
  }
  // Traces too thin to see are dropped, so their pixels skip the foam web.
  rollWhite=(1.-smoothstep(.72,1.,dist/surfState.z))*max(0.,rollWhite-.05);`;
