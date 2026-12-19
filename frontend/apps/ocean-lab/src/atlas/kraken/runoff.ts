import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type QualityPreset } from '@aos/contracts';
import { CYCLE_SEC } from './choreography';

// Sample once at load, in the lair's frame. When water leaves the skin it
// inherits some of the limb velocity, then moves under gravity independently.
// Birth times make this identical across a seek, a pause and a normal frame.
const FPS = 8;
const LIFE = 3;
const drops = 12;

function releaseSites(skeleton: Skeleton, seek: (time: number) => void) {
  const links = new Map(skeleton.bones.map((b) => [b.name, b.getTransformNode()!]));
  const limbs = ['Palp', 'Hunter', 'Guard', 'Crest'].flatMap((name) =>
    ['L', 'R'].map((side) => {
      const segments = [...links].filter(([key]) => key.startsWith(name + '.' + side + '.'));
      segments.sort(([a], [b]) => a.localeCompare(b));
      return segments.map(([, link]) => link);
    }),
  );
  const hood = links.get('Mantle')!;
  const probes = limbs.flatMap((arm) =>
    arm
      .filter((_, i) => i >= 3 && (i % 4 === 3 || i === arm.length - 1))
      .map((node, i) => ({
        node,
        radius: 1.55 - i * 0.26,
      })),
  );
  probes.push({ node: hood, radius: 5.2 });
  const sites: number[] = [];
  const last = probes.map(() => ({ x: 0, y: 0, z: 0, wet: -10 }));
  const starts: number[] = [];
  for (let i = 0; i < CYCLE_SEC * FPS; i++) {
    const t = i / FPS;
    starts.push(sites.length / 8);
    if (t < 1 || t > 26) continue;
    seek(t);
    // Computing only the tips also refreshes the world pose of their parents.
    for (const arm of limbs) arm.at(-1)!.computeWorldMatrix(true);
    hood.computeWorldMatrix(true);
    for (let k = 0; k < probes.length; k++) {
      const { node, radius } = probes[k]!;
      const { x, y, z } = node.getAbsolutePosition();
      const p = last[k]!;
      if (y < radius * 0.54) p.wet = t;
      const age = t - p.wet;
      const vx = (x - p.x) * FPS,
        vy = (y - p.y) * FPS,
        vz = (z - p.z) * FPS;
      if (age <= 1.62 && y > radius * 0.55 && vy > -0.9 && y < 20 && i > FPS) {
        const scale = Math.min(0.57, 5.3 / Math.max(0.01, Math.hypot(vx, vy, vz)));
        const water = clamp((1.68 - age) / 1.4, 0, 1);
        sites.push(x, y, z, t, vx * scale, vy * scale, vz * scale, radius * (0.43 + 0.57 * water));
      }
      p.x = x;
      p.y = y;
      p.z = z;
    }
  }
  starts.push(sites.length / 8);
  return { sites, starts };
}

