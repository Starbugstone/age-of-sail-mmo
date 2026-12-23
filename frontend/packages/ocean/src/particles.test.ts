import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import weather from '@shared/data/ocean/weather.json';
import { expect, it } from 'vitest';
import { createParticles } from './particles';
import { SurfaceWind, windBudget } from './windVisuals';

it('holds rain phase and wind drift through a paused orbit and a switch to the deck lens', () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const rain = createParticles(scene, 'rain');
    const mesh = scene.getMeshByName('rain')!;
    const focus = new Vector3(2150, 0, -1170);
    const camera = new ArcRotateCamera('orbit', 0, 1.4, 38, focus, scene);
    const ctx = { focus, camera, dtSec: 0, timeSec: 123.25, reducedMotion: false };
    const field = new SurfaceWind();
    field.update({ fromRad: 1.8, speedMs: 16 }, ctx.timeSec, false, 'off');
    const drift = [field.patchOffset.x, field.patchOffset.y];
    const draw = (budget: number, amount: number) => rain.update(ctx, budget, amount, field, 16, 0, Vector3.One());
    expect(mesh.subMeshes).toHaveLength(1);
    for (const zoom of [1, 5]) {
      camera.alpha += Math.PI / 2;
      camera.fov = 2 * Math.atan(Math.tan(0.4) / zoom);
      camera.getViewMatrix(true);
      for (const budget of [windBudget.medium.rain, windBudget.high.rain]) {
        for (const { precipitation } of [weather.presets.rough, weather.presets.storm]) {
          draw(budget, precipitation);
          expect(mesh.isEnabled()).toBe(true);
          expect(mesh.subMeshes[0]!.indexCount).toBe(budget * 6);
          expect(rain.mat.serialize()).toMatchObject({
            floats: { seconds: 1.25, amount: precipitation, density: (precipitation * budget) / windBudget.high.rain },
            vectors2: { airOffset: drift },
            vectors3: { eye: camera.position.asArray() },
          });
        }
      }
    }
    draw(windBudget.low.rain, 1);
    expect(mesh.isEnabled()).toBe(false);
    ctx.reducedMotion = true;
    draw(windBudget.high.rain, 1);
    expect(mesh.isEnabled()).toBe(false);
    rain.dispose();
  } finally {
    engine.dispose();
  }
});

it('bounds the projected width and length of wind-driven rain at the centre and corners of either lens', () => {
  const engine = new NullEngine();
  try {
    const drops = createParticles(new Scene(engine), 'rain');
    const shader = drops.mat.shaderPath;
    const vertex = typeof shader === 'string' ? '' : (shader.vertexSource ?? '');
    // NullEngine does not execute GLSL. Read the actual world and lens limits
    // and project both ends of a full-size drop through Babylon's perspective.
    const sizes = [...vertex.matchAll(/mix\(vec2\(([\d.]+),([\d.]+)\),vec2\(([\d.]+),([\d.]+)\),rain\)/g)];
    expect(sizes).toHaveLength(2);
    const opacity = /alpha=mix\(([\d.]+),([\d.]+),rain\)/.exec(vertex)!;
    expect(Number(opacity[1])).toBeLessThan(Number(opacity[2]));
    for (const pair of sizes) {
      expect(Number(pair[1])).toBeLessThan(Number(pair[3]));
      expect(Number(pair[2])).toBeLessThan(Number(pair[4]));
    }
    const aspect = 16 / 9;
    const travel = new Vector3(7, -21, 5).normalize();
    for (const zoom of [1, 5]) {
      const slope = Math.tan(0.4) / zoom;
      const projection = Matrix.PerspectiveFovLH(2 * Math.atan(slope), aspect, 0.1, 1000);
      for (const edge of [-1, 0, 1]) {
        const ray = new Vector3(edge * slope * aspect, edge * slope, 1).normalize().scale(6);
        const metresPerNdc = (ray.z * ray.z * slope) / ray.length();
        const right = Vector3.Cross(travel, ray).normalize();
        const span = (index: number, axis: Vector3) => {
          const offset = axis.scale(Math.min(Number(sizes[0]![index]), Number(sizes[1]![index]) * metresPerNdc));
          const a = Vector3.TransformCoordinates(ray.add(offset), projection);
          const b = Vector3.TransformCoordinates(ray.subtract(offset), projection);
          return Math.hypot((a.x - b.x) * aspect, a.y - b.y) / 2;
        };
        expect(span(1, right)).toBeLessThan(0.002);
        expect(span(2, travel)).toBeLessThan(0.021);
        expect(span(3, right)).toBeLessThan(0.003);
        expect(span(4, travel)).toBeLessThan(0.09);
        expect(span(4, travel)).toBeGreaterThan(0.015);
      }
    }
    drops.dispose();
  } finally {
    engine.dispose();
  }
});

it('varies the grain along and across rooted sheets using one foam lookup', () => {
  const engine = new NullEngine();
  try {
    const spray = createParticles(new Scene(engine), 'spray');
    const shader = spray.mat.shaderPath;
    const vertex = typeof shader === 'string' ? '' : (shader.vertexSource ?? '');
    const fragment = typeof shader === 'string' ? '' : (shader.fragmentSource ?? '');
    expect(fragment.match(/texture2D\(foamMap,/g)).toHaveLength(1);
    expect(vertex).toContain('mix(foot,p,uv.y*.5+.5)');
    expect(vertex).toMatch(/grain=vec2\([^,]+,[^)]*jet/);
    expect(vertex).toMatch(/sprayUV\.x\+=.*seed.*uv\.y/);
    spray.dispose();
  } finally {
    engine.dispose();
  }
});
