import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import type { Effect } from '@babylonjs/core/Materials/effect';
import type { EffectWrapper } from '@babylonjs/core/Materials/effectRenderer';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Scene } from '@babylonjs/core/scene';
import { clamp, smooth, type EnvironmentState, type EnvironmentSystem, type QualityPreset } from '@aos/contracts';
import sky from '@shared/data/ocean/sky.json';
import { CloudLayer } from './cloudLayer';
import { CloudShadows } from './cloudShadow';
import { daylight, lampBrightness } from './daylight';
import { filmGrade, filmGradeGLSL, gradeMaterials, setGradeQuality } from './filmGrade';
import { strikeAt, type Strike } from './lightning';
import type { SkyPlace } from './skyCharacter';
import { SkyPalette } from './skyPalette';
import { moonRisen, whiteLight } from './whiteLight';
import { horizonGLSL, mirrorFragment, skyGLSL, skyUniforms, skyViewSamplers, skyViewUniforms } from './skyShader';
import { createLightningBolt } from './lightningBolt';
import { createStarField, Firmament, galaxyHeart, galaxyPole } from './starField';
import { MarineClimate } from './weather';
import type { CelestialClock, CelestialState, meteorAt } from './celestial';

/** Width of the mirrored sky, and the frames between two paintings of it. */
const MIRROR = 256;
const SYNODIC_DAYS = 29.530588;

interface SolarPosition {
  hour: number;
  x: number;
  y: number;
  z: number;
}
/** The ship on the chart, the globe and the shared clock. */
export type EnvironmentPlace = SkyPlace & { readonly lat: number; readonly lon: number; readonly localNorth?: number };
export interface EnvironmentOptions {
  readonly sun?: SolarPosition;
  readonly initial: EnvironmentState;
  readonly onError?: (error: Error) => void;
}
export interface MarineEnvironment extends EnvironmentSystem {
  readonly optics: MarineOptics;
  readonly dome: ReturnType<typeof CreateSphere>;
  readonly key: DirectionalLight;
  readonly lampLevel: number;
  /** Colour of foam, spray and smoke in this light, graded. */
  readonly whiteLight: Vector3;
  setHour(hour: number): void;
  setSun(position: SolarPosition): void;
  /** Tell the sky where the ship is and the shared time, each frame: clouds, stars and moon follow. */
  setPlace(place: EnvironmentPlace): void;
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
  readonly clouds: CloudLayer;
  readonly palette = new SkyPalette();
  /** Where the clouds shade the sea and the land this frame; the sea updates it. */
  readonly cloudShadows = new CloudShadows();
  /** The clouds from above round the ship (skyBake.ts): every cloud shadow reads it. */
  readonly cloudShadowMap: BaseTexture;
  /** The finished sky wrapped on an octahedron, for the water to mirror. */
  readonly skyMirror: BaseTexture;
  readonly sun = new Vector3();
  readonly moon = new Vector3();
  readonly rainHaze = new Vector3();
  catalogueCount = 0;
  celestialError: Error | null = null;
  celestial: CelestialState | null = null;
  moonFraction = 1;
  private celestialClock: CelestialClock | undefined;
  private meteorAt: typeof meteorAt | undefined;
  private celestialLoading = false;
  private disposed = false;
  private readonly moonLight = new Vector3();
  private moonRadius = 0.0232;
  private readonly meteorHead = new Vector3();
  private readonly meteorTail = new Vector3();
  private meteorBrightness = 0;
  day = 1;
  dusk = 0;
  /** How far the eye sees, after the morning mist. */
  visibilityM = 1;
  /** The lightning as it is drawn: none under reduced motion. */
  strike: Strike = strikeAt(0, 0);
  /** The same lightning for the ear, drawn or not. */
  thunderbolt: Strike = this.strike;
  /** Colour of foam, spray and smoke in this light (whiteLight.ts), before the grade and after it. */
  readonly white = new Vector3();
  readonly whiteSeen = new Vector3();
  private readonly firmament = new Firmament();
  private readonly mirror: ReturnType<CloudLayer['bake']['target']>;
  private readonly mirrorBrush: EffectWrapper;
  private readonly shadowShift = new Vector2();
  private readonly skyShift = new Vector4();
  private readonly flash = new Vector4();
  private readonly mood = new Vector3();
  private readonly pole = new Vector3();
  private readonly heart = new Vector3();
  private readonly moonFace = new Vector2(0, 1);
  private place: EnvironmentPlace | undefined;
  private frames = 0;
  private mirrorEvery;
  private reflected = false;
  private readonly afterRender;
  private hour = 12;

