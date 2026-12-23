import { clamp } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';

export const skyUniforms = [
  'sunDir',
  'moonDir',
  'day',
  'dusk',
  'overcast',
  'rainHaze',
  'airLow',
  'airSun',
  'airMid',
  'airHigh',
  'cloudShift',
];
/** GLSL float literal. */
const glslFloat = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
export const horizonGLSL = `
#define AOS_SKY_AIR
uniform vec3 sunDir, moonDir, rainHaze, airLow, airSun, airMid, airHigh;
uniform float day,dusk,overcast;
uniform vec2 cloudShift;
vec3 horizon(vec3 d){
  float s=.5+.5*dot(d.xz,sunDir.xz)/max(.000001,length(d.xz)*length(sunDir.xz));
  s*=s;
  return mix(airLow,airSun,s*(.30+.70*s*s));
}
vec3 skyAir(vec3 airHorizon, float elevation){
  float e=clamp(elevation,0.,1.);
  vec3 lower=mix(airHorizon,airMid,1.-exp(-8.5*e));
  return mix(lower,airHigh,1.-exp(-e*(2.1+2.6*e)));
}
`;
/** CPU mirror of skyAir(), in the display colours of the palette. */
export function skyAir(
  airHorizon: readonly number[],
  mid: readonly number[],
  high: readonly number[],
  elevation: number,
) {
  const e = clamp(elevation, 0, 1);
  const lower = 1 - Math.exp(-8.5 * e);
  const upper = 1 - Math.exp(-e * (2.1 + 2.6 * e));
  return airHorizon.map((v, i) => {
    const l = v + (mid[i]! - v) * lower;
    return l + (high[i]! - l) * upper;
  });
}

/** Uniforms and samplers of skyGLSL beyond skyUniforms. */
export const skyViewUniforms = [
  'skyShift',
  'skyBlend',
  'cloudLit',
  'cloudShade',
  'airGlow',
  'skyMood',
  'flash',
  'galaxyPole',
  'galaxyHeart',
  'moonFace',
];
export const skyViewSamplers = ['skyFrom', 'skyTo', 'plates'];

