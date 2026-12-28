import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { PhaseAtlas } from './dispersion';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  sailingWind,
  type EnvironmentSystem,
  type FrameContext,
  type OceanSystem,
  type ShoreInfo,
  type QualityPreset,
  type Vec2,
  type WakeSource,
  type WindAssistMode,
  type WorldQuery,
} from '@aos/contracts';
import chopUrl from '../art/wind-chop.webp?url';
import packetUrl from '../art/wind-packets.webp?url';
import seabedUrl from '../art/seabed.webp?url';
import foamUrl from '../art/foam.webp?url';
import detailUrl from '../art/water-detail.png?url';
import { buildGrid, gridEdge, gridMaxEdge } from './grid';
import { createParticles } from './particles';
import { sampleShore } from './shore';
import { courseLook, courseSkipM, type CourseLight } from './courseLight';
import { MarineOptics } from './sky';
import { skyUniforms } from './skyShader';
import { createWindAssist } from './windAssist';
import { crestSpray, bowQuads, spumeStrength, SurfaceWind, windBudget } from './windVisuals';
import {
  bowImpact,
  bowRise,
  entrySpray,
  surfRadiansPerSecond,
  sprayStrength,
  wakeStrength,
  waterline,
} from './wakeGeometry';
import { surfaceUniforms } from './surfaceEffects';
import type { SurfacePulses } from './surfacePulses';
import { burstSites, createBowSplash, createShoreBursts } from './splash';
import { surf, surfHeight, surfReachM } from './surf';
import { WakeField } from './wake';
import { waterVertex, waterFragment } from './waterShader';
import { faceStrength, seaLook } from './seaLook';
import { createSeaTone, seaTone, seaUnderSky } from './seaTone';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { createShipLight } from './shipLight';
import { createWorldCopy } from './worldCopy';

/** Bow droplets are smaller than a pixel beyond this, and each ship's cost a draw and four wave samples. */
const dropsM = 400;

const pulseHz = courseLook.pulseMs / courseLook.pulseM;

export interface OceanOptions {
  readonly environment: EnvironmentSystem;
  readonly pulses?: SurfacePulses;
  /** Keep the ordinary water program until a nearby encounter loads. */
  readonly deferSurge?: boolean;
}
export interface LabOcean extends OceanSystem {
  readonly surface: Mesh;
  /** Player's current wave entry for the bow wash sound, from zero to one. */
  readonly bowImpact: number;
  /** The surface currently drawing while another preset's shader may still be linking. */
  readonly activeQuality: QualityPreset;
  /** Still water mirrors the frame drawn so far, so the player's ship must wait until the land and sky are in it. */
  readonly mirrorsWorld: boolean;
  /** Resolves on the first frame with the sea shader and its textures bound. */
  readonly firstDraw: Promise<void>;
  setSurge(enabled: boolean): void;
  /** Lay the captain's course on the water (courseLight.ts), or take it up. Kept until the next call. */
  setCourse(course: CourseLight | null): void;
  setFocusShip(root: TransformNode, key: DirectionalLight): void;
  update(ctx: FrameContext, player?: WakeSource): void;
  advance(timeSec: number, focus: Vec2): void;
  resetWakes(): void;
  /** Read-only wake history of one source (or all) at lab time t, for the lab's verification hook. */
  wakeStats(timeSec: number, source?: WakeSource): { samples: number; oldestAgeSec: number | null };
  setFallbackShore(query: WorldQuery): void;
  /** Where on the real map the water is, for the colour of the sea there. */
  setSeaPlace(latDeg: number, lonDeg: number): void;
}

function defineQuality(material: ShaderMaterial, quality: QualityPreset) {
  material
    .setDefine('WATER_LOW', quality === 'low')
    .setDefine('WATER_HIGH', quality === 'high')
    .setDefine('WATER_MEDIUM', quality === 'medium');
}

