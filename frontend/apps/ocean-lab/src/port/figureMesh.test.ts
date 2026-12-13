import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { expect, it } from 'vitest';
import { FigureMesh } from './figureMesh';
import { figureUVs } from './finish';

it('packs a garment and translated portrait without rounding the cloth before lighting and projection', () => {
  const mesh = new FigureMesh();
  const panel: [number, number, number][] = [
    [-0.12, 1.01, 0.145],
    [0.12, 1.01, 0.141],
    [-0.09, 1.32, 0.15],
    [0.09, 1.32, 0.15],
  ];
  mesh.surface(
    '#ff0000',
    (x) => [1, 2, x < 0 ? 0.25 : 0.75],
    2,
    1,
    (r, u) => [...panel[2 * r + u]!, 0.5, u ? '#00ff00' : undefined],
  );
  const face = new VertexData();
  face.positions = [-0.1, 0, 0, 0, 0.2, 0, 0.1, 0, 0];
  face.indices = [0, 1, 2];
  face.normals = [-0.6, 0, 0.8, 0, 0, 1, 0.6, 0, 0.8];
  face.colors = new Float32Array(12).fill(1);
  const data = mesh.dress(face, 3, 1.5, 0.03);
  const cloth = panel.flat();
  const positions = [...cloth, -0.1, 1.5, 0.03, 0, 1.7, 0.03, 0.1, 1.5, 0.03];
  const indices = [0, 2, 1, 1, 2, 3];
  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(cloth, indices, normals);
  normals.set(face.normals, cloth.length);
  expect(data.positions).toEqual(new Float32Array(positions));
  expect(data.indices).toEqual(new Uint16Array([...indices, 4, 5, 6]));
  expect(data.normals).toEqual(normals);
  expect(data.uvs).toEqual(figureUVs(positions, 'twill', cloth.length));
  for (let i = 0; i < 7; i++) {
    const head = i >= panel.length;
    const rgba = head ? [1, 1, 1, 1] : i % 2 ? [0, 0.5, 0, 1] : [0.5, 0, 0, 1];
    const blend = head ? 0 : i % 2 ? 0.75 : 0.25;
    const k = i * 4;
    expect(data.colors!.slice(k, k + 4)).toEqual(new Float32Array(rgba));
    expect(data.matricesIndices!.slice(k, k + 4)).toEqual(new Float32Array(head ? [3, 0, 0, 0] : [1, 2, 0, 0]));
    expect(data.matricesWeights!.slice(k, k + 4)).toEqual(new Float32Array([1 - blend, blend, 0, 0]));
  }
});

it('wraps a button and closes the two rings with opposite winding', () => {
  const mesh = new FigureMesh();
  mesh.button('#ffffff', 1, 0, 1, 0, 0.01, 0.01, 0.01);
  const face = new VertexData();
  face.positions = face.normals = face.indices = face.colors = [];
  const data = mesh.dress(face, 2, 0, 0);
  expect(data.positions).toHaveLength(26 * 3);
  expect(data.indices).toHaveLength(48 * 3);
  expect(data.indices!.slice(42, 48)).toEqual(new Uint16Array([7, 15, 0, 0, 15, 8]));
  expect(data.indices!.slice(-27, -24)).toEqual(new Uint16Array([24, 7, 0]));
  expect(data.indices!.slice(-3)).toEqual(new Uint16Array([25, 16, 23]));
  expect(data.normals![24 * 3 + 1]).toBeCloseTo(-1);
  expect(data.normals![25 * 3 + 1]).toBeCloseTo(1);
});
