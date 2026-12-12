import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { IGLTF, IMeshPrimitive } from '@babylonjs/loaders/glTF/2.0/glTFLoaderInterfaces';
import { describe, expect, it } from 'vitest';
import { loftScale } from './hullDamage';
import { linenEndV } from './canvasMaterial';
import { atHandspike } from './crew';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';

const assetDirectory = resolve('apps/ocean-lab/public/assets/ships');
const motionBounds: Readonly<Record<string, number>> = {
  Gather: 14,
  Pressure: 2,
  Backwind: 2,
  LuffSin: 0.65,
  LuffCos: 0.65,
  FlagDroop: 4.6,
  FlagWave: 0.8,
  FlagReturn: 0.8,
};

describe.each([brig, coaster, trader])('$id export', (spec) => {
  const file = readFileSync(resolve(assetDirectory, spec.id + '.glb'));
  const document = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12))) as IGLTF;

  it('ships self-contained geometry, local PNG atlases and three draws per detail level', () => {
    expect(file.toString('ascii', 0, 4)).toBe('glTF');
    expect(file.readUInt32LE(8)).toBe(file.length);
    expect(document.images?.map((image) => image.uri).sort()).toEqual([
      'crew-cloth.png',
      'shipwright.png',
      'surfaces.png',
    ]);
    for (const uri of ['crew-cloth.png', 'shipwright.png', 'surfaces.png']) {
      expect(readFileSync(resolve(assetDirectory, uri)).toString('ascii', 1, 4)).toBe('PNG');
    }
    const levels = spec.id === 'hero-merchant' ? [0, 1, 2] : [1, 2];
    let lastCount = Infinity;
    for (const level of levels) {
      const meshes = document.meshes!.filter((mesh) => mesh.name?.startsWith(`LOD${level}_`));
      const primitives = meshes.flatMap((mesh) => mesh.primitives);
      expect(primitives).toHaveLength(3);
      const count = primitives.reduce((sum, p) => sum + document.accessors![p.indices!]!.count / 3, 0);
      expect(count).toBeLessThan(lastCount);
      expect(count).toBeLessThan([30000, 12000, 3000][level]!);
      lastCount = count;
    }
  });

  it('isolates the linen half of the shared atlas on every rig, clear of the hull and spars', () => {
    const binary = 28 + file.readUInt32LE(12);
    for (const mesh of document.meshes!.filter((m) => /^LOD\d+_(Rig|Hull)$/.test(m.name!))) {
      const primitive = mesh.primitives[0]!;
      const uv = document.accessors![primitive.attributes.TEXCOORD_0!]!;
      const view = document.bufferViews![uv.bufferView!]!;
      const start = binary + (view.byteOffset ?? 0) + (uv.byteOffset ?? 0);
      expect(uv.componentType).toBe(5126);
      const linen = Array.from(
        { length: uv.count },
        (_, i) => file.readFloatLE(start + i * (view.byteStride ?? 8) + 4) < linenEndV,
      );
      expect(linen.some(Boolean), mesh.name).toBe(mesh.name!.endsWith('_Rig'));
      expect(linen.every(Boolean)).toBe(false);
      const indices = document.accessors![primitive.indices!]!;
      const faces = document.bufferViews![indices.bufferView!]!;
      const offset = binary + (faces.byteOffset ?? 0) + (indices.byteOffset ?? 0);
      expect(indices.componentType).toBe(5123);
      const isLinen = (i: number) => linen[file.readUInt16LE(offset + 2 * i)];
      for (let i = 0; i < indices.count; i += 3) {
        if (isLinen(i) !== isLinen(i + 1) || isLinen(i) !== isLinen(i + 2))
          throw Error(`${mesh.name} straddles the linen boundary at index ${i}`);
      }
    }
  });

  function trianglePoints(primitive: IMeshPrimitive) {
    const binary = 28 + file.readUInt32LE(12);
    const positions = document.accessors![primitive.attributes.POSITION!]!;
    const indices = document.accessors![primitive.indices!]!;
    const view = document.bufferViews![positions.bufferView!]!;
    const start = binary + (view.byteOffset ?? 0) + (positions.byteOffset ?? 0);
    const points = Array.from({ length: positions.count }, (_, i) => {
      const pos = start + i * (view.byteStride ?? 12);
      return { x: file.readFloatLE(pos), y: file.readFloatLE(pos + 4), z: file.readFloatLE(pos + 8) };
    });
    const offset = binary + (document.bufferViews![indices.bufferView!]!.byteOffset ?? 0) + (indices.byteOffset ?? 0);
    const bytes = Number(indices.componentType) === 5125 ? 4 : 2;
    return Array.from({ length: indices.count }, (_, i) => points[file.readUIntLE(offset + i * bytes, bytes)]!);
  }

  it('maps every rigid hull to the same battle damage coordinates, separate from the rig', () => {
    const scale = loftScale(spec);
    for (const mesh of document.meshes!.filter((m) => /^LOD[012]_Hull$/.test(m.name!))) {
      const primitive = mesh.primitives[0]!;
      expect(primitive.attributes).not.toHaveProperty('JOINTS_0');
      const points = trianglePoints(primitive);
      for (const side of [-1, 1]) {
        const quarter = points.some(
          (p) => Math.hypot(p.x * scale.x - side * 3.76, p.y * scale.y - 2.63, p.z * scale.z + 7.9 + side * 0.76) < 2.3,
        );
        expect(quarter, mesh.name).toBe(true);
      }
    }
  });

  it('seats the bobstay, both headrails and the jib tacks at every detail level', () => {
    const scale = loftScale(spec);
    const onSprit = (z: number) => 3.35 + (3 * (z - 11.75)) / (20.6 - 11.75);
    const onStem = (y: number) => 12.25 + (2.85 * (y + 2.45)) / (4.16 + 2.45);
    for (const mesh of document.meshes!.filter((m) => /^LOD[012]_Hull$/.test(m.name!))) {
      const points = trianglePoints(mesh.primitives[0]!).map(({ x, y, z }) => ({
        x: x * scale.x,
        y: y * scale.y,
        z: z * scale.z,
      }));
      // Find the actual triangles spanning the long diagonal. Both rings of
      // the stay must fit within the timbers, including on the distant mesh.
      let spans = 0;
      for (let i = 0; i < points.length; i += 3) {
        const a = points[i]!,
          b = points[i + 1]!,
          c = points[i + 2]!;
        if (Math.max(a.z, b.z, c.z) < 19.8 || Math.min(a.y, b.y, c.y) > 1) continue;
        spans++;
        for (const p of [a, b, c]) {
          if (p.y < 1) expect(Math.hypot(p.x, p.z - onStem(p.y)), mesh.name).toBeLessThan(0.18);
          else expect(Math.hypot(p.x, p.y - onSprit(p.z)), mesh.name).toBeLessThan(0.098);
        }
      }
      expect(spans, mesh.name).toBeGreaterThanOrEqual(8);
      // The solid cheek extends past both rails and reaches the underside of
      // the sprit. Do not lose the support or either rail at a LOD switch.
      for (const side of [-1, 1]) {
        const near = (x: number, y: number, z: number, radius: number) =>
          points.some((p) => Math.hypot(p.x - side * x, p.y - y, p.z - z) < radius);
        expect(near(0.204, 3.74, 16.95, 0.01), mesh.name).toBe(true);
        expect(near(0.204, onSprit(16.95), 16.95, 0.01), mesh.name).toBe(true);
        for (const y of [3.93, 4.54]) expect(near(0.19, y, 16.84, 0.11), mesh.name).toBe(true);
      }
    }
    const jibs = document.nodes!.filter((n) => n.name?.startsWith('Jib'));
    expect(jibs).toHaveLength(spec.id === 'lateen-coaster' ? 1 : 2);
    for (const node of jibs) {
      const tack = node.translation!;
      expect(tack[1]! * scale.y).toBeCloseTo(onSprit(tack[2]! * scale.z), 4);
    }
  });

  it('plants both shoes on exported deck triangles and keeps the watch clear of furniture and mast partners', () => {
    const mastZ = spec.id === 'hero-merchant' ? [7, -4.9] : spec.id === 'lateen-coaster' ? [1.8] : [8.4, -0.85, -9.2];
    for (const mesh of document.meshes!.filter((m) => /^LOD[01]_Hull$/.test(m.name!))) {
      const primitive = mesh.primitives[0]!;
      const faces = trianglePoints(primitive);
      for (const at of spec.crewStations) {
        const path =
          at.job === 'capstan'
            ? Array.from({ length: 24 }, (_, i) =>
                atHandspike(at, spec.anchors.capstan.z, spec.capstanDeck, (i * Math.PI) / 12),
              )
            : [at];
        for (const p of path) {
          for (const mast of mastZ)
            expect(Math.hypot(p.x, p.z - (mast * spec.lengthM) / 30)).toBeGreaterThan((0.44 * spec.beamM) / 8 + 0.3);
          const yaw = (p.yaw * Math.PI) / 180;
          for (const foot of [-1, 1]) {
            const x = p.x + foot * (0.153 * Math.cos(yaw) + 0.078 * Math.sin(yaw));
            const z = p.z + foot * (-0.153 * Math.sin(yaw) + 0.078 * Math.cos(yaw));
            const sole = p.y + (x - p.x) * p.slopeX + (z - p.z) * p.slopeZ;
            const hits: number[] = [];
            for (let i = 0; i < faces.length; i += 3) {
              const a = faces[i]!,
                b = faces[i + 1]!,
                c = faces[i + 2]!;
              if (
                x < Math.min(a.x, b.x, c.x) ||
                x > Math.max(a.x, b.x, c.x) ||
                z < Math.min(a.z, b.z, c.z) ||
                z > Math.max(a.z, b.z, c.z)
              )
                continue;
              const det = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
              if (Math.abs(det) < 1e-8) continue;
              const u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / det;
              const v = ((z - a.z) * (b.x - a.x) - (x - a.x) * (b.z - a.z)) / det;
              if (u >= 0 && v >= 0 && u + v <= 1) hits.push(a.y + u * (b.y - a.y) + v * (c.y - a.y) - sole);
            }
            const where = `${mesh.name} ${p.job} foot at ${x.toFixed(2)},${z.toFixed(2)}`;
            expect(
              hits.some((h) => Math.abs(h) < 0.016),
              where,
            ).toBe(true);
            expect(
              hits.filter((h) => h > 0.04 && h < 1.78),
              where,
            ).toEqual([]);
          }
        }
      }
    }
  });

  it('keeps every rig deformation bounded when other channels are idle', () => {
    for (const mesh of document.meshes!.filter((mesh) => mesh.name?.endsWith('_Rig'))) {
      const names = (mesh.extras as { targetNames: string[] }).targetNames;
      expect([...names].sort()).toEqual(Object.keys(motionBounds).sort());
      for (const primitive of mesh.primitives) {
        expect(primitive.attributes).toHaveProperty('JOINTS_0');
        // The bower is weighted into this same draw and hangs below the rigging.
        // Check the two bind-pose envelopes separately, so a dropped sail still fails.
        const position = document.accessors![primitive.attributes.POSITION!]!;
        const joints = document.accessors![primitive.attributes.JOINTS_0!]!;
        const bower = document.skins![0]!.joints.findIndex((i) => document.nodes![i]!.name === 'Bower');
        expect(bower).toBeGreaterThanOrEqual(0);
        const binary = 28 + file.readUInt32LE(12);
        const vertexView = document.bufferViews![position.bufferView!]!;
        const jointView = document.bufferViews![joints.bufferView!]!;
        expect(joints.componentType).toBe(5121); // four unsigned byte joint indices per vertex
        expect(position.componentType).toBe(5126); // three float32 coordinates
        let minRig = Infinity,
          minBower = Infinity;
        for (let i = 0; i < position.count; i++) {
          const y = file.readFloatLE(
            binary + (vertexView.byteOffset ?? 0) + (position.byteOffset ?? 0) + i * (vertexView.byteStride ?? 12) + 4,
          );
          const joint =
            file[binary + (jointView.byteOffset ?? 0) + (joints.byteOffset ?? 0) + i * (jointView.byteStride ?? 4)];
          if (joint === bower) minBower = Math.min(minBower, y);
          else minRig = Math.min(minRig, y);
        }
        expect(minRig).toBeGreaterThan(1.7);
        expect(minBower).toBeGreaterThan(0);
        expect(minBower).toBeLessThan(spec.anchors.hawse.y);
        for (const [i, target] of primitive.targets!.entries()) {
          const delta = document.accessors![target.POSITION!]!;
          const max = Math.max(...delta.max!.map(Math.abs), ...delta.min!.map(Math.abs));
          expect(max, names[i]).toBeGreaterThan(0);
          expect(max, names[i]).toBeLessThan(motionBounds[names[i]!]!);
        }
      }
    }
  });

  it('puts the flag anchor on its joint and pairs buoyancy samples on the design waterline', () => {
    const { x, y, z } = spec.anchors.flagTop;
    const flag = document.nodes!.find((node) => node.name === 'Flag')!;
    [x, y, z].forEach((value, i) => expect(flag.translation![i]).toBeCloseTo(value, 3));
    expect(spec.buoyancyPoints).toHaveLength(8);
    for (const point of spec.buoyancyPoints) {
      expect(point.y).toBe(0);
      expect(Math.abs(point.x)).toBeLessThan(spec.beamM / 2);
      expect(spec.buoyancyPoints).toContainEqual({ ...point, x: -point.x });
      expect(point.z).toBeLessThan(spec.anchors.bowWake.z);
      expect(point.z).toBeGreaterThan(spec.anchors.sternWake.z);
    }
  });
});