export function createOcean(scene: Scene, { environment: env, pulses, deferSurge }: OceanOptions): LabOcean {
  const shared = 'optics' in env && env.optics instanceof MarineOptics ? env.optics : undefined;
  const optics = shared ?? new MarineOptics(scene, env.environment);
  const climate = optics.climate,
    waves = climate.waves;
  const water = new Mesh('Gerstner ocean', scene);
  water.isPickable = false;
  water.alwaysSelectAsActiveMesh = true;
  const material = new ShaderMaterial(
    'sea surface',
    scene,
    { vertexSource: waterVertex, fragmentSource: waterFragment },
    {
      attributes: ['position'],
      uniforms: [
        'viewProjection',
        'cameraPosition',
        'shipLightMatrix',
        ...surfaceUniforms,
        ...skyUniforms,
        'windTo',
        'windPivot',
        'patchOffset',
        'packetDrift',
        'shortDrift',
        'chopDrift',
        'rippleDrift',
        'laceDrift',
        'patchContrast',
        'spumeStrength',
        'seaLook',
        'seaFaces',
        'farSwellK',
        'farSwellA',
        'farSwellGroup',
        'seaDeep',
        'seaLit',
        'seaGlow',
        'surfGlass',
        'whiteLight',
        'cloudShadow',
        'cloudEdge',
        'wakeBounds',
        'wakeActive',
        'courseLine',
        'courseShape',
        'lampCount',
        'lampBounds',
        'lampX',
        'lampZ',
        'bowPose',
        'bowDimensions',
        'bowAttitude',
        'hullPoses',
        'hullSizes',
        'hullAttitudes',
        'visibility',
        'surfPhase',
        'surfState',
        'rainAmount',
        'openBreaking',
        'airStrength',
        ...(pulses ? ['fronts', 'immersed', 'armShadow'] : []),
      ],
      samplers: [
        'phaseMap',
        'shoreMap',
        'detailMap',
        'foamMap',
        'seabedMap',
        'wakeMap',
        'skyMirror',
        'cloudShadowMap',
        'packetMap',
        'chopMap',
        'shipDepth',
        'shipMirror',
        'worldMap',
      ],
    },
  );
  let surge = !!pulses && !deferSurge;
  const displaced = pulses?.over(waves);
  if (pulses) {
    if (surge) material.setDefine('LOCAL_SURGE', true);
    material.onBindObservable.add(() => {
      if (!surge) return;
      material
        .getEffect()
        .setFloatArray4('fronts', pulses.fronts)
        .setFloatArray4('armShadow', pulses.arms)
        .setFloat4('immersed', pulses.body[0]!, pulses.body[1]!, pulses.body[2]!, pulses.body[3]!);
    });
  }
  water.material = material;
  let hasDrawn = false;
  const firstDraw = new Promise<void>((resolve, reject) => {
    material.onError = (_effect, errors) => reject(new Error(errors));
    material.onBindObservable.addOnce(() => {
      hasDrawn = true;
      material.onError = null;
      resolve();
    });
  });
  material.backFaceCulling = false;
  const detail = new Texture(detailUrl, scene);
  const chop = new Texture(chopUrl, scene);
  material.setTexture('chopMap', chop);
  const packets = new Texture(packetUrl, scene);
  packets.anisotropicFilteringLevel = 2;
  material
    .setTexture('packetMap', packets)
    .setTexture('skyMirror', optics.skyMirror)
    .setTexture('cloudShadowMap', optics.cloudShadowMap);
  const foam = new Texture(foamUrl, scene);
  foam.anisotropicFilteringLevel = 1;
  material.setTexture('foamMap', foam);
  const seabed = new Texture(seabedUrl, scene);
  seabed.anisotropicFilteringLevel = 4;
  material.setTexture('seabedMap', seabed);

  const wakes = new WakeField(scene);
  const rain = createParticles(scene, 'rain');
  const crests = createParticles(scene, 'crest');
  const bowSplash = createBowSplash(scene, foam);
  const shoreBursts = createShoreBursts(scene, foam);
  crests.mat.setTexture('foamMap', foam);
  const assist = createWindAssist(scene);
  let assistMode: WindAssistMode = 'off';
  const wind = new SurfaceWind();
  const surfaces = [material, crests.mat];
  const spray: {
    source: WakeSource;
    drops: ReturnType<typeof createParticles>;
    stern: { x: number; y: number; z: number };
  }[] = [];
  material.setTexture('detailMap', detail).setTexture('wakeMap', wakes.texture);
  material.onBindObservable.add(() => {
    material
      .getEffect()
      .setFloatArray4('hullPoses', wakes.poses)
      .setFloatArray4('hullSizes', wakes.sizes)
      .setFloatArray4('hullAttitudes', wakes.attitudes)
      .setMatrices('farSwellK', waves.farSwellK)
      .setFloatArray4('farSwellA', waves.farSwellA)
      .setVector2('farSwellGroup', waves.farSwellGroup)
      .setFloatArray4('lampX', wakes.lampX)
      .setFloatArray4('lampZ', wakes.lampZ);
  });
  const region = { x: 1e8, y: 1e8, z: 1, w: 1 },
    centre = { x: 0, y: 0 };
  const zeroPhase = RawTexture.CreateRGBATexture(
    new Float32Array(12),
    1,
    3,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT,
  );
  const phaseBounds = { ...region };
  let phaseTexture: RawTexture | undefined;
  for (const mat of surfaces) {
    mat.onBindObservable.add(() => {
      const fx = mat.getEffect();
      fx.setFloatArray4('waveK', waves.shaderK).setFloatArray3('waveA', waves.shaderA);
    });
    mat
      .setTexture('phaseMap', zeroPhase)
      .setVector4('phaseBounds', phaseBounds)
      .setTexture('shoreMap', wakes.texture)
      .setVector4('shoreBounds', region);
  }
  let fallback: ReturnType<typeof sampleShore> | undefined;
  let lastSurfTime: number | undefined;
  let surfPhase = 0;
  let coastal = false;
  // Whether the live program carries the breakers. Out of reach of a coast the sea does without them.
  let surfing = false;
  // Crests passed, tallest breaker, drawing range (surf.ts).
  const surfState = { x: 0, y: 0, z: 0 };
  const bowPose = { x: 0, y: 0, z: 0, w: 1 },
    bowAttitude = { x: 0, y: 0, z: 0, w: 0 },
    bowDimensions = { x: 1, y: 1, z: 0 };
  const look = { x: 0, y: 0 };
  const courseLine = { x: 0, y: 0, z: 0, w: 1 },
    courseShape = { x: 1, y: 1, z: 0, w: 0 };
  let course: CourseLight | null = null;
  let impact = 0;
  let stemTime = -Infinity;
  let stemHeight = 0;
  let spraySerial = waves.resetSerial;
  let quality: QualityPreset = 'medium';
  let coast: ShoreInfo['reflectionMeshes'];
  let shipLight: ReturnType<typeof createShipLight> | undefined;
  let focusShip: { root: TransformNode; key: DirectionalLight } | undefined;
  function updateShipLight() {
    shipLight?.dispose();
    shipLight = quality === 'high' && focusShip ? createShipLight(focusShip.root, focusShip.key, material) : undefined;
    if (coast) shipLight?.setCoast(coast);
  }
  // The mirrored shore and the swells carried on to the horizon run on every preset. Medium and Low leave them
  // out because integrated graphics lose frames to them (docs/rendering-measurements.md).
  const worldMirror = { low: false, medium: false, high: true };
  const farSwell = { low: false, medium: false, high: true };
  // Babylon keys each effect by the exact order of its defines. Reapply them
  // together for both the live water and its off-screen compiler.
  function program(mat: ShaderMaterial, q: QualityPreset, local: boolean, coast: boolean) {
    if (pulses) mat.setDefine('LOCAL_SURGE', local);
    mat.setDefine('SURF', coast);
    mat.setDefine('WORLD_MIRROR', coast && worldMirror[q]);
    mat.setDefine('SHIP_LIGHT', q === 'high' && !!focusShip);
    mat.setDefine('FAR_SWELL', farSwell[q]);
    defineQuality(mat, q);
  }
  // Taken once the sky is in: the player's ship is drawn after it, or she would hide the town behind her sails.
  const worldCopy = createWorldCopy(scene);
  const dome = scene.getMeshByName('atmosphere') as Mesh | null;
  const mirrorsWorld = () => surfing && worldMirror[quality];
  const afterSky = dome?.onAfterRenderObservable.add(() => {
    if (mirrorsWorld()) worldCopy.take();
  });
  water.onBeforeRenderObservable.add(() => {
    const world = mirrorsWorld() && worldCopy.take();
    if (world) material.setTexture('worldMap', world);
  });
  function meshQuality(q: QualityPreset) {
    const grid = buildGrid(q),
      data = new VertexData();
    data.positions = grid.positions;
    data.indices = grid.indices;
    data.applyToMesh(water);
    quality = q;
    updateShipLight();
    wakes.setQuality(q);
    program(material, q, surge, surfing);
    for (const mat of surfaces) mat.setFloat('gridEdge', gridEdge(q)).setFloat('gridMaxEdge', gridMaxEdge(q));

    // At chase height a pixel covers several times as much sea along the
    // sightline as across it. Keep transverse ripples and foam edges sharp.
    chop.anisotropicFilteringLevel = q === 'high' ? 4 : q === 'medium' ? 2 : 1;
    detail.anisotropicFilteringLevel = foam.anisotropicFilteringLevel = q === 'high' ? 4 : 1;
  }
  meshQuality(quality);

  // Changing the active material's defines immediately suppresses its draw on
  // parallel shader compilers. Request the same effect on an unbound material
  // first. These handles retain only the programs for presets actually used.
  const variants = new Map<string, ShaderMaterial>();
  let requested: QualityPreset | undefined = quality;
  let requestedSurge = surge;
  let requestedSurf = surfing;
  function request(q: QualityPreset, local: boolean, coast: boolean) {
    if (requested === undefined || (q === requested && local === requestedSurge && coast === requestedSurf)) return;
    requested = q;
    requestedSurge = local;
    requestedSurf = coast;
    if (q === quality && local === surge && coast === surfing) return;
    function commit() {
      if (q !== requested || local !== requestedSurge || coast !== requestedSurf) return;
      surge = local;
      surfing = coast;
      if (q !== quality) meshQuality(q);
      else program(material, q, local, coast);
    }
    if (!hasDrawn) return commit();

    const key = q + (local ? ' surge' : '') + (coast ? ' surf' : '');
    let variant = variants.get(key);
    if (!variant) {
      variant = new ShaderMaterial(
        'sea program ' + key,
        scene,
        material.shaderPath,
        { ...material.options, defines: [] },
        false,
      );
      variants.set(key, variant);
    }
    // Keep define order identical to meshQuality so Babylon reuses this
    // program. Only the live High preset allocates a mirror and shadow map.
    program(variant, q, local, coast);
    if (variant.isReady(water)) return commit();
    variant.getEffect().executeWhenCompiled(commit);
  }
  const place = createSeaTone(),
    tone = createSeaTone();
  const [deep, lit, glow, rainLight] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  /** What shines through a breaking wave. */
  const glass = new Vector3();
  function setSeaPlace(latDeg: number, lonDeg: number) {
    seaTone(latDeg, lonDeg, place);
  }
  // The island fixture's chart stands in for the open Ionian (shared/data/world/weather-regions.json).
  setSeaPlace(38.6, 19.3);
  return {
    surface: water,
    setSeaPlace,
    firstDraw,
    get bowImpact() {
      return impact;
    },
    get mirrorsWorld() {
      return mirrorsWorld();
    },
    get activeQuality() {
      return quality;
    },
    setFocusShip(root, key) {
      focusShip = { root, key };
      updateShipLight();
      if (quality === 'high') program(material, quality, surge, surfing);
    },
    setSurge(enabled) {
      if (!pulses || !requested || enabled === requestedSurge) return;
      if (!enabled) pulses.clear();
      request(requested, enabled, requestedSurf);
    },
    // The ship and wake retain this sampler for the entire voyage.
    sampler:
      deferSurge && displaced
        ? {
            get resetSerial() {
              return waves.resetSerial;
            },
            sample: (x, z, t) => (surge ? displaced : waves).sample(x, z, t),
            heightAt: (x, z, t) => (surge ? displaced.heightAt!(x, z, t) : waves.heightAt(x, z, t)),
          }
        : (displaced ?? waves),
    advance(timeSec, focus) {
      waves.footprint.recenter(quality, focus.x, focus.z);
      climate.advance(timeSec);
      wakes.advance(timeSec);
    },
    resetWakes() {
      stemTime = -Infinity;
      impact = 0;
      wakes.reset();
      for (const { drops } of spray) drops.reset();
    },
    wakeStats(timeSec, source) {
      return wakes.stats(timeSec, source);
    },
    setEnvironment(next) {
      climate.set(next);
    },
    setShore(shore) {
      coast = shore?.reflectionMeshes;
      shipLight?.setCoast(coast ?? []);
      if (fallback && fallback !== shore) {
        fallback.elevationTexture.dispose();
        fallback = undefined;
      }
      const b = shore?.bounds;
      region.x = b?.minX ?? 1e8;
      region.y = b?.minZ ?? 1e8;
      region.z = b ? 1 / (b.maxX - b.minX) : 1;
      region.w = b ? 1 / (b.maxZ - b.minZ) : 1;
      phaseTexture?.dispose();
      phaseTexture = undefined;
      const elevationAt = shore?.elevationAt;
      waves.depthAt =
        b && elevationAt
          ? (x, z) => (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ ? 80 : -elevationAt(x, z))
          : undefined;
      waves.atlas = b && waves.depthAt ? new PhaseAtlas(b, waves.depthAt, undefined, shore?.swellPhases) : undefined;
      const atlas = waves.atlas;
      coastal = !!atlas?.coastal;
      if (requested) request(requested, requestedSurge, coastal);
      shoreBursts.setSites(
        b && coastal && atlas && elevationAt ? burstSites(b, elevationAt, (x, z) => atlas.openAt(x, z)) : [],
        region.x,
        region.y,
      );
      if (waves.atlas) {
        const { data, size } = waves.atlas;
        phaseTexture = RawTexture.CreateRGBATexture(
          data,
          size,
          data.length / (4 * size),
          scene,
          false,
          false,
          Texture.NEAREST_SAMPLINGMODE,
          Constants.TEXTURETYPE_FLOAT,
        );
      }
      for (const mat of surfaces)
        mat
          .setTexture('phaseMap', phaseTexture ?? zeroPhase)
          .setFloat('nodeAligned', shore?.nodeAligned ? 1 : 0)
          .setTexture('shoreMap', shore?.elevationTexture ?? wakes.texture);
    },
    setFallbackShore(query) {
      this.setShore(null);
      fallback = sampleShore(scene, query);
      this.setShore(fallback);
    },
    setChurn(slot, x, z, radiusM, strength) {
      wakes.setChurn(slot, x, z, radiusM, strength);
    },
    addWakeSource(source) {
      const unregister = wakes.add(source);
      const drops = createParticles(scene, 'spray', source);
      const emitter = { source, drops, stern: { x: 0, y: 0, z: 0 } };
      drops.mat.setVector3('stern', emitter.stern).setTexture('foamMap', foam);
      spray.push(emitter);
      return () => {
        const index = spray.indexOf(emitter);
        if (index < 0) return;
        unregister();
        drops.dispose();
        spray.splice(index, 1);
      };
    },
    setCourse(next) {
      course = next;
    },
    setWindAssist(mode) {
      assistMode = mode;
    },
    setQuality(q) {
      request(q, requestedSurge, requestedSurf);
    },
    update(ctx, player) {
      shipLight?.update();
      const w = climate.weather;
      const snapshot = env.environment;
      if (!shared) {
        climate.advance(ctx.timeSec);
        optics.atHour(snapshot.timeOfDayHours);
        optics.advance(ctx.timeSec, !!ctx.reducedMotion);
      }
      optics.bind(material);
      wakes.advance(ctx.timeSec);
      centre.x = ctx.focus.x;
      centre.y = ctx.focus.z;
      const air = ctx.wind ?? sailingWind(snapshot.wind);
      wind.update(air, ctx.timeSec, !!ctx.reducedMotion, assistMode, ctx.focus.x, ctx.focus.z);
      phaseBounds.x = region.x - centre.x;
      phaseBounds.y = region.y - centre.y;
      phaseBounds.z = region.z;
      phaseBounds.w = region.w;
      ctx.camera.getViewMatrix();
      const fp = waves.footprint,
        eye = ctx.camera.globalPosition;
      fp.set(
        quality,
        centre.x,
        centre.y,
        eye.x,
        eye.y,
        eye.z,
        (2 * Math.tan(ctx.camera.fov / 2)) / scene.getEngine().getRenderHeight(),
      );
      for (const mat of surfaces)
        mat.setVector2('gridCentre', centre).setVector2('eyeOffset', fp.eye).setVector4('gridLod', fp.lod);
      const waveSeconds = waves.shaderTime(ctx.timeSec);
      for (const mat of surfaces)
        mat
          .setFloat('slopeHeadroom', waves.slopeHeadroom)
          .setFloat('amplitudeSum', waves.amplitudeSum)
          .setVector2('swellOrigin', waves.swellOrigin)
          .setFloat('waveSeconds', waveSeconds);
      assist.update(ctx, air, assistMode, quality, 1 - optics.day, w, player);

      if (!ctx.reducedMotion || lastSurfTime === undefined) {
        surfPhase = (surfPhase + (ctx.timeSec - (lastSurfTime ?? 0)) * surfRadiansPerSecond) % (2 * Math.PI);
        surfState.x = (surfState.x + (ctx.timeSec - (lastSurfTime ?? 0)) / surf.secondsPerCrest) % surf.crestCycle;
      }
      surfState.y = coastal ? surfHeight(waves.amplitudeSum) : 0;
      surfState.z = coastal ? surfReachM[quality] : 0;
      lastSurfTime = ctx.timeSec;
      bowAttitude.w = wakes.updateContacts(eye.x, eye.z, w.visibilityM, player);
      if (player) {
        const p = player.position(),
          h = player.headingRad();
        bowPose.x = p.x;
        bowPose.y = p.z;
        bowPose.z = Math.sin(h);
        bowPose.w = Math.cos(h);
        bowDimensions.x = player.lengthM;
        bowDimensions.y = player.beamM;
        bowDimensions.z = bowRise(player.speedMs(), player.beamM);
        const pose = player.pose;
        bowAttitude.x = Math.sin(pose?.pitchRad ?? 0);
        bowAttitude.y = Math.sin(pose?.rollRad ?? 0);
        bowAttitude.z = pose?.heaveM ?? 0;
      } else bowDimensions.z = 0;
      material
        .setVector4('bowPose', bowPose)
        .setVector3('bowDimensions', bowDimensions)
        .setVector4('bowAttitude', bowAttitude);
      wakes.paint(ctx.timeSec, ctx.focus.x, ctx.focus.z);
      courseShape.z = course?.strength ?? 0;
      if (course) {
        const { from, mark, reachM } = course;
        const length = Math.max(0.01, Math.hypot(mark.x - from.x, mark.z - from.z)),
          skip = courseSkipM(length, reachM);
        courseShape.x = length - skip;
        courseShape.y = reachM;
        courseShape.w = ctx.reducedMotion ? 0 : (ctx.timeSec % (courseLook.pulseM / courseLook.pulseMs)) * pulseHz;
        courseLine.z = length > 0.01 ? (mark.x - from.x) / length : 0;
        // On the mark itself any way will do, but it has to be a way: the shader passes over the sea beside it.
        courseLine.w = length > 0.01 ? (mark.z - from.z) / length : 1;
        courseLine.x = mark.x - courseLine.z * skip;
        courseLine.y = mark.z - courseLine.w * skip;
      }
      const { breeze, clearAir } = seaLook(optics.day, w.overcast, w.breaking);
      look.x = breeze;
      look.y = clearAir;
      seaUnderSky(place, optics.dusk, w.overcast, tone);
      // One reading of the cloud shadows a frame, anchored on the ship, for the sea and the land.
      const shadows = optics.cloudShadows;
      const sunlit = 0.24 + 0.76 * optics.day;
      shadows.update(centre.x, centre.y, optics.sun, optics.day, w.overcast);
      material
        .setVector3('seaDeep', deep.fromArray(tone.deep))
        .setVector3('seaLit', lit.fromArray(tone.lit))
        .setVector3('seaGlow', glow.fromArray(tone.glow))
        .setVector3('surfGlass', glow.scaleToRef(1.02 * sunlit * (1 - 0.45 * w.overcast), glass))
        .setVector3('whiteLight', optics.white)
        .setVector4('cloudShadow', shadows.params)
        .setVector2('cloudEdge', shadows.edge)
        .setVector2('windTo', wind.down)
        .setVector2('windPivot', wind.pivot)
        .setVector2('patchOffset', wind.gustUV)
        .setVector2('packetDrift', wind.packetUV)
        .setVector2('chopDrift', wind.chopUV)
        .setFloat('rippleDrift', wind.rippleDrift)
        .setVector2('shortDrift', wind.shortUV)
        .setVector2('laceDrift', wind.laceUV)
        .setFloat('patchContrast', wind.contrast)
        .setVector2('seaLook', look)
        .setFloat('seaFaces', faceStrength(eye.y))
        .setFloat('spumeStrength', spumeStrength(air.speedMs))
        .setVector4('wakeBounds', wakes.bounds)
        .setVector4('wakeActive', wakes.activeBounds)
        .setVector4('courseLine', courseLine)
        .setVector4('courseShape', courseShape)
        .setInt('lampCount', wakes.lampCount)
        .setVector4('lampBounds', wakes.lampBounds)
        .setFloat('airStrength', clamp(air.speedMs / 11, 0.12, 1.35))
        .setFloat('rainAmount', ctx.reducedMotion ? 0 : w.precipitation * clamp((0.72 - w.breaking) / 0.12, 0, 1))
        .setFloat('surfPhase', surfPhase)
        .setVector3('surfState', surfState)
        .setFloat('visibility', optics.visibilityM)
        .setFloat('openBreaking', w.breaking);
      rain.update(
        ctx,
        windBudget[quality].rain,
        w.precipitation,
        wind,
        air.speedMs,
        0,
        optics.whiteSeen.scaleToRef(1.3, rainLight),
      );
      crests.update(
        ctx,
        windBudget[quality].crest,
        crestSpray(w.breaking, air.speedMs),
        wind,
        air.speedMs,
        0,
        optics.whiteSeen,
      );
      impact = 0;
      const newSea = spraySerial !== waves.resetSerial;
      if (newSea || ctx.reducedMotion) stemTime = -Infinity;
      spraySerial = waves.resetSerial;
      let thrown: { from: ReturnType<typeof createParticles>['launches']; heading: number } | undefined;
      for (let i = 0; i < spray.length; i++) {
        const { source, drops, stern } = spray[i]!;
        if (newSea) drops.reset();
        const speed = source.speedMs(),
          p = source.position(),
          h = source.headingRad();
        const eye = ctx.camera.globalPosition;
        const far = source !== player && Math.hypot(p.x - eye.x, p.z - eye.z) > dropsM;
        const budget = far ? 0 : bowQuads(quality, spray.length, i);
        let strength = wakeStrength(speed);
        let y = 0;
        if ((source === player || strength > 0.02) && !ctx.reducedMotion && budget > 0) {
          const dx = Math.sin(h) * source.lengthM,
            dz = Math.cos(h) * source.lengthM;
          const x = p.x + dx * waterline.bow,
            z = p.z + dz * waterline.bow;
          const bow = waves.sample(x, z, ctx.timeSec);
          y = bow.height;
          const upSlope = -(dx * bow.normal.x + dz * bow.normal.z) / (source.lengthM * Math.max(0.2, bow.normal.y));
          // Sample the rise at one location so the compressed voyage distance
          // never multiplies the vertical impulse at the bow.
          const rise =
            source === player && w.breaking > 0.1 ? (y - waves.heightAt(x, z, ctx.timeSec - 0.12)) / 0.12 : 0;
          strength = sprayStrength(speed, w.breaking, upSlope, rise);
          const pose = source === player ? source.pose : undefined;
          if (pose) {
            const stem = pose.heaveM + Math.sin(pose.pitchRad) * source.lengthM * waterline.bow;
            const elapsed = ctx.timeSec - stemTime;
            const lift = elapsed > 0 && elapsed <= 0.15 ? (stem - stemHeight) / elapsed : 0;
            const clearance = (stem - y) / Math.max(0.6, source.lengthM / 30);
            const entry = rise + speed * upSlope - lift;
            strength = entrySpray(strength, clearance, entry, w.breaking);
            if (ctx.dtSec > 0) impact = bowImpact(w.breaking, upSlope, entry, clearance);
            stemTime = ctx.timeSec;
            stemHeight = stem;
          }
          stern.x = p.x + dx * waterline.stern;
          stern.z = p.z + dz * waterline.stern;
          stern.y = waves.heightAt(stern.x, stern.z, ctx.timeSec);
        }
        drops.update(
          ctx,
          budget,
          strength,
          wind,
          air.speedMs,
          y,
          optics.whiteSeen,
          stern.y,
          source === player ? waves : undefined,
        );
        if (source === player) thrown = { from: drops.launches, heading: h };
      }
      bowSplash.update(ctx, quality, thrown?.from, thrown?.heading ?? 0, wind, air.speedMs, w.breaking, optics.white);
      shoreBursts.update(ctx, quality, surfState.x, surfState.y, wind, air.speedMs, optics.whiteSeen);
    },
    dispose() {
      if (afterSky) dome?.onAfterRenderObservable.remove(afterSky);
      worldCopy.dispose();
      bowSplash.dispose();
      shoreBursts.dispose();
      requested = undefined;
      for (const variant of variants.values()) variant.dispose(false, false, true);
      variants.clear();
      shipLight?.dispose();
      for (const { drops } of spray) drops.dispose();
      spray.length = 0;
      rain.dispose();
      crests.dispose();
      assist.dispose();
      water.dispose();
      material.dispose();
      detail.dispose();
      chop.dispose();
      foam.dispose();
      seabed.dispose();
      packets.dispose();
      phaseTexture?.dispose();
      zeroPhase.dispose();
      if (!shared) optics.dispose();
      wakes.dispose();
      fallback?.elevationTexture.dispose();
    },
  };
}
