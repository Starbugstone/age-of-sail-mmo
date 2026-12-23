import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { ShipLamps } from './shipLamps';

/** The most a halo may reach, as a share of its distance: 35 pixels on a full screen. */
const NEAR_HALO = '.028';

/** A soft halo at each burning lamp, in one draw. From afar it keeps a few pixels, so a ship still shows at night. */
export function createLampHalo(root: TransformNode, lamps: ShipLamps) {
  const scene = root.getScene();
  const mesh = new Mesh('lamp halos', scene);
  mesh.parent = root;
  mesh.isPickable = false;
  mesh.setEnabled(false);
  const data = new VertexData();
  const positions: number[] = [],
    corners: number[] = [],
    indices: number[] = [];
  lamps.lamps.forEach(({ at, strength }, i) => {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      positions.push(at.x, at.y, at.z);
      corners.push(x! * strength, y! * strength);
    }
    indices.push(4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3);
  });
  data.positions = positions;
  data.uvs = corners;
  data.indices = indices;
  data.applyToMesh(mesh);
  const material = new ShaderMaterial(
    mesh.name,
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 world, view, projection;
      varying vec2 at;
      varying float haze;
      void main() {
        vec4 eye = view * world * vec4(position, 1.);
        float range = length(eye.xyz);
        at = sign(uv);
        // Stand clear of the lamp's own frame, on the line of sight.
        eye.xyz *= 1. - .45 / range;
        // Beside the ship a halo keeps the size it has on screen, and fades before it fills the view.
        eye.xy += sign(uv) * min(abs(uv) * (.08 + .00022 * range), vec2(${NEAR_HALO} * range));
        haze = exp(-range / 1500.) * mix(.55, 1., smoothstep(20., 160., range)) * mix(.3, 1., smoothstep(3., 22., range));
        gl_Position = projection * eye;
      }`,
      fragmentSource: `precision highp float;
      uniform float glow;
      varying vec2 at;
      varying float haze;
      void main() {
        float r = length(at);
        float fade = max(0., 1. - r);
        float light = fade * fade * (.3 + .9 / (1. + 110. * r * r));
        gl_FragColor = vec4(vec3(1., .57, .22) * light * glow * haze, 1.);
      }`,
    },
    {
      attributes: ['position', 'uv'],
      uniforms: ['world', 'view', 'projection', 'glow'],
      needAlphaBlending: true,
    },
  );
  material.alphaMode = Constants.ALPHA_ONEONE;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  return {
    update(glow: number) {
      mesh.setEnabled(glow > 0);
      material.setFloat('glow', glow);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
