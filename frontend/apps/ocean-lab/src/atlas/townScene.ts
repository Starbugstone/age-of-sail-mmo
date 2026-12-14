import { sunlight } from './sun';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { placeLandmark } from '../port/landmark';
import { createEnvironment } from '@aos/ocean';
import type { EnvironmentState } from '@aos/contracts';
import { Masonry, limewash, masonryMesh } from '../port/artMesh';
import { houseKit } from '../port/artHouses';
import { harbourWater } from '../port/artWater';
import { randomFor, townPlan } from './town';
import type { Town } from './chart';
import { loadLabShip } from '../modelAssets';

function district(town: Town, sailing: boolean) {
  const plan = townPlan(town);
  const random = randomFor(town.id);
  const m = new Masonry();
  const { house, canopy, windowAt } = houseKit(m, random, false, plan.terrace);
  const small = town.rank === 4;
  const wall = small ? 21 : 49;
  m.box(0xc9ad87, 0, -2, small ? 34 : 64, (2 * wall + 2) * 2, 3.98, small ? 68 : 128);
  for (let i = 0; i < plan.plaza + 3; i++) {
    for (let j = -18; j < 18; j++)
      m.box(0xdbc29a, j * 2 + (i % 2), -0.044, i + 0.5, 1.98, 0.088, 0.98, 0.89 + random() * 0.15);
  }
  for (let i = -wall; i <= wall; i++) {
    m.box(0xc8ae8a, i * 2, -0.92, -0.27, 1.98, 1.84, 0.62, 0.86 + random() * 0.2);
    m.box(0xede0c1, i * 2, 0.03, -0.31, 1.98, 0.13, 0.81);
    if (i % 3 === 0)
      m.turn(0x60402a, i * 2, -0.37, [
        [-1.95, 0.19],
        [0.48, 0.21],
        [0.5, 0.25],
        [0.6, 0.24],
        [0.61, 0],
      ]);
  }
  for (let j = 0; j < 42; j++) {
    m.box(0x895632, plan.jetty, -0.26, -0.77 - j * 0.29, 3.5, 0.2, 0.27, 0.87 + random() * 0.26);
    if (j % 8 === 0)
      for (const side of [-1, 1])
        m.turn(0x67452e, plan.jetty + side * 1.6, -0.77 - j * 0.29, [
          [-2, 0.15],
          [0.4, 0.15],
          [0.41, 0],
        ]);
  }
  // Cargo pier on the opposite side from the landing. The capstan, jib,
  // canvas and stacked loads read from the approach as well as the roadstead.
  const side = plan.jetty > 0 ? -1 : 1;
  const pier = side * (small ? 21 : 32);
  m.place(pier, 0, 0, () => {
    const oak = 0x775134;
    m.box(0xb19369, 0, -1.15, -7, 9, 2, 15);
    for (let i = 0; i < 34; i++) m.box(0xb58a5d, 0, -0.08, -0.42 * i, 9, 0.16, 0.4, 0.83 + random() * 0.3);
    for (const x of [-4.3, 4.3])
      for (let i = 0; i < 5; i++)
        m.turn(
          oak,
          x,
          -i * 3.5,
          [
            [-2.5, 0.22],
            [0.6, 0.2],
            [0.6, 0],
          ],
          8,
        );
    m.turn(oak, 0, -10, [
      [0, 0.64],
      [1, 0.64],
      [1, 0.32],
      [9, 0.24],
      [9, 0],
    ]);
    m.box(oak, 0, 7.4, -12, 0.4, 0.4, 9);
    for (const sign of [-1, 1]) {
      m.face(
        0x98633b,
        [sign * 0.16, 3, -10],
        [sign * 0.16, 3.8, -10],
        [sign * 0.16, 7.5, -15],
        [sign * 0.16, 7.5, -16],
      );
      m.face(
        0x563821,
        [sign * 0.14, 9, -10],
        [sign * 0.14, 8.85, -10],
        [sign * 0.14, 7.35, -16],
        [sign * 0.14, 7.5, -16],
      );
    }
    m.box(0x513627, 0, 5.6, -15.8, 0.07, 3.7, 0.07);
    m.box(0xb88144, 0, 3, -15.8, 1.55, 1.55, 1.55);
    for (let k = 0; k < 8; k++) {
      const x = k % 2 === 0 ? -2.5 : 2.5,
        z = -2 - Math.floor(k / 2) * 1.48;
      m.box(0xa37042, x, 0.65, z, 1.62, 1.3, 1.36, 0.8 + random() * 0.4);
      for (const band of [-0.54, 0.54]) m.box(0x513d31, x + band, 0.65, z, 0.1, 1.34, 1.4);
    }
    canopy(0, 4, 0xa84c32);
  });
  for (const h of plan.houses) {
    house(h.x, 0, h.z, h.width, h.depth, h.height, h.paint, true);
    if (h.awning) m.place(0, h.z - 7, 0, () => canopy(h.x, h.width * 0.82, random() < 0.5 ? 0x2d685c : 0xa43f2b));
    for (const side of [-1, 1]) {
      m.place(h.x + (side * h.width) / 2, h.z + h.depth / 2, (-side * Math.PI) / 2, () => {
        for (const offset of [-1, 1]) windowAt(offset * 1.05, h.height - 1.6, 0, 0x34615b);
      });
    }
  }
  for (const sign of [-1, 1]) {
    for (let i = 0; i < (small ? 3 : 22); i++) {
      const x = sign * (small ? 33 + random() * 5 : 36 + random() * 36),
        z = 5 + i * 3.6;
      house(x, 0, z, 6, 6, 6 + random() * 9, 0xecc696, false);
    }
    for (let i = 0; i < 15; i++) {
      const x = sign * (16 + random() * 22),
        z = plan.plaza + random() * 18,
        h = 6 + random() * 10;
      m.turn(
        0x3e5a36,
        x,
        z,
        [
          [0, 0.26],
          [1, 0.35],
          [2, 1.15],
          [h * 0.72, 0.8],
          [h, 0],
        ],
        10,
        0.72 + random() * 0.4,
      );
    }
  }
  if (!sailing)
    for (let i = 0; i < 32; i++) {
      const x = (i - 16) * 12,
        h = (plan.landmark?.mesh === 'campanile' ? 0.18 : 1) * (14 + random() * 26);
      m.turn(
        0x77815a,
        x,
        151 + random() * 40,
        [
          [-3, 80],
          [h * 0.75, 36],
          [h, 6],
          [h, 0],
        ],
        14,
        0.7 + random() * 0.42,
      );
    }
  if (!plan.landmark) {
    const n = small ? 1 : 4;
    for (let i = -n; i <= n; i++) house(i * 7, 0, plan.plaza + 3, 6.9, 6, 6 + random() * 6, 0xe3b98a, true);
  }
  return { plan, data: m.data('render') };
}

