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
  type EnvironmentSystem,
  type FrameContext,
  type OceanSystem,
  type ShoreInfo,
  type QualityPreset,
  type WakeSource,
  type WindAssistMode,
  type WorldQuery,
} from '@aos/contracts';
import cloudHemisphereUrl from '../art/reflected-clouds.webp?url';
import chopUrl from '../art/wind-chop.webp?url';
import packetUrl from '../art/wind-packets.webp?url';
import foamUrl from '../art/foam.webp?url';
import detailUrl from '../art/water-detail.png?url';
import { bridgeStride, buildGrid, gridEdge, gridMaxEdge, gridSpan } from './grid';
import { createParticles } from './particles';
import { sampleShore } from './shore';
import { skyUniforms, MarineOptics } from './sky';
import { createWindAssist } from './windAssist';
import { crestSpray, bowQuads, spumeStrength, SurfaceWind, windBudget } from './windVisuals';
import { bowRise, surfRadiansPerSecond, sprayStrength, wakeStrength, waterline } from './wakeGeometry';
import { surfaceUniforms } from './surfaceEffects';
import { WakeField } from './wake';
import { waterVertex, waterFragment } from './waterShader';
import { createShipLight } from './shipLight';

export interface OceanOptions {
  readonly environment: EnvironmentSystem;
}
export interface LabOcean extends OceanSystem {
  /** Resolves on the first frame with the sea shader and its textures bound. */
  readonly firstDraw: Promise<void>;
  setFocusShip(root: TransformNode, key: DirectionalLight): void;
  update(ctx: FrameContext, player?: WakeSource): void;
  advance(timeSec: number): void;
  resetWakes(): void;
  /** Read-only wake history of one source (or all) at lab time t, for the lab's verification hook. */
  wakeStats(timeSec: number, source?: WakeSource): { samples: number; oldestAgeSec: number | null };
  setFallbackShore(query: WorldQuery): void;
}
export function createOcean(scene: Scene, { environment: env }: OceanOptions): LabOcean {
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
        ...surfaceUniforms,
        ...skyUniforms,
        'windTo',
        'windPivot',
        'patchOffset',
        'cloudTurn',
        'packetDrift',
        'shortDrift',
        'chopDrift',
        'laceDrift',
        'patchContrast',
        'spumeStrength',
        'wakeBounds',
        'wakeActive',
        'lampCount',
        'lampBounds',
        'lampX',
        'lampZ',
        'bowPose',
        'bowDimensions',
        'hullPoses',
        'hullSizes',
        'visibility',
        'surfPhase',
        'rainAmount',
        'breaking',
        'windStrength',
      ],
      samplers: [
        'phaseMap',
        'shoreMap',
        'detailMap',
        'foamMap',
        'wakeMap',
        'cloudHemisphere',
        'packetMap',
        'chopMap',
        'shipDepth',
      ],
    },
  );
  water.material = material;
  const firstDraw = new Promise<void>((resolve, reject) => {
    material.onError = (_effect, errors) => reject(new Error(errors));
    material.onBindObservable.addOnce(() => {
      material.onError = null;
      resolve();
    });
  });
  material.backFaceCulling = false;
  const detail = new Texture(detailUrl, scene);
  const chop = new Texture(chopUrl, scene);
  material.setTexture('chopMap', chop);
  const hemisphere = new Texture(cloudHemisphereUrl, scene),
    packets = new Texture(packetUrl, scene);
  hemisphere.wrapU = hemisphere.wrapV = Texture.CLAMP_ADDRESSMODE;
  hemisphere.anisotropicFilteringLevel = 1;
  packets.anisotropicFilteringLevel = 2;
  material.setTexture('packetMap', packets).setTexture('cloudHemisphere', hemisphere);
  const turn = { x: 1, y: 0 };
  const foam = new Texture(foamUrl, scene);
  foam.anisotropicFilteringLevel = 1;
  material.setTexture('foamMap', foam);

  const wakes = new WakeField(scene);
  const rain = createParticles(scene, 'rain');
  const crests = createParticles(scene, 'crest');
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
  const bowPose = { x: 0, y: 0, z: 0, w: 1 },
    bowDimensions = { x: 1, y: 1, z: 0 };
  const sprayLight = { x: 0, y: 0, z: 0 };
  let quality: QualityPreset = 'medium';
  let coast: ShoreInfo['reflectionMeshes'];
  let shipLight: ReturnType<typeof createShipLight> | undefined;
  let focusShip: { root: TransformNode; key: DirectionalLight } | undefined;
  function updateShipLight() {
    shipLight?.dispose();
    shipLight = quality === 'high' && focusShip ? createShipLight(focusShip.root, focusShip.key, material) : undefined;
    if (coast) shipLight?.setCoast(coast);
  }
  let strideX = 1,
    strideZ = 1,
    spanX = 64,
    spanZ = 64;
  function updateGrid(q: QualityPreset, x: number, z: number) {
    strideX = x;
    strideZ = z;
    const grid = buildGrid(q, x, z, spanX, spanZ),
      data = new VertexData();
    data.positions = grid.positions;
    data.indices = grid.indices;
    data.applyToMesh(water);
  }
  function meshQuality(q: QualityPreset) {
    updateGrid(q, 1, 1);
    quality = q;
    updateShipLight();
    wakes.setQuality(q);
    material
      .setDefine('WATER_LOW', q === 'low')
      .setDefine('WATER_HIGH', q === 'high')
      .setDefine('WATER_MEDIUM', q === 'medium');
    for (const mat of surfaces) mat.setFloat('gridEdge', gridEdge(q)).setFloat('gridMaxEdge', gridMaxEdge(q));

    chop.anisotropicFilteringLevel =
      detail.anisotropicFilteringLevel =
      foam.anisotropicFilteringLevel =
        q === 'high' ? 4 : 1;
  }
  meshQuality(quality);
  return {
    firstDraw,
    setFocusShip(root, key) {
      focusShip = { root, key };
      updateShipLight();
    },
    sampler: waves,
    advance(timeSec) {
      climate.advance(timeSec);
      wakes.advance(timeSec);
    },
    resetWakes() {
      wakes.reset();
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
      waves.atlas = b && waves.depthAt ? new PhaseAtlas(b, waves.depthAt) : undefined;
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
    setWindAssist(mode) {
      assistMode = mode;
    },
    setQuality(q) {
      if (q !== quality) meshQuality(q);
    },
    update(ctx, player) {
      shipLight?.update();
      const w = climate.weather;
      const snapshot = env.environment;
      if (!shared) {
        climate.advance(ctx.timeSec);
        optics.atHour(snapshot.timeOfDayHours);
      }
      optics.bind(material, ctx.timeSec);
      wakes.advance(ctx.timeSec);
      centre.x = ctx.focus.x;
      centre.y = ctx.focus.z;
      const air = ctx.wind ?? snapshot.wind;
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
      const xStride = bridgeStride(quality, fp.eye.x),
        zStride = bridgeStride(quality, fp.eye.y);
      const xSpan = gridSpan(fp.eye.x),
        zSpan = gridSpan(fp.eye.y);
      if (xStride !== strideX || zStride !== strideZ || xSpan !== spanX || zSpan !== spanZ) {
        spanX = xSpan;
        spanZ = zSpan;
        updateGrid(quality, xStride, zStride);
      }
      for (const mat of surfaces)
        mat
          .setVector2('gridCentre', centre)
          .setVector2('eyeOffset', fp.eye)
          .setVector2('bridgeExtra', fp.bridge)
          .setVector4('gridLod', fp.lod);
      const waveSeconds = waves.shaderTime(ctx.timeSec);
      for (const mat of surfaces)
        mat
          .setFloat('slopeHeadroom', waves.slopeHeadroom)
          .setFloat('amplitudeSum', waves.amplitudeSum)
          .setVector2('swellOrigin', waves.swellOrigin)
          .setFloat('waveSeconds', waveSeconds);
      assist.update(ctx, air, assistMode, quality, 1 - optics.day, w, player);

      const skyAngle = ((ctx.timeSec * 0.000035) % 1) * Math.PI * 2;
      turn.x = Math.cos(skyAngle);
      turn.y = Math.sin(skyAngle);
      if (!ctx.reducedMotion || lastSurfTime === undefined) {
        surfPhase = (surfPhase + (ctx.timeSec - (lastSurfTime ?? 0)) * surfRadiansPerSecond) % (2 * Math.PI);
      }
      lastSurfTime = ctx.timeSec;
      wakes.updateContacts(eye.x, eye.z, w.visibilityM);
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
      } else bowDimensions.z = 0;
      material.setVector4('bowPose', bowPose).setVector3('bowDimensions', bowDimensions);
      wakes.paint(ctx.timeSec, ctx.focus.x, ctx.focus.z);
      material
        .setVector2('windTo', wind.down)
        .setVector2('windPivot', wind.pivot)
        .setVector2('patchOffset', wind.gustUV)
        .setVector2('cloudTurn', turn)
        .setVector2('packetDrift', wind.packetUV)
        .setVector2('chopDrift', wind.chopUV)
        .setVector2('shortDrift', wind.shortUV)
        .setVector2('laceDrift', wind.laceUV)
        .setFloat('patchContrast', wind.contrast)
        .setFloat('spumeStrength', spumeStrength(air.speedMs))
        .setVector4('wakeBounds', wakes.bounds)
        .setVector4('wakeActive', wakes.activeBounds)
        .setInt('lampCount', wakes.lampCount)
        .setVector4('lampBounds', wakes.lampBounds)
        .setFloat('windStrength', clamp(air.speedMs / 11, 0.12, 1.35))
        .setFloat('rainAmount', ctx.reducedMotion ? 0 : w.precipitation * clamp((0.72 - w.breaking) / 0.12, 0, 1))
        .setFloat('surfPhase', surfPhase)
        .setFloat('visibility', w.visibilityM)
        .setFloat('breaking', w.breaking);
      const light = 1 - 0.22 * (ctx.lampLevel ?? Number(env.isDark));
      rain.update(ctx, windBudget[quality].rain, w.precipitation, wind, air.speedMs, 0, light);
      crests.update(ctx, windBudget[quality].crest, crestSpray(w.breaking, air.speedMs), wind, air.speedMs, 0, light);
      sprayLight.x = optics.day;
      sprayLight.y = optics.dusk;
      sprayLight.z = w.overcast;
      crests.mat.setVector3('airLight', sprayLight);
      for (let i = 0; i < spray.length; i++) {
        const { source, drops, stern } = spray[i]!;
        const budget = bowQuads(quality, spray.length, i);
        const speed = source.speedMs(),
          p = source.position(),
          h = source.headingRad();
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
          stern.x = p.x + dx * waterline.stern;
          stern.z = p.z + dz * waterline.stern;
          stern.y = waves.heightAt(stern.x, stern.z, ctx.timeSec);
        }
        drops.mat.setVector3('airLight', sprayLight);
        drops.update(ctx, budget, strength, wind, air.speedMs, y, light, stern.y);
      }
    },
    dispose() {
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
      hemisphere.dispose();
      packets.dispose();
      phaseTexture?.dispose();
      zeroPhase.dispose();
      if (!shared) optics.cloudMap.dispose();
      wakes.dispose();
      fallback?.elevationTexture.dispose();
    },
  };
}
