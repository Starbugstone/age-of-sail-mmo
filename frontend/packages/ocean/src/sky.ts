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

export const skyUniforms = ['sunDir', 'moonDir', 'day', 'dusk', 'overcast', 'cover', 'cloudOffset', 'rainHaze'];
export const horizonGLSL = `
#define AOS_SKY_AIR
uniform vec3 sunDir, moonDir, rainHaze;
uniform float day,dusk,overcast,cover,cloudOffset;
uniform sampler2D clouds;
vec3 horizon(vec3 d){
  vec3 daySky=vec3(.57,.72,.86);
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
vec3 skyColor(vec3 d, vec2 uv, vec3 airHorizon){
  float elevation=clamp(d.y,0.,1.);
  vec2 starUV=uv;
  uv.x+=cloudOffset;
  vec3 baked=texture2D(clouds,uv).rgb;
  float bank=.72;
  if(cloudDetail>.5) bank=texture2D(clouds,vec2(uv.x+.31,.085+uv.y*.65)).r;
  // Keep the large banks registered to the reflection atlas. Break up their
  // silhouettes with two smaller, azimuth-periodic samples of the same deck.
  float detail=0.;
  if(cloudDetail>1.5){
    vec3 billow=texture2D(clouds,vec2(uv.x*4.+.31,.04+uv.y*3.)).rgb;
    vec3 tuft=texture2D(clouds,vec2(uv.x*11.+.19,.07+uv.y*8.)).rgb;
    detail=(.16*(billow.r-.5)+.12*(billow.b-.3))*(1.-smoothstep(.19,.31,uv.y))
          +.08*(tuft.r-.5)*(1.-smoothstep(.075,.115,uv.y));
  }
  float density=baked.r+detail*(1.-overcast);
  float cloud=smoothstep(.46-cover*.55,1.12-cover*.31,density)*mix(.84,1.,cover)*mix(.70+.30*bank,1.,overcast);
  // Thinner upper cloud still transmits the blue zenith during a clear sunset.
  cloud*=1.-.32*dusk*(1.-overcast)*smoothstep(.10,.36,elevation);
  float veil=overcast*.87;
  float sunCos=max(0.,dot(d,sunDir)), moonCos=max(0.,dot(d,moonDir));
  vec3 air=skyAir(airHorizon,elevation);
  air+=day*pow(sunCos,24.)*mix(vec3(.12,.12,.08),vec3(.55,.21,.005),dusk)*(1.-veil);
  vec3 under=mix(vec3(.065,.092,.15),mix(vec3(.44,.52,.63),vec3(.40,.32,.40),dusk),day);
  vec3 lit=mix(vec3(.29,.36,.48),mix(vec3(1.,.94,.85),vec3(1.,.66,.38),dusk),day);
  float light=clamp(mix(baked.b,baked.g,dusk)/max(.025,baked.r),0.,1.)*smoothstep(.05,.25,baked.r);
  vec3 cloudColor=mix(under,lit,pow(clamp(light+detail*.69,0.,1.),.78));
  // Forward scattering lights the thinner rim. Use the same baked density as the reflections.
  float fringe=baked.r*(1.-baked.r)*4.;
  cloudColor+=day*(1.-veil)*fringe*(.22+.78*light)*(.025+.26*pow(sunCos,24.))*mix(vec3(1.,.92,.76),vec3(1.,.66,.35),dusk);
  float lunarRim=pow(moonCos,6.)*(1.-day)*(1.-veil);
  cloudColor+=lunarRim*(.10+.26*fringe)*vec3(.50,.66,.88);
  cloudColor=mix(airHorizon,cloudColor,smoothstep(.005,.24,elevation)*.76+.24);
  float moonWindow=pow(moonCos,32.)*(1.-day)*(1.-cover);
  cloud*=1.-.85*moonWindow;
  vec3 sky=mix(air,cloudColor,cloud);
  // A second, lower shelf closes the clear patches when a front moves in.
  float shelf=baked.r;
  float front=smoothstep(.05,.15,overcast);
  if(front>0.) shelf=mix(shelf,texture2D(clouds,vec2(uv.x+.39,uv.y*.73+.04)).r,front);
  float breakLight=clamp(.29+.34*(1.-shelf)+.19*light-.12*baked.r,0.,1.);
  vec3 deck=mix(vec3(.065,.083,.11),vec3(.39,.43,.48),breakLight*(.30+.70*day));
  sky=mix(sky,deck,min(1.,veil*(1.02+.13*shelf)));
  sky=mix(airHorizon,sky,smoothstep(0.,.052+.05*overcast,elevation));
  {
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
    float openSun=1.-smoothstep(.20,.80,cloud);
    sky+=day*(1.-veil)*(vec3(1.25,1.05,.68)*disc*openSun
                        +vec3(1.,.81,.49)*pow(sunCos,160.)*.55*(1.-.65*cloud));
    sky+=trans*vec3(.99,.96,.85)*(moon*faceLight+pow(moonCos,160.)*.13)*(1.-day);
    if(day<1.){
    vec2 cell=starUV*vec2(900.,245.);
    float seed=fract(sin(dot(floor(cell),vec2(12.9898,78.233)))*43758.54);
    float star=(1.-smoothstep(.04,.26,length(fract(cell)-.5)))*step(.967,seed);
    float magnitude=fract(seed*147.32);
    vec3 tint=mix(vec3(.76,.85,1.),vec3(1.,.88,.72),fract(seed*382.49));
    sky+=tint*(.20+.80*magnitude*magnitude)*star*(1.-moon)*(1.-day)*(1.-cloud)*(1.-veil)*smoothstep(.0,.18,elevation)*.70;
    }
  }
  return sky;
}`;

export interface EnvironmentOptions {
  readonly initial: EnvironmentState;
}
export interface MarineEnvironment extends EnvironmentSystem {
  readonly optics: MarineOptics;
  readonly key: DirectionalLight;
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
      .setFloat('cloudOffset', (time * 0.000035) % 1);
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
  let env = options.initial;
  function illuminate() {
    optics.atHour(env.timeOfDayHours);
    const { day, dusk, sun, moon } = optics;
    const storm = climate.weather.overcast;
    Vector3.LerpToRef(moon, sun, day, light);
    light.normalize();
    light.scaleToRef(-1, key.direction);
    key.diffuse.set(0.58 + 0.42 * day, 0.72 + 0.26 * day - 0.34 * dusk, 1 - 0.1 * day - 0.51 * dusk);
    key.intensity = (0.37 + 1.68 * day) * (1 - 0.81 * storm);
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
    key,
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
      env = next;
      climate.set(next, immediate);
      illuminate();
    },
    update(ctx) {
      climate.advance(ctx.timeSec);
      illuminate();
      optics.bind(material, ctx.timeSec);
    },
    setQuality(quality) {
      material.setFloat('cloudDetail', quality === 'high' ? 2 : quality === 'medium' ? 1 : 0);
    },
    dispose() {
      dome.dispose();
      material.dispose();
      cloudMap.dispose();
      hemi.dispose();
      key.dispose();
    },
  };
}