export const skyGLSL = `${horizonGLSL}
uniform sampler2D skyFrom,skyTo,plates;
uniform vec4 skyShift,flash;
uniform float skyBlend;
uniform vec3 cloudLit,cloudShade,airGlow,galaxyPole,galaxyHeart;
// Mist on the water, strength of the moonlight, time in seconds.
uniform vec3 skyMood;
uniform vec2 moonFace;
const float deckCurve=${glslFloat(sky.deck.curve)};
// The clouds lie on a curved deck. A view ray meets it at a point in deck heights east and north of
// the eye; the ship and the wind move that point across the panorama painted a few seconds ago.
vec2 deckPoint(vec3 d){
  return d.xz*2./(d.y+sqrt(d.y*d.y+4.*deckCurve));
}
vec2 panorama(vec2 p){
  float lift=1.-deckCurve*dot(p,p);
  float up=max(0.,2.*lift/(1.+sqrt(max(0.,1.+4.*deckCurve*lift))));
  return vec2(atan(p.x,p.y)*.15915494,sqrt(up/sqrt(dot(p,p)+up*up)));
}
vec3 skyColor(vec3 d,vec3 airHorizon){
  float e=clamp(d.y,0.,1.);
  vec2 deck=deckPoint(vec3(d.x,e,d.z)),seen=panorama(deck+skyShift.zw),warp=vec2(0.);
  float tuft=0.;
  #ifdef SKY_DETAIL
  // Fine lobes along the edges of the clouds, finer than the panorama can hold.
  vec2 arc=vec2(seen.x,seen.y*seen.y*.15915494);
  vec4 fine=textureLod(plates,arc*22.,.5);
  vec4 finer=textureLod(plates,arc*62.+.37,1.5);
  float near=smoothstep(.01,.16,e)*(1.-.5*overcast);
  warp=(vec2(fine.r-.5,finer.r-.5)+.5*vec2(finer.a-.5,fine.a-.5))*vec2(.0007,.0020/max(.12,seen.y))*near;
  tuft=(.55*finer.r+.45*fine.r-.5)*near;
  #endif
  vec4 cloud=textureLod(skyTo,seen+warp,0.);
  if(skyBlend<1.) cloud=mix(textureLod(skyFrom,panorama(deck+skyShift.xy)+warp,0.),cloud,skyBlend);
  float opacity=clamp(cloud.r+tuft*.8*cloud.r*(1.-cloud.r),0.,1.);
  float keep=opacity/max(.004,cloud.r);
  float direct=cloud.g*cloud.g*2.5*keep*(1.+.16*tuft),fill=cloud.b*cloud.b*keep*(1.+.22*tuft);

  float solar=max(0.,dot(d,sunDir)),lunar=max(0.,dot(d,moonDir));
  float sunArc=1.-solar,moonArc=1.-lunar,night=1.-day;
  vec3 air=skyAir(airHorizon,e);
  // Light scattered forward round the sun, and the beams it sends through breaks in the deck.
  float halo=.50*exp(-7.*sunArc)+.62*exp(-60.*sunArc)+.55/(1.+2600.*sunArc);
  air+=airGlow*halo;
  float beams=smoothstep(.0,.05,e)*(1.-smoothstep(.16,.62,e))*solar*solar*day;
  air+=(airGlow+.12*airSun)*beams*(cloud.a-.62)*1.25*smoothstep(.10,.45,1.-cloud.a+.2);
  float moonUp=smoothstep(-.03,.10,moonDir.y)*skyMood.y;
  vec3 moonGlow=vec3(.36,.47,.66)*moonUp;
  if(night>0.) air+=moonGlow*(.10*exp(-5.*moonArc)+.24*exp(-90.*moonArc)+.34/(1.+3400.*moonArc));

  #ifdef SKY_LIGHTS
  if(night>.02){
    // The Milky Way: a soft band with a brighter heart, split by dark lanes.
    float across=dot(d,galaxyPole);
    float along=dot(d,galaxyHeart);
    float band=exp(-across*across*16.);
    if(band>.02){
      vec2 lane=vec2(atan(along,dot(d,cross(galaxyPole,galaxyHeart)))*1.9,across*3.4);
      vec4 dust=textureLod(plates,lane*.31,2.),grain=textureLod(plates,lane*.9+.4,1.);
      float glow=band*(.42+.58*dust.r)*(.60+.55*max(0.,along));
      float rift=smoothstep(.34,.78,dust.a*.62+grain.a*.46)*exp(-across*across*90.);
      glow*=1.-.72*rift;
      glow+=band*.35*smoothstep(.72,.98,grain.r)*dust.r;
      air+=night*night*glow*mix(vec3(.13,.18,.29),vec3(.25,.255,.33),clamp(along,0.,1.))*(1.-.55*skyMood.y*exp(-1.6*moonArc))*smoothstep(.02,.24,e);
    }
  }
  float size=max(fwidth(solar),.0000045);
  float disc=smoothstep(.99982-size,.99982+size,solar)*smoothstep(-.03,.0,sunDir.y);
  air=mix(air,vec3(2.1,1.95,1.65)*mix(vec3(1.),vec3(1.,.80,.46),dusk),disc);
  if(night>.02 && lunar>.9994){
    vec3 east=normalize(cross(vec3(0.,1.,0.),moonDir));
    vec2 face=vec2(dot(d,east),dot(d,cross(moonDir,east)))/.0232;
    float r=dot(face,face),edge=max(fwidth(r),.002);
    float moon=(1.-smoothstep(1.-edge,1.+edge,r))*moonUp;
    if(moon>0.){
      vec3 n=vec3(face,sqrt(max(0.,1.-r)));
      float maria=texture2D(plates,face*.055+vec2(.31,.62)).g,pits=texture2D(plates,face*.21+.13).r;
      float lit=smoothstep(-.10,.32,dot(n,vec3(moonFace.x,0.,moonFace.y)));
      vec3 rock=vec3(1.04,1.0,.90)*(.94-.34*smoothstep(.36,.74,maria)+.13*(pits-.5))*(.80+.20*n.z);
      // The dark side shows the glow of the air in front of it, never a hole.
      air=mix(air,air*(1.-lit)+rock*mix(.03,1.12,lit),moon*night);
    }
  }
  #endif

  vec3 cloudy=cloudLit*direct*.86+cloudShade*fill;
  // Moonlight and the last of the day reach only the edges nearest their source.
  if(night>0.) cloudy+=moonGlow*night*exp(-14.*moonArc)*(.80*direct+.20*fill);
  if(flash.w>0.){
    float bolt=flash.w*(.10+.90*exp(-14.*(1.-max(0.,dot(d,flash.xyz)))));
    cloudy+=vec3(.70,.78,1.05)*bolt*(fill*1.3+.10*opacity);
  }
  float far=smoothstep(.0,.20,e);
  cloudy=mix(airHorizon*opacity*(.96+.10*direct),cloudy,.22+.78*far);
  vec3 color=air*(1.-opacity)+cloudy;
  return mix(airHorizon,color,smoothstep(0.,.022+.12*skyMood.x+.03*overcast,e+.002));
}`;

/** The same sky wrapped on an octahedron, for the sea to mirror (reflectedSky in waterShader.ts). */
export const mirrorFragment = `precision highp float;
varying vec2 vUV;
${skyGLSL}
void main(){
  vec2 f=vUV*2.-1.;
  vec2 g=vec2(f.x-f.y,f.x+f.y)*.5;
  vec3 d=vec3(g.x,max(.002,1.-abs(g.x)-abs(g.y)),g.y);
  d=normalize(d);
  gl_FragColor=vec4(min(vec3(1.),skyColor(d,horizon(d))),1.);
}`;
/** Direction to its place on the mirrored sky; the inverse of the mapping in mirrorFragment. */
export const mirrorUVGLSL = `vec2 mirrorUV(vec3 d){
  float up=max(.002,d.y);
  vec2 g=d.xz/(abs(d.x)+up+abs(d.z));
  return vec2(g.x+g.y,g.y-g.x)*.5+.5;
}`;
