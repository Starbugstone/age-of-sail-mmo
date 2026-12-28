import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

/** Small flames with a halo, one draw for a group. `lit` counts how many burn, in the order of `points`. */
export function createFlames(scene: Scene, points: readonly (readonly [number, number, number])[], radiusM: number) {
  const mesh = new Mesh('story flames', scene);
  const positions: number[] = [],
    corners: number[] = [],
    indices: number[] = [];
  for (const [i, point] of points.entries()) {
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      positions.push(...point);
      corners.push(u, v, i);
    }
    const k = 4 * i;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData('corner', corners, false, 3);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const mat = new ShaderMaterial(
    'story flames',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position, corner;
      uniform mat4 worldView, projection;
      uniform float lit, radius, seconds;
      varying vec2 uv; varying float power;
      void main(){
        vec4 eye=worldView*vec4(position,1.);
        float id=corner.z;
        // Far away a flame keeps about two pixels, as a lamp at sea does.
        float size=radius*max(1.,-eye.z/160.)*max(1.,eye.z/160.);
        power=clamp(lit-id,0.,1.)*(.86+.14*sin(seconds*(7.+fract(id*.37)*5.)+id*2.4));
        eye.xy+=corner.xy*size;
        uv=corner.xy;
        gl_Position=projection*eye;
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv; varying float power;
      void main(){
        float r=length(uv);
        if(r>=1.||power<=0.) discard;
        float core=smoothstep(.17,.04,r), halo=pow(1.-r,2.6);
        gl_FragColor=vec4(vec3(1.,.86,.56)*core*1.5+vec3(1.,.5,.13)*halo*.62,1.)*power;
      }`,
    },
    {
      attributes: ['position', 'corner'],
      uniforms: ['worldView', 'projection', 'lit', 'radius', 'seconds'],
      needAlphaBlending: true,
    },
  );
  mat.alphaMode = Constants.ALPHA_ONEONE;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.setFloat('radius', radiusM);
  mesh.material = mat;
  return {
    mesh,
    update(lit: number, seconds: number) {
      mesh.setEnabled(lit > 0);
      mat.setFloat('lit', lit).setFloat('seconds', seconds);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
