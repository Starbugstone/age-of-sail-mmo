import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { Masonry } from './masonry';

/** Three papers nailed to a planked board. One mesh, using the same lit cloth as the people. */
export function noticeBoard(scene: Scene) {
  const m = new Masonry();
  for (const x of [-0.56, 0.56]) {
    m.box(0x54301e, x, 0.94, 0, 0.11, 1.88, 0.11);
    m.box(0x352421, x, 0.09, 0, 0.16, 0.18, 0.17);
    m.box(0xc38c46, x, 1.86, 0, 0.14, 0.07, 0.15);
  }
  for (let i = 0; i < 6; i++) m.box(i % 2 ? 0x865335 : 0x704128, 0, 0.87 + i * 0.16, 0.05, 1.36, 0.157, 0.09);
  m.box(0x43281c, 0, 1.78, 0.04, 1.47, 0.1, 0.24);
  m.box(0xdaaa62, 0, 1.74, 0.16, 1.39, 0.025, 0.02);
  for (const i of [-1, 0, 1]) {
    const x = 0.4 * i,
      y = 1.27 + 0.06 * i;
    m.box(i ? 0xffe6ad : 0xe9c389, x, y, 0.11, 0.34, 0.54, 0.02);
    m.box(0x43281c, x, y + 0.23, 0.13, 0.028, 0.03, 0.02);
    for (let j = 0; j < 6; j++)
      m.box(0x67432a, x, y + 0.15 - j * 0.05, 0.123, j % 3 ? 0.24 : 0.16, j ? 0.012 : 0.024, 0.005);
    m.box(0xa32a18, x + 0.075, y - 0.18, 0.135, 0.075, 0.07, 0.02);
  }
  const mesh = new Mesh('Quay • notice board', scene);
  Object.assign(new VertexData(), m.data('render')).applyToMesh(mesh);
  mesh.receiveShadows = true;
  return mesh;
}
