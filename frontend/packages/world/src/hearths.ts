import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext } from '@aos/contracts';
import type { HarbourLayout } from './harbourLayout';

// The tallest face in each house mesh is the chimney cap. Read the actual imported
// coordinates so the smoke follows the roof even after a change to the kit.
export function chimneyCap(positions: ArrayLike<number>) {
  let x = 0,
    y = -Infinity,
    z = 0,
    count = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const height = positions[i + 1]!;
    if (height > y) {
      y = height;
      count = x = z = 0;
    }
    if (height === y) {
      x += positions[i]!;
      z += positions[i + 2]!;
      count++;
    }
  }
  return { x: x / count, y, z: z / count };
}

export function harbourHearths(scene: Scene, layout: HarbourLayout, kit: ReadonlyMap<string, Mesh>) {
  const flow = new Vector4();
  const mesh = new Mesh(layout.port.id + ' hearth smoke', scene);
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const houses = layout.parts.filter((p) => p.kind.endsWith('-house'));
  for (let i = 0; i < houses.length; i += 3) {
    const p = houses[i]!;
    const cap = chimneyCap(kit.get(p.kind + '-0')!.getVerticesData('position')!);
    const c = Math.cos(p.angle),
      s = Math.sin(p.angle);
    for (let j = 0; j < 20; j++) {
      const k = positions.length / 3;
      for (const [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        positions.push(p.x + c * cap.x + s * cap.z, p.y + cap.y, p.z + c * cap.z - s * cap.x);
        uvs.push(x, y);
      }
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const geo = new VertexData();
  geo.positions = positions;
  geo.uvs = uvs;
  geo.indices = indices;
  geo.applyToMesh(mesh);
  const mat = new ShaderMaterial(
    'Woodsmoke',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 viewProjection;
      uniform vec3 eye;
      uniform vec4 drift;
      varying vec2 offset;
      varying float opacity;
      void main(){
        float id=float(gl_VertexID/4);
        float seed=dot(position.xz,vec2(.31,.43));
        float age=fract(drift.z*.18+id*.05+seed);
        float curl=seed+id*2.4+age*7.;
        vec3 p=position;
        p.y+=age*(12.-age*3.);
        p.xz+=drift.xy*age*age+age*vec2(sin(curl),cos(curl*.73))*1.55;
        vec3 right=normalize(vec3(eye.z-p.z,0.,p.x-eye.x));
        p+=(uv.x*right+vec3(0.,uv.y,0.))*(.42+age*3.1);
        offset=uv;
        opacity=.24*smoothstep(0.,.07,age)*(1.-age)*(1.-age)*drift.w;
        gl_Position=viewProjection*vec4(p,1.);
      }`,
      fragmentSource: `precision highp float;
      varying vec2 offset;
      varying float opacity;
      void main(){
        float edge=max(0.,1.-dot(offset,offset));
        gl_FragColor=vec4(.81,.784,.733,opacity*edge*edge);
      }`,
    },
    { attributes: ['position', 'uv'], uniforms: ['viewProjection', 'eye', 'drift'], needAlphaBlending: true },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.setEnabled(false);
  return {
    update(ctx: FrameContext, visible: boolean, dark: boolean, distance: number) {
      mesh.setEnabled(visible && !ctx.reducedMotion && distance < 380);
      if (!mesh.isEnabled()) return;
      const wind = ctx.wind,
        angle = wind?.fromRad ?? 0;
      const drift = Math.min(24, (wind?.speedMs ?? 0) * 1.8);
      flow.set(
        -drift * Math.sin(angle),
        -drift * Math.cos(angle),
        ctx.timeSec,
        (1 - 0.78 * (ctx.lampLevel ?? Number(dark))) * Math.min(1, (380 - distance) / 135),
      );
      mat.setVector3('eye', ctx.camera.position).setVector4('drift', flow);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}
