import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Scene } from '@babylonjs/core/scene';
import { clamp, type EnvironmentState, type EnvironmentSystem } from '@aos/contracts';
import { MarineClimate } from './weather';
import cloudsUrl from '../art/cloud-light.webp?url';

export const skyUniforms = ['sunDir', 'moonDir', 'day', 'dusk', 'overcast', 'cover', 'seconds', 'rainHaze'];
export const skyGLSL = `
uniform vec3 sunDir, moonDir, rainHaze;
uniform float day,dusk,overcast,cover;
uniform sampler2D clouds;
vec3 horizon(vec3 d){
  float toSun=max(0.,dot(normalize(d.xz+vec2(1e-5)),normalize(sunDir.xz)));
  float west=pow(toSun,10.);
  // A broad amber band around the setting sun: the concept sunsets are gold and orange, not mauve.
  float glow=toSun*toSun*toSun;
  float afterglow=smoothstep(.70,.94,dusk); vec3 daySky=mix(vec3(.57,.72,.86),vec3(.86,.58,.47),afterglow);
  daySky=mix(daySky,vec3(1.,.66,.30),min(1.,west+.5*glow)*dusk);
  vec3 air=mix(mix(vec3(.14,.20,.29),daySky,day),mix(vec3(.085,.115,.155),vec3(.30,.345,.385),day),overcast);
  return mix(air,rainHaze,smoothstep(.55,.94,overcast));
}
vec3 cloudSample(vec2 uv) {
  #ifdef REFLECTION
    return textureLod(clouds,uv,4.0).rgb;
  #else
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
    return textureGrad(clouds,uv,dx,dy).rgb;
  #endif
}
vec3 skyColor(vec3 d, bool reflectSky){
  float elevation=clamp(d.y,0.,1.);
  vec2 uv=vec2(atan(d.x,d.z)*.15915494,asin(elevation)*.63661977);
  uv.x+=seconds*.000035;
  vec3 baked=cloudSample(uv);
  float bank=cloudSample(vec2(uv.x+.31,.085+uv.y*.65)).r; float cloud=smoothstep(.72-cover*.84,1.02-cover*.39,baked.r)*mix(.53,1.,cover)*mix(.48+.52*bank,1.,overcast);
  float veil=overcast*.87;
  float sunCos=max(0.,dot(d,sunDir)), moonCos=max(0.,dot(d,moonDir));
  vec3 zenith=mix(vec3(.023,.055,.116),mix(vec3(.135,.35,.67),vec3(.24,.29,.49),smoothstep(.72,.95,dusk)),day);
  vec3 air=mix(horizon(d),zenith,1.-exp(-elevation*11.));
  air+=day*pow(sunCos,24.)*mix(vec3(.12,.12,.08),vec3(.55,.21,.005),dusk)*(1.-veil);
  vec3 under=mix(vec3(.065,.092,.15),mix(vec3(.35,.43,.58),vec3(.45,.29,.37),dusk),day);
  vec3 lit=mix(vec3(.29,.36,.48),mix(vec3(1.,.94,.85),vec3(1.,.66,.38),dusk),day);
  float light=clamp(mix(baked.b,baked.g,dusk)/max(.025,baked.r),0.,1.);
  vec3 cloudColor=mix(under,lit,pow(light,.42));
  cloudColor=mix(horizon(d),cloudColor,smoothstep(.005,.09,elevation)*.81+.19);
  float moonWindow=pow(moonCos,32.)*(1.-day)*(1.-cover);
  cloud*=1.-.85*moonWindow;
  vec3 sky=mix(air,cloudColor,cloud);
  // A second, lower shelf closes the clear patches when a front moves in.
  float shelf=cloudSample(vec2(uv.x+.39,uv.y*.73+.04)).r;
  // Storm concept: charcoal cloud with slate breaks, never white cumulus showing through.
  sky=mix(sky,mix(vec3(.07,.09,.125),vec3(.30,.34,.39),(.12+.62*(1.-shelf))*(.28+.72*day)),min(1.,veil*(1.02+.13*shelf)));
  // A rain curtain also veils low clouds behind headlands that are already fully fogged.
  float rainBank=smoothstep(.55,.94,overcast);
  sky=mix(horizon(d),sky,smoothstep(.10*rainBank,.052+.21*rainBank,elevation));
  #ifndef REFLECTION
  if(!reflectSky){
    float size=max(fwidth(sunCos),.000006);
    float disc=smoothstep(.99989-size,.99989+size,sunCos);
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
    sky+=trans*(vec3(1.,.87,.54)*(disc+pow(sunCos,480.)*.42)*day
           +vec3(.99,.96,.85)*(moon*faceLight+pow(moonCos,160.)*.13)*(1.-day));
    vec2 cell=uv*vec2(1350.,370.);
    float seed=fract(sin(dot(floor(cell),vec2(12.9898,78.233)))*43758.54);
    float star=(1.-smoothstep(.04,.26,length(fract(cell)-.5)))*step(.967,seed);
    sky+=star*(1.-moon)*(1.-day)*(1.-cloud)*(1.-veil)*smoothstep(.0,.18,elevation)*.70;
  }
  #endif
  return sky;
}`;

