import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type FrameContext, type QualityPreset, type WindAssistMode, type WindState } from '@aos/contracts';

const TRAIL_BUDGET = { low: 42, medium: 74, high: 110 } satisfies Record<QualityPreset, number>;
const MAX_GUST_DENSITY = 1.3;
const TRAIL_CAPACITY = Math.ceil(TRAIL_BUDGET.high * MAX_GUST_DENSITY);
const TRAIL_SEGMENTS = 16;
const TRAIL_CYCLE_SEC = 3.6;

const vertexSource = `
precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform vec3 focus, eye;
uniform vec2 trailDownwind, trailField;
uniform float trailTime, trailStatic, trailCount, trailDark, trailRain;
varying vec2 brush;
varying float opacity, tint;

vec3 strokePoint(float u, float curl, float bow, float hand, float size) {
  float tip = max(0., (u - .62) / .38);
  float turn = tip * tip;
  float along = u - .5 - .29 * curl * turn;
  float across = bow * u * (1. - u) + hand * curl * turn * (.78 - .63 * tip);
  float lift = .46 * u + curl * turn * (.77 - .5 * tip);
  return vec3(along * size, lift, across * size);
}

void main() {
  vec3 slot = vec3(0.);
  #ifdef INSTANCES
  slot = world3.xyz;
  #endif
  float seed = fract(slot.y * .61803399 + .51);
  float variation = fract(slot.y * .41421356 + .19);
  float phase = fract(trailTime / ${TRAIL_CYCLE_SEC} + seed);
  float age = min(1., phase / mix(.59, .80, variation));
  float pulse = smoothstep(.0, .20, age) * (1. - smoothstep(.62, 1., age));

  // Spread the same cells as the strokes grow. Keep their anchors in world space as the camera turns.
  float rangeM = distance(eye, focus);
  float zoom = smoothstep(100., 630., rangeM);
  float span = 142. * clamp(rangeM / 96., 1., 6.85);
  vec2 relative = mod(slot.xz * span + trailField - focus.xz + .5 * span, span) - .5 * span;
  float radius = length(relative);
  float size = clamp(.077 * rangeM, 8.8, 50.) * mix(.66, 1.24, seed);
  size *= mix(mix(.61, 1., smoothstep(0., .55, age)), 1., trailStatic);

  // A few brush tips bend back as they rise. The shaft always leads downwind.
  float curl = smoothstep(.58, .93, variation);
  float hand = sign(seed - .5);
  float bow = (seed - .5) * .48;
  float u = position.x;
  vec3 p = strokePoint(u, curl, bow, hand, size);
  vec3 d = strokePoint(u + .01, curl, bow, hand, size) - strokePoint(u - .01, curl, bow, hand, size);
  vec2 lateral = vec2(-trailDownwind.y, trailDownwind.x);
  vec2 horizontal = focus.xz + relative + trailDownwind * p.x + lateral * p.z;
  float height = 2.4 + 2. * seed + .8 * trailRain + (1. - trailStatic) * (.95 * age);
  vec3 worldPoint = vec3(horizontal.x, height + p.y, horizontal.y);
  vec2 direction = trailDownwind * d.x + lateral * d.z;
  vec3 tangent = vec3(direction.x, d.y, direction.y);
  vec3 view = eye - worldPoint;
  vec3 facing = cross(tangent, view);
  facing *= inversesqrt(max(dot(facing, facing), 1e-8));
  float shoulder = smoothstep(.02, .77, u) * (1. - smoothstep(.85, 1.02, u));
  float width = clamp(.0027 * rangeM, .21, 1.8) * mix(.69, 1.35, variation) * mix(.14, 1., shoulder);
  worldPoint += facing * (position.z * width);

  float perimeter = 1. - smoothstep(.32 * span, .49 * span, radius);
  float shipClearance = smoothstep(23., 36., length(horizontal - focus.xz));
  float nearEye = smoothstep(max(8., .15 * rangeM), max(18., .34 * rangeM), length(view));
  float weather = mix(1., .82, trailRain) * mix(1., .42, trailDark);
  opacity = mix(pulse, .69, trailStatic) * mix(.64, .73, zoom) * weather
    * perimeter * shipClearance * nearEye * clamp(trailCount - slot.y, 0., 1.);
  tint = seed;
  brush = vec2(u, position.z);
  gl_Position = viewProjection * vec4(worldPoint, 1.);
}`;

