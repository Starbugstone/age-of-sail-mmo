/**
 * Reflections of still water (docs/sea-rendering.md, Sheltered water): follow the reflected ray to the shore it
 * meets and read the frame already drawn there. High adds the near ships from a mirror of their own (shipLight.ts).
 */

/** Metres from a point on the water to dry land along a bearing. Beyond the chart lies open sea. */
export const landRangeGLSL = `
float landRange(vec2 from,vec2 along){
  float reached=0.,above=-1.,far=8.;
  for(int i=0;i<17;i++){
    vec2 uv=(from+along*far-shoreBounds.xy)*shoreBounds.zw;
    if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.)))) break;
    float height=texelFetch(shoreMap,ivec2(uv*vec2(textureSize(shoreMap,0)-1)+.5),0).r;
    if(height>0.) return mix(reached,far,above/(above-height));
    reached=far;above=height;far=far*1.24+6.;
  }
  return max(far,1600.);
}`;

/** How completely the water at a point mirrors its shore, from the share of the open sea that reaches it. */
export const stillnessGLSL = `
float stillness(float reaches){return 1.-smoothstep(.20,.72,reaches);}`;

/**
 * Lamps and lit windows outshine the film of sky around them, and every ripple between them and the eye repeats
 * them: after dark their image is gathered along a long path of broken gold.
 */
export const lampPathGLSL = `
vec3 lampPath(sampler2D image,vec2 uv,float reach,float broken,float lod){
  vec3 gathered=vec3(0.);
  for(int i=0;i<7;i++){
    float t=(float(i)+broken)/3.5-1.;
    vec3 seen=textureLod(image,uv+vec2(.004*(broken-.5),t*reach),lod).rgb;
    gathered+=seen*max(0.,seen.r-.55*seen.b-.10)*(1.-.75*abs(t));
  }
  return gathered*vec3(1.75,1.45,.95);
}`;

export const stillVertexGLSL = `
  worldRange=1600.;
  #ifndef WATER_HIGH
  if(stillness(shoreExposure)>0.)
  #endif
    worldRange=landRange(p,normalize(eyeLocal+vec2(.001,0.)));`;

/**
 * Where a pixel of still water sees its shore, and how strongly. The town stands off at the range of its shore, so
 * its image hangs from the quay. The frame itself is read at the end of the shader (worldFragmentGLSL): Intel's
 * compiler runs out of registers when it must keep the whole sea alive across those reads.
 */
export const stillFragmentGLSL = `
  vec2 mirrorUV=vec2(0.);
  float mirrorShare=0.;
  float still=stillness(haven.y);
  #ifdef WATER_HIGH
  // A cliff darkens even a working sea under it.
  still=max(still,.42*(1.-smoothstep(230.,430.,dist))*(1.-.6*breaking));
  #endif
  if(still>0.){
    vec3 toShore=reflect(-view,normalize(mix(vec3(0.,1.,0.),skyNormal,.42)));
    toShore.y=max(.004,toShore.y);
    vec4 at=viewProjection*vec4(surfacePos+toShore*(worldRange/max(.08,length(toShore.xz))),1.);
    mirrorUV=.5+.5*at.xy/max(.01,at.w);
    // Past the edge of the frame there is nothing to mirror: let the sky back in over a sixth of the view.
    vec2 edge=smoothstep(vec2(0.),vec2(.16,.04),mirrorUV)*smoothstep(vec2(0.),vec2(.16,.18),1.-mirrorUV);
    float seen=.94*still*edge.x*edge.y*step(0.,at.w);
    fresnel+=seen*(1.-fresnel)*.21*smoothstep(10.,160.,dist);
    reflected*=1.-seen;
    mirrorShare=seen*fresnel;
  }`;

/** The world above still water. Ripples draw it out downwards: three readings along that smear hold it steady. */
export const worldFragmentGLSL = `
  if(mirrorShare>.004){
    float smear=(.006+.030*breeze+.012*smoothstep(82.,380.,dist))*smoothstep(20.,260.,dist);
    vec3 world=.44*textureLod(worldMap,mirrorUV,0.).rgb
              +.28*(textureLod(worldMap,mirrorUV+vec2(.0011,smear),0.).rgb+textureLod(worldMap,mirrorUV-vec2(.0011,smear),0.).rgb);
    if(day<.9) world+=(1.-day)*lampPath(worldMap,mirrorUV,.07+.10*breeze,chop.b,0.);
    color+=mirrorShare*world;
  }`;
