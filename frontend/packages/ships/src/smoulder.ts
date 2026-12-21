import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { ShipVisualSpec } from '@aos/contracts';
import { loftScale } from './hullDamage';

const puffs = 16;

export function createSmoulder(root: TransformNode, spec: ShipVisualSpec) {
  const scale = loftScale(spec);
  const mesh = new Mesh('smouldering quarterdeck', root.getScene());
  mesh.parent = root;
  mesh.position.set(-1.62 / scale.x, 4.25 / scale.y, -9.7 / scale.z);
  mesh.isPickable = false;
  const data = new VertexData();
  const positions = [],
    indices = [];
  for (let i = 0; i < puffs; ++i) {
    const k = i * 4;
    positions.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  const material = new ShaderMaterial(
    mesh.name,
    root.getScene(),
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 world, view, projection;
      uniform vec4 drift;
      uniform float scale, residual, daylight;
      varying vec2 uv, curl;
      varying float opacity, shade;
      void main() {
        float id = position.z;
        float age = fract(id / ${puffs}. + drift.z);
        // Date each puff at emission. Old curls drift away as the next wisp starts.
        float birth = drift.z - age;
        float roll = 2.4 * id + age + .8 * sin(birth * 3.2);
        vec2 swirl = vec2(cos(roll), sin(roll));
        float gust = sin(2.47 * birth) + .36 * sin(5.1 * birth + .8);
        float density = mix(1., .18 + .82 * smoothstep(-.9, .54, gust), residual);
        vec3 p = world[3].xyz;
        vec2 wind = (mat3(world) * vec3(drift.x, 0., drift.y)).xz;
        // The lee of the rail shelters the first curl. As it rises through
        // the rigging the wind carries it past the ensign in a 3.8 s lifetime.
        p.xz += scale * age * (wind * (1.25 + 1.72 * age) + swirl * 1.35);
        p.y += scale * age * (9.5 + 1.3 * swirl.x - residual);
        vec4 eye = view * vec4(p, 1.);
        uv = position.xy;
        curl = mat2(swirl.x, swirl.y, -swirl.y, swirl.x) * uv + vec2(id, -age);
        eye.xy += scale * uv * (.96 + age * (4.15 + swirl.y)) * (1. - .08 * residual);
        opacity = density * drift.w * smoothstep(0., .075, age) * (1. - smoothstep(.26, 1., age));
        shade = mix(.13 + .18 * age, .24 + .53 * age, residual) + .064 * swirl.x;
        shade *= .46 + .54 * daylight;
        gl_Position = projection * eye;
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv, curl;
      varying float opacity, shade;
      void main() {
        float r2 = dot(uv, uv);
        if (r2 >= 1.) discard;
        // Two rolling scales of turbulence break up the silhouette. Keep a
        // cool, sunlit fringe around the darker soot in the centre.
        vec2 folds = sin(curl * 7. + sin(curl.yx * 4.1));
        float wisp = .5 * (folds.x + folds.y) + .28 * sin(dot(curl,vec2(12.,17.)) + folds.x);
        float edge = smoothstep(.04, .94, r2 + .19 * wisp);
        float soft = (1. - edge) * (1. - smoothstep(.75, 1., r2));
        vec3 tint = mix(vec3(1.,.92,.83),vec3(.87,.94,1.),edge);
        gl_FragColor = vec4(tint * shade * (1. + .85 * edge + .22 * wisp), opacity * soft);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: ['world', 'view', 'projection', 'drift', 'scale', 'residual', 'daylight'],
      needAlphaBlending: true,
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.setFloat('scale', 1 / scale.y);
  mesh.material = material;
  const drift = new Vector4();
  return {
    update(strength: number, time: number, angle: number, speed: number, residual: boolean, lampLevel: number) {
      mesh.setEnabled(strength > 0);
      if (!strength) return;
      const wind = -Math.min(14, speed);
      material.setFloat('residual', Number(residual));
      material.setFloat('daylight', 1 - lampLevel);
      material.setVector4('drift', drift.set(wind * Math.sin(angle), wind * Math.cos(angle), time / 3.8, strength));
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
