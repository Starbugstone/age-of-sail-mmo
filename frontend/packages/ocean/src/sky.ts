import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Scene } from '@babylonjs/core/scene';
import { clamp, type EnvironmentState, type EnvironmentSystem } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import { CloudDrift } from './cloudDrift';
import { CloudShadows } from './cloudShadow';
import { daylight, lampBrightness } from './daylight';
import { MarineClimate } from './weather';
import cloudsUrl from '../art/cloud-light.webp?url';
import cloudShadowUrl from '../art/cloud-shadow.webp?url';

export const skyUniforms = [
  'sunDir',
  'moonDir',
  'day',
  'dusk',
  'overcast',
  'cover',
  'cloudShift',
  'cloudBlend',
  'rainHaze',
];
/** GLSL float literal. */
const glslFloat = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
export const horizonGLSL = `
#define AOS_SKY_AIR
uniform vec3 sunDir, moonDir, rainHaze;
uniform float day,dusk,overcast,cover,cloudBlend;
uniform vec4 cloudShift;
uniform sampler2D clouds;
// The cloud atlas is one view of a curved, repeating deck (art/bake.py). A view ray meets the
// deck at a point in deck heights east and north of the eye; drifting clouds shift that point.
const float deckCurve=${glslFloat(sky.deck.curve)};
vec2 deckPoint(vec3 d){
  return d.xz*2./(d.y+sqrt(d.y*d.y+4.*deckCurve));
}
// The atlas ray (east, up, north; not unit length) that meets the deck at p.
vec3 deckRay(vec2 p){
  float lift=1.-deckCurve*dot(p,p);
  return vec3(p.x,max(0.,2.*lift/(1.+sqrt(max(0.,1.+4.*deckCurve*lift)))),p.y);
}
vec3 horizon(vec3 d){
  vec3 daySky=vec3(.60,.755,.882);
  if(dusk>0.){
    float toSun=max(0.,dot(d.xz,sunDir.xz)/max(.000001,length(d.xz)*length(sunDir.xz)));
    float west=pow(toSun,10.),glow=toSun*toSun*toSun;
    daySky=mix(daySky,vec3(.96,.72,.58),smoothstep(.18,.90,dusk)*(.43+.57*toSun));
    daySky=mix(daySky,vec3(1.,.66,.30),min(1.,west+.5*glow)*dusk);
  }
  vec3 air=mix(mix(vec3(.14,.20,.29),daySky,day),mix(vec3(.085,.115,.155),vec3(.30,.345,.385),day),overcast);
  return mix(air,rainHaze,smoothstep(.55,.94,overcast));
}
vec3 skyAir(vec3 airHorizon, float elevation){
  vec3 zenith=mix(vec3(.023,.055,.116),mix(vec3(.16,.36,.61),vec3(.49,.43,.54),smoothstep(.60,1.,dusk)),day);
  return mix(airHorizon,zenith,1.-exp(-5.2*clamp(elevation,0.,1.)*(1.-.26*smoothstep(.6,1.,dusk))));
}
`;
/** CPU mirror of the reflection contract, in the same display RGB space as the dome. */
export function skyAir(airHorizon: readonly number[], elevation: number, day: number, dusk: number) {
  const t = clamp((dusk - 0.6) / 0.4, 0, 1);
  const sunset = t * t * (3 - 2 * t);
  const depth = 1 - Math.exp(-5.2 * clamp(elevation, 0, 1) * (1 - 0.26 * sunset));
  return [0.023, 0.055, 0.116].map((night, i) => {
    const noon = [0.16, 0.36, 0.61][i]!;
    const twilight = [0.49, 0.43, 0.54][i]!;
    const zenith = night + day * (noon + sunset * (twilight - noon) - night);
    return airHorizon[i]! + depth * (zenith - airHorizon[i]!);
  });
}