export interface EnvironmentOptions {
  readonly initial: EnvironmentState;
}
export interface MarineEnvironment extends EnvironmentSystem {
  readonly optics: MarineOptics;
  setEnvironment(env: EnvironmentState, immediate?: boolean): void;
}
export function solarDirection(hour: number, out: Vector3): void {
  const phase = hour >= 6 && hour <= 19 ? (Math.PI * (hour - 6)) / 13 : Math.PI * (1 + ((hour + 5) % 24) / 11);
  out.set(Math.cos(phase), Math.sin(phase), -0.39).normalize();
}
/** Shared illumination for surfaces which can also be used with an independently supplied sky. */
export class MarineOptics {
  readonly climate: MarineClimate;
  readonly cloudMap: Texture;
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
    this.atHour(initial.timeOfDayHours);
  }
  atHour(hour: number) {
    solarDirection(hour, this.sun);
    const lunar = ((hour - 23) * Math.PI) / 12;
    this.moon.set(-0.86 * Math.cos(lunar), 0.105 + 0.55 * Math.sin(lunar), -0.64).normalize();
    this.day = clamp((this.sun.y + 0.13) / 0.16, 0, 1);
    this.rainHaze.set(0.06 + 0.071 * this.day, 0.082 + 0.082 * this.day, 0.111 + 0.09 * this.day);
    this.dusk = (1 - clamp((this.sun.y - 0.01) / 0.46, 0, 1)) * this.day;
  }
  bind(m: ShaderMaterial, time: number) {
    m.setVector3('sunDir', this.sun)
      .setVector3('moonDir', this.moon)
      .setVector3('rainHaze', this.rainHaze)
      .setFloat('day', this.day)
      .setFloat('dusk', this.dusk)
      .setFloat('overcast', this.climate.weather.overcast)
      .setFloat('cover', this.climate.weather.cloudCover)
      .setFloat('seconds', time);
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
      vertexSource: `precision highp float; attribute vec3 position; uniform mat4 worldViewProjection;
    varying vec3 ray; void main(){ray=position;gl_Position=worldViewProjection*vec4(position,1.);}`,
      fragmentSource: `precision highp float; uniform float seconds; varying vec3 ray; ${skyGLSL}
    void main(){gl_FragColor=vec4(skyColor(normalize(ray),false),1.);}`,
    },
    { attributes: ['position'], uniforms: ['worldViewProjection', ...skyUniforms], samplers: ['clouds'] },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  dome.material = material;
  material.setTexture('clouds', cloudMap);
  scene.fogMode = Scene.FOGMODE_EXP2;
  let env = options.initial;
  function illuminate() {
    optics.atHour(env.timeOfDayHours);
    const { day, dusk, sun, moon } = optics;
    const storm = climate.weather.overcast;
    Vector3.LerpToRef(moon, sun, day, light);
    light.normalize();
    light.scaleToRef(-1, key.direction);
    key.diffuse.set(0.58 + 0.42 * day, 0.72 + 0.26 * day - 0.34 * dusk, 1 - 0.1 * day - 0.51 * dusk);
    key.intensity = (0.37 + 1.15 * day) * (1 - 0.75 * storm);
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
    get environment() {
      return env;
    },
    get lightDirection() {
      return light;
    },
    get isDark() {
      return optics.day < 0.8 || climate.weather.overcast > 0.85;
    },
    setEnvironment(next, immediate = false) {
      env = next;
      climate.set(next, immediate);
      illuminate();
    },
    update(ctx) {
      climate.advance(ctx.timeSec);
      illuminate();
      optics.bind(material, ctx.timeSec);
    },
    setQuality() {},
    dispose() {
      dome.dispose();
      material.dispose();
      cloudMap.dispose();
      hemi.dispose();
      key.dispose();
    },
  };
}
