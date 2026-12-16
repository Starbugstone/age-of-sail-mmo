import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { netMaterial } from './netMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, TAU, type FrameContext, type Vec3, type WaveSampler, type QualityPreset } from '@aos/contracts';
import { bagRadius, NET_FLOATS, type NetPoint, type NetPose } from './nets';

const rope = [0.61, 0.435, 0.26] as const,
  binding = [0.39, 0.275, 0.17] as const,
  froth = [0.81, 0.94, 0.95] as const,
  wash = [0.34, 0.72, 0.77] as const;
type Tint = readonly [number, number, number];

export function makeWeb(scene: Scene) {
  const mesh = new Mesh('net knotted hemp', scene);
  const data = new VertexData();
  data.positions = [0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0];
  data.indices = [0, 1, 2, 2, 1, 3];
  data.applyToMesh(mesh);
  const material = netMaterial(scene);
  mesh.material = material;
  const sun = scene.lights.find((light) => light instanceof DirectionalLight);
  const sunlight = new Vector3(0, 1, 0);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  // Up to 14 cork splashes and 9 fish splashes (32 strokes each),
  // plus two lines per span and the bridles, bindings and drips.
  const spans = 2 * (NET_FLOATS - 1);
  const maxPanels = spans * 16;
  const maxLines = 23 * 32 + 2 * 16 + 2 * NET_FLOATS + spans * 2 + 5 * 16 + 8 * 10 + NET_FLOATS;
  const strokes = new Float32Array((maxPanels + maxLines) * 16);
  mesh.thinInstanceSetBuffer('matrix', strokes, 16, false);
  let used = 0;
  function link(a: Vec3, b: Vec3, width: number, tint: Tint, alpha: number) {
    const j = 16 * used++;
    strokes[j] = a.x;
    strokes[j + 1] = a.y;
    strokes[j + 2] = a.z;
    strokes[j + 3] = width;
    strokes[j + 4] = b.x;
    strokes[j + 5] = b.y;
    strokes[j + 6] = b.z;
    strokes[j + 7] = alpha;
    strokes[j + 8] = tint[0];
    strokes[j + 9] = tint[1];
    strokes[j + 10] = tint[2];
    strokes[j + 15] = 0;
  }
  const rings = Array.from({ length: 2 }, () => Array.from({ length: spans + 1 }, () => new Vector3()));
  const start = new Vector3(),
    end = new Vector3();

  function splash(x: number, y: number, z: number, radius: number, age: number, seed: number) {
    const strength = Math.sin(Math.PI * age);
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12 + seed;
      const r = radius * (0.21 + age) * (0.84 + 0.18 * Math.sin(seed + 5 * i));
      const dx = Math.cos(a),
        dz = Math.sin(a);
      start.set(x + r * dx, y + 0.035, z + r * dz);
      end.set(start.x - 0.44 * r * dz, start.y + 0.018 * Math.sin(i), start.z + 0.44 * r * dx);
      link(start, end, 0.12 * radius, wash, 0.62 * strength);
      if (i % 3 !== 0) link(start, end, 0.046 * radius, froth, 0.91 * strength);
      const t = age * (1.15 + 0.52 * Math.sin(i + seed) ** 2);
      if (t >= 1) continue;
      start.set(x + dx * r, y + radius * 3.1 * t * (1 - t), z + dz * r);
      end.set(start.x + 0.05 * dx, start.y + 0.11 * radius * (1 - 2 * t), start.z + 0.05 * dz);
      link(start, end, 0.035 * radius, froth, 0.94 * strength);
    }
  }

  const apex = new Vector3();
  const spine = Array.from({ length: spans / 2 + 1 }, () => new Vector3());
  const surface = new Float64Array(spans + 1);
  const cord = Array.from({ length: spans + 1 }, () => new Vector3());
  const column = (j: number, p: Vec3, value: number) => {
    strokes[j] = p.x;
    strokes[j + 1] = p.y;
    strokes[j + 2] = p.z;
    strokes[j + 3] = value;
  };

  function cable(a: Vec3, b: Vec3, sag: number, radius: number, alpha: number) {
    start.copyFromFloats(a.x, a.y, a.z);
    for (let j = 1; j <= 10; j++) {
      const t = j / 10;
      end.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
      link(start, end, radius, rope, alpha);
      start.copyFrom(end);
    }
  }

  return {
    mesh,
    splash,
    draw(
      ctx: FrameContext,
      rim: NetPoint[],
      quality: QualityPreset,
      rail: Vector3,
      secondRail: Vector3,
      mast: Vector3,
      centre: Vector3,
      phase: NetPose,
      depth: number,
      waves: WaveSampler,
    ) {
      used = 0;
      const { spread, lift, trail, cleared, towed } = phase;
      const floats = rim.length - 1;
      const stride = quality === 'low' ? 1 : 2;
      const n = floats * stride;
      const rows = quality === 'high' ? 16 : quality === 'medium' ? 12 : 8;
      // The wings close before the heavy pocket breaks the surface.
      const floating = clamp(3.4 * spread, 0, 1);
      if (sun) sun.direction.scaleToRef(-1, sunlight).normalize();
      material
        .setFloat('pixelAngle', (2 * Math.tan(ctx.camera.fov / 2)) / scene.getEngine().getRenderHeight())
        .setFloat('darkness', ctx.lampLevel ?? 0)
        .setVector3('sunlight', sunlight)
        .setFloat('opacity', (1 - cleared * cleared) * (1 - 0.67 * trail))
        .setFloat('spread', spread)
        .setFloat('floating', floating)
        .setFloat('tow', towed ? floating : 0);
      const neck = bagRadius(phase, 0);
      // The sea is opaque. Project the first third of the skirt onto its
      // sampled surface, tinting and losing contrast as the twine goes deeper.
      for (let i = 0; i <= floats; i++) {
        const p = rim[i]!;
        const k = i * stride;
        cord[k]!.set(p.x, p.y, p.z);
        if (towed) {
          const opposite = rim[floats - i]!;
          const mid = spine[Math.min(i, floats - i)]!;
          if (i <= floats / 2) {
            const bow = 0.18 * (1 - (i * 2) / floats);
            const tail = rim[floats / 2]!;
            const x = (p.x + opposite.x) * 0.5,
              z = (p.z + opposite.z) * 0.5;
            mid.set(x + (tail.x - x) * bow, 0, z + (tail.z - z) * bow);
            mid.y =
              (waves.heightAt?.(mid.x, mid.z, ctx.timeSec) ?? waves.sample(mid.x, mid.z, ctx.timeSec).height) + 0.06;
          }
          const x = (p.x + mid.x) * 0.5,
            z = (p.z + mid.z) * 0.5;
          surface[k] = (waves.heightAt?.(x, z, ctx.timeSec) ?? waves.sample(x, z, ctx.timeSec).height) + 0.065;
        } else {
          const x = p.x + (centre.x - p.x) * 0.31,
            z = p.z + (centre.z - p.z) * 0.31;
          surface[k] =
            spread > 0 ? (waves.heightAt?.(x, z, ctx.timeSec) ?? waves.sample(x, z, ctx.timeSec).height) : p.waterY;
        }
        if (!i || stride === 1) continue;
        // A Catmull-Rom midpoint lets the rope sweep past each cork and
        // dip back into the water. Use the same point for the fabric edge.
        const prev = rim[i - 1]!,
          a = rim[Math.max(0, i - 2)]!,
          b = rim[Math.min(floats, i + 1)]!;
        const sag = 0.041 + 0.013 * Math.sin(i * 17);
        cord[k - 1]!.set(
          (9 * (prev.x + p.x) - a.x - b.x) / 16,
          (prev.y + p.y) * 0.5 - sag * spread,
          (9 * (prev.z + p.z) - a.z - b.z) / 16,
        );
        surface[k - 1] = (surface[k - 2]! + surface[k]) * 0.5;
      }
      for (let row = 0; row <= rows; row++) {
        const v = row / rows;
        const ring = rings[row % 2]!,
          previous = rings[1 - (row % 2)]!;
        const belly = bagRadius(phase, v) / neck;
        for (let i = 0; i <= n; i++) {
          const p = cord[i]!,
            a = (i * TAU) / n;
          const fold = Math.sin(10 * a + 1.3 * v + 0.7 * Math.sin(3 * a + v));
          const drape = Math.sin(Math.PI * v);
          const bulge = belly * (1 + 0.087 * drape * fold);
          const skirt = (1 - v) * (1 - v * (0.16 * Math.sin(5 * a) + 0.14 * fold));
          const r = bulge + (skirt - bulge) * floating;
          const h = p.y - depth * v;
          const film = p.y + (surface[i]! + 0.055 - p.y) * Math.min(1, v * 3) - depth * Math.max(0, (v - 0.34) / 0.66);
          const sag = 0.1 * (1 - Math.cos(5 * a)) * (1 - v) * Math.min(1, 8 * v) + 0.066 * drape * fold;
          const point = ring[i]!.set(
            centre.x + (p.x - centre.x) * r,
            h + (film - h) * floating - sag * (1 - floating),
            centre.z + (p.z - centre.z) * r,
          );
          if (towed && floating > 0) {
            const j = Math.min(i, n - i) / stride;
            const mid = spine[Math.floor(j)]!,
              next = spine[Math.ceil(j)]!;
            const x = (mid.x + next.x) * 0.5,
              y = (mid.y + next.y) * 0.5,
              z = (mid.z + next.z) * 0.5;
            const wetY = p.y + (y - p.y) * v + 4 * v * (1 - v) * (surface[i]! - (p.y + y) * 0.5);
            point.x += (p.x + (x - p.x) * v - point.x) * floating;
            point.z += (p.z + (z - p.z) * v - point.z) * floating;
            point.y += (wetY - point.y) * floating;
            if (row && (i === 0 || i === n)) link(previous[i]!, point, 0.062, rope, floating);
          }
          if (!row || !i) continue;
          const j = 16 * used++;
          column(j, previous[i - 1]!, (i - 1) / n);
          column(j + 4, previous[i]!, (row - 1) / rows);
          column(j + 8, ring[i - 1]!, 1 / n);
          column(j + 12, point, 1 / rows);
          if (i % (n / 5) === 0 && lift > 0) link(previous[i]!, point, 0.026, binding, lift);
        }
      }
      cable(rail, rim[0]!, 0.06 + 0.55 * spread, towed ? 0.072 : 0.046, 1);
      cable(secondRail, cord[n]!, 0.08 + 0.42 * spread, towed ? 0.072 : 0.043, towed ? 1 : spread);
      if (lift > 0) {
        const tension = Math.min(1, lift * 5);
        apex.copyFrom(centre);
        apex.y += 0.97;
        cable(mast, apex, 0.16 * (1 - lift), 0.052, tension);
        for (let i = 0; i < n; i += n / 5) cable(apex, cord[i]!, 0.08 * (1 - lift), 0.033, tension);
      }
      const speed = 4 * spread * (1 - spread);
      for (let i = 0; i < n; i++) {
        const p = cord[i]!,
          q = cord[i + 1]!;
        link(p, q, 0.048, rope, 1);
        if (spread > 0) {
          start.set(p.x, p.y - 0.045, p.z);
          end.set(q.x, q.y - 0.045, q.z);
          link(start, end, 0.12, wash, 0.28 * spread);
        }
      }
      if (towed && !ctx.reducedMotion && spread > 0) {
        const tail = rim[floats / 2]!;
        for (let i = 0; i <= floats; i += 2) {
          const p = rim[i]!;
          const t = (ctx.timeSec * 1.35 + i * 0.618) % 1;
          const strength = Math.sin(Math.PI * t) * spread;
          const reach = i === 0 || i === floats ? 0.13 : 0.065;
          const dx = (tail.x - p.x) * reach,
            dz = (tail.z - p.z) * reach;
          start.set(p.x + dx * t, p.waterY + 0.07, p.z + dz * t);
          end.set(start.x + dx * 0.42, start.y + 0.035 * strength, start.z + dz * 0.42);
          link(start, end, 0.16, wash, 0.46 * strength);
          link(start, end, 0.068, froth, 0.93 * strength);
        }
      }
      if (!ctx.reducedMotion && speed > 0.03) {
        for (let i = 0; i < floats; i += 3) {
          const p = rim[i]!;
          const t = (ctx.timeSec * 1.7 + i * 0.618) % 1;
          splash(p.x, p.waterY, p.z, (0.32 + 0.54 * speed) * speed, t, i);
        }
      }
      if (!ctx.reducedMotion && lift > 0.1) {
        for (let i = 0; i < floats; i++) {
          const a = i * 2.39996,
            t = (ctx.timeSec * 1.46 + i * 0.618) % 1;
          const v = 0.82 + 0.17 * Math.sin(a * 7) ** 2;
          const radius = bagRadius(phase, v);
          start.set(
            centre.x + radius * Math.cos(a),
            centre.y - depth * v - 3.1 * t * t,
            centre.z + radius * Math.sin(a),
          );
          end.copyFrom(start);
          end.y -= 0.036 + 0.29 * t;
          link(start, end, 0.023, froth, lift * (0.91 - 0.63 * t));
        }
      }
    },
    upload() {
      mesh.thinInstanceCount = used;
      mesh.thinInstanceBufferUpdated('matrix');
    },
  };
}