  constructor(
    private readonly scene: Scene,
    initial: EnvironmentState,
    quality: QualityPreset = 'medium',
    private readonly onError: (error: Error) => void = (error) => console.error(error),
  ) {
    this.climate = new MarineClimate(initial);
    this.clouds = new CloudLayer(scene, quality);
    const { clouds } = this;
    const { bake } = clouds;
    this.cloudShadowMap = bake.shadow;
    this.mirror = bake.target('mirrored sky', MIRROR, MIRROR, true);
    this.skyMirror = this.mirror.texture;
    this.mirrorBrush = bake.wrapper(
      'mirrored sky',
      mirrorFragment,
      [...skyUniforms, ...skyViewUniforms],
      '',
      skyViewSamplers,
    );
    this.mirrorEvery = sky.bake[quality].mirrorEvery;
    // Off-screen painting waits for the end of the frame, one job at a time. At its start the GPU would
    // begin early and then sit idle until the CPU has prepared the scene.
    // A still capture waits for four equal frames in a row (capture.ts), so no job may come round sooner.
    this.afterRender = scene.onAfterRenderObservable.add(() => {
      if (++this.frames % (this.strike.glow > 0 ? 6 : this.mirrorEvery) === 0) this.reflect();
      else clouds.paintNext();
    });
    this.atHour(initial.timeOfDayHours);
  }
  get pendingCelestial(): boolean {
    return !!this.place && !this.celestial;
  }
  reportCelestialError(error: Error): void {
    this.celestialError = error;
    this.onError(error);
  }
  setPlace(place: EnvironmentPlace): void {
    if (!this.celestialLoading) {
      this.celestialLoading = true;
      void import('./celestial')
        .then((module) => {
          if (this.disposed) return;
          this.celestialClock = new module.CelestialClock();
          this.meteorAt = module.meteorAt;
        })
        .catch((error: unknown) => {
          if (!this.disposed)
            this.reportCelestialError(
              new Error('The night sky could not load. Reload to try again.', { cause: error }),
            );
        });
    }
    this.place = place;
    this.clouds.setPlace(place);
  }
  setQuality(quality: QualityPreset): void {
    this.mirrorEvery = sky.bake[quality].mirrorEvery;
    this.clouds.setQuality(quality);
  }
  atHour(hour: number, position?: SolarPosition) {
    this.hour = hour;
    if (position) this.sun.set(position.x, position.y, position.z);
    else solarDirection(hour, this.sun);
    if (this.place && this.celestialClock) {
      const p = this.place;
      const before = this.celestial?.observer;
      if (
        !before ||
        Math.abs(p.utcMs - before.utcMs) >= 1000 ||
        Math.abs(p.lat - before.lat) > 0.001 ||
        Math.abs(p.lon - before.lon) > 0.001 ||
        (p.localNorth ?? 0) !== before.localNorth
      ) {
        this.celestial = this.celestialClock.at({
          utcMs: p.utcMs,
          lat: p.lat,
          lon: p.lon,
          localNorth: p.localNorth ?? 0,
        });
      }
      const state = this.celestial!;
      this.moon.set(state.moon.x, state.moon.y, state.moon.z);
      this.moonLight.set(state.moonLight.x, state.moonLight.y, state.moonLight.z);
      this.moonFraction = state.moonFraction;
      this.moonRadius = state.moonRadius;
    } else if (this.place) {
      this.moon.set(0, -1, 0);
      this.moonFraction = 0;
    } else {
      const lunar = ((hour - 23) * Math.PI) / 12;
      this.moon.set(-0.86 * Math.cos(lunar), 0.105 + 0.55 * Math.sin(lunar), -0.64).normalize();
    }
    this.day = daylight(this.sun.y);
    this.rainHaze.set(0.075 + 0.2 * this.day, 0.098 + 0.225 * this.day, 0.128 + 0.23 * this.day);
    this.dusk = (1 - smooth((this.sun.y - 0.015) / 0.48)) * this.day;
  }
  /** Move the sky on to scene time `time`: once a frame, by whichever of the sky and the sea asks first. */
  advance(time: number, still = false): void {
    const { climate, clouds, palette, day } = this;
    const { weather } = climate;
    clouds.advance(time, this.hour, climate, this, still);
    const { haze, mist, ember } = clouds.character;
    palette.update(this.sun.y, day, weather.overcast, haze, ember, this.sun.x > 0, this.rainHaze);
    this.visibilityM = weather.visibilityM * (1 - 0.72 * mist);
    // The clouds hold their clock under reduced motion; the storm goes on.
    this.thunderbolt = strikeAt(still && this.place ? this.place.utcMs / 1000 : clouds.clock, weather.precipitation);
    this.strike = still ? strikeAt(0, 0) : this.thunderbolt;
    const { glow, bearing } = this.strike;
    this.flash.set(Math.sin(bearing) * 0.98, 0.2, Math.cos(bearing) * 0.98, glow);
    // The whole horizon, and with it the sea's reflection, brightens for a moment.
    palette.low.addInPlaceFromFloats(0.13 * glow, 0.15 * glow, 0.2 * glow);
    palette.sun.addInPlaceFromFloats(0.1 * glow, 0.12 * glow, 0.17 * glow);

    const days = clouds.clock / 86_400;
    // The new moon would leave the sea black: it never wanes past the half.
    const age = (((days - 5.76) / SYNODIC_DAYS) % 1) * 2 * Math.PI;
    const phase = 0.5 * (1 + Math.cos(age)) * 1.35 * Math.sign(Math.sin(age));
    this.moonFace.set(Math.sin(phase), Math.cos(phase));
    const moonlight =
      (this.celestial ? Math.pow(this.moonFraction, 1.8) : 0.45 + 0.55 * Math.cos(phase / 2)) *
      (1 - 0.7 * weather.overcast);
    this.mood.set(mist, moonlight, time % 3600);
    whiteLight(day, this.dusk, weather.overcast, palette.low, moonlight * moonRisen(this.moon.y), this.white);
    this.whiteSeen.fromArray(filmGrade(this.white.asArray()));
    if (this.celestial) this.firmament.setRotation(this.celestial.rotation);
    else this.firmament.turn(clouds.clock, 40, 12);
    const meteor =
      this.celestial && this.place && !still && day < 0.99 ? this.meteorAt?.(this.celestial, this.place.utcMs) : null;
    this.meteorBrightness = meteor?.brightness ?? 0;
    if (meteor) {
      this.meteorHead.set(meteor.head.x, meteor.head.y, meteor.head.z);
      this.meteorTail.set(meteor.tail.x, meteor.tail.y, meteor.tail.z);
    }
    this.firmament.look(galaxyPole, this.pole);
    this.firmament.look(galaxyHeart, this.heart);
    const s = clouds.shift;
    this.skyShift.set(s.x, s.y, s.z, s.w);
    this.shadowShift.set(clouds.shadowShift.x, clouds.shadowShift.y);
    this.cloudShadows.fade = clouds.shadowFade;
    if (!this.reflected || clouds.repainted) this.reflect();
  }
  /** Bind the uniforms of horizonGLSL. */
  bind(m: ShaderMaterial | Effect) {
    const { palette } = this;
    m.setVector3('sunDir', this.sun);
    m.setVector3('moonDir', this.moon);
    m.setFloat('moonFraction', this.moonFraction);
    m.setVector3('rainHaze', this.rainHaze);
    m.setVector3('airLow', palette.low);
    m.setVector3('airSun', palette.sun);
    m.setVector3('airMid', palette.mid);
    m.setVector3('airHigh', palette.high);
    m.setVector2('cloudShift', this.shadowShift);
    m.setFloat('day', this.day);
    m.setFloat('dusk', this.dusk);
    m.setFloat('overcast', this.climate.weather.overcast);
  }
  /** Bind everything skyGLSL reads. */
  bindSky(m: ShaderMaterial | Effect) {
    this.bind(m);
    const { palette, clouds } = this;
    const { bake } = clouds;
    m.setVector4('skyShift', this.skyShift);
    m.setVector4('flash', this.flash);
    m.setVector3('cloudLit', palette.lit);
    m.setVector3('cloudShade', palette.shade);
    m.setVector3('airGlow', palette.glow);
    m.setVector3('skyMood', this.mood);
    m.setVector3('galaxyPole', this.pole);
    m.setVector3('galaxyHeart', this.heart);
    m.setVector2('moonFace', this.moonFace);
    m.setFloat('moonRadius', this.moonRadius);
    m.setVector3('moonLight', this.moonLight);
    m.setFloat('celestialEnabled', this.celestial ? 1 : 0);
    m.setVector3('meteorHead', this.meteorHead);
    m.setVector3('meteorTail', this.meteorTail);
    m.setFloat('meteorBrightness', this.meteorBrightness);
    m.setFloat('skyBlend', bake.progress);
    m.setTexture('skyFrom', bake.from);
    m.setTexture('skyTo', bake.to);
    m.setTexture('plates', bake.plates);
  }
  /** Bind the turn of the stars. */
  bindStars(m: ShaderMaterial) {
    const { east, up, north } = this.firmament;
    m.setVector3('starEast', east).setVector3('starUp', up).setVector3('starNorth', north);
  }
  private reflect() {
    if (!this.mirrorBrush.effect.isReady()) return;
    this.reflected = true;
    this.clouds.bake.draw(this.mirrorBrush, this.mirror.wrapper, () => this.bindSky(this.mirrorBrush.effect));
  }
  dispose() {
    this.disposed = true;
    this.scene.onAfterRenderObservable.remove(this.afterRender);
    this.mirror.texture.dispose();
    this.mirrorBrush.dispose();
    this.clouds.dispose();
  }
}

