import { coordinates, sunlight } from './sun';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Engine } from '@babylonjs/core/Engines/engine';
import type { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { placeLandmark } from '../port/landmark';
import { lanterns } from '../port/lanterns';
import { createEnvironment } from '@aos/ocean';
import type { EnvironmentState } from '@aos/contracts';
import { limewash, masonryMesh } from '../port/artMesh';
import { townArt } from './townArt';
import { paintFacades, torchlight } from './facadeMaterial';
import { fillLight } from './townStyles';
import { harbourWater } from '../port/artWater';
import { closeVisit, openVisit } from '../port/visitScene';
import { townPlan } from './town';
import type { Town } from './chart';
import { loadLabShip } from '../modelAssets';

export { fillLight };

export function createWaterfront(
  scene: Scene,
  town: Town,
  loaded: (ok: boolean) => void,
  lighting: { readonly lampLevel: number; readonly directDaylight?: number },
  shadows?: ShadowGenerator,
  /** At sea: stands each material of the town in the same air as the coast behind it. */
  air?: (material: StandardMaterial) => void,
  /** The buildings, when a worker has drawn them already. */
  art?: ReturnType<typeof townArt>,
  /** Paints windows and tiles on the walls. */
  dress?: (material: StandardMaterial) => void,
) {
  const waterfront = new TransformNode(town.id, scene);
  const plan = townPlan(town);
  const { buildings, lamps, sites } = art ?? townArt(plan, shadows ? 'low' : 'sea');
  const paint = new StandardMaterial('Waterfront', scene);
  paint.diffuseTexture = limewash(scene);
  paint.specularColor = Color3.Black();
  paint.backFaceCulling = false;
  paint.twoSidedLighting = true;
  dress?.(paint);
  air?.(paint);
  const blocks = masonryMesh(scene, 'Waterfront', buildings);
  blocks.unfreezeWorldMatrix();
  blocks.parent = waterfront;
  blocks.material = paint;
  blocks.receiveShadows = true;
  shadows?.addShadowCaster(blocks);
  const amber = new StandardMaterial('Harbour lanterns', scene);
  amber.disableLighting = true;
  const lights = masonryMesh(scene, 'Windows and lanterns', lamps);
  lights.unfreezeWorldMatrix();
  lights.parent = waterfront;
  lights.material = amber;
  // At sea the terrain tile carries the lanterns of every port in one batch.
  const glow = shadows && lanterns(scene, sites, waterfront);
  const dusk = scene.onBeforeRenderObservable.add(() => {
    const level = lighting.lampLevel;
    fillLight(paint, lighting);
    glow?.(level);
    lights.setEnabled(level > 0.02);
    amber.emissiveColor.set(level, level * 0.65, level * 0.26);
  });
  waterfront.onDisposeObservable.addOnce(() => dusk.remove());
  placeLandmark(scene, waterfront, paint, plan.landmark?.mesh, plan.seat, loaded, shadows, (material) => {
    torchlight(material, lighting);
    air?.(material);
  });
  return { plan, waterfront };
}

export function preview(
  canvas: HTMLCanvasElement,
  town: Town,
  initial: EnvironmentState,
  loaded: (ok: boolean) => void,
  utcNow: () => number = Date.now,
) {
  const engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, false);
  const scene = openVisit(engine);
  const camera = new FreeCamera('Visitor', Vector3.Zero(), scene);
  camera.minZ = 0.08;
  camera.maxZ = 30000;
  const facing = Math.atan2(town.landing.x - town.approach.x, town.landing.z - town.approach.z);
  const sunAtPort = () => sunlight(utcNow(), town.pos, facing);
  const sun = sunAtPort();
  const sky = createEnvironment(scene, { initial: { ...initial, timeOfDayHours: sun.hour }, sun });
  let nextSun = 0;
  sky.setQuality('low');
  const light = sky.key;
  light.shadowFrustumSize = 106;
  light.shadowMinZ = 1;
  light.shadowMaxZ = 240;
  light.direction.scaleToRef(-105, light.position);
  light.position.z += 25;
  const shadows = new ShadowGenerator(1024, light);
  shadows.usePercentageCloserFiltering = true;
  shadows.normalBias = 0.036;
  shadows.bias = 0.0006;
  shadows.setDarkness(0.2);
  const { plan, waterfront } = createWaterfront(scene, town, loaded, sky, shadows, undefined, undefined, (paint) =>
    paintFacades(scene, paint, sky, 'low'),
  );
  const water = harbourWater(scene, sky, true, waterfront);
  let ship: Awaited<ReturnType<typeof loadLabShip>> | undefined;
  void loadLabShip(scene, { id: 'lateen-coaster', quality: 'low', captainAshore: true })
    .then((model) => {
      if (scene.isDisposed) model.dispose();
      else {
        ship = model;
        water.reflect(ship.root);
      }
    })
    .catch(() => {
      if (!scene.isDisposed) console.warn('Preview vessel unavailable');
    });
  const resize = new ResizeObserver(() => engine.resize());
  resize.observe(canvas);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let yaw = 0,
    pitch = 0.12,
    timeSec = 0;
  const focus = Vector3.Zero();
  let suspended = false;
  engine.runRenderLoop(() => {
    if (suspended) return;
    const dtSec = Math.min(0.06, engine.getDeltaTime() / 1000);
    timeSec += dtSec;
    camera.position.set(
      Math.sin(yaw) * 78,
      Math.max(3, 25 - pitch * 31),
      (plan.rank < 3 ? -76 : -59) + Math.abs(yaw) * 14,
    );
    camera.setTarget(new Vector3(0, plan.seat.viewY, 24));
    const ctx = { dtSec, timeSec: reduced ? 0 : timeSec, camera, reducedMotion: reduced, focus };
    const now = performance.now();
    if (now >= nextSun) {
      sky.setSun(sunAtPort());
      nextSun = now + 1000;
    }
    sky.setPlace({
      eastM: town.pos.x,
      northM: town.pos.z,
      utcMs: utcNow(),
      ...coordinates(town.pos),
      localNorth: facing,
    });
    sky.update({ ...ctx, timeSec });
    light.direction.scaleToRef(-105, light.position);
    light.position.z += 25;
    scene.fogDensity = 0.0036;
    light.intensity *= 1 - 0.45 * sky.optics.day;
    water.update(ctx.timeSec, camera.globalPosition);
    ship?.applyPose({
      pos: { x: 0, z: -13 },
      headingRad: Math.PI / 2,
      heaveM: -1.6,
      rollRad: 0,
      pitchRad: 0,
    });
    ship?.updateRig(ctx, {
      damageFraction: 0,
      apparentWindRelRad: 2.7,
      apparentWindSpeedMs: 4,
      sails: 'furled',
      sailFill: 0,
      speedMs: 0,
      lightsOn: sky.isDark,
    });
    scene.render();
  });
  return {
    suspend(value: boolean) {
      suspended = value;
    },
    weather: (env: EnvironmentState) => sky.setEnvironment(env, false),
    drag(dx: number, dy: number) {
      yaw += dx * 0.007;
      pitch = Math.max(-0.8, Math.min(0.9, pitch - dy * 0.006));
      yaw = Math.max(-1, Math.min(1, yaw));
    },
    dispose() {
      resize.disconnect();
      engine.stopRenderLoop();
      ship?.dispose();
      water.dispose();
      shadows.dispose();
      sky.dispose();
      closeVisit(scene);
    },
  };
}