export const skyGLSL = `${horizonGLSL}
uniform float cloudDetail;
// Only azimuth wraps on the atlas. Traverse a strip of the finely resolved
// lower deck at constant speed so a single row never stretches into a streak.
float cloudStrip(float phase){
  return abs(fract(phase)*2.-1.);
}
struct Deck{vec3 baked;float detail,gauze,bank,relief,shaft,shelf;};
// The deck seen along d after drifting by shift (deck heights).
Deck deckAt(vec3 d,vec2 shift,float elevation,float backlight,float coastal){
  vec3 q=deckRay(deckPoint(d)-shift);
  float across=length(q.xz);
  // Pick the azimuth branch whose screen derivative is continuous: no seam where it wraps.
  float east=atan(q.x,q.z)*.15915494;
  float wrapped=fract(east);
  vec2 uv=vec2(fwidth(east)<=fwidth(wrapped)?east:wrapped,atan(q.y,across)*.63661977);
  // Near the atlas zenith one row is a tiny circle of sky. Filter by the angle it covers so the
  // moving pole of the atlas does not blur a disc of cloud.
  vec2 gx=dFdx(uv),gy=dFdy(uv);
  float row=across/max(length(q),.000001);
  gx.x*=row;gy.x*=row;
  vec2 sculpt=uv;
  Deck o;
  o.detail=0.;o.gauze=0.;o.bank=.72;o.relief=0.;o.shaft=0.;
  if(cloudDetail>.5){
    float shear=.015*sin(uv.x*18.849556+uv.y*3.);
    vec3 billow=texture2D(clouds,vec2(uv.x*3.+.31+uv.y*.18,.08+.22*cloudStrip((uv.y+shear)*5.+.19))).rgb;
    vec3 wisp=texture2D(clouds,vec2(uv.x*6.+.19-uv.y*.37,.05+.16*cloudStrip((uv.y-shear)*17.+.33))).rgb;
    vec3 tuft=texture2D(clouds,vec2(uv.x*15.+.12+uv.y*.54,.05+.12*cloudStrip((uv.y+shear)*42.+.61))).rgb;
    o.bank=.53+.47*billow.r;
    o.gauze=wisp.b*billow.r*smoothstep(.05,.28,elevation);
    vec2 curl=(billow.gb-vec2(.19,.31))+.44*(wisp.gb-vec2(.22,.35))+.22*(tuft.gb-vec2(.24,.38));
    o.detail=.12*(billow.b-.31)+.13*(wisp.b-.35)+.10*(tuft.b-.38);
    if(cloudDetail>1.5){
      vec3 lace=texture2D(clouds,vec2(uv.x*29.-uv.y*.61,.045+.11*cloudStrip((uv.y-shear)*86.))).rgb;
      o.detail+=.067*(lace.b-.38);
      curl+=.12*(lace.gb-vec2(.24,.38));
    }
    // Displace by a few atlas texels so the opacity and both sun angles
    // describe the same scalloped edge. Keep the broad reflection in place.
    sculpt+=curl*vec2(.0018,.0056)*smoothstep(.01,.19,elevation)*(1.-.6*overcast);
  }
  o.baked=textureGrad(clouds,sculpt,gx,gy).rgb;
  // Sample the sunward face and the cloud column behind it. The two
  // distances separate small rim lights from broad shadow inside a bank.
  if(cloudDetail>.5){
    vec3 a=normalize(q);
    vec2 tangent=vec2(-a.z,a.x)/max(.02,length(a.xz));
    vec2 sunward=vec2(dot(tangent,sunDir.xz)*.27,sunDir.y-a.y*max(0.,dot(a,sunDir)));
    vec2 lightUV=sunward/max(.14,length(sunward));
    float edge=textureGrad(clouds,sculpt+.006*lightUV,gx,gy).r;
    float column=textureGrad(clouds,sculpt+.029*lightUV,gx,gy).r;
    o.relief=.82*(o.baked.r-edge)+.38*(o.baked.r-column);
    if(cloudDetail>1.5){
      float gap=1.-smoothstep(.23,.85,.67*column+.33*edge);
      o.shaft=gap*backlight*coastal;
    }
  }
  // A second, lower shelf closes the clear patches when a front moves in.
  o.shelf=o.baked.r;
  float front=smoothstep(.05,.15,overcast);
  if(front>0.) o.shelf=mix(o.shelf,textureGrad(clouds,vec2(uv.x+.39,uv.y*.73+.04),gx,gy*.73).r,front);
  return o;
}
Deck mixDeck(Deck a,Deck b,float t){
  a.baked=mix(a.baked,b.baked,t);a.detail=mix(a.detail,b.detail,t);a.gauze=mix(a.gauze,b.gauze,t);
  a.bank=mix(a.bank,b.bank,t);a.relief=mix(a.relief,b.relief,t);a.shaft=mix(a.shaft,b.shaft,t);
  a.shelf=mix(a.shelf,b.shelf,t);
  return a;
}
vec3 skyColor(vec3 d, vec2 starUV, vec3 airHorizon){
  float elevation=clamp(d.y,0.,1.);
  // Approach the horizon through a shallow layer of marine air.
  float solar=max(0.,dot(d,sunDir));
  float backlight=pow(solar,9.);
  float coastal=smoothstep(.012,.14,elevation)*(1.-smoothstep(.13,.41,elevation));
  // Two views of the same drifting deck; the second fades in when the first has drifted far.
  Deck layer;
  if(cloudBlend<.999) layer=deckAt(d,cloudShift.xy,elevation,backlight,coastal);
  if(cloudBlend>.001){
    Deck next=deckAt(d,cloudShift.zw,elevation,backlight,coastal);
    if(cloudBlend<.999) layer=mixDeck(layer,next,cloudBlend);
    else layer=next;
  }
  vec3 baked=layer.baked;
  float detail=layer.detail,gauze=layer.gauze,bank=layer.bank,relief=layer.relief,shaft=layer.shaft;
  float density=baked.r+detail*(1.-.55*overcast);
  float edgeContrast=.13*(1.-overcast);
  float opacity=smoothstep(.46-cover*.55+edgeContrast,1.12-cover*.31-edgeContrast,density);
  float cloud=opacity*mix(.84,1.,clamp(cover,0.,1.))*mix(.70+.30*bank,1.,overcast);
  // Thinner upper cloud still transmits the blue zenith during a clear sunset.
  cloud*=1.-.32*dusk*(1.-overcast)*smoothstep(.10,.36,elevation);
  float veil=overcast*.87;
  float moonCos=max(0.,dot(d,moonDir));
  vec3 air=skyAir(airHorizon,elevation);
  air=mix(air,mix(vec3(.86,.875,.87),vec3(1.,.72,.51),dusk),.09*gauze*day*(1.-overcast));
  float peach=coastal*dusk*(1.-veil);
  air+=peach*mix(vec3(.067,-.022,.025),vec3(.13,.016,-.075),backlight);
  air+=vec3(.13,.091,.042)*shaft*day*(1.-veil);
  air-=vec3(.044,.023,.005)*day*smoothstep(.065,.41,elevation)*(1.-dusk)*(1.-overcast);
  float glow=pow(solar,24.);
  air+=day*glow*mix(vec3(.12,.12,.08),vec3(.55,.21,.005),dusk)*(1.-veil);
  // The direct beam is extinguished before the softer sky fill. Composite
  // both cloud decks over the disc so an opaque bank cannot show a white rim.
  float size=max(fwidth(solar),.000006);
  float disc=smoothstep(.99984-size,.99984+size,solar);
  float arc=max(0.,1.-solar);
  float halo=.38/(1.+arc*119.)+.46/(1.+arc*1230.);
  vec3 corona=mix(vec3(1.,.93,.74),vec3(1.,.59,.195),dusk);
  air+=day*corona*halo*(1.-.72*opacity);
  float beam=(1.-smoothstep(.03,.61,opacity))*(1.-smoothstep(.46,.93,overcast));
  vec3 sunlight=mix(vec3(1.13,1.10,1.04),vec3(1.17,1.09,.92),dusk);
  air=mix(air,max(air,sunlight),disc*beam*smoothstep(-.018,.012,sunDir.y));
  vec3 under=mix(vec3(.065,.092,.15),mix(vec3(.365,.455,.596),vec3(.33,.255,.37),dusk),day);
  vec3 lit=mix(vec3(.29,.36,.48),mix(vec3(1.09,1.055,1.),vec3(1.17,.69,.36),dusk),day);
  float light=clamp(mix(baked.b,baked.g,dusk)/max(.025,baked.r),0.,1.)*smoothstep(.05,.25,baked.r);
  vec3 cloudColor=mix(under,lit,pow(clamp(light+detail*.69+relief*.56,0.,1.),.78));
  // Forward scattering lights the thinner rim. Use the same baked density as the reflections.
  float fringe=baked.r*(1.-baked.r)*4.;
  cloudColor+=day*(1.-veil)*fringe*(.22+.78*light)*(.025+.26*glow)*mix(vec3(1.,.92,.76),vec3(1.,.66,.35),dusk);
  cloudColor+=day*(1.-veil)*max(0.,relief)*(.16+.48*backlight)*mix(vec3(1.),vec3(1.,.57,.21),dusk);
  float lunarRim=pow(moonCos,6.)*(1.-day)*(1.-veil);
  cloudColor+=lunarRim*(.10+.26*fringe)*vec3(.50,.66,.88);
  cloudColor=mix(airHorizon,cloudColor,smoothstep(.005,.24,elevation)*.76+.24);
  float moonWindow=pow(moonCos,32.)*(1.-day)*(1.-clamp(cover,0.,1.));
  cloud*=1.-.85*moonWindow;
  vec3 sky=mix(air,cloudColor,cloud);
  float shelf=layer.shelf;
  float breakLight=clamp(.29+.34*(1.-shelf)+.19*light-.12*baked.r,0.,1.);
  breakLight=clamp(breakLight+relief*.27+detail*.31,0.,1.);
  vec3 deck=mix(vec3(.036,.054,.095),vec3(.47,.52,.575),breakLight*(.30+.70*day));
  deck+=vec3(.12,.115,.098)*day*backlight*(1.-shelf);
  sky=mix(sky,deck,min(1.,veil*(1.02+.13*shelf)));
  sky=mix(airHorizon,sky,smoothstep(0.,.052+.05*overcast,elevation));
  {
    float lunarEdge=max(fwidth(moonCos),.000002);
    float moon=smoothstep(.99976-lunarEdge,.99976+lunarEdge,moonCos);
    float faceLight=1.;
    if(moon>0. && day<1.){
      vec3 east=normalize(cross(vec3(0.,1.,0.),moonDir));
      vec2 face=vec2(dot(d,east),dot(d,cross(moonDir,east)))/.0219;
      vec2 basin=(face-vec2(.17,.18))*vec2(2.4,3.8);
      vec2 basin2=(face+vec2(.47,.02))*vec2(5.,3.2);
      faceLight=.98-.31*exp(-dot(basin,basin))-.21*exp(-dot(basin2,basin2))-.1*dot(face,face);
    }
    float trans=(1.-.91*cloud)*(1.-veil);
    sky+=vec3(.17,.28,.46)*trans*(1.-day)*pow(moonCos,27.);
    sky+=trans*vec3(.99,.96,.85)*(moon*faceLight+pow(moonCos,160.)*.13)*(1.-day);
    if(day<1.){
    vec2 cell=starUV*vec2(900.,245.);
    float seed=fract(sin(dot(floor(cell),vec2(12.9898,78.233)))*43758.54);
    float point=length(fract(cell)-.5);
    float star=(1.-smoothstep(.015,.205,point))*step(.956,seed);
    star+=.19*step(.993,seed)*(1.-smoothstep(.08,.47,point));
    float magnitude=fract(seed*147.32);
    vec3 tint=mix(vec3(.76,.85,1.),vec3(1.,.88,.72),fract(seed*382.49));
    sky+=tint*(.20+.80*magnitude*magnitude)*star*(1.-moon)*(1.-day)*(1.-cloud)*(1.-veil)*smoothstep(.0,.18,elevation)*.70;
    }
  }
  return sky;
}`;

