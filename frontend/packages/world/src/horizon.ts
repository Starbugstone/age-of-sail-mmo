import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentSystem, QualityPreset } from '@aos/contracts';
import type { Region } from './field';

function relief(seed: number, x: number) {
  function height(i: number) {
    const hash = Math.imul(i ^ seed, 0x45d9f3b);
    const bits = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
    return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296;
  }
  const i = Math.floor(x),
    t = x - i;
  return height(i) + (height(i + 1) - height(i)) * t * t * (3 - 2 * t);
}

const ranges = [
  { height: 1, offset: 1100, width: 720, frequency: 1 },
  { height: 0.64, offset: 440, width: 435, frequency: 1.75 },
  { height: 0.32, offset: 0, width: 255, frequency: 3.2 },
];

export function buildHorizon(region: Pick<Region, 'bounds' | 'horizon'>) {
  const positions: number[] = [],
    indices: number[] = [],
    colours: number[] = [];
  const cx = (region.bounds.minX + region.bounds.maxX) / 2;
  const cz = (region.bounds.minZ + region.bounds.maxZ) / 2;
  const rows = 4;
  let lowIndexCount = 0;
  for (const [layer, range] of ranges.entries()) {
    if (layer === 2) lowIndexCount = indices.length;
    for (const ridge of region.horizon) {
      const seed = ridge.seed + layer * 371;
      const segments = Math.ceil(4 * ridge.arc);
      for (let j = 0; j <= segments; j++) {
        const t = j / segments;
        const a = ((ridge.bearing + ridge.arc * (t - 0.5)) * Math.PI) / 180;
        const envelope = Math.min(1, Math.sin(t * Math.PI) * 3.2);
        const x = t * ridge.arc * range.frequency;
        const folds = relief(seed + 7, x * 0.21);
        const headland = relief(seed + 5, x * 0.064);
        const coast = ridge.distance + range.offset + 145 * (headland - 0.5) + 75 * (folds - 0.5);
        for (let row = 0; row < rows; row++) {
          const climb = row / (rows - 1);
          const along = x + (1 - climb) * (folds - 0.5) * 8;
          const ravine = Math.abs(2 * relief(seed + 1, along * 0.32) - 1);
          const crag = relief(seed + 9, along * 0.91 + climb) + 0.43 * relief(seed + 3, along * 2.39);
          const profile = 0.065 + 0.52 * headland + 0.18 * folds + 0.17 * ravine + 0.14 * crag;
          const h = Math.min(1, profile) * envelope * ridge.height * range.height;
          const d = coast + range.width * climb + 30 * ravine;
          const i = positions.length / 3;
          positions.push(cx + d * Math.sin(a), row === 0 ? -23 : h * climb, cz + d * Math.cos(a));
          colours.push(layer / 2, climb, crag * 0.69, 1);
          if (j > 0 && row > 0) indices.push(i - rows - 1, i - 1, i, i - rows - 1, i, i - rows);
        }
      }
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.colors = colours;
  data.normals = normals;
  return { data, lowIndexCount };
}

const vertexSource = `precision highp float;
attribute vec3 position,normal;
attribute vec4 color;
uniform mat4 viewProjection;
uniform vec3 cameraPosition,key,air;
uniform float daylight,fogDensity;
varying vec3 pigment;
varying vec2 hillside;
varying vec3 exposure;
void main(){
  float nearRange=color.r, climb=color.g, rock=color.b;
  vec3 n=normal.y<0.?-normal:normal;
  float dusk=1.-smoothstep(.10,.51,key.y);
  float sun=smoothstep(.04,.96,dot(n,key))*daylight;
  float face=smoothstep(.32,.85,rock+.32*(1.-n.y));
  vec3 stone=mix(vec3(.17,.21,.36),vec3(.08,.14,.18),nearRange);
  stone+=vec3(.083,.074,.065)*(rock-.5);
  vec3 light=mix(vec3(.28,.24,.17),vec3(.52,.245,.09),dusk);
  stone=stone*(.22+.78*daylight)+light*sun*(.11+.77*face)*(.46+.54*nearRange);
  float depth=length(position-cameraPosition)*fogDensity;
  float clarity=exp(-depth*depth)*(.87+.13*nearRange);
  float mist=(1.-climb)*(1.-climb)*.37;
  pigment=mix(air,stone,clarity*(1.-mist));
  hillside=(position.xz+vec2(.51,-.82)*position.y)/860.;
  exposure=vec3(daylight*clarity*(.28+.72*nearRange),sun,face);
  gl_Position=viewProjection*vec4(position,1.);
}`;

const fragmentSource = `precision highp float;
varying vec3 pigment;
varying vec2 hillside;
varying vec3 exposure;
uniform sampler2D limestone;
uniform float seen;
void main(){
  vec3 grain=texture2D(limestone,hillside).rgb;
  float scars=smoothstep(.57,.78,grain.r+.25*(grain.g-.5)+.09*exposure.z);
  vec3 ledges=mix(vec3(.06,.08,.105),vec3(.39,.30,.18),exposure.y);
  vec3 wash=ledges*scars+vec3(.15,.16,.12)*(grain.g-.56);
  gl_FragColor=vec4(pigment+wash*exposure.x,seen);
}`;

export function createHorizon(scene: Scene, region: Region, limestone: Texture, environment?: EnvironmentSystem) {
  const { data, lowIndexCount } = buildHorizon(region);
  const mesh = new Mesh('Distant sierras', scene);
  data.applyToMesh(mesh);
  const mat = new ShaderMaterial(
    'Haze on distant stone',
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position', 'normal', 'color'],
      samplers: ['limestone'],
      uniforms: ['viewProjection', 'cameraPosition', 'key', 'air', 'fogDensity', 'daylight', 'seen'],
    },
  );
  mat.setTexture('limestone', limestone);
  mat.backFaceCulling = false;
  mat.forceDepthWrite = true;
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  const nearest = Math.min(...region.horizon.map((ridge) => ridge.distance));
  const overhead = Vector3.Up();
  const batch = mesh.subMeshes[0]!;
  const fullIndexCount = batch.indexCount;
  return {
    setQuality(q: QualityPreset) {
      batch.indexCount = q === 'low' ? lowIndexCount : fullIndexCount;
    },
    update() {
      const seen = horizonVisibility(nearest * scene.fogDensity);
      mesh.setEnabled(seen > 0.01);
      mesh.visibility = seen;
      mat
        .setVector3('key', environment?.lightDirection ?? overhead)
        .setFloat('daylight', environment?.directDaylight ?? 1)
        .setColor3('air', scene.fogColor)
        .setFloat('fogDensity', scene.fogDensity)
        .setFloat('seen', seen);
    },
    dispose() {
      mesh.dispose();
      mat.dispose();
    },
  };
}

/** Opacity of the distant range from its optical depth in the scene's exponential-squared fog. */
export function horizonVisibility(opticalDepth: number): number {
  const transmitted = Math.exp(-opticalDepth * opticalDepth);
  return Math.min(1, Math.max(0, (transmitted - 0.02) / 0.3));
}