const fragmentSource = `
precision highp float;
varying vec2 brush;
varying float opacity, tint;
uniform float trailDark, trailRain;
void main() {
  float u = brush.x;
  float edge = abs(brush.y);
  float fibres = .5 + .5 * sin(u * 36. + tint * 34. + brush.y * 2.);
  float grain = .5 + .5 * sin(u * 100. + tint * 61. - brush.y * 5.);
  float body = 1. - smoothstep(.17, .96 - .19 * fibres - .08 * grain, edge);
  float pigment = mix(.77, 1., fibres) * (1. - .37 * smoothstep(.78, .99, grain));
  float tips = smoothstep(.02, .50, u) * (1. - smoothstep(.88, 1., u));
  vec3 mist = mix(vec3(.76, .85, .85), vec3(.94, .89, .76), tint * (1. - .73 * trailRain));
  mist = mix(mist, vec3(.44, .56, .61), trailDark);
  gl_FragColor = vec4(mist, opacity * body * pigment * tips);
}`;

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

  // Low-discrepancy spacing stays even when a preset draws only a prefix of the pool.
  // The shader reads the matrix translations as fractional cell coordinates and the slot index.
  const matrices = new Float32Array(TRAIL_CAPACITY * 16);
  for (let i = 0; i < TRAIL_CAPACITY; i++) {
    const k = i * 16;
    matrices[k] = matrices[k + 5] = matrices[k + 10] = matrices[k + 15] = 1;
    matrices[k + 12] = (0.5 + 0.754877666 * i) % 1;
    matrices[k + 13] = i;
    matrices[k + 14] = (0.5 + 0.569840291 * i) % 1;
  }
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', matrices, 16, true);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;

  const mat = new ShaderMaterial(
    'Wind trail pigment',
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position'],
      uniforms: [
        'viewProjection',
        'focus',
        'eye',
        'trailDownwind',
        'trailField',
        'trailTime',
        'trailStatic',
        'trailCount',
        'trailDark',
        'trailRain',
      ],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.setEnabled(false);

  const downwind = new Vector2();
  const field = new Vector2();
  const anchor = new Vector2();
  let lastTimeSec: number | undefined;
  return {
    update(
      ctx: FrameContext,
      wind: WindState,
      mode: WindAssistMode,
      quality: QualityPreset,
      dark: boolean,
      precipitation: number,
    ) {
      const elapsed = lastTimeSec === undefined ? 0 : Math.max(0, ctx.timeSec - lastTimeSec);
      lastTimeSec = ctx.timeSec;
      const on = mode !== 'off' && wind.speedMs > 0;
      if (mesh.isEnabled() !== on) {
        mesh.setEnabled(on);
        if (on) {
          anchor.set(ctx.focus.x, ctx.focus.z);
          field.copyFrom(anchor);
        }
      }
      if (!on) return;

      const still = mode === 'static' || !!ctx.reducedMotion;
      downwind.set(-Math.sin(wind.fromRad), -Math.cos(wind.fromRad));
      // The effective speed already includes the gust. Integrate once for the whole field.
      if (!still) {
        const distanceM = elapsed * wind.speedMs;
        field.x += downwind.x * distanceM;
        field.y += downwind.y * distanceM;
      }
      const gust = still ? 0 : clamp(((wind.gust ?? 1) - 1) * 2, 0, MAX_GUST_DENSITY - 1);
      const count = TRAIL_BUDGET[quality] * (1 + gust);
      mesh.thinInstanceCount = Math.ceil(count);
      mat
        .setVector3('focus', ctx.focus)
        .setVector3('eye', ctx.camera.position)
        .setVector2('trailDownwind', downwind)
        .setVector2('trailField', still ? anchor : field)
        .setFloat('trailTime', still ? 0 : ctx.timeSec % TRAIL_CYCLE_SEC)
        .setFloat('trailStatic', Number(still))
        .setFloat('trailCount', count)
        .setFloat('trailDark', Number(dark))
        .setFloat('trailRain', precipitation);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
