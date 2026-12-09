import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { type Matrix, Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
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
  type Vec2,
  type WakeSource,
  type WeatherState,
  type WindAssistMode,
  type WindState,
} from '@aos/contracts';

const TRAIL_BUDGET = { low: 20, medium: 30, high: 42 } satisfies Record<QualityPreset, number>;
const VISIBLE_TARGET = { low: 4, medium: 5, high: 6 } satisfies Record<QualityPreset, number>;
const TRAIL_CAPACITY = TRAIL_BUDGET.high;
const TRAIL_SEGMENTS = 40;
const READABLE_SPAN = 0.065;
const AMPLITUDE_RATIO = 0.043;
const VESSEL_RADIUS_M = 14;
const VESSEL_RIG_TOP_M = 37;
const BOUND_SIDES = [-1, 1] as const;

const vertexSource = `
precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
#include<fogVertexDeclaration>
uniform mat4 view;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform vec2 halfViewport;
uniform float trailDark, trailOvercast, trailStatic;
varying vec3 viewPosition, trailPosition;
varying vec2 brush;
varying float opacity, tint, coverage;

vec3 windPath(float s, vec3 origin, vec2 downwind, float size, float amplitude, float seed, float curl) {
  float wave = 6.2831853 * (mix(1.25, 1.65, seed) * s + seed);
  float shoulder = 1. - .9 * curl * smoothstep(.71, .91, s);
  float turn = clamp((s - .74) / .26, 0., 1.);
  float tip = curl * turn * turn;
  // The tip curves up and across the airflow while the spine keeps advancing downwind.
  float along = (s - .5) * size;
  float sway = amplitude * (shoulder * .76 * sin(wave + .24) + .48 * tip * sign(seed - .5));
  float rise = amplitude * (shoulder * .57 * sin(wave) + (2. * seed - 1.) * (s - .5) * .28 + 1.48 * tip);

  vec2 lateral = vec2(-downwind.y, downwind.x);
  vec2 p = origin.xz + downwind * along + lateral * sway;
  return vec3(p.x, origin.y + rise, p.y);
}

void main() {
  vec4 timing = vec4(1., .5, 1., .5);
  vec4 shape = vec4(1., 0., .35, 0.);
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
  // The leading ink unfurls downwind as the tail starts to dissolve.
  float front = mix(.24, 1., smoothstep(0., .67, phase));
  float back = .69 * smoothstep(.23, 1., phase);
  float s = mix(mix(back, front, u), u, trailStatic);
  vec3 p = windPath(s, origin, downwind, size, shape.x, seed, shape.y);
  vec3 a = windPath(max(0., s - .009), origin, downwind, size, shape.x, seed, shape.y);
  vec3 b = windPath(min(1., s + .009), origin, downwind, size, shape.x, seed, shape.y);
  vec3 tangent = normalize(b - a);
  vec3 across = cross(tangent, normalize(cameraPosition - p));
  vec3 fallback = vec3(-downwind.y, 0., downwind.x);
  float facing = length(across);
  vec3 normal = normalize(facing > .01 ? across : fallback);
  float taper = mix(.4, 1., smoothstep(.03, .79, u)) * (1. - .54 * smoothstep(.89, 1., u));
  float physical = shape.z * taper;
  vec4 clip = viewProjection * vec4(p, 1.);
  vec4 side = viewProjection * vec4(normal, 0.);
  float w = max(clip.w, .5);
  float pixelsPerM = length((side.xy - clip.xy * side.w / w) * halfViewport) / w;
  // Broaden sub-pixel geometry for raster coverage and dilute the ink proportionally.
  float raster = max(physical, min(2., 1.5 / max(pixelsPerM, .01)));
  coverage = physical / raster;
  p += normal * (raster * position.z);

  float pulse = smoothstep(0., .20, phase) * (1. - smoothstep(.66, 1., phase));
  float weather = mix(1., .81, trailOvercast) * mix(1., .53, trailDark);
  opacity = mix(pulse, .78, trailStatic) * timing.z * weather * mix(.2, 1., smoothstep(.04, .19, facing));
  tint = timing.w;
  brush = vec2(u, position.z);
  vec4 worldPos = vec4(p, 1.);
  trailPosition = p;
  viewPosition = (view * worldPos).xyz;
  #include<fogVertex>
  gl_Position = viewProjection * worldPos;
}`;

