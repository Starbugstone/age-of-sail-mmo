import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { type Matrix, Vector2, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/fogFragment';
import '@babylonjs/core/Shaders/ShadersInclude/fogFragmentDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/fogVertex';
import '@babylonjs/core/Shaders/ShadersInclude/fogVertexDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import type { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  type FrameContext,
  type QualityPreset,
  type WeatherState,
  type WindAssistMode,
  type WindState,
} from '@aos/contracts';

const TRAIL_BUDGET = { low: 4, medium: 5, high: 6 } satisfies Record<QualityPreset, number>;
const TRAIL_CAPACITY = 12;
const TRAIL_SEGMENTS = 40;
const HULL_RADIUS_M = 25;
const RIG_TOP_M = 36;
const BOUND_SIDES = [-1, 1] as const;

const vertexSource = `
precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
#include<fogVertexDeclaration>
uniform mat4 view;
uniform mat4 viewProjection;
uniform float trailDark, trailOvercast, trailStatic, trailPixel;
varying vec2 brush;
varying float opacity, tint;

vec3 windPath(float s, vec3 origin, vec2 downwind, float size, float amplitude, float seed, float curl) {
  float body = mix(s, min(s, .68), curl);
  float wave = 6.2831853 * (mix(1.34, 1.48, seed) * body + seed);
  float taper = 1. - curl * smoothstep(.49, .68, body);
  float along = (body - .5) * size;
  float sway = taper * .70 * amplitude * sin(wave + .4);
  float rise = amplitude * (taper * .85 * sin(wave) + (2. * seed - 1.) * (body - .5) * .28);

  // The downwind spine rolls up through an open, rising spiral. A 25° crosswind tilt
  // presents part of the curl to a camera looking along the wind.
  float turn = clamp((s - .68) / .32, 0., 1.);
  float angle = mix(4.63, 5.29, seed) * turn;
  float radius = amplitude * mix(.91, 1.19, turn);
  float roll = radius * sin(angle) + amplitude * 1.24 * turn;
  along += curl * .90631 * roll;
  sway += curl * .42262 * roll * sign(seed - .5);
  rise += curl * (radius * (1. - cos(angle)) + .97 * amplitude * turn * turn);

  vec2 lateral = vec2(-downwind.y, downwind.x);
  vec2 p = origin.xz + downwind * along + lateral * sway;
  return vec3(p.x, origin.y + rise, p.y);
}

void main() {
  vec4 timing = vec4(1., .5, 1., .5);
  vec4 shape = vec4(1., .1, 0., 0.);
  float seed = .5;
  vec2 downwind = vec2(0., 1.);
  vec3 origin = vec3(0.);
  #ifdef INSTANCES
  timing = world0;
  shape = world1;
  seed = world2.y;
  downwind = world2.xz;
  origin = world3.xyz;
  #endif
  float size = timing.x;
  float phase = timing.y;
  float u = position.x;
  // The brush travels over a fixed path about 1.5 times the length of the visible stroke.
  float progress = phase * 1.67;
  float head = mix(min(progress, 1.), 1., trailStatic);
  float tail = mix(max(progress - .67, 0.), .23, trailStatic);
  float s = mix(tail, head, u);
  vec3 p = windPath(s, origin, downwind, size, shape.x, seed, shape.y);
  vec4 clip = viewProjection * vec4(p, 1.);

  // Extrude the projected centreline, keeping a stable fallback for a nearly end-on segment.
  vec4 a = viewProjection * vec4(windPath(max(0., s - .009), origin, downwind, size, shape.x, seed, shape.y), 1.);
  vec4 b = viewProjection * vec4(windPath(min(1., s + .009), origin, downwind, size, shape.x, seed, shape.y), 1.);
  vec2 scale = vec2(shape.z, 1.);
  vec2 tangent = (b.xy / b.w - a.xy / a.w) * scale;
  vec2 fallback = vec2(downwind.x, .60);
  vec2 along = normalize(dot(tangent, tangent) > 1e-8 ? tangent : fallback);
  vec2 normal = vec2(-along.y, along.x);
  float shoulder = smoothstep(.14, .88, u);
  float taper = mix(.16, 1., shoulder) * (1. - .43 * smoothstep(.94, 1., u));
  float width = min(max(shape.w * taper, 1.1 * trailPixel * clip.w), .0125 * clip.w);
  clip.xy += normal / scale * (width * position.z);

  float pulse = smoothstep(0., .14, phase) * (1. - smoothstep(.86, 1., phase));
  float weather = mix(1., .81, trailOvercast) * mix(1., .53, trailDark);
  opacity = mix(pulse, .82, trailStatic) * timing.z * weather;
  tint = timing.w;
  brush = vec2(u, position.z);
  vec4 worldPos = vec4(p, 1.);
  #include<fogVertex>
  gl_Position = clip;
}`;

