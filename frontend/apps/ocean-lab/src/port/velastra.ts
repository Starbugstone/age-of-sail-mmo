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
import { loadLabShip } from '../modelAssets';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { placeLandmark } from './landmark';
export interface HarbourSetting {
  sun: () => { hour: number; x: number; y: number; z: number };
  landmark?: string;
  rank: number;
  utcNow?: () => number;
  townId?: string;
  tour: boolean;
}
import { olives } from './paths';
import { lampSites } from './artHouses';
import { limewash, Masonry, masonryMesh } from './artMesh';
import { waterfront } from './waterfront';
import { harbourWater } from './artWater';

function cameraObstacles(scene: Scene) {
  const m = new Masonry();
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
  m.turn(0, 4.5, 0.75, [
    [0, 1.4],
    [0.65, 1.4],
    [0.66, 0.47],
    [2.25, 0.25],
    [2.25, 0],
  ]);
  for (const tree of olives)
    m.turn(0, tree.x, tree.z, [
      [0, 1.12],
      [0.59, 1.12],
      [0.6, 0.24],
      [3.3, 0.24],
      [3.3, 0],
    ]);
  const mesh = masonryMesh(scene, 'Velastra • old town', m.data('collision'));
  mesh.isVisible = false;
  mesh.isPickable = true;
  return mesh;
}

/** All decorations are local to this scene. The berth, cargo and hull remain owned by the lab. */
export function buildVelastra(
  scene: Scene,
  initial: EnvironmentState,
  hullId: string,
  damageFraction: () => number,
  reducedMotion = false,
  quality: QualityPreset = 'medium',
  torre = false,
  harbour?: HarbourSetting,
) {
  // Keep the hour and weather of arrival while the sailing clock is suspended.
  const sky = createEnvironment(scene, { initial, sun: harbour?.sun() });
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
  texture.anisotropicFilteringLevel = quality === 'low' ? 1 : 4;
  const mat = new StandardMaterial('Velastra • painted stone and timber', scene);
  mat.diffuseTexture = texture;
  mat.specularColor = Color3.Black();
  mat.ambientColor.set(0.64, 0.55, 0.42);
  scene.ambientColor.set(0.14, 0.14, 0.16);
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  const town = waterfront(torre, quality);
  const lamps = masonryMesh(scene, 'Velastra • lanterns', town.lamps);
  const flame = new StandardMaterial('Lamplight', scene);
  flame.emissiveColor.set(sky.lampLevel, 0.65 * sky.lampLevel, 0.26 * sky.lampLevel);
  lamps.material = flame;
  const pools: PointLight[] = [];
  if (sky.lampLevel > 0) {
    for (const x of [-5.83, 5.52]) {
      const pool = new PointLight('Quay lamp', new Vector3(x, 2.1, 5.99), scene);
      pools.push(pool);
      pool.range = 8;
      pool.intensity = sky.lampLevel * 1.15;
      pool.diffuse.set(1, 0.58, 0.23);
      pool.specular.set(0.45, 0.25, 0.12);
    }
  }
  const buildings = masonryMesh(scene, 'Velastra • waterfront', town.buildings);
  buildings.material = mat;
  buildings.receiveShadows = true;
  shadows.addShadowCaster(buildings, false);

  if (harbour?.landmark)
    placeLandmark(
      scene,
      new TransformNode('Landmark', scene),
      mat,
      harbour.landmark,
      58,
      (ok) => {
        if (!ok) console.warn('Landmark unavailable');
      },
      shadows,
    );
  const collision = cameraObstacles(scene);
  const water = harbourWater(scene, sky.directDaylight ?? (sky.isDark ? 0 : 1));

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
  const sites = [...lampSites];
  const distance = ([x, z]: readonly [number, number]) => (lampEye.x - x) ** 2 + (lampEye.z - z) ** 2;
  let timeSec = 0;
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
    if (!reducedMotion) timeSec += dtSec;
    const ctx = { dtSec, timeSec, camera, reducedMotion, focus };
    if (harbour && performance.now() >= nextSun) {
      sky.setSun(harbour.sun());
      light.direction.scaleToRef(-60, light.position);
      light.position.z += 12;
      nextSun = performance.now() + 1000;
    }
    sky.update(ctx);
    light.intensity = Math.min(1.13, light.intensity);
    if (skylight) skylight.intensity = Math.min(0.68, Math.max(0.43, skylight.intensity));
    if (sky.isDark) scene.fogDensity = 0.018;
    else scene.fogDensity = 0.012;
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
      damageFraction: damageFraction(),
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
    lampLevel: sky.lampLevel,
    dispose() {
      disposed = true;
      tick.remove();
      ship?.dispose();
      water.dispose();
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
