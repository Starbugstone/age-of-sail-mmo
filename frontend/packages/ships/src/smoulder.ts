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
      uniform float scale;
      varying vec2 uv;
      varying float opacity, shade;
      void main() {
        float id = position.z;
        float age = fract(id / ${puffs}. + drift.z);
        vec2 swirl = vec2(cos(2.4 * id + age), sin(2.4 * id + age));
        vec3 p = world[3].xyz;
        vec2 wind = (mat3(world) * vec3(drift.x, 0., drift.y)).xz;
        p.xz += scale * age * (wind * (age + .3) + swirl * 1.6);
        p.y += scale * age * (8. + 2. * swirl.x);
        vec4 eye = view * vec4(p, 1.);
        uv = position.xy;
        eye.xy += scale * uv * (.76 + age * (3.4 + swirl.y));
        opacity = drift.w * smoothstep(0., .1, age) * (1. - smoothstep(.18, 1., age));
        shade = .08 + .18 * age + .04 * swirl.x;
        gl_Position = projection * eye;
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv;
      varying float opacity, shade;
      void main() {
        float soft = max(0., 1. - dot(uv, uv));
        gl_FragColor = vec4(vec3(1., .91, .81) * shade, opacity * soft * soft);
      }`,
    },
    { attributes: ['position'], uniforms: ['world', 'view', 'projection', 'drift', 'scale'], needAlphaBlending: true },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.setFloat('scale', 1 / scale.y);
  mesh.material = material;
  const drift = new Vector4();
  return {
    update(strength: number, time: number, angle: number, speed: number) {
      mesh.setEnabled(strength > 0);
      if (!strength) return;
      const wind = -Math.min(14, speed);
      material.setVector4('drift', drift.set(wind * Math.sin(angle), wind * Math.cos(angle), time / 3.8, strength));
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