const fragmentSource = `
precision highp float;
#include<fogFragmentDeclaration>
varying vec2 brush;
varying float opacity, tint;
uniform float trailDark, trailOvercast;

float brushSeed(float cell) {
  float grain = fract(cell * .1031);
  grain *= grain + 33.33;
  return fract(grain * (grain + grain));
}

void main() {
  float u = brush.x;
  float edge = abs(brush.y);
  float sampleAt = u * 51. + tint * 231. + brush.y * 1.4;
  float cell = floor(sampleAt);
  float grain = mix(brushSeed(cell), brushSeed(cell + 1.), smoothstep(0., 1., fract(sampleAt)));
  float core = exp(-4.2 * edge * edge);
  float halo = 1. - smoothstep(.12, 1., edge);
  float feather = 1. - smoothstep(.77, 1., edge);
  float pigment = mix(.86, 1., grain);
  float head = smoothstep(.12, .91, u);
  float tips = head * (1. - smoothstep(.95, 1., u));
  vec3 mist = mix(vec3(.91, .92, .87), vec3(.98, .93, .83), tint);
  mist = mix(mist, vec3(.48, .57, .64), trailOvercast);
  mist = mix(mist, vec3(.50, .61, .67), trailDark);
  vec4 color = vec4(mist * mix(.72, 1., head), opacity * mix(halo, core, .67) * feather * pigment * tips);
  // The scene fog already attenuates pigment toward the air colour.
  // Attenuating alpha again makes thin ribbons disappear twice into the same haze.
  #include<fogFragment>
  gl_FragColor = color;
}`;

interface Trail {
  readonly centre: Vector3;
  readonly downwind: Vector2;
  readonly tint: number;
  ageStart: number;
  life: number;
  seed: number;
  size: number;
  spawnRange: number;
  curl: boolean;
  live: boolean;
  selected: boolean;
  opacity: number;
  availableAt: number;
}

interface Bounds {
  left: number;
  right: number;
  low: number;
  high: number;
}

function projectTrail(trail: Trail, matrix: Matrix, p: Vector3, bounds: Bounds, tail = 0, head = 1): boolean {
  const { downwind } = trail;
  const size = trail.size;
  const amplitude = size * 0.078;
  const curl = trail.curl && head > 0.68;
  const start = (curl ? Math.min(tail, 0.58) : tail) - 0.51;
  const end = (curl ? Math.max(head, 0.92) : head) - 0.49;
  const m = matrix.m;
  bounds.left = bounds.low = Infinity;
  bounds.right = bounds.high = -Infinity;
  let behind = 0;
  for (const tip of BOUND_SIDES) {
    for (const side of BOUND_SIDES) {
      for (const top of BOUND_SIDES) {
        const along = (tip < 0 ? start : end) * size;
        const across = side * amplitude * (curl ? 1.75 : 0.75);
        p.set(
          trail.centre.x + downwind.x * along - downwind.y * across,
          trail.centre.y + top * amplitude * (curl && top > 0 ? 3.2 : 1),
          trail.centre.z + downwind.y * along + downwind.x * across,
        );
        if (p.x * m[3]! + p.y * m[7]! + p.z * m[11]! + m[15]! <= 0.5) {
          behind++;
          continue;
        }
        Vector3.TransformCoordinatesToRef(p, matrix, p);
        bounds.left = Math.min(bounds.left, p.x);
        bounds.right = Math.max(bounds.right, p.x);
        bounds.low = Math.min(bounds.low, p.y);
        bounds.high = Math.max(bounds.high, p.y);
      }
    }
  }
  if (behind > 0 && behind < 8) {
    bounds.left = bounds.low = -Infinity;
    bounds.right = bounds.high = Infinity;
  }
  return behind === 8 || bounds.left > 1.04 || bounds.right < -1.04 || bounds.low > 1.04 || bounds.high < -1.04;
}