interface SolarPosition {
  hour: number;
  x: number;
  y: number;
  z: number;
}
export interface EnvironmentOptions {
  readonly sun?: SolarPosition;
  readonly initial: EnvironmentState;
}
export interface MarineEnvironment extends EnvironmentSystem {
  readonly optics: MarineOptics;
  readonly dome: ReturnType<typeof CreateSphere>;
  readonly key: DirectionalLight;
  readonly lampLevel: number;
  setHour(hour: number): void;
  setSun(position: SolarPosition): void;
  setMeanWeather(weather: Pick<EnvironmentState, 'wind' | 'seaState'>): void;
  setEnvironment(env: EnvironmentState, immediate?: boolean): void;
}
export function solarDirection(hour: number, out: Vector3): void {
  const phase = hour >= 6 && hour <= 19 ? (Math.PI * (hour - 6)) / 13 : Math.PI * (1 + ((hour + 5) % 24) / 11);
  out.set(Math.cos(phase), Math.sin(phase), -0.39).normalize();
}
/** Shared illumination for surfaces which can also be used with an independently supplied sky. */
export class MarineOptics {
  readonly climate: MarineClimate;
  readonly drift = new CloudDrift();
  /** Where the clouds shade the sea and the land this frame; the sea updates it. */
  readonly cloudShadows = new CloudShadows();
  private readonly cloudShift = new Vector4();
  readonly cloudMap: Texture;
  /** The same deck laid out flat, one repeating tile (art/bake_cloud_shadow.py): every cloud shadow reads it. */
  readonly cloudShadowMap: Texture;
  readonly sun = new Vector3();
  readonly moon = new Vector3();
  readonly rainHaze = new Vector3();
  day = 1;
  dusk = 0;
  constructor(scene: Scene, initial: EnvironmentState) {
    this.climate = new MarineClimate(initial);
    this.cloudMap = new Texture(cloudsUrl, scene);
    this.cloudMap.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.cloudMap.anisotropicFilteringLevel = 1;
    // Baked soft and read at its top level, also from vertex shaders: no mip chain.
    this.cloudShadowMap = new Texture(cloudShadowUrl, scene, true, true, Texture.BILINEAR_SAMPLINGMODE);
    this.atHour(initial.timeOfDayHours);
  }
  atHour(hour: number, position?: SolarPosition) {
    if (position) this.sun.set(position.x, position.y, position.z);
    else solarDirection(hour, this.sun);
    const lunar = ((hour - 23) * Math.PI) / 12;
    this.moon.set(-0.86 * Math.cos(lunar), 0.105 + 0.55 * Math.sin(lunar), -0.64).normalize();
    this.day = daylight(this.sun.y);
    this.rainHaze.set(0.06 + 0.071 * this.day, 0.082 + 0.082 * this.day, 0.111 + 0.09 * this.day);
    const u = clamp((this.sun.y - 0.015) / 0.48, 0, 1);
    this.dusk = (1 - u * u * (3 - 2 * u)) * this.day;
  }
  /** Bind the shared sky uniforms at scene time `time`. `still` (reduced motion) holds the clouds. */
  bind(m: ShaderMaterial, time: number, still = false) {
    const { drift, climate } = this;
    drift.advance(time, climate.windFromRad, climate.windSpeedMs, still);
    const { x, y, z, w } = drift.shift;
    this.cloudShift.set(x, y, z, w);
    m.setVector3('sunDir', this.sun)
      .setVector3('moonDir', this.moon)
      .setVector3('rainHaze', this.rainHaze)
      .setFloat('day', this.day)
      .setFloat('dusk', this.dusk)
      .setFloat('overcast', this.climate.weather.overcast)
      .setFloat('cover', climate.weather.cloudCover)
      .setVector4('cloudShift', this.cloudShift)
      .setFloat('cloudBlend', drift.blend);
  }
  dispose() {
    this.cloudMap.dispose();
    this.cloudShadowMap.dispose();
  }
}

