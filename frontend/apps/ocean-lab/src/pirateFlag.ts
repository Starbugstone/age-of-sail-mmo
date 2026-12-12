import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { ShipVisual } from '@aos/contracts';

/** Original bone-white colours on ink-black bunting. The fly frays in the silhouette. */
export function createPirateFlag({ root, spec }: ShipVisual) {
  const scene = root.getScene();
  const pole = CreateCylinder('ensign staff', { height: 6, diameter: 0.16 }, scene);
  pole.parent = root;
  const top = spec.anchors.flagTop!;
  pole.position.set(top.x, top.y + 2.35, top.z);
  pole.isPickable = false;
  const wood = new StandardMaterial('staff', scene);
  wood.diffuseColor.set(0.36, 0.2, 0.08);
  pole.material = wood;
  const cloth = new Mesh('black colours', scene);
  cloth.parent = pole;
  cloth.position.y = 2.96;
  cloth.isPickable = false;
  const ink = new StandardMaterial('Jolly Roger', scene);
  ink.disableLighting = true;
  ink.backFaceCulling = false;
  const flag = new DynamicTexture('pirate colours', { width: 512, height: 320 }, scene, true);
  const c = flag.getContext() as CanvasRenderingContext2D;
  const black = '#0b1019',
    bone = '#fff3d4';
  c.fillStyle = black;
  c.fillRect(0, 0, 512, 320);
  c.strokeStyle = '#514e45';
  c.lineWidth = 4;
  c.strokeRect(6, 6, 500, 308);
  c.fillStyle = bone;
  function oval(x: number, y: number, rx: number, ry: number, rotation = 0) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, rotation, 0, 2 * Math.PI);
    c.fill();
  }
  for (const sign of [-1, 1]) {
    c.save();
    c.translate(245, 207);
    c.rotate(sign * 0.43);
    c.fillRect(-157, -10, 314, 20);
    for (const a of [-155, 155]) for (const b of [-10, 10]) oval(a, b, 15, 14);
    c.restore();
  }
  c.fillStyle = black;
  oval(245, 156, 98, 83);
  c.fillStyle = bone;
  oval(245, 108, 87, 76);
  c.fillRect(185, 133, 120, 49);
  for (let i = 0; i < 5; i++) c.fillRect(196 + i * 21, 174, 15, 28);
  c.fillStyle = black;
  oval(210, 119, 26, 21, 0.35);
  oval(280, 119, 26, 21, -0.35);
  c.beginPath();
  c.moveTo(245, 136);
  c.lineTo(232, 161);
  c.lineTo(258, 161);
  c.fill();
  const shade = c.createLinearGradient(0, 0, 512, 0);
  for (let i = 0; i <= 12; i++) shade.addColorStop(i / 12, i % 2 ? '#00000042' : '#a7bbc316');
  c.fillStyle = shade;
  c.fillRect(0, 0, 512, 320);
  flag.update();
  ink.emissiveTexture = flag;
  cloth.material = ink;
  const nx = 24,
    ny = 14;
  const positions = new Float32Array((nx + 1) * (ny + 1) * 3);
  const data = new VertexData();
  const uv: number[] = [],
    indices: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      uv.push(i / nx, 1 - j / ny);
      const k = j * (nx + 1) + i;
      if (i < nx && j < ny) indices.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
    }
  function ripple(t: number) {
    let k = 0;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const u = i / nx,
          v = j / ny,
          phase = u * 10 + v * 0.85 - t * 5;
        positions[k++] = u * (0.65 * Math.sin(phase) + 0.17 * Math.sin(phase * 2.7));
        positions[k++] = -5.5 * v - 0.38 * Math.sin(Math.PI * u) + u * 0.21 * Math.sin(phase + v);
        positions[k++] = -9.6 * u + u ** 10 * (j % 3 === 0 ? 0.85 : 0.12);
      }
  }
  ripple(0);
  data.positions = positions;
  data.uvs = uv;
  data.indices = indices;
  data.normals = new Float32Array(positions.length);
  data.applyToMesh(cloth, true);
  return {
    update(wind: number, view: number, time: number, still: boolean) {
      // Fan the cloth a little wider when seen downwind so the emblem stays legible.
      const angle = wind - view;
      cloth.rotation.y = wind + 0.78 * Math.tanh(4 * Math.sin(2 * angle)) * Math.cos(angle) ** 2;
      ripple(still ? 0 : time);
      cloth.updateVerticesData(VertexBuffer.PositionKind, positions);
    },
    dispose() {
      cloth.dispose(false, true);
      pole.dispose(false, true);
    },
  };
}