function hullClearance(trail: Trail, ship: Vector3): number {
  // Check a conservative capsule around the entire path against the hull and rigging.
  if (trail.centre.y - trail.size * 0.098 > RIG_TOP_M) return Infinity;
  const dx = trail.centre.x - ship.x;
  const dz = trail.centre.z - ship.z;
  const { downwind } = trail;
  const along = clamp(dx * downwind.x + dz * downwind.y, -0.53 * trail.size, 0.53 * trail.size);
  return Math.hypot(dx - downwind.x * along, dz - downwind.y * along) - HULL_RADIUS_M - 0.15 * trail.size;
}

function shipGap(bounds: Bounds, ship: Bounds): number {
  return Math.max(bounds.left - ship.right, ship.left - bounds.right, bounds.low - ship.high, ship.low - bounds.high);
}

export function createWindAssist(scene: Scene) {
  const mesh = new Mesh('Wind trails', scene);
  const geometry = new VertexData();
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= TRAIL_SEGMENTS; i++) {
    const u = i / TRAIL_SEGMENTS;
    positions.push(u, 0, -1, u, 0, 1);
    if (i < TRAIL_SEGMENTS) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  geometry.positions = positions;
  geometry.indices = indices;
  geometry.applyToMesh(mesh);

  const matrices = new Float32Array(TRAIL_CAPACITY * 16);
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;

  const mat = new ShaderMaterial(
    'Wind trail pigment',
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position'],
      uniforms: ['view', 'viewProjection', 'trailStatic', 'trailDark', 'trailOvercast', 'trailPixel'],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.setEnabled(false);

  const trails: Trail[] = Array.from({ length: TRAIL_CAPACITY }, (_, index) => ({
    centre: new Vector3(),
    downwind: new Vector2(),
    tint: 0.08 + (0.84 * (index + 0.5)) / TRAIL_CAPACITY,
    ageStart: 0,
    life: 3.25,
    seed: 0,
    size: 0,
    spawnRange: 0,
    curl: false,
    live: false,
    selected: false,
    opacity: 0,
    availableAt: -Infinity,
  }));
  const downwind = new Vector2();
  const sight = new Vector3();
  const point = new Vector3();
  const previousFocus = new Vector3();
  const bounds = { left: 0, right: 0, low: 0, high: 0 };
  const ship = { left: 0, right: 0, low: 0, high: 0 };
  let lastTime: number | undefined;
  let lastStatic = false;
  let nextSpawn = 0;
  let nextSlot = 0;
  let randomState = 15593;

  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };

  return {
    update(
      ctx: FrameContext,
      wind: WindState,
      mode: WindAssistMode,
      quality: QualityPreset,
      night: number,
      weather: WeatherState,
    ) {
      const frameStart = Math.min(lastTime ?? ctx.timeSec, ctx.timeSec);
      lastTime = ctx.timeSec;
      const on = mode !== 'off' && wind.speedMs > 0;
      const justEnabled = on && !mesh.isEnabled();
      if (mesh.isEnabled() !== on) mesh.setEnabled(on);
      if (!on) return;

      const still = mode === 'static' || !!ctx.reducedMotion;
      const resumeMotion = !still && lastStatic;
      lastStatic = still;
      const gust = !still && (wind.gust ?? 1) > 1.08;
      const budget = Math.min(6, TRAIL_BUDGET[quality] + Number(gust) - Number(still && quality !== 'low'));
      const population = budget + 4;
      const camera = ctx.camera;
      const eye = camera.globalPosition;
      ctx.focus.subtractToRef(eye, sight);
      const range = sight.length();
      const cameraCut = Vector3.DistanceSquared(previousFocus, ctx.focus) > Math.max(50, range) ** 2;
      previousFocus.copyFrom(ctx.focus);
      sight.scaleInPlace(1 / range);
      const flat = Math.hypot(sight.x, sight.z);
      const fx = sight.x / flat;
      const fz = sight.z / flat;
      const projection = camera.getProjectionMatrix().m;
      const viewProjection = camera.getTransformationMatrix();
      const scale = projection[5]! / projection[0]!;
      const floor = 4 + 0.8 * weather.significantHeightM;
      downwind.set(-Math.sin(wind.fromRad), -Math.cos(wind.fromRad));

      ship.right = clamp((projection[0]! * 18) / range, 0.14, 0.43);
      ship.left = -ship.right;
      point.set(ctx.focus.x, -6, ctx.focus.z);
      Vector3.TransformCoordinatesToRef(point, viewProjection, point);
      ship.low = Math.min(-0.2, point.y - 0.03);
      point.set(ctx.focus.x, RIG_TOP_M, ctx.focus.z);
      Vector3.TransformCoordinatesToRef(point, viewProjection, point);
      ship.high = Math.max(0.2, point.y + 0.03);

      if (justEnabled) {
        for (const trail of trails) {
          trail.live = false;
          trail.availableAt = -Infinity;
        }
        nextSpawn = ctx.timeSec;
        nextSlot = 0;
        randomState = 15593;
      }

      let live = 0;
      let visible = 0;
      for (const trail of trails) {
        if (!trail.live) continue;
        if (resumeMotion) trail.ageStart = ctx.timeSec - trail.life * 0.58;
        if (!still && ctx.timeSec - trail.ageStart >= trail.life) {
          trail.availableAt = trail.ageStart + trail.life;
          trail.live = false;
          continue;
        }
        const outside = projectTrail(trail, viewProjection, point, bounds);
        const leftField =
          Math.hypot(trail.centre.x - ctx.focus.x, trail.centre.z - ctx.focus.z) > 1.9 * trail.spawnRange + 100;
        if (outside && (cameraCut || leftField)) {
          trail.availableAt = ctx.timeSec;
          trail.live = false;
          continue;
        }
        const phase = clamp((ctx.timeSec - trail.ageStart) / trail.life, 0, 1);
        const progress = 1.67 * phase;
        const tail = still ? 0.23 : Math.max(progress - 0.67, 0);
        const head = still ? 1 : Math.min(progress, 1);
        const windowOutside = projectTrail(trail, viewProjection, point, bounds, tail, head);
        const clearance = clamp(shipGap(bounds, ship) / 0.065, 0, 1);
        const hull = clamp(hullClearance(trail, ctx.focus) / 3, 0, 1);
        const height = clamp((trail.centre.y - 0.098 * trail.size - floor) / 0.7, 0, 1);
        trail.opacity = windowOutside ? 0 : clearance * hull * height;
        if (trail.opacity > 0 && (still || (phase >= 0.14 && phase <= 0.87))) visible++;
        if (trail.opacity <= 0) trail.selected = false;
        live++;
      }

      // Sample the view at birth only. Height, distance and azimuth have independent jitter.
      // Live anchors are never steered by the camera or relocated to keep a screen quota.
      for (let tries = 0; live < population && ctx.timeSec >= nextSpawn && tries < TRAIL_CAPACITY; tries++) {
        const trail = trails[nextSlot]!;
        nextSlot = (nextSlot + 1) % TRAIL_CAPACITY;
        const bornAt = Math.max(frameStart, nextSpawn, trail.availableAt);
        if (trail.live || bornAt > ctx.timeSec) continue;
        const inView = visible < budget;
        trail.downwind.copyFrom(downwind);
        for (let attempt = 0; attempt < 36; attempt++) {
          const depth = Math.min(
            Math.max(49, range * (0.53 + 1.06 * random())),
            Math.max(130, 0.47 * weather.visibilityM),
          );
          const altitude = 1 + (33 + 1.11 * Math.max(0, eye.y - 12)) * random() ** 1.75;
          const bearing = 1.82 * (random() - 0.5);
          trail.seed = random();
          const sizeRatio = 0.255 + 0.13 * clamp((range - 47) / 90, 0, 1);
          trail.size = Math.min(depth * sizeRatio, 218) * (0.88 + 0.24 * trail.seed);
          trail.curl = trail.seed > 0.65;
          const height = floor + altitude + trail.size * 0.107;
          const distance = (depth - (height - eye.y) * sight.y) / flat;
          const side = (bearing * depth) / projection[0]!;
          if (inView) {
            trail.centre.set(eye.x + fx * distance + fz * side, height, eye.z + fz * distance - fx * side);
          } else {
            // A few strokes circulate around the ship in world space, outside the initial shot.
            // These are already in the air when an orbit brings them into view.
            const azimuth = random() * Math.PI * 2;
            const radius = Math.max(70, range) * (0.46 + 0.98 * random());
            trail.centre.set(
              ctx.focus.x + Math.cos(azimuth) * radius,
              height,
              ctx.focus.z + Math.sin(azimuth) * radius,
            );
          }
          if (hullClearance(trail, ctx.focus) < 3) continue;
          const outside = projectTrail(trail, viewProjection, point, bounds);
          const fullyFramed =
            !outside &&
            shipGap(bounds, ship) >= 0.075 &&
            bounds.left >= -0.98 &&
            bounds.right <= 0.98 &&
            bounds.low >= -0.98 &&
            bounds.high <= 0.98;
          if (inView && !fullyFramed) continue;
          if (
            trails.some(
              (other) => other.live && Vector3.DistanceSquared(other.centre, trail.centre) < (0.53 * trail.size) ** 2,
            )
          )
            continue;

          // Effective wind speed sets the pace of the brush, while the path stays fixed in the world.
          trail.life = clamp(5.1 / Math.sqrt(wind.speedMs), 1.55, 3.05) * (1.3 + 0.25 * random());
          const seedField = justEnabled || cameraCut;
          const seedAge = 0.26 + 0.48 * ((live * 0.618 + 0.19) % 1);
          trail.ageStart = seedField && !still ? ctx.timeSec - seedAge * trail.life : bornAt;
          trail.spawnRange = range;
          trail.live = true;
          trail.selected = false;
          trail.opacity = outside ? 0 : clamp(shipGap(bounds, ship) / 0.065, 0, 1);
          live++;
          if (inView) visible++;
          // A frame-stepped voyage can cross several scheduled births in one render.
          if (!seedField) nextSpawn = bornAt + 0.19 + 0.09 * random();
          break;
        }
      }
      if (live < population && nextSpawn <= ctx.timeSec) nextSpawn = ctx.timeSec + 0.12;

      let selected = 0;
      for (const trail of trails) {
        if (!trail.live || trail.opacity <= 0 || !trail.selected || selected >= budget) trail.selected = false;
        else selected++;
      }
      for (const trail of trails) {
        if (selected === budget) break;
        if (!trail.live || trail.opacity <= 0 || trail.selected) continue;
        trail.selected = true;
        selected++;
      }

      let count = 0;
      for (const trail of trails) {
        if (!trail.selected) continue;
        const k = count++ * 16;
        matrices[k] = trail.size;
        matrices[k + 1] = still ? 0.5 : clamp((ctx.timeSec - trail.ageStart) / trail.life, 0, 1);
        matrices[k + 2] = trail.opacity;
        matrices[k + 3] = trail.tint;
        matrices[k + 4] = trail.size * 0.078;
        matrices[k + 5] = Number(trail.curl);
        matrices[k + 6] = scale;
        matrices[k + 7] = (0.017 * trail.size + 0.038) * projection[5]!;
        matrices[k + 8] = trail.downwind.x;
        matrices[k + 9] = trail.seed;
        matrices[k + 10] = trail.downwind.y;
        matrices[k + 12] = trail.centre.x;
        matrices[k + 13] = trail.centre.y;
        matrices[k + 14] = trail.centre.z;
        matrices[k + 15] = 1;
      }
      mesh.isVisible = count > 0;
      mesh.thinInstanceCount = count;
      mesh.thinInstanceBufferUpdated('matrix');
      mat
        .setFloat('trailStatic', Number(still))
        .setFloat('trailPixel', 2 / scene.getEngine().getRenderHeight())
        .setFloat('trailDark', night)
        .setFloat('trailOvercast', weather.overcast);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