export function createEnvironment(scene: Scene, options: EnvironmentOptions): MarineEnvironment {
  const optics = new MarineOptics(scene, options.initial);
  const { climate, cloudMap } = optics;
  const hemi = new HemisphericLight('skylight', Vector3.Up(), scene);
  const key = new DirectionalLight('sun or moon', new Vector3(0, -1, 0), scene);
  const light = new Vector3();
  const dome = CreateSphere('atmosphere', { diameter: 38000, segments: 32, slice: 0.505 }, scene);
  dome.infiniteDistance = true;
  dome.isPickable = false;
  const material = new ShaderMaterial(
    'painted atmosphere',
    scene,
    {
      vertexSource: `precision highp float; attribute vec3 position; attribute vec2 uv; uniform mat4 worldViewProjection;
    ${horizonGLSL}
    varying vec3 ray,airHorizon; varying vec2 chartUV;
    void main(){ray=position;vec3 d=normalize(position);airHorizon=horizon(d);
    chartUV=vec2(uv.x+.25,asin(clamp(d.y,0.,1.))*.63661977);
    gl_Position=worldViewProjection*vec4(position,1.);}`,
      fragmentSource: `precision highp float; varying vec3 ray,airHorizon; varying vec2 chartUV; ${skyGLSL}
    void main(){gl_FragColor=vec4(skyColor(normalize(ray),chartUV,airHorizon),1.);}`,
    },
    {
      attributes: ['position', 'uv'],
      uniforms: ['worldViewProjection', 'cloudDetail', ...skyUniforms],
      samplers: ['clouds'],
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  dome.material = material;
  material.setTexture('clouds', cloudMap);
  material.setFloat('cloudDetail', 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  let env = { ...options.initial };
  let solar = options.sun;
  function illuminate() {
    optics.atHour(env.timeOfDayHours, solar);
    const { day, dusk, sun, moon } = optics;
    const storm = climate.weather.overcast;
    Vector3.LerpToRef(moon, sun, day, light);
    // Keep twilight fill above the waterline while the two discs cross the horizon.
    light.y = Math.max(0.035, light.y);
    light.normalize();
    light.scaleToRef(-1, key.direction);
    key.diffuse.set(0.58 + 0.42 * day, 0.72 + 0.26 * day - 0.34 * dusk, 1 - 0.1 * day - 0.51 * dusk);
    const direct = clamp((sun.y + 0.04) / 0.16, 0, 1);
    const moonlight = clamp((moon.y + 0.04) / 0.24, 0, 1);
    key.intensity = (0.12 + 0.29 * (1 - day) * moonlight + 1.93 * day * (0.32 + 0.68 * direct)) * (1 - 0.84 * storm);
    // At dusk the sky light itself is warm: without it the shaded canvas reads cold white.
    hemi.diffuse.set(0.65 + 0.25 * day + 0.1 * dusk, 0.74 + 0.16 * day - 0.17 * dusk, 0.91 - 0.36 * dusk);
    hemi.groundColor.set(0.13 + 0.07 * dusk, 0.21 - 0.03 * dusk, 0.23 - 0.04 * dusk);
    // Under a storm deck the hull and canvas must sit in the gloom, not in daylight.
    hemi.intensity = (0.22 + 0.58 * day) * (1 - 0.52 * storm) * (1 - 0.12 * dusk);
    scene.fogDensity = 1.53 / climate.weather.visibilityM;
    scene.fogColor.set(
      0.14 + 0.49 * day + 0.15 * dusk - 0.34 * storm * day,
      0.2 + 0.54 * day - 0.08 * dusk - 0.4 * storm * day,
      0.29 + 0.52 * day - 0.25 * dusk - 0.43 * storm * day,
    );
    const u = clamp((storm - 0.55) / (0.94 - 0.55), 0, 1);
    const rain = u * u * (3 - 2 * u);
    const fog = scene.fogColor;
    fog.r += (optics.rainHaze.x - fog.r) * rain;
    fog.g += (optics.rainHaze.y - fog.g) * rain;
    fog.b += (optics.rainHaze.z - fog.b) * rain;
    scene.clearColor.set(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);
  }
  illuminate();
  return {
    optics,
    dome,
    key,
    setSun(position) {
      solar = position;
      env.timeOfDayHours = position.hour;
    },
    setHour(hour: number) {
      solar = undefined;
      env.timeOfDayHours = hour;
    },
    // Publish a sample of an ongoing climate transition without restarting the waves.
    setMeanWeather({ wind, seaState }) {
      env.wind = wind;
      env.seaState = seaState;
    },
    get lampLevel() {
      return lampBrightness(optics.sun.y, climate.weather.overcast);
    },
    get environment() {
      return env;
    },
    get lightDirection() {
      return light;
    },
    get directDaylight() {
      return optics.day * (1 - climate.weather.overcast);
    },
    get isDark() {
      return optics.day < 0.8 || climate.weather.overcast > 0.85;
    },
    setEnvironment(next, immediate = false) {
      env = { ...next, timeOfDayHours: solar?.hour ?? next.timeOfDayHours };
      climate.set(next, immediate);
      illuminate();
    },
    update(ctx) {
      climate.advance(ctx.timeSec);
      illuminate();
      optics.bind(material, ctx.timeSec, !!ctx.reducedMotion);
    },
    setQuality(quality) {
      material.setFloat('cloudDetail', quality === 'high' ? 2 : quality === 'medium' ? 1 : 0);
    },
    dispose() {
      dome.dispose();
      material.dispose();
      optics.dispose();
      hemi.dispose();
      key.dispose();
    },
  };
}