export function createRunoff(scene: Scene, skeleton: Skeleton, seek: (t: number) => void) {
  const { sites, starts } = releaseSites(skeleton, seek);
  const count = (sites.length / 8) * drops;
  const mesh = new Mesh('Water falling from the Kraken', scene);
  const vertex = new VertexData();
  const xyz = new Float32Array(count * 12);
  const from = new Float32Array(count * 16);
  const launch = new Float32Array(count * 16);
  const indices = count * 4 > 65535 ? new Uint32Array(count * 6) : new Uint16Array(count * 6);
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    const k = Math.floor(i / drops) * 8;
    xyz.set([-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i], i * 12);
    indices.set([j, j + 1, j + 2, j, j + 2, j + 3], i * 6);
    for (let c = 0; c < 16; c++) {
      from[j * 4 + c] = sites[k + (c % 4)]!;
      launch[j * 4 + c] = sites[k + (c % 4) + 4]!;
    }
  }
  vertex.positions = xyz;
  vertex.indices = indices;
  vertex.applyToMesh(mesh);
  mesh.setVerticesData('releaseAt', from, false, 4);
  mesh.setVerticesData('launch', launch, false, 4);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const draw = mesh.subMeshes[0]!;
  draw.setBoundingInfo(mesh.getBoundingInfo());
  const material = new ShaderMaterial(
    mesh.name,
    scene,
    {
      vertexSource: `precision highp float;
    attribute vec3 position;
    attribute vec4 releaseAt,launch;
    uniform mat4 view,projection;
    uniform vec4 anchor;
    uniform float density;
    varying vec2 uv;
    varying float seed,strength,age;
    float rand(float x){
      x=fract(x*.1031);x*=x+33.33;return fract(x*(x+x));
    }
    void main(){
      float i=position.z;
      seed=rand(i+11.);
      age=anchor.w-releaseAt.w-.12*rand(i+3.);
      if(age<0. || seed>density){
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      uv=position.xy;
      float radius=launch.w;
      float angle=6.28318*(rand(i+8.)+.7*releaseAt.w);
      vec2 side=vec2(sin(angle),cos(angle));
      vec3 p=anchor.xyz+releaseAt.xyz;
      p.xz+=side*radius*(.86+.25*rand(i+7.));
      p.y-=radius*(.26+.69*rand(i+13.));
      vec3 speed=launch.xyz*mix(.56,1.3,seed);
      speed.xz+=side*(.35+1.7*rand(i+2.));
      speed.y-=.7+rand(i+23.)*2.;
      p+=speed*age;
      p.y-=4.905*age*age;
      if(p.y<-.65){
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      vec4 eye=view*vec4(p,1.);
      speed.y-=9.81*age;
      vec2 axis=(mat3(view)*speed).xy;
      float len=length(axis);
      vec2 d=len>.03?axis/len:vec2(0.,1.);
      float ribbon=(.038+.13*radius)*(.45+rand(i+6.));
      float thinning=1.-.75*smoothstep(.04,1.6,age);
      float streak=min(1.45,len*.067);
      eye.xy+=d*uv.y*(ribbon+streak)+vec2(d.y,-d.x)*uv.x*ribbon*thinning;
      strength=smoothstep(0.,.078,age)*(1.-smoothstep(1.3,2.88,age))*smoothstep(-.4,.65,p.y);
      strength*=.54+.34*rand(i+9.);
      gl_Position=projection*eye;
    }`,
      fragmentSource: `precision highp float;
    varying vec2 uv;
    varying float seed,strength,age;
    uniform float darkness;
    void main(){
      float split=sin(uv.y*11.+seed*40.+age*12.);
      float edge=abs(uv.x+.14*split);
      float a=strength*(1.-smoothstep(.06,.98,edge+uv.y*uv.y))*(.77+.23*split);
      gl_FragColor=vec4(mix(vec3(.86,.95,1.),vec3(.31,.44,.55),darkness),a);
    }`,
    },
    {
      attributes: ['position', 'releaseAt', 'launch'],
      uniforms: ['view', 'projection', 'anchor', 'density', 'darkness'],
      needAlphaBlending: true,
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  mesh.setEnabled(false);
  const anchor = Vector4.Zero();
  return {
    mesh,
    update(root: TransformNode, t: number, quality: QualityPreset, calm: boolean, darkness: number) {
      const first = starts[Math.max(0, Math.floor((t - LIFE) * FPS))]!;
      const last = starts[Math.min(starts.length - 1, Math.floor(t * FPS) + 1)]!;
      const show = !calm && quality !== 'low' && last > first;
      mesh.setEnabled(show);
      if (!show) return;
      draw.indexStart = first * drops * 6;
      draw.indexCount = (last - first) * drops * 6;
      const p = root.position;
      material
        .setVector4('anchor', anchor.set(p.x, 0, p.z, t))
        .setFloat('density', quality === 'high' ? 1 : 0.58)
        .setFloat('darkness', darkness);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