export function createEnvironment(scene: Scene, options: EnvironmentOptions): MarineEnvironment {
  gradeMaterials();
  const optics = new MarineOptics(scene, options.initial, 'medium', options.onError);
  const { climate, palette } = optics;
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
    ${horizonGLSL}
    varying vec3 ray,airHorizon;
    void main(){ray=position;airHorizon=horizon(position);
    gl_Position=worldViewProjection*vec4(position,1.);}`,
      fragmentSource: `precision highp float; varying vec3 ray,airHorizon;
    #define SKY_LIGHTS
    ${skyGLSL}
    ${filmGradeGLSL}
    void main(){
      vec3 color=filmGrade(skyColor(normalize(ray),airHorizon));
      // Half a step of noise keeps the long gradients of dusk free of bands.
      color+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
      gl_FragColor=vec4(color,1.);}`,
    },
    {
      attributes: ['position'],
      uniforms: ['worldViewProjection', ...skyUniforms, ...skyViewUniforms],
      samplers: skyViewSamplers,
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  dome.material = material;
  const stars = createStarField(scene, skyGLSL, [...skyUniforms, ...skyViewUniforms], skyViewSamplers, (error) =>
    optics.reportCelestialError(error),
  );
  const bolt = createLightningBolt(scene);
  const pixel = new Vector2();
  scene.fogMode = Scene.FOGMODE_EXP2;
  let env = { ...options.initial };
  let solar = options.sun;
  function illuminate() {
    const { day, dusk, sun, moon, strike } = optics;
    const storm = climate.weather.overcast;
    Vector3.LerpToRef(moon, sun, day, light);
    // Keep twilight fill above the waterline while the two discs cross the horizon.
    light.y = Math.max(0.035, light.y);
    light.normalize();
    light.scaleToRef(-1, key.direction);
    key.diffuse.set(0.58 + 0.45 * day, 0.72 + 0.27 * day - 0.32 * dusk, 1 - 0.09 * day - 0.55 * dusk);
    const direct = clamp((sun.y + 0.04) / 0.16, 0, 1);
    const moonlight = clamp((moon.y + 0.04) / 0.24, 0, 1) * Math.pow(optics.moonFraction, 1.8);
    key.intensity =
      (0.12 + 0.34 * (1 - day) * moonlight + 2.2 * day * (0.32 + 0.68 * direct)) * (1 - 0.84 * storm) +
      0.9 * strike.glow;
    // Blue sky light in the shade of a bright noon; at dusk the sky itself is warm.
    hemi.diffuse.set(0.62 + 0.2 * day + 0.2 * dusk, 0.73 + 0.17 * day - 0.12 * dusk, 0.95 + 0.05 * day - 0.4 * dusk);
    hemi.groundColor.set(0.13 + 0.07 * dusk, 0.2 - 0.02 * dusk, 0.24 - 0.05 * dusk);
    // Under a storm deck the hull and canvas must sit in the gloom, not in daylight.
    hemi.intensity = (0.22 + 0.52 * day) * (1 - 0.46 * storm) * (1 - 0.1 * dusk) + 0.5 * strike.glow;
    scene.fogDensity = 1.53 / optics.visibilityM;
    const { low, sun: warm } = palette;
    const lean = 0.22;
    scene.fogColor.set(
      low.x + (warm.x - low.x) * lean,
      low.y + (warm.y - low.y) * lean,
      low.z + (warm.z - low.z) * lean,
    );
    // Seen in the hairline between the sea and the sky, both graded.
    const [r, g, b] = filmGrade(scene.fogColor.asArray());
    scene.clearColor.set(r!, g!, b!, 1);
  }
  const follow = (time: number, still: boolean) => {
    optics.atHour(env.timeOfDayHours, solar);
    optics.advance(time, still);
    illuminate();
  };
  optics.atHour(env.timeOfDayHours, solar);
  optics.advance(0);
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
    setPlace: (place) => optics.setPlace(place),
    // Publish a sample of an ongoing climate transition without restarting the waves.
    setMeanWeather({ wind, seaState }) {
      env.wind = wind;
      env.seaState = seaState;
    },
    get lampLevel() {
      return lampBrightness(optics.sun.y, climate.weather.overcast);
    },
    get whiteLight() {
      return optics.whiteSeen;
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
      optics.atHour(env.timeOfDayHours, solar);
      illuminate();
    },
    update(ctx) {
      climate.advance(ctx.timeSec);
      follow(ctx.timeSec, !!ctx.reducedMotion);
      optics.bindSky(material);
      stars.setState(optics.celestial);
      optics.catalogueCount = stars.catalogueCount;
      stars.mesh.setEnabled(
        !optics.pendingCelestial &&
          stars.ready &&
          optics.day < 0.9 &&
          climate.weather.overcast < 0.75 &&
          optics.clouds.bake.shown,
      );
      if (stars.mesh.isEnabled()) {
        const engine = scene.getEngine();
        pixel.set(1.6 / engine.getRenderWidth(), 1.6 / engine.getRenderHeight());
        optics.bindSky(stars.material);
        optics.bindStars(stars.material);
        stars.material.setVector2('pixel', pixel).setFloat('twinkle', ctx.reducedMotion ? 0 : 1);
      }
      bolt.update(optics.strike, ctx.focus);
    },
    setQuality(quality) {
      optics.setQuality(quality);
      material.setDefine('FILM_LITE', quality !== 'high');
      setGradeQuality(scene, quality);
    },
    dispose() {
      dome.dispose();
      material.dispose();
      stars.mesh.dispose(false, true);
      bolt.dispose();
      optics.dispose();
      hemi.dispose();
      key.dispose();
    },
  };
}
