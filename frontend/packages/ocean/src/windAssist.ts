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
const TRAIL_SEGMENTS = 32;
const CYCLE_SEC = 3.6;
const BOUND_SIDES = [-1, 1] as const;
const LANES = [
  { side: -1, depth: 0.9, height: 1, seed: 0.17, curl: false },
  { side: 1, depth: 1.0, height: 12, seed: 0.63, curl: false },
  { side: -1, depth: 1.45, height: 27, seed: 0.38, curl: true },
  { side: 1, depth: 0.78, height: 2, seed: 0.83, curl: false },
  { side: 1, depth: 1.53, height: 33, seed: 0.29, curl: true },
  { side: -1, depth: 1.16, height: 11, seed: 0.54, curl: false },
  { side: 1, depth: 1.25, height: 21, seed: 0.91, curl: false },
] as const;

const vertexSource = `
precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
#include<fogVertexDeclaration>
uniform mat4 view;
uniform mat4 viewProjection;
uniform vec2 trailDownwind;
uniform float trailDark, trailOvercast, trailStatic;
varying vec2 brush;
varying float opacity, tint;

vec3 windPath(float s, vec3 origin, float size, float amplitude, float seed, float curl) {
  float wave = 6.2831853 * (mix(1.34, 1.48, seed) * s + seed);
  float body = 1. - .82 * curl * smoothstep(.64, .89, s);
  float sway = body * .62 * amplitude * sin(wave + .4);
  float rise = amplitude * (body * .77 * sin(wave) + (2. * seed - 1.) * (s - .5) * .34);

  // The hook turns in the crosswind/vertical plane while the downwind coordinate keeps increasing.
  // Leave the last quadrant open and lift the hook away from the body of the stroke.
  float turn = smoothstep(.68, 1., s);
  float angle = 4.40 * turn;
  sway += curl * amplitude * .87 * sin(angle);
  rise += curl * amplitude * (.72 * turn + .71 * (1. - cos(angle)));

  vec2 lateral = vec2(-trailDownwind.y, trailDownwind.x);
  vec2 p = origin.xz + trailDownwind * ((s - .5) * size) + lateral * sway;
  return vec3(p.x, origin.y + rise, p.y);
}

void main() {
  vec4 timing = vec4(1., .5, 1., .5);
  vec4 shape = vec4(1., .1, 0., 0.);
  vec3 origin = vec3(0.);
  #ifdef INSTANCES
  timing = world0;
  shape = world1;
  origin = world3.xyz;
  #endif
  float size = timing.x;
  float phase = timing.y;
  float u = position.x;
  float head = mix(smoothstep(0., .14, phase), 1., trailStatic);
  float tail = (1. - trailStatic) * smoothstep(.86, 1., phase);
  float s = mix(tail, head, u);
  vec3 p = windPath(s, origin, size, shape.x, timing.w, shape.y);
  vec4 clip = viewProjection * vec4(p, 1.);

  // Expand in the view plane. The full projected chord gives even an end-on ribbon a stable
  // orientation. Limit local rotation so bends cannot reverse the two sides of the strip.
  vec4 a = viewProjection * vec4(windPath(0., origin, size, shape.x, timing.w, shape.y), 1.);
  vec4 b = viewProjection * vec4(windPath(1., origin, size, shape.x, timing.w, shape.y), 1.);
  vec2 scale = vec2(shape.z, 1.);
  vec2 chord = (b.xy / b.w - a.xy / a.w) * scale;
  vec2 along = normalize(chord + vec2(.0001, .0001));
  vec2 across = vec2(-along.y, along.x);
  vec4 ahead = viewProjection * vec4(windPath(s + .008, origin, size, shape.x, timing.w, shape.y), 1.);
  vec2 tangent = (ahead.xy / ahead.w - clip.xy / clip.w) * scale;
  float forward = max(dot(tangent, along), .00025);
  vec2 normal = normalize(across * forward - along * clamp(dot(tangent, across), -1.5 * forward, 1.5 * forward));
  float taper = mix(.13, 1., smoothstep(.05, .86, u)) * (1. - .62 * smoothstep(.91, 1., u));
  float width = min(shape.w, .0125 * clip.w) * taper;
  clip.xy += normal / scale * (width * position.z);

  float pulse = smoothstep(0., .08, phase) * (1. - smoothstep(.93, 1., phase));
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
  float core = 1. - smoothstep(.08, .74 + .08 * grain, edge);
  float haze = 1. - smoothstep(.30, 1., edge);
  float pigment = mix(.80, 1., grain);
  float tips = mix(.06, 1., smoothstep(.01, .72, u)) * (1. - smoothstep(.94, 1., u));
  vec3 mist = mix(vec3(.91, .92, .87), vec3(.98, .93, .83), tint);
  mist = mix(mist, vec3(.48, .57, .64), trailOvercast);
  mist = mix(mist, vec3(.50, .61, .67), trailDark);
  vec4 color = vec4(mist, opacity * mix(haze, core, .67) * pigment * tips);
  // The scene fog already attenuates pigment toward the air colour.
  // Attenuating alpha again makes thin ribbons disappear twice into the same haze.
  #include<fogFragment>
  gl_FragColor = color;
}`;

