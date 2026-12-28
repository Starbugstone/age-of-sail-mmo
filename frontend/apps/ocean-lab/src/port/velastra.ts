import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
// Keep Babylon's WebGL shader sources with the voyage. On Low, the first shadow map
// may be created ashore, after Pages has replaced the previous build's JS chunks.
import '@babylonjs/core/Shaders/shadowMap.fragment';
import '@babylonjs/core/Shaders/shadowMap.vertex';
import '@babylonjs/core/Shaders/depthBoxBlur.fragment';
import '@babylonjs/core/Shaders/ShadersInclude/shadowMapFragmentSoftTransparentShadow';
import '@babylonjs/core/Shaders/default.vertex';
import '@babylonjs/core/Shaders/default.fragment';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentState, QualityPreset, ShipVisual } from '@aos/contracts';
import { createEnvironment } from '@aos/ocean';
import type { EnvironmentPlace } from '@aos/ocean';
import { loadLabShip } from '../modelAssets';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { placeLandmark } from './landmark';
import { lanterns } from './lanterns';
import type { Plan } from '../atlas/town';
import { quayM } from '../atlas/townArt';
import { townLife } from '../atlas/townLifeMaterial';
import { streetLight } from './streetLight';
export interface HarbourSetting {
  place?: () => EnvironmentPlace;
  sun: () => { hour: number; x: number; y: number; z: number };
  plan: Plan;
  utcNow?: () => number;
  tour: boolean;
}
import { olives } from './paths';
import { limewash, Masonry, masonryMesh } from './artMesh';
import type { Waterfront } from './waterfront';
import { paintFacades } from '../atlas/facadeMaterial';
import { harbourWater } from './artWater';

function islandWalls(m: Masonry) {
  for (const s of [-1, 1]) {
    m.box(0, s * 8.6, 1.9, 8, 13.86, 3.8, 2.38);
    m.box(0, s * 9.7, 3.3, 9.95, 11.67, 6.6, 5.98);
    m.box(0, s * 2.7, 0.44, 11.38, 2, 0.88, 4.65);
    m.box(0, s * 26.8, 3, 10.22, 10.6, 6, 6.45);
    m.box(0, s * 34, 3, 11, 4, 6, 35);
    m.box(0, s * 20, 3, 30, 25, 6, 6);
    for (const x of [11, 18, 32]) m.box(0, s * x, 2.85, 26.21, 5.8, 0.86, 1.42);
  }
  m.box(0, -11, 2.85, 6.21, 5.9, 0.86, 1.42);
  m.box(0, 4, 2.85, 6.21, 3.65, 0.86, 1.42);
  m.box(0, 0, 3, 30, 15, 6, 6);
}

function cameraObstacles(scene: Scene, plan?: Plan) {
  const m = new Masonry();
  if (plan) {
    for (const h of plan.houses) {
      m.box(0, h.x, h.height / 2, h.z + h.depth / 2, h.width + 0.34, h.height, h.depth + 0.51);
      if (h.awning) m.box(0, h.x, 2.96, h.z - 1, Math.min(h.width - 0.61, 8.2), 1.04, 2);
      if (h.balcony) m.box(0, h.x, 4.18, h.z - 0.5, h.width * 0.65, 0.91, 1.24);
    }
    for (const dir of [-1, 1]) m.box(0, dir * 32.3, 2.1, 11, 0.89, 4.2, 32);
    m.box(0, 0, 2.1, 27.24, 64, 4.2, 0.88);
  } else islandWalls(m);
  const fountain = plan?.streets.fountain ?? { x: 4.5, z: 0.75 };
  m.turn(0, fountain.x, fountain.z, [
    [0, 1.4],
    [0.65, 1.4],
    [0.66, 0.47],
    [2.25, 0.25],
    [2.25, 0],
  ]);
  for (const tree of plan?.streets.trees ?? olives)
    m.turn(0, tree.x, tree.z, [
      [0, 1.12],
      [0.59, 1.12],
      [0.6, 0.24],
      [2.2, 0.24],
      [2.9, 1.5],
      [4, 1.6],
      [4.7, 0],
    ]);
  const mesh = masonryMesh(scene, 'Velastra • old town', m.data('collision'));
  mesh.isVisible = false;
  mesh.isPickable = true;
  return mesh;
}