const fragmentSource = `
precision highp float;
#include<fogFragmentDeclaration>
varying vec3 viewPosition, trailPosition;
varying vec2 brush;
varying float opacity, tint, coverage;
uniform float trailDark, trailOvercast;
uniform vec4 trailVessel;
uniform float trailVesselHalfSpine;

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
  float core = exp(-8. * edge * edge);
  float halo = 1. - smoothstep(.04, .98, edge);
  float feather = 1. - smoothstep(.77, 1., edge);
  float pigment = mix(.77, 1., grain);
  float head = smoothstep(.02, .78, u);
  float tips = head * (1. - smoothstep(.87, 1., u));
  vec3 mist = mix(vec3(.91, .92, .87), vec3(.98, .93, .83), tint);
  mist = mix(mist, vec3(.48, .57, .64), trailOvercast);
  mist = mix(mist, vec3(.50, .61, .67), trailDark);
  float distanceM = length(viewPosition);
  float distanceFade = smoothstep(20., 56., distanceM) * (1. - .33 * smoothstep(310., 1050., distanceM));
  vec2 shipOffset = trailPosition.xz - trailVessel.xy;
  float alongShip = clamp(dot(shipOffset, trailVessel.zw), -trailVesselHalfSpine, trailVesselHalfSpine);
  float clearOfHull = smoothstep(${VESSEL_RADIUS_M}., ${VESSEL_RADIUS_M + 8}., length(shipOffset - trailVessel.zw * alongShip));
  float clearOfRig = smoothstep(${VESSEL_RIG_TOP_M}., ${VESSEL_RIG_TOP_M + 6}., trailPosition.y);
  float clearOfShip = mix(clearOfHull, 1., clearOfRig);
  vec4 color = vec4(mist * mix(.75, 1., head), .65 * opacity * distanceFade * clearOfShip * coverage * mix(halo, core, .74) * feather * pigment * tips);
  #include<fogFragment>
  #ifdef FOG
  color.a *= fog;
  #endif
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
  halfWidthM: number;
  spawnRange: number;
  curl: boolean;
  live: boolean;
  selected: boolean;
  outside: boolean;
  readable: boolean;
  opacity: number;
  availableAt: number;
}

interface Bounds {
  left: number;
  right: number;
  low: number;
  high: number;
}

function outsideFrustum(trail: Trail, matrix: Matrix, p: Vector3, bounds: Bounds): boolean {
  const { downwind } = trail;
  const size = trail.size;
  const amplitude = size * AMPLITUDE_RATIO + 2;
  const m = matrix.m;
  bounds.left = bounds.low = Infinity;
  bounds.right = bounds.high = -Infinity;
  let behind = 0;
  for (const tip of BOUND_SIDES) {
    for (const side of BOUND_SIDES) {
      for (const top of BOUND_SIDES) {
        const along = tip * 0.51 * size;
        const across = side * amplitude;
        p.set(
          trail.centre.x + downwind.x * along - downwind.y * across,
          trail.centre.y + top * amplitude * (trail.curl && top > 0 ? 3.6 : 1),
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
  if (behind === 8) return true;
  return behind === 0 && (bounds.left > 1.04 || bounds.right < -1.04 || bounds.low > 1.04 || bounds.high < -1.04);
}

// Project the ink-bearing part of the centreline to keep newly spawned trails legible.
function projectedSpan(trail: Trail, matrix: Matrix, p: Vector3): number {
  const { centre, downwind, size, seed, curl } = trail;
  const amplitude = size * AMPLITUDE_RATIO;
  const slope = (2 * seed - 1) * 0.28;
  const m = matrix.m;
  let inkLeft = Infinity;
  let inkRight = -Infinity;
  let inkLow = Infinity;
  let inkHigh = -Infinity;
  for (let sample = 0; sample <= 12; sample++) {
    const s = 0.32 + (0.64 * sample) / 12;
    const wave = 2 * Math.PI * ((1.25 + 0.4 * seed) * s + seed);
    const fade = clamp((s - 0.71) / 0.2, 0, 1);
    const shoulder = curl ? 1 - 0.9 * fade * fade * (3 - 2 * fade) : 1;
    const turn = clamp((s - 0.74) / 0.26, 0, 1);
    const tip = curl ? turn * turn : 0;
    const along = (s - 0.5) * size;
    const sway = amplitude * (shoulder * 0.76 * Math.sin(wave + 0.24) + 0.48 * tip * Math.sign(seed - 0.5));
    const rise = amplitude * (shoulder * 0.57 * Math.sin(wave) + slope * (s - 0.5) + 1.48 * tip);
    p.set(
      centre.x + downwind.x * along - downwind.y * sway,
      centre.y + rise,
      centre.z + downwind.y * along + downwind.x * sway,
    );
    if (p.x * m[3]! + p.y * m[7]! + p.z * m[11]! + m[15]! <= 0.5) return 0;
    Vector3.TransformCoordinatesToRef(p, matrix, p);
    if (Math.abs(p.x) > 0.98 || Math.abs(p.y) > 0.98) continue;
    inkLeft = Math.min(inkLeft, p.x);
    inkRight = Math.max(inkRight, p.x);
    inkLow = Math.min(inkLow, p.y);
    inkHigh = Math.max(inkHigh, p.y);
  }
  if (inkLeft === Infinity) return 0;
  return Math.hypot(inkRight - inkLeft, (inkHigh - inkLow) / 1.6);
}

function overlapsVessel(trail: Trail, ship: Vec2, halfSpine: number): boolean {
  const padding = AMPLITUDE_RATIO * trail.size + trail.halfWidthM;
  if (trail.centre.y - padding > VESSEL_RIG_TOP_M) return false;
  const dx = trail.centre.x - ship.x;
  const dz = trail.centre.z - ship.z;
  const { x, y } = trail.downwind;
  const along = clamp(dx * x + dz * y, -0.51 * trail.size, 0.51 * trail.size);
  return Math.hypot(dx - x * along, dz - y * along) < VESSEL_RADIUS_M + halfSpine + padding;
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
      uniforms: [
        'view',
        'viewProjection',
        'cameraPosition',
        'halfViewport',
        'trailStatic',
        'trailDark',
        'trailOvercast',
        'trailVessel',
        'trailVesselHalfSpine',
      ],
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
    halfWidthM: 0,
    spawnRange: 0,
    curl: false,
    live: false,
    selected: false,
    outside: true,
    readable: false,
    opacity: 0,
    availableAt: -Infinity,
  }));
  const downwind = new Vector2();
  const sight = new Vector3();
  const point = new Vector3();
  const halfViewport = new Vector2();
  const vessel = new Vector4();
  const previousFocus = new Vector3();
  const bounds = { left: 0, right: 0, low: 0, high: 0 };
  let lastTime: number | undefined;
  let fieldTime = 0;
  let lastStatic = false;
  let nextSpawn = 0;
  let nextSlot = 0;
  let nextStratum = 0;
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
      player?: WakeSource,
    ) {
      const elapsed = Math.max(0, ctx.timeSec - (lastTime ?? ctx.timeSec));
      lastTime = ctx.timeSec;
      const on = mode !== 'off' && wind.speedMs > 0;
      const justEnabled = on && !mesh.isEnabled();
      if (mesh.isEnabled() !== on) mesh.setEnabled(on);
      if (!on) return;

      const still = mode === 'static' || !!ctx.reducedMotion;
      const frameStart = fieldTime;
      const dt = still || lastStatic || justEnabled ? 0 : elapsed;
      fieldTime += dt;
      lastStatic = still;
      const gust = !still && (wind.gust ?? 1) > 1.08;
      const budget = Math.min(6, VISIBLE_TARGET[quality] + Number(gust) - Number(still && quality !== 'low'));
      const minimum = Math.min(3, budget);
      const population = TRAIL_BUDGET[quality];
      const camera = ctx.camera;
      const eye = camera.globalPosition;
      ctx.focus.subtractToRef(eye, sight);
      const range = sight.length();
      const cameraCut = Vector3.DistanceSquared(previousFocus, ctx.focus) > Math.max(50, 0.35 * range) ** 2;
      previousFocus.copyFrom(ctx.focus);
      sight.scaleInPlace(1 / range);
      const flat = Math.hypot(sight.x, sight.z);
      const fx = sight.x / flat;
      const fz = sight.z / flat;
      const projection = camera.getProjectionMatrix().m;
      const viewProjection = camera.getTransformationMatrix();
      const ship = player?.position() ?? ctx.focus;
      const heading = player?.headingRad() ?? 0;
      const halfSpine = Math.max(0, 0.66 * (player?.lengthM ?? 30) - VESSEL_RADIUS_M);
      const floor = 4 + 0.8 * weather.significantHeightM;
      downwind.set(-Math.sin(wind.fromRad), -Math.cos(wind.fromRad));

      const travelX = downwind.x * wind.speedMs * dt;
      const travelZ = downwind.y * wind.speedMs * dt;

      if (justEnabled) {
        for (const trail of trails) {
          trail.live = false;
          trail.availableAt = -Infinity;
        }
        nextSpawn = fieldTime;
        nextSlot = 0;
        nextStratum = 0;
        randomState = 15593;
      }

      let live = 0;
      let visible = 0;
      for (const trail of trails) {
        if (!trail.live) continue;
        if (!still && fieldTime - trail.ageStart >= trail.life) {
          trail.availableAt = trail.ageStart + trail.life;
          trail.live = false;
          continue;
        }
        trail.centre.x += travelX;
        trail.centre.z += travelZ;
        trail.outside = outsideFrustum(trail, viewProjection, point, bounds);
        const leftField =
          Math.hypot(trail.centre.x - ctx.focus.x, trail.centre.z - ctx.focus.z) > 1.9 * trail.spawnRange + 100;
        if (trail.outside && (cameraCut || leftField || still)) {
          trail.availableAt = fieldTime;
          trail.live = false;
          continue;
        }
        const height = clamp((trail.centre.y - AMPLITUDE_RATIO * trail.size - floor) / 0.7, 0, 1);
        trail.opacity = height;
        // A projected-length check can qualify a newcomer. An admitted ribbon keeps its slot
        // through its terminal fade even when its visible span changes along the way.
        trail.readable =
          !trail.outside &&
          height >= 0.84 &&
          (trail.selected || projectedSpan(trail, viewProjection, point) >= READABLE_SPAN);
        if (trail.readable) visible++;
        live++;
      }

      // Replenish a sparse shot even after a cut or a static orbit. Spare slots let the old
      // field fall out of frame naturally. Only the oldest fully off-screen anchor can be reused.
      for (let births = 0; births < population; births++) {
        const refill = visible < minimum;
        if (!refill && (live >= population || fieldTime < nextSpawn)) break;
        let slot = -1;
        let oldest = -1;
        for (let i = 0; i < TRAIL_CAPACITY; i++) {
          const index = (nextSlot + i) % TRAIL_CAPACITY;
          const candidate = trails[index]!;
          if (slot < 0 && !candidate.live && candidate.availableAt <= fieldTime) {
            slot = index;
            if (!refill || live < population) break;
          }
          if (
            candidate.live &&
            !candidate.selected &&
            candidate.outside &&
            (oldest < 0 || candidate.ageStart < trails[oldest]!.ageStart)
          ) {
            oldest = index;
          }
        }
        if (refill && (slot < 0 || live >= population)) slot = oldest;
        if (slot < 0) break;
        const trail = trails[slot]!;
        if (trail.live) live--;
        trail.live = false;
        nextSlot = (slot + 1) % TRAIL_CAPACITY;
        const bornAt = refill ? fieldTime : Math.max(frameStart, nextSpawn, trail.availableAt);
        const seedField = refill || justEnabled || cameraCut;
        const inView = visible < budget;
        trail.downwind.copyFrom(downwind);
        for (let attempt = 0; attempt < 63; attempt++) {
          const seedAge = 0.3 + 0.39 * ((slot * 0.618 + attempt * 0.382 + 0.19) % 1);
          const stratum = (nextStratum + Math.floor(attempt / 21)) % 3;
          const depthRatio = stratum === 0 ? 0.54 + 0.37 * random() : 1.02 + 0.55 * random();
          const depth = Math.min(Math.max(28, range * depthRatio), Math.max(175, 0.56 * weather.visibilityM));
          const jitter = random();
          const altitude = stratum === 0 ? 1 + 10 * jitter : stratum === 1 ? 7 + 18 * jitter : 25 + 25 * jitter;
          const bearing = 1.78 * (random() - 0.5);
          trail.seed = random();
          trail.size = Math.min(56, 7 + depth * 0.21) * (0.79 + 0.42 * trail.seed);
          trail.halfWidthM = 0.25 + 0.16 * trail.seed + 0.14 * clamp((trail.size - 18) / 30, 0, 1);
          trail.curl = trail.seed > 0.81;
          const height = floor + Math.max(altitude, trail.size * AMPLITUDE_RATIO + 0.92);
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
          if (overlapsVessel(trail, ship, halfSpine)) continue;
          const outside = outsideFrustum(trail, viewProjection, point, bounds);
          const span = outside ? 0 : projectedSpan(trail, viewProjection, point);
          if (inView && span < READABLE_SPAN) continue;
          let crowded = false;
          for (const other of trails) {
            if (
              other.live &&
              other.readable &&
              Vector3.DistanceSquared(other.centre, trail.centre) < (0.44 * trail.size) ** 2
            ) {
              crowded = true;
              break;
            }
          }
          if (crowded) continue;

          trail.life = 2.6 + 1.25 * random();
          trail.ageStart = seedField && !still ? fieldTime - seedAge * trail.life : bornAt;
          trail.spawnRange = range;
          trail.live = true;
          trail.selected = false;
          trail.outside = outside;
          trail.opacity = 1;
          trail.readable = span >= READABLE_SPAN;
          live++;
          if (trail.readable) visible++;
          nextStratum = (nextStratum + 1) % 3;
          // A frame-stepped voyage can cross several scheduled births in one render.
          if (!seedField) nextSpawn = bornAt + 0.13 + 0.09 * random();
          break;
        }
        if (!trail.live) break;
      }
      if (live < population && nextSpawn <= fieldTime) nextSpawn = fieldTime + 0.12;

      let selected = 0;
      for (const trail of trails) {
        if (trail.live && trail.selected) selected++;
      }
      for (const trail of trails) {
        if (selected >= budget) break;
        if (!trail.live || !trail.readable || trail.selected) continue;
        trail.selected = true;
        if (!still && !justEnabled && !cameraCut) trail.ageStart = fieldTime;
        selected++;
      }

      let count = 0;
      for (const trail of trails) {
        if (!trail.live || !trail.selected) continue;
        const k = count++ * 16;
        matrices[k] = trail.size;
        matrices[k + 1] = still ? 0.5 : clamp((fieldTime - trail.ageStart) / trail.life, 0, 1);
        matrices[k + 2] = trail.opacity;
        matrices[k + 3] = trail.tint;
        matrices[k + 4] = trail.size * AMPLITUDE_RATIO;
        matrices[k + 5] = Number(trail.curl);
        matrices[k + 6] = trail.halfWidthM;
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
      const engine = scene.getEngine();
      halfViewport.set(0.5 * engine.getRenderWidth(), 0.5 * engine.getRenderHeight());
      vessel.set(ship.x, ship.z, Math.sin(heading), Math.cos(heading));
      mat
        .setVector3('cameraPosition', eye)
        .setVector2('halfViewport', halfViewport)
        .setVector4('trailVessel', vessel)
        .setFloat('trailVesselHalfSpine', halfSpine)
        .setFloat('trailStatic', Number(still))
        .setFloat('trailDark', night)
        .setFloat('trailOvercast', weather.overcast);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
