import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/fogFragment';
import '@babylonjs/core/Shaders/ShadersInclude/fogFragmentDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/fogVertex';
import '@babylonjs/core/Shaders/ShadersInclude/fogVertexDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type FrameContext, type QualityPreset, type WindAssistMode, type WindState } from '@aos/contracts';

const TRAIL_BUDGET = { low: 20, medium: 30, high: 42 } satisfies Record<QualityPreset, number>;
const MAX_GUST_DENSITY = 1.3;
const TRAIL_CAPACITY = Math.ceil(TRAIL_BUDGET.high * MAX_GUST_DENSITY);
const TRAIL_SEGMENTS = 28;
const TRAIL_CYCLE_SEC = 3.7;

const vertexSource = `
precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
#include<fogVertexDeclaration>
uniform mat4 view;
uniform mat4 viewProjection;
uniform vec3 focus, eye;
uniform vec2 trailDownwind, trailField;
uniform float trailTime, trailSpeed, trailStatic, trailCount, trailDark, trailRain;
varying vec2 brush;
varying float opacity, tint;

vec3 windPath(float s, float travel, float seed, float variation, float zoom) {
  float entry = .35 * travel;
  float curled = step(.667, variation);
  float plain = mix(s, min(s, entry), curled);
  float sway = plain * mix(.26, .12, zoom) + 10. * seed;
  float vertical = mix(1.05, 1.4, zoom) * sin(sway) + .21 * sin(sway * 1.9 + seed);
  vec3 p = vec3(plain, vertical, mix(.85, 1.8, zoom) * sin(sway * .76 + seed));

  // Open the turn as it rises so the bright part of the curl never doubles back over itself.
  float arcRun = .50 * travel;
  float turn = clamp((s - entry) / arcRun, 0., 1.);
  float angle = turn * mix(5.35, 5.94, seed);
  float radius = mix(1.70, 2.45, seed) + .28 * zoom;
  float rise = radius * (1. - cos(angle));
  float across = sign(seed - .5) * mix(.31, .55, variation);
  p += curled * vec3(
    radius * (sin(angle) + .75 * turn) + max(0., s - entry - arcRun),
    rise * .88,
    rise * across
  );
  return p;
}

void main() {
  vec3 slot = vec3(0.);
  #ifdef INSTANCES
  slot = world3.xyz;
  #endif
  float seed = fract(slot.y * .61803399 + .51);
  float variation = fract(slot.y * .41421356 + .19);
  float phase = fract(trailTime / ${TRAIL_CYCLE_SEC} + seed);
  float life = mix(2.40, 2.98, variation);
  float age = min(1., phase * ${TRAIL_CYCLE_SEC} / life);
  float pulse = smoothstep(.0, .17, age) * (1. - smoothstep(.80, 1., age));

  // Spread the same cells as the strokes grow. Keep their anchors in world space as the camera turns.
  float rangeM = distance(eye, focus);
  float zoom = smoothstep(100., 630., rangeM);
  float span = 128. * clamp(rangeM / 99., 1., 6.6);
  vec2 relative = mod(slot.xz * span + trailField - focus.xz + .5 * span, span) - .5 * span;
  float radius = length(relative);
  float size = clamp(13. + .070 * rangeM, 15., 40.) * mix(.91, 1.04, seed);
  float travel = mix(clamp(trailSpeed * life, 6., size), .85 * size, trailStatic);
  float lead = mix(age, .84, trailStatic) * travel;
  float u = position.x;
  // The head traces the path first. Every following vertex reads an earlier point on that path.
  float s = lead - (1. - u) * size;
  vec3 p = windPath(s, travel, seed, variation, zoom);
  vec3 d = windPath(s + .04, travel, seed, variation, zoom) - windPath(s - .04, travel, seed, variation, zoom);
  vec2 lateral = vec2(-trailDownwind.y, trailDownwind.x);
  vec2 horizontal = focus.xz + relative + trailDownwind * (p.x - lead + .45 * size) + lateral * p.z;
  // Give the curling ribbons headroom for their rising tips. All heights are world metres.
  float heightSeed = fract(slot.y * .23606798 + .37);
  float ceiling = mix(23.1, 18.5, step(.667, variation));
  float height = mix(5.65, ceiling, sqrt(heightSeed));
  vec3 worldPoint = vec3(horizontal.x, height + p.y, horizontal.y);
  vec2 direction = trailDownwind * d.x + lateral * d.z;
  vec3 tangent = vec3(direction.x, d.y, direction.y);
  vec3 toEye = eye - worldPoint;
  float viewDistance = length(toEye);
  // Turn the ribbon about its 3D tangent to show its width at both chase and tactical angles.
  vec3 facing = cross(tangent, toEye);
  facing *= inversesqrt(max(dot(facing, facing), 1e-8));
  float shoulder = smoothstep(0., .42, u) * (1. - smoothstep(.92, 1., u));
  float width = clamp(.28 + .0042 * rangeM, .48, 2.85) * mix(.81, 1.16, variation) * mix(.13, 1., shoulder);
  width = min(width, .011 * viewDistance);
  worldPoint += facing * (position.z * width);

  float perimeter = 1. - smoothstep(.37 * span, .49 * span, radius);
  float shipClearance = smoothstep(14., 24., length(horizontal - focus.xz));
  float nearEye = smoothstep(max(12., .11 * rangeM), max(25., .28 * rangeM), viewDistance);
  float weather = mix(1., .86, trailRain) * mix(1., .50, trailDark);
  opacity = mix(pulse, .68, trailStatic) * mix(.93, .97, zoom) * weather
    * perimeter * shipClearance * nearEye * clamp(trailCount - slot.y, 0., 1.);
  tint = seed;
  brush = vec2(u, position.z);
  vec4 worldPos = vec4(worldPoint, 1.);
  #include<fogVertex>
  gl_Position = viewProjection * worldPos;
}`;