export function createWaterfront(scene: Scene, town: Town, loaded: (ok: boolean) => void, shadows?: ShadowGenerator) {
  const waterfront = new TransformNode(town.id, scene);
  const { plan, data } = district(town, !shadows);
  const paint = new StandardMaterial('Waterfront', scene);
  paint.diffuseTexture = limewash(scene);
  paint.specularColor = Color3.Black();
  paint.backFaceCulling = false;
  paint.twoSidedLighting = true;
  const blocks = masonryMesh(scene, 'Waterfront', data);
  blocks.unfreezeWorldMatrix();
  blocks.parent = waterfront;
  blocks.material = paint;
  blocks.receiveShadows = true;
  shadows?.addShadowCaster(blocks);
  placeLandmark(scene, waterfront, paint, plan.landmark?.mesh, plan.plaza + 16, loaded, shadows);
  return { plan, waterfront };
}

export function preview(
  canvas: HTMLCanvasElement,
  town: Town,
  initial: EnvironmentState,
  loaded: (ok: boolean) => void,
  utcNow: () => number = Date.now,
) {
  const engine = new Engine(canvas, true, { stencil: true }, false);
  const scene = new Scene(engine);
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
  const { plan } = createWaterfront(scene, town, loaded, shadows);
  const water = harbourWater(scene, 1);
  let ship: Awaited<ReturnType<typeof loadLabShip>> | undefined;
  void loadLabShip(scene, { id: 'lateen-coaster', quality: 'low', captainAshore: true })
    .then((model) => {
      if (scene.isDisposed) model.dispose();
      else ship = model;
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
    if (!reduced) timeSec += dtSec;
    camera.position.set(Math.sin(yaw) * 65, Math.max(3, 18 - pitch * 26), -58 + Math.abs(yaw) * 15);
    camera.setTarget(new Vector3(0, 6, 20));
    const ctx = { dtSec, timeSec, camera, reducedMotion: reduced, focus };
    const now = performance.now();
    if (now >= nextSun) {
      sky.setSun(sunAtPort());
      nextSun = now + 1000;
    }
    sky.update(ctx);
    light.direction.scaleToRef(-105, light.position);
    light.position.z += 25;
    scene.fogDensity = 0.0036;
    light.intensity = Math.min(1.12, light.intensity);
    water.update(timeSec, camera.globalPosition);
    ship?.applyPose({
      pos: { x: plan.jetty > 0 ? -17 : 17, z: -10 },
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
      scene.dispose();
      engine.dispose();
    },
  };
}
