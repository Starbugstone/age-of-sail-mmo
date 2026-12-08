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

const TRAIL_BUDGET = { low: 12, medium: 16, high: 22 } satisfies Record<QualityPreset, number>;
const MAX_GUST_DENSITY = 1.25;
const TRAIL_CAPACITY = Math.ceil(TRAIL_BUDGET.high * MAX_GUST_DENSITY);
const TRAIL_SEGMENTS = 28;
const MOTION_CLOCK_SEC = 180;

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
varying vec3 cameraRay;

vec3 windPath(float s, float travel, float seed, float variation, float zoom, float lift, float slope) {
  float entry = .35 * travel;
  float curled = step(.667, variation);
  float plain = mix(s, min(s, entry), curled);
  float sway = plain * mix(.26, .12, zoom) + 10. * seed;
  float vertical = lift * (mix(1.05, 1.4, zoom) * sin(sway) + .21 * sin(sway * 1.9 + seed));
  vertical += plain * slope;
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
  float clock = trailTime / ${MOTION_CLOCK_SEC}.;
  // Whole cycles on the folded clock vary the spawn cadence without a seam when it wraps.
  float cycles = 34. + floor(19. * fract(slot.y * .73205081 + .25));
  float phase = fract(clock * cycles + seed);
  float life = mix(2.40, 2.98, variation);
  float age = min(1., phase * ${MOTION_CLOCK_SEC}. / (cycles * life));
  float pulse = smoothstep(.0, .17, age) * (1. - smoothstep(.80, 1., age));

  // Spread the same cells as the strokes grow. Keep their anchors in world space as the camera turns.
  float rangeM = distance(eye, focus);
  float zoom = smoothstep(100., 630., rangeM);
  float span = 128. * clamp(rangeM / 99., 1., 6.6);
  vec2 relative = mod(slot.xz * span + trailField - focus.xz + .5 * span, span) - .5 * span;
  float radius = length(relative);
  float size = clamp(13. + .070 * rangeM, 15., 40.) * mix(.84, 1.09, seed);
  float travel = mix(clamp(trailSpeed * life, 6., size), .85 * size, trailStatic);
  float lead = mix(age, .84, trailStatic) * travel;
  float u = position.x;
  float band = fract(slot.y * .47213595 + .67);
  float heightSeed = fract(slot.y * .23606798 + .37);
  float height = mix(9.4, 18.4, heightSeed);
  if (band < .18) height = mix(3.2, 4.6, heightSeed);
  if (band > .85) height = mix(31.5, 46.5, heightSeed);
  float lift = mix(.36, 1., step(.18, band));
  float slope = lift * mix(-1.45, 1.45, fract(slot.y * .69282032 + .75)) / size;
  float driftCycles = 5. + floor(4. * variation);
  height += lift * .88 * sin(6.2831853 * (clock * driftCycles + heightSeed));

  // The head traces the path first. Every following vertex reads an earlier point on that path.
  float s = lead - (1. - u) * size;
  vec3 p = windPath(s, travel, seed, variation, zoom, lift, slope);
  vec3 d = windPath(s + .04, travel, seed, variation, zoom, lift, slope)
    - windPath(s - .04, travel, seed, variation, zoom, lift, slope);
  vec2 lateral = vec2(-trailDownwind.y, trailDownwind.x);
  vec2 horizontal = focus.xz + relative + trailDownwind * (p.x - lead + .45 * size) + lateral * p.z;
  vec3 worldPoint = vec3(horizontal.x, height + p.y, horizontal.y);
  vec2 direction = trailDownwind * d.x + lateral * d.z;
  vec3 tangent = vec3(direction.x, d.y, direction.y);
  vec3 toEye = eye - worldPoint;
  float viewDistance = length(toEye);
  // Turn the ribbon about its 3D tangent to show its width at both chase and tactical angles.
  vec3 facing = cross(tangent, toEye);
  facing *= inversesqrt(max(dot(facing, facing), 1e-8));
  float shoulder = smoothstep(0., .42, u) * (1. - smoothstep(.92, 1., u));
  float width = clamp(.25 + .0038 * rangeM, .44, 2.6) * mix(.81, 1.16, variation) * mix(.13, 1., shoulder);
  worldPoint += facing * (position.z * width);

  float perimeter = 1. - smoothstep(.37 * span, .49 * span, radius);
  float nearEye = smoothstep(max(15., .13 * rangeM), max(29., .28 * rangeM), viewDistance);
  float weather = mix(1., .86, trailRain) * mix(1., .50, trailDark);
  opacity = mix(pulse, .68, trailStatic) * mix(.93, .97, zoom) * weather
    * perimeter * nearEye * clamp(trailCount - slot.y, 0., 1.);
  tint = seed;
  brush = vec2(u, position.z);
  cameraRay = worldPoint - eye;
  vec4 worldPos = vec4(worldPoint, 1.);
  #include<fogVertex>
  gl_Position = viewProjection * worldPos;
}`;

const fragmentSource = `
precision highp float;
#include<fogFragmentDeclaration>
varying vec2 brush;
varying float opacity, tint;
varying vec3 cameraRay;
uniform vec3 focus, eye;
uniform float trailDark, trailRain;

float chaseClearance(vec3 ray) {
  vec3 sight = focus - eye;
  float angle = 1. - dot(normalize(ray), normalize(sight));
  float centre = smoothstep(.008, .024, angle);

  // Protect the hull and rigging from foreground trails. Behind the ship, opaque depth
  // already keeps the hull clear, and the centre cone still applies.
  float horizontalLength = max(.001, length(ray.xz));
  vec2 horizontalDirection = ray.xz / horizontalLength;
  float forward = dot(sight.xz, horizontalDirection);
  float across = abs(sight.x * horizontalDirection.y - sight.z * horizontalDirection.x);
  float slope = ray.y / horizontalLength;
  float height = eye.y + forward * slope;
  float foreAndAft = sqrt(max(22. * 22. - across * across, 0.));
  float padding = foreAndAft * abs(slope);
  float bottom = height - padding;
  float top = height + padding;
  float beam = mix(22., 15., smoothstep(14., 25., bottom));
  float outside = max(across - beam, max(bottom - 33., -7. - top));
  float behind = horizontalLength - forward - foreAndAft;
  float ship = smoothstep(0., 4.5, max(outside, max(-forward, behind)));
  return min(centre, ship);
}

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
  vec4 color = vec4(mist, opacity * mix(haze, core, .63) * pigment * tips * chaseClearance(cameraRay));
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
      const gust = clamp(((wind.gust ?? 1) - 1) * 1.6, 0, MAX_GUST_DENSITY - 1);
      const count = TRAIL_BUDGET[quality] * (still ? 0.72 : 1 + gust);
      mesh.thinInstanceCount = Math.ceil(count);
      mat
        .setVector3('focus', ctx.focus)
        .setVector3('eye', ctx.camera.position)
        .setVector2('trailDownwind', downwind)
        .setVector2('trailField', still ? anchor : field)
        .setFloat('trailTime', still ? 0 : ctx.timeSec % MOTION_CLOCK_SEC)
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