const fragmentSource = `
precision highp float;
#include<fogFragmentDeclaration>
varying vec2 brush;
varying float opacity, tint;
uniform float trailDark, trailRain;

float brushSeed(float cell) {
  float grain = fract(cell * .1031);
  grain *= grain + 33.33;
  return fract(grain * (grain + grain));
}

void main() {
  float u = brush.x;
  float edge = abs(brush.y);
  float sampleAt = u * 63. + tint * 231. + brush.y * 1.4;
  float cell = floor(sampleAt);
  float grain = mix(brushSeed(cell), brushSeed(cell + 1.), smoothstep(0., 1., fract(sampleAt)));
  float core = 1. - smoothstep(.04, .70 + .09 * grain, edge);
  float haze = 1. - smoothstep(.25, 1., edge);
  float pigment = mix(.87, 1., grain);
  float tips = smoothstep(.0, .32, u) * (1. - smoothstep(.92, 1., u));
  vec3 mist = mix(vec3(.94, .94, .90), vec3(1., .93, .81), .30 + tint * .60 * (1. - .72 * trailRain));
  mist = mix(mist, vec3(.58, .69, .73), trailDark);
  vec4 color = vec4(mist, opacity * mix(haze, core, .63) * pigment * tips);
  #include<fogFragment>
  #ifdef FOG
  color.a *= fog;
  #endif
  gl_FragColor = color;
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
        'view',
        'viewProjection',
        'focus',
        'eye',
        'trailDownwind',
        'trailField',
        'trailTime',
        'trailSpeed',
        'trailStatic',
        'trailCount',
        'trailDark',
        'trailRain',
      ],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  // Blend over opaque water and depth-test against the hull and sails.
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
      night: number,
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
      const gust = clamp(((wind.gust ?? 1) - 1) * 2, 0, MAX_GUST_DENSITY - 1);
      const count = TRAIL_BUDGET[quality] * (still ? 0.72 : 1 + gust);
      mesh.thinInstanceCount = Math.ceil(count);
      mat
        .setVector3('focus', ctx.focus)
        .setVector3('eye', ctx.camera.position)
        .setVector2('trailDownwind', downwind)
        .setVector2('trailField', still ? anchor : field)
        .setFloat('trailTime', still ? 0 : ctx.timeSec % TRAIL_CYCLE_SEC)
        .setFloat('trailSpeed', still ? 0 : wind.speedMs)
        .setFloat('trailStatic', Number(still))
        .setFloat('trailCount', count)
        .setFloat('trailDark', night)
        .setFloat('trailRain', precipitation);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