/** All decorations are local to this scene. The berth, cargo and hull remain owned by the lab. */
export async function buildVelastra(
  scene: Scene,
  environment: () => EnvironmentState,
  hullId: string,
  damageFraction: () => number,
  reducedMotion: boolean,
  quality: QualityPreset,
  town: Waterfront,
  harbour: HarbourSetting | undefined,
  pause: () => Promise<void>,
  onError?: (error: Error) => void,
) {
  const sky = createEnvironment(scene, { initial: environment(), sun: harbour?.sun(), onError });
  await pause();
  let nextSun = 0;
  sky.setQuality(quality);
  const light = sky.key;
  const skylight = scene.getLightByName('skylight');
  light.shadowFrustumSize = 78;
  light.shadowMinZ = 1;
  light.shadowMaxZ = 128;
  light.direction.scaleToRef(-60, light.position);
  light.position.z += 12;
  const shadows = new ShadowGenerator(quality === 'high' ? 2048 : quality === 'medium' ? 1024 : 512, light);
  shadows.usePercentageCloserFiltering = true;
  shadows.filteringQuality =
    quality === 'high'
      ? ShadowGenerator.QUALITY_HIGH
      : quality === 'medium'
        ? ShadowGenerator.QUALITY_MEDIUM
        : ShadowGenerator.QUALITY_LOW;
  shadows.bias = quality === 'low' ? 0.0007 : 0.0003;
  shadows.normalBias = 0.026;
  shadows.setDarkness(0.12);
  const texture = limewash(scene);
  await pause();
  texture.anisotropicFilteringLevel = quality === 'low' ? 1 : quality === 'medium' ? 2 : 4;
  const mat = new StandardMaterial('Velastra • painted stone and timber', scene);
  mat.diffuseTexture = texture;
  mat.specularColor = Color3.Black();
  mat.ambientColor.set(0.64, 0.55, 0.42);
  scene.ambientColor.set(0.14, 0.14, 0.16);
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  if (harbour) {
    paintFacades(scene, mat, sky, quality);
    streetLight(mat, sky, true, quality === 'high');
  }
  const glow = harbour && lanterns(scene, town.sites);
  glow?.(sky.lampLevel);
  const lamps = masonryMesh(scene, 'Velastra • lanterns', town.lamps);
  const flame = new StandardMaterial('Lamplight', scene);
  flame.emissiveColor.set(sky.lampLevel, 0.65 * sky.lampLevel, 0.26 * sky.lampLevel);
  lamps.material = flame;
  if (harbour) {
    flame.disableLighting = true;
    lamps.setEnabled(sky.lampLevel > 0.02);
  }
  const pools: PointLight[] = [];
  function lightLanterns() {
    if (sky.lampLevel <= 0.02 || pools.length) return;
    for (const [x, z] of town.sites.slice(0, 2)) {
      const pool = new PointLight('Quay lamp', new Vector3(x, 2.1, z), scene);
      pools.push(pool);
      pool.range = 8;
      pool.intensity = sky.lampLevel * 1.15;
      pool.diffuse.set(1, 0.58, 0.23);
      pool.specular.set(0.45, 0.25, 0.12);
    }
  }
  lightLanterns();
  const buildings = masonryMesh(scene, 'Velastra • waterfront', town.buildings);
  buildings.material = mat;
  buildings.receiveShadows = true;
  shadows.addShadowCaster(buildings, false);
  await pause();

  if (harbour?.plan.landmark)
    placeLandmark(
      scene,
      new TransformNode('Landmark', scene),
      mat,
      harbour.plan.landmark.mesh,
      harbour.plan.seat,
      (ok) => {
        if (!ok) console.warn('Landmark unavailable');
      },
      shadows,
    );
  const collision = cameraObstacles(scene, harbour?.plan);
  await pause();
  const water = harbourWater(scene, sky, quality === 'high');
  // Small craft keep clear of the captain's own ship.
  const tide = { timeSec: 0, captain: { x: 0, z: -13 } };
  const crowd = townLife(scene, sky, tide);
  if (town.life && town.glows) {
    const land = new TransformNode('Harbour life', scene);
    land.position.y = -quayM;
    const figures = crowd.figures(town.life, land);
    streetLight(figures.paint, sky);
    figures.setQuality(quality);
    crowd.glows(town.glows, land).setQuality(quality);
  }

  let ship: ShipVisual | undefined;
  let disposed = false;
  void loadLabShip(scene, { id: hullId, quality, captainAshore: true })
    .then((loaded) => {
      if (disposed || scene.isDisposed) loaded.dispose();
      else ship = loaded;
    })
    .catch((error: unknown) => {
      if (!disposed && !scene.isDisposed) console.warn('Could not display the vessel at the quay', error);
    });

  const lampEye = new Vector3(Infinity, 0, Infinity);
  const sites = [...town.sites];
  const distance = ([x, z]: readonly [number, number]) => (lampEye.x - x) ** 2 + (lampEye.z - z) ** 2;
  let elapsed = 0;
  const focus = Vector3.Zero();
  const tick = scene.onBeforeRenderObservable.add(() => {
    const camera = scene.activeCamera;
    if (!camera) return;
    // Use only two point lights, including when the player crosses the square.
    if (pools.length && Vector3.DistanceSquared(lampEye, camera.position) > 0.25) {
      lampEye.copyFrom(camera.position);
      sites.sort((a, b) => distance(a) - distance(b));
      pools.forEach((pool, i) => {
        const [x, z] = sites[i]!;
        pool.position.set(x, 2.1, z - 0.3);
      });
    }
    camera.maxZ = Math.max(camera.maxZ, 30000);
    const dtSec = Math.min(0.1, scene.getEngine().getDeltaTime() / 1000);
    elapsed += dtSec;
    const timeSec = reducedMotion ? 0 : elapsed;
    const ctx = { dtSec, timeSec, camera, reducedMotion, focus };
    const now = performance.now();
    const refresh = harbour && now >= nextSun;
    if (refresh) {
      sky.setSun(harbour.sun());
      sky.setEnvironment(environment());
    }
    const place = harbour?.place?.();
    if (place) sky.setPlace(place);
    sky.update({ ...ctx, timeSec: elapsed });
    if (refresh) {
      lightLanterns();
      const level = sky.lampLevel;
      glow?.(level);
      lamps.setEnabled(level > 0.02);
      flame.emissiveColor.set(level, 0.65 * level, 0.26 * level);
      for (const pool of pools) pool.intensity = level * 1.15;
      light.direction.scaleToRef(-60, light.position);
      light.position.z += 12;
      nextSun = now + 1000;
    }
    // Scale daytime exposure without clipping the change in sunlight under cloud.
    light.intensity *= 1 - 0.45 * sky.optics.day;
    if (skylight) skylight.intensity = Math.min(0.68, Math.max(0.43, skylight.intensity));
    if (harbour) scene.fogDensity = 0.013 - 0.0085 * sky.optics.day;
    else if (sky.isDark) scene.fogDensity = 0.018;
    else scene.fogDensity = 0.012;
    tide.timeSec = timeSec;
    water.update(timeSec, camera.globalPosition);
    if (!ship) return;
    ship.applyPose({
      pos: { x: 0, z: -10 - ship.spec.beamM / 2 },
      headingRad: Math.PI / 2,
      heaveM: -1.6 + 0.038 * Math.sin(timeSec * 1.35),
      rollRad: 0.008 * Math.sin(timeSec),
      pitchRad: 0,
    });
    ship.updateRig(ctx, {
      ...(harbour ? { priorDamageFraction: damageFraction() } : { damageFraction: damageFraction() }),
      apparentWindRelRad: 2.7,
      apparentWindSpeedMs: 4,
      sails: 'furled',
      sailFill: 0,
      speedMs: 0,
      lightsOn: sky.isDark,
    });
  });
  return {
    shadows,
    /** Lights a cloth like the walls behind it. */
    light: (material: StandardMaterial) => harbour && streetLight(material, sky),
    get lampLevel() {
      return sky.lampLevel;
    },
    dispose() {
      disposed = true;
      tick.remove();
      ship?.dispose();
      water.dispose();
      crowd.dispose();
      shadows.dispose();
      collision.dispose();
      buildings.dispose();
      lamps.dispose();
      flame.dispose();
      mat.dispose();
      texture.dispose();
      sky.dispose();
    },
  };
}