interface Trail {
  readonly centre: Vector3;
  size: number;
  range: number;
  phase: number;
  elevation: number;
}

function sideCorrection(
  trail: Trail,
  lane: (typeof LANES)[number],
  downwind: Vector2,
  point: Vector3,
  projected: Vector3,
  matrix: Matrix,
): number {
  const size = trail.size;
  const amplitude = size * 0.078;
  let inside = Infinity;
  let outside = -Infinity;
  let height = 0;
  for (const end of BOUND_SIDES) {
    const along = end * size * 0.5;
    for (const edge of BOUND_SIDES) {
      const across = edge * amplitude * (lane.curl ? 2.15 : 0.65);
      for (const top of BOUND_SIDES) {
        point.set(
          trail.centre.x + downwind.x * along - downwind.y * across,
          trail.centre.y + top * (0.35 + amplitude * (lane.curl && top > 0 ? 2.42 : 0.95)),
          trail.centre.z + downwind.y * along + downwind.x * across,
        );
        Vector3.TransformCoordinatesToRef(point, matrix, projected);
        if (projected.z < 0 || projected.z > 1 || !Number.isFinite(projected.x)) return Infinity;
        const x = projected.x * lane.side;
        inside = Math.min(inside, x);
        outside = Math.max(outside, x);
        height = Math.max(height, Math.abs(projected.y));
      }
    }
  }
  if (height > 0.98 || outside - inside > 0.82) return Infinity;
  return clamp(0, 0.18 - inside, 1 - outside) * lane.side;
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

  const matrices = new Float32Array(LANES.length * 16);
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
      uniforms: ['view', 'viewProjection', 'trailDownwind', 'trailStatic', 'trailDark', 'trailOvercast'],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.setEnabled(false);

  const trails: Trail[] = LANES.map(() => ({ centre: new Vector3(), size: 0, range: 0, phase: 1, elevation: 0 }));
  const downwind = new Vector2();
  const sight = new Vector3();
  const point = new Vector3();
  const projected = new Vector3();
  let lastTime: number | undefined;
  let lastStatic = false;
  let lastCount = 0;

  return {
    update(
      ctx: FrameContext,
      wind: WindState,
      mode: WindAssistMode,
      quality: QualityPreset,
      night: number,
      weather: WeatherState,
    ) {
      const elapsed = lastTime === undefined ? 0 : Math.max(0, ctx.timeSec - lastTime);
      lastTime = ctx.timeSec;
      const on = mode !== 'off' && wind.speedMs > 0;
      const justEnabled = on && !mesh.isEnabled();
      if (mesh.isEnabled() !== on) mesh.setEnabled(on);
      if (!on) return;

      const still = mode === 'static' || !!ctx.reducedMotion;
      const gust = still ? 0 : clamp(((wind.gust ?? 1) - 1) * 7, 0, 1);
      const budget = TRAIL_BUDGET[quality] - Number(still && quality !== 'low');
      const count = budget + Math.ceil(gust);
      const camera = ctx.camera;
      const eye = camera.globalPosition;
      ctx.focus.subtractToRef(eye, sight);
      const range = sight.length();
      sight.scaleInPlace(1 / range);
      const flat = Math.hypot(sight.x, sight.z);
      const fx = sight.x / flat;
      const fz = sight.z / flat;
      const projection = camera.getProjectionMatrix().m;
      const viewProjection = camera.getTransformationMatrix();
      const scale = projection[5]! / projection[0]!;
      const spread = 1 + 0.85 * clamp((eye.y - 22) / 180, 0, 1);
      const floor = 4 + 0.8 * weather.significantHeightM;
      const visibleDepth = Math.max(130, 0.45 * weather.visibilityM);
      downwind.set(-Math.sin(wind.fromRad), -Math.cos(wind.fromRad));
      const endOn = clamp((Math.abs(fx * downwind.x + fz * downwind.y) - 0.75) / 0.25, 0, 1);

      for (let i = 0; i < count; i++) {
        const lane = LANES[i]!;
        const trail = trails[i]!;
        // Stagger the short drawing and retracting windows so the periphery always has live strokes.
        const cycle = still ? 0 : ctx.timeSec / CYCLE_SEC + i * 0.193;
        const phase = still ? 0.5 : cycle % 1;
        const zoomChanged = range < trail.range * 0.82 || range > trail.range * 1.22;
        const renew = justEnabled || still !== lastStatic || i >= lastCount || phase < trail.phase || zoomChanged;
        trail.phase = phase;
        if (!still && !renew) {
          trail.centre.x += downwind.x * elapsed * wind.speedMs;
          trail.centre.z += downwind.y * elapsed * wind.speedMs;
        }
        // Keep the entire stroke above the crest clearance even during weather transitions.
        trail.centre.y += floor - trail.elevation;
        trail.elevation = floor;
        let shift = renew ? Infinity : sideCorrection(trail, lane, downwind, point, projected, viewProjection);
        // Keep a world anchor while it fits. On a small orbit or drift across the edge of a lane,
        // shift the entire stroke by just enough to stay clear of the ship or viewport edge.
        if (Math.abs(shift) > 0.001 && Math.abs(shift) < 0.25) {
          trail.centre.subtractToRef(eye, point);
          const depth = Vector3.Dot(point, sight);
          const metres = (shift * depth * 1.15) / projection[0]!;
          trail.centre.x += fz * metres;
          trail.centre.z -= fx * metres;
          shift = sideCorrection(trail, lane, downwind, point, projected, viewProjection);
        }
        if (Math.abs(shift) > 0.018) {
          // Choose a peripheral world position for the whole ribbon. Once placed, the trail
          // only moves with the wind until the camera or the end of its life takes it out of view.
          const jitter = (Math.floor(cycle) * 0.618034 + lane.seed) % 1;
          trail.range = range;
          for (let attempt = 0; attempt < 4; attempt++) {
            // In a storm, place distant ribbons inside the haze instead of boosting their pigment.
            const nominalDepth = Math.max(50 + 1.75 * lane.height, range * lane.depth);
            const depth = Math.min(nominalDepth, visibleDepth) * (0.93 + 0.14 * jitter + attempt * 0.09);
            const side = lane.side * (0.51 + 0.19 * jitter);
            const normalX = (fz * side * depth) / projection[0]!;
            const normalZ = (-fx * side * depth) / projection[0]!;
            // A distant ribbon seen along the wind needs more length to survive foreshortening.
            const lengthLimit = 115 + 58 * endOn * clamp((depth - 340) / 370, 0, 1);
            trail.size = Math.min(depth * 0.25, lengthLimit) * (1 - attempt * 0.14);
            const height = floor + lane.height * spread + trail.size * 0.105;
            const distance = (depth - (height - eye.y) * sight.y) / flat;
            trail.centre.set(eye.x + fx * distance + normalX, height, eye.z + fz * distance + normalZ);
            if (sideCorrection(trail, lane, downwind, point, projected, viewProjection) === 0) break;
          }
        }

        const k = i * 16;
        matrices[k] = trail.size;
        matrices[k + 1] = phase;
        matrices[k + 2] = i < budget ? 1 : gust;
        matrices[k + 3] = lane.seed;
        matrices[k + 4] = trail.size * 0.078;
        matrices[k + 5] = Number(lane.curl);
        matrices[k + 6] = scale;
        matrices[k + 7] = (0.014 * trail.size + 0.032) * projection[5]!;
        matrices[k + 12] = trail.centre.x;
        matrices[k + 13] = trail.centre.y + (still ? 0 : 0.3 * Math.sin(cycle * 0.77 + lane.seed * Math.PI * 2));
        matrices[k + 14] = trail.centre.z;
        matrices[k + 15] = 1;
      }
      lastStatic = still;
      lastCount = count;
      mesh.thinInstanceCount = count;
      mesh.thinInstanceBufferUpdated('matrix');
      mat
        .setVector2('trailDownwind', downwind)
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
