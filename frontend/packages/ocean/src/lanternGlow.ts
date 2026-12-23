import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { LAMP_GROUPS, type WakeField } from './wake';

/** The bloom of the stern lanterns in the night air: one draw for every ship close enough to light the sea. */
export function createLanternGlow(scene: Scene, wakes: Pick<WakeField, 'lampX' | 'lampZ' | 'lampCount'>) {
  const mesh = new Mesh('lantern glow', scene);
  const positions: number[] = [],
    indices: number[] = [];
  for (let lamp = 0; lamp < LAMP_GROUPS * 4; lamp++) {
    const base = lamp * 4;
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      positions.push(x!, y!, lamp);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.subMeshes[0]!.setBoundingInfo(mesh.getBoundingInfo());
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  const material = new ShaderMaterial(
    'lantern glow',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 viewProjection;
      uniform vec3 eye;
      uniform vec4 lampX[${LAMP_GROUPS}],lampZ[${LAMP_GROUPS}];
      uniform float visibility;
      varying vec2 at;
      varying float clear;
      void main(){
        int lamp=int(position.z+.5);
        vec3 p=vec3(lampX[lamp/4][lamp%4],4.9,lampZ[lamp/4][lamp%4]);
        vec3 back=eye-p;
        float range=length(back);
        back/=max(.001,range);
        clear=exp(-1.6*range*range/(visibility*visibility));
        vec3 right=normalize(vec3(back.z,0.,-back.x)+vec3(.0001,0.,0.));
        // Far lamps keep a few pixels, so a ship in the dark is still seen by her lights.
        float radius=max(6.,range*.011);
        p+=back*min(4.,range*.3)+radius*(right*position.x+cross(back,right)*position.y);
        at=position.xy;
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: `precision highp float;
      uniform float strength;
      varying vec2 at;
      varying float clear;
      void main(){
        float r=dot(at,at);
        float glow=(.34*exp(-3.6*r)+.30*exp(-30.*r))*(1.-smoothstep(.55,1.,r));
        gl_FragColor=vec4(vec3(1.,.56,.20)*glow*strength*clear,1.);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'eye', 'lampX', 'lampZ', 'visibility', 'strength'],
      needAlphaBlending: true,
    },
  );
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.onBindObservable.add(() => {
    material.getEffect().setFloatArray4('lampX', wakes.lampX).setFloatArray4('lampZ', wakes.lampZ);
  });
  mesh.material = material;
  mesh.setEnabled(false);
  return {
    update(level: number, eye: Vector3, visibilityM: number) {
      mesh.setEnabled(level > 0.02 && wakes.lampCount > 0);
      if (!mesh.isEnabled()) return;
      mesh.subMeshes[0]!.indexCount = wakes.lampCount * 6;
      material
        .setVector3('eye', eye)
        .setFloat('visibility', visibilityM)
        .setFloat('strength', level);
    },
    dispose() {
      mesh.dispose(false, true);
    },
  };
}
