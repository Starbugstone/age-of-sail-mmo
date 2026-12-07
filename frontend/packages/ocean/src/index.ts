/**
 * PLACEHOLDER implementations. Owner: sea & physics agent, who replaces these with the
 * Gerstner ocean, sky/atmosphere, wakes and buoyancy described in docs/art-and-sailing.md.
 * Keep the exported factory names and signatures (the app composes them).
 */
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  type BuoyancyInput,
  type BuoyancySolver,
  type EnvironmentState,
  type EnvironmentSystem,
  type FrameContext,
  type OceanSystem,
  type ShipPose,
  type ShipVisualSpec,
  type WakeSource,
  type WaveSampler,
} from '@aos/contracts';

export interface EnvironmentOptions {
  readonly initial: EnvironmentState;
}

export function createEnvironment(scene: Scene, options: EnvironmentOptions): EnvironmentSystem {
  const hemi = new HemisphericLight('sky-light', new Vector3(0, 1, 0), scene);
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -0.6, -0.7).normalize(), scene);
  scene.fogMode = Scene.FOGMODE_EXP2;
  let env = options.initial;

  const apply = (): void => {
    const h = env.timeOfDayHours;
    const elevation = Math.sin(((h - 6) / 12) * Math.PI); // -1..1
    const day = clamp(elevation * 2, 0, 1);
    sun.direction = new Vector3(-0.4, -Math.max(0.15, elevation), -0.7).normalize();
    sun.intensity = 0.2 + 1.6 * day;
    sun.diffuse = Color3.Lerp(new Color3(1, 0.55, 0.3), new Color3(1, 0.96, 0.88), day);
    hemi.intensity = 0.25 + 0.6 * day;
    const sky = Color3.Lerp(new Color3(0.05, 0.08, 0.16), new Color3(0.55, 0.72, 0.88), day);
    scene.clearColor = new Color4(sky.r, sky.g, sky.b, 1);
    scene.fogColor = sky;
    scene.fogDensity = env.seaState === 'storm' ? 0.0009 : 0.00018;
  };
  apply();

  return {
    get environment() {
      return env;
    },
    get lightDirection() {
      return sun.direction.scale(-1);
    },
    get isDark() {
      return env.timeOfDayHours < 6.5 || env.timeOfDayHours > 19.5;
    },
    setEnvironment(next) {
      env = next;
      apply();
    },
    update(_ctx: FrameContext) {},
    setQuality() {},
    dispose() {
      hemi.dispose();
      sun.dispose();
    },
  };
}

const flatSampler: WaveSampler = {
  sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }),
};

export interface OceanOptions {
  readonly environment: EnvironmentSystem;
}

export function createOcean(scene: Scene, _options: OceanOptions): OceanSystem {
  const size = 12000;
  const water = CreateGround('ocean', { width: size, height: size, subdivisions: 4 }, scene);
  const mat = new StandardMaterial('ocean-mat', scene);
  mat.diffuseColor = Color3.FromHexString('#327B91');
  mat.specularColor = new Color3(0.4, 0.4, 0.4);
  water.material = mat;
  const wakes = new Set<WakeSource>();

  return {
    sampler: flatSampler,
    setEnvironment() {},
    setShore() {},
    addWakeSource(src) {
      wakes.add(src);
      return () => wakes.delete(src);
    },
    update(ctx) {
      // Follow the camera in coarse steps so the plane always reaches the horizon.
      water.position.x = Math.round(ctx.focus.x / 500) * 500;
      water.position.z = Math.round(ctx.focus.z / 500) * 500;
    },
    setQuality() {},
    dispose() {
      water.dispose();
      mat.dispose();
    },
  };
}

export function createBuoyancy(_spec: ShipVisualSpec, _sampler: WaveSampler): BuoyancySolver {
  let roll = 0;
  return {
    step(dtSec: number, _timeSec: number, input: BuoyancyInput): ShipPose {
      roll += (input.windHeelRad - roll) * (1 - Math.exp(-dtSec / 2));
      return { pos: input.pos, headingRad: input.headingRad, heaveM: 0, pitchRad: 0, rollRad: roll };
    },
    reset() {
      roll = 0;
    },
  };
}
