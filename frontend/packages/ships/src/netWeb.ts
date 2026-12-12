import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { TAU, type FrameContext, type Vec3, type WaveSampler } from '@aos/contracts';
import type { NetPoint, NetPose } from './nets';

// Each instance is one span of rope, wet mesh or spray. Give a subpixel strand a
// filtered footprint so that the weave can recede without breaking into dots.
const vertexSource = `precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform float pixelAngle, darkness;
varying vec4 tint;
varying vec2 stroke;
void main(){
  #ifdef INSTANCES
  vec3 a=world0.xyz,b=world1.xyz;
  vec3 p=mix(a,b,position.x);
  vec3 side=cross(b-a,cameraPosition-p);
  side*=inversesqrt(max(.0000001,dot(side,side)));
  float pixel=length(cameraPosition-p)*pixelAngle;
  float width=max(pixel*.96,world0.w);
  p+=side*position.y*width;
  tint=vec4(world2.rgb*mix(vec3(1.),vec3(.32,.44,.55),darkness),world1.w*min(1.,world0.w/width));
  stroke=vec2(position.x*2.-1.,position.y);
  gl_Position=viewProjection*vec4(p,1.);
  #else
  gl_Position=vec4(0.);
  #endif
}`;
const fragmentSource = `precision highp float;
varying vec4 tint;
varying vec2 stroke;
void main(){
  float edge=smoothstep(.15,1.,abs(stroke.y));
  float shine=1.18-.52*edge-.25*stroke.y;
  gl_FragColor=vec4(tint.rgb*shine,tint.a*(1.-edge)*(1.-.24*stroke.x*stroke.x));
}`;

const rope = [0.72, 0.53, 0.3] as const,
  wet = [0.36, 0.52, 0.48] as const,
  twine = [0.49, 0.4, 0.26] as const,
  froth = [0.81, 0.94, 0.95] as const,
  wash = [0.34, 0.72, 0.77] as const;
type Tint = readonly [number, number, number];

export function makeWeb(scene: Scene) {
  const mesh = new Mesh('net knotted hemp', scene);
  const data = new VertexData();
  data.positions = [0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0];
  data.indices = [0, 1, 2, 2, 1, 3];
  data.applyToMesh(mesh);
  const material = new ShaderMaterial(
    mesh.name,
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'cameraPosition', 'pixelAngle', 'darkness'],
      needAlphaBlending: true,
    },
  );
  mesh.material = material;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  // 64 knots × 7 courses × 2 strands, plus 32 corks, two warps and spray.
  const strokes = new Float32Array(1536 * 16);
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
  }
  const rings = Array.from({ length: 2 }, () => Array.from({ length: 64 }, () => new Vector3()));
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

  return {
    mesh,
    splash,
    draw(
      ctx: FrameContext,
      rim: NetPoint[],
      n: number,
      rail: Vector3,
      mast: Vector3,
      centre: Vector3,
      phase: NetPose,
      depth: number,
      waves: WaveSampler,
    ) {
      used = 0;
      material
        .setFloat('pixelAngle', 0.85 / scene.getEngine().getRenderHeight())
        .setFloat('darkness', ctx.lampLevel ?? 0);
      const { spread, lift, trail } = phase;
      const speed = 4 * spread * (1 - spread);
      for (const to of [rim[0]!, rim[n - 3]!]) {
        start.copyFrom(rail);
        for (let j = 1; j <= 8; j++) {
          const t = j / 8;
          end.set(
            rail.x + (to.x - rail.x) * t,
            rail.y + (to.y - rail.y) * t - (0.22 + 0.92 * spread) * t * (1 - t),
            rail.z + (to.z - rail.z) * t,
          );
          link(start, end, 0.062, rope, 1);
          start.copyFrom(end);
        }
      }
      if (lift > 0) {
        const tension = Math.min(1, lift * 6);
        start.copyFrom(centre);
        start.y += 1.75;
        link(mast, start, 0.053, rope, tension);
        for (let i = 0; i < 4; i++) link(start, rim[Math.floor((i * n) / 4)]!, 0.042, rope, tension);
      }
      for (let i = 0; i < n; i++) {
        const p = rim[i]!,
          q = rim[(i + 1) % n]!;
        link(p, q, 0.064, rope, 1);
        if (!ctx.reducedMotion && speed > 0.03 && i % 3 === 0) {
          const t = (ctx.timeSec * 1.7 + i * 0.618) % 1;
          splash(p.x, p.waterY, p.z, (0.32 + 0.54 * speed) * speed, t, i);
        }
      }
      const rows = n === 32 ? 7 : 5;
      const knots = spread > 0.18 ? 2 * n : n;
      const dyed = spread > 0.5 ? wet : twine;
      for (let row = 0; row <= rows; row++) {
        const ring = rings[row % 2]!,
          previous = rings[1 - (row % 2)]!;
        const v = row / rows;
        // A weighted pocket has a rounded bottom. Only the upper diamonds
        // float on the surface film, fading into the opaque sea below.
        const taper = 0.96 * v ** 3 + 0.42 * spread * Math.min(1, row / 3) * (1 - v);
        for (let i = 0; i < knots; i++) {
          const u = ((i + 0.5 * (row % 2)) * n) / knots;
          const k = Math.floor(u),
            p = rim[k]!,
            q = rim[(k + 1) % n]!,
            f = u - k;
          const x = p.x + (q.x - p.x) * f,
            z = p.z + (q.z - p.z) * f;
          const px = x + (centre.x - x) * taper,
            pz = z + (centre.z - z) * taper;
          let y = p.y + (q.y - p.y) * f - depth * v;
          if (row === 2 && spread > 0) {
            const water = waves.heightAt?.(px, pz, ctx.timeSec) ?? waves.sample(px, pz, ctx.timeSec).height;
            y += (water + 0.018 - y) * spread;
          }
          if (row === 1) y += depth * v * spread;
          const point = ring[i]!.set(px, y, pz);
          if (row) {
            const opacity = (0.93 - 0.54 * spread * v) * (1 - 0.75 * trail);
            const width = 0.028 + 0.015 * spread;
            link(point, previous[i]!, width, dyed, opacity);
            link(point, previous[(i + knots + (row % 2 ? 1 : -1)) % knots]!, width, dyed, opacity);
          }
        }
      }
      if (!ctx.reducedMotion && lift > 0.1) {
        for (let i = 0; i < n; i++) {
          const a = i * 2.39996,
            t = (ctx.timeSec * 1.46 + i * 0.618) % 1;
          const radius = 0.28 + (0.64 * (i % 7)) / 7;
          start.set(
            centre.x + radius * Math.cos(a),
            centre.y - depth * (0.96 - 0.45 * radius) - 2.28 * t * t,
            centre.z + radius * Math.sin(a),
          );
          end.copyFrom(start);
          end.y -= 0.046 + 0.23 * t;
          link(start, end, 0.027, froth, (1 - phase.cleared) * (0.92 - 0.54 * t));
        }
      }
    },
    upload() {
      mesh.thinInstanceCount = used;
      mesh.thinInstanceBufferUpdated('matrix');
    },
  };
}
