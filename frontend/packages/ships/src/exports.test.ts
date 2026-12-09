import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { IGLTF } from '@babylonjs/loaders/glTF/2.0/glTFLoaderInterfaces';
import { describe, expect, it } from 'vitest';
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
    expect(document.images?.map((image) => image.uri).sort()).toEqual(['shipwright.png', 'surfaces.png']);
    for (const uri of ['shipwright.png', 'surfaces.png']) {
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
