import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext } from '@aos/contracts';
import type { HarbourLayout } from './harbourLayout';

type Point = [number, number, number];
const timber: Point = [0.36, 0.222, 0.134],
  linen: Point = [0.95, 0.832, 0.629];

export function quayGeometry({ port, parts }: HarbourLayout) {
  const dye: Point = port.kind === 'fishing-village' ? [0.68, 0.22, 0.11] : [0.105, 0.327, 0.396];
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    weights: number[] = [];
  for (const p of parts) {
    if (p.kind !== 'goods') continue;
    const c = Math.cos(p.angle),
      s = Math.sin(p.angle);
    function vertex([x, y, z]: Point, colour: Point, fly = 0, slack = 0) {
      positions.push(p.x + c * x + s * z, p.y + y, p.z + c * z - s * x);
      colors.push(...colour, 1);
      weights.push(fly, slack);
    }
    function quad() {
      const i = positions.length / 3 - 4;
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    function post(x: number, z: number, top: number) {
      for (let j = 0; j < 6; j++) {
        for (const [a, y] of [
          [j, 0],
          [j + 1, 0],
          [j + 1, top],
          [j, top],
        ] as const) {
          vertex([x + 0.075 * Math.cos((a * Math.PI) / 3), y, z + 0.075 * Math.sin((a * Math.PI) / 3)], timber);
        }
        quad();
      }
    }
    for (const x of [-2.15, 2.15]) for (const z of [-1.12, 1.12]) post(x, z, x > 0 && z > 0 ? 6.6 : 3.17);
    // Stitched lengths over the cargo. A pitched ridge clears the highest crate.
    for (let i = 0; i < 9; i++) {
      const colour = i % 2 ? linen : dye;
      for (const side of [-1, 1]) {
        for (let j = 0; j < 5; j++) {
          for (const [col, row] of [
            [i, j],
            [i + 1, j],
            [i + 1, j + 1],
            [i, j + 1],
          ] as const) {
            const t = Math.min(1, row / 4),
              u = col / 9;
            const fall = row === 5 ? 0.29 : 0;
            const slack = Math.sin(Math.PI * u);
            vertex(
              [(u - 0.5) * 4.56, 3.98 - 0.89 * t - 0.21 * Math.sin(Math.PI * t) - 0.12 * slack - fall, side * 1.22 * t],
              colour,
              0,
              slack * t + fall,
            );
          }
          quad();
        }
      }
    }
    // A divided fly. Store the length from the hoist to rotate it into the true wind.
    for (let i = 0; i < 12; i++) {
      for (const side of [-1, 1]) {
        for (const [j, h] of [
          [i, 0],
          [i + 1, 0],
          [i + 1, side],
          [i, side],
        ] as const) {
          const u = j / 12;
          vertex([2.15, 5.92 + h * 0.51 * (1 - 0.35 * u), 1.12], i < 2 ? linen : dye, u * (h === 0 ? 2.36 : 3.18), -1);
        }
        quad();
      }
    }
  }
  return { positions, colors, indices, weights };
}

export function quayCloth(scene: Scene, layout: HarbourLayout, mat: StandardMaterial) {
  const geom = quayGeometry(layout);
  const mesh = new Mesh(layout.port.id + ' cargo shades and pennants', scene);
  const data = new VertexData();
  data.positions = geom.positions;
  data.indices = geom.indices;
  data.colors = geom.colors;
  data.normals = [];
  VertexData.ComputeNormals(geom.positions, geom.indices, data.normals);
  data.applyToMesh(mesh);
  mesh.setVerticesData('quayWeight', geom.weights, false, 2);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  mesh.setEnabled(false);
  return mesh;
}

export class QuayWind extends MaterialPluginBase {
  constructor(mat: StandardMaterial) {
    super(mat, 'Quay wind', 305, {}, true, true);
  }
  private east = 0;
  private north = 1;
  private lift = 0;
  private time = 0;
  update(ctx: FrameContext) {
    const from = ctx.wind?.fromRad ?? 0;
    this.east = -Math.sin(from);
    this.north = -Math.cos(from);
    this.lift = Math.min(1, (ctx.wind?.speedMs ?? 0) / 10);
    this.time = ctx.reducedMotion ? 0 : ctx.timeSec;
  }
  override getAttributes(attributes: string[]) {
    attributes.push('quayWeight');
  }
  override getUniforms() {
    return { ubo: [{ name: 'quayWind', size: 4, type: 'vec4' }], vertex: 'uniform vec4 quayWind;' };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat4('quayWind', this.east, this.north, this.lift, this.time);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage !== 'vertex') return {};
    return {
      CUSTOM_VERTEX_DEFINITIONS: 'attribute vec2 quayWeight;',
      CUSTOM_VERTEX_UPDATE_POSITION: `
        float fly=quayWeight.x;
        float pressure=quayWind.z;
        float phase=dot(position.xz,vec2(.73,.41))-quayWind.w*5.7;
        if(quayWeight.y<0.){
          float bend=phase+fly*3.1+position.y*.7;
          vec2 crosswind=vec2(quayWind.y,-quayWind.x);
          float angle=1.2*(1.-pressure);
          positionUpdated.xz+=fly*(quayWind.xy*cos(angle)+crosswind*.109*pressure*sin(bend));
          positionUpdated.y+=fly*(-sin(angle)+.044*pressure*sin(bend+.8));
          vec2 n=crosswind-.29*pressure*cos(bend)*quayWind.xy;
          normalUpdated=normalize(vec3(n.x,.24,n.y));
        }else if(quayWeight.y>.0){
          positionUpdated.y+=quayWeight.y*pressure*(.11+.086*sin(phase));
        }`,
    };
  }
}
