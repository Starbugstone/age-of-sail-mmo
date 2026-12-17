import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { IGLTF, IMeshPrimitive } from '@babylonjs/loaders/glTF/2.0/glTFLoaderInterfaces';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { describe, expect, it } from 'vitest';
import { createHullOrnaments } from './hullOrnaments';
import { loftScale } from './hullDamage';
import { linenEndV } from './canvasMaterial';
import { oakCourses, oakStartV } from './wetTimber';
import { atHandspike, type DeckStation } from './crew';
import { createPatrol } from './crewPatrol';
import { rushStation } from './rushCrew';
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

describe('shipwright atlas', () => {
  // paint.py writes 8-bit RGB or RGBA with the Sub filter on every row.
  function decode(name: string) {
    const file = readFileSync(resolve(assetDirectory, name));
    const width = file.readUInt32BE(16);
    const height = file.readUInt32BE(20);
    const channels = file[25] === 6 ? 4 : 3;
    const chunks = [];
    for (let at = 8; at < file.length; at += 12 + file.readUInt32BE(at))
      if (file.toString('ascii', at + 4, at + 8) === 'IDAT')
        chunks.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
    const data = inflateSync(Buffer.concat(chunks));
    const stride = 1 + channels * width;
    for (let y = 0; y < height; y++) {
      if (data[y * stride] !== 1) throw Error(`${name} row ${y} is not Sub filtered`);
      for (let i = y * stride + 1 + channels; i < (y + 1) * stride; i++)
        data[i] = (data[i]! + data[i - channels]!) & 255;
    }
    /** Mean of a band between two glTF V coordinates, clear of its neighbours. Colour is decoded to linear. */
    function mean(v0: number, v1: number) {
      const sum = [0, 0, 0];
      const rows = [Math.round(v0 * height) + 2, Math.round(v1 * height) - 2] as const;
      for (let y = rows[0]; y < rows[1]; y++)
        for (let x = 0; x < width; x++)
          for (let c = 0; c < 3; c++) {
            const stored = data[y * stride + 1 + x * channels + c]! / 255;
            // Only the three-channel colour atlas is sRGB.
            sum[c]! += channels === 4 ? stored : stored <= 0.04045 ? stored / 12.92 : ((stored + 0.055) / 1.055) ** 2.4;
          }
      const [r, g, b] = sum.map((n) => n / ((rows[1] - rows[0]) * width));
      return { r: r!, g: g!, b: b!, light: 0.2126 * r! + 0.7152 * g! + 0.0722 * b! };
    }
    return { width, height, channels, mean };
  }

  it('keeps both sizes and stacks four plank courses of similar tone in the oak band', () => {
    const colour = decode('shipwright.png');
    const surface = decode('surfaces.png');
    expect([colour.width, colour.height, colour.channels]).toEqual([1024, 1024, 3]);
    expect([surface.width, surface.height, surface.channels]).toEqual([256, 256, 4]);
    const course = (1 - oakStartV) / oakCourses;
    const courses = Array.from({ length: oakCourses }, (_, i) =>
      colour.mean(oakStartV + i * course, oakStartV + (i + 1) * course),
    );
    // The smallest mip levels blend neighbouring courses. Keep them close enough not to band.
    for (let i = 1; i < oakCourses; i++) {
      const ratio = courses[i]!.light / courses[i - 1]!.light;
      expect(ratio).toBeGreaterThan(0.72);
      expect(ratio).toBeLessThan(1.39);
    }
    // Wet oak breaks its edge along the painted roughness, centred on 0.7 in every course.
    for (let i = 0; i < oakCourses; i++)
      expect(surface.mean(oakStartV + i * course, oakStartV + (i + 1) * course).g).toBeCloseTo(0.7, 1);
  });

  it('bleaches the deck paler and greyer than any course of hull planking', () => {
    const colour = decode('shipwright.png');
    // The deck planking fills the lower half of its band. Spars and furniture keep the half above.
    const deck = colour.mean(0.8125, oakStartV);
    const spar = colour.mean(0.75, 0.8125);
    expect(deck.light).toBeGreaterThan(1.2 * spar.light);
    expect(deck.b / deck.r).toBeGreaterThan(1.7 * (spar.b / spar.r));
    const course = (1 - oakStartV) / oakCourses;
    for (let i = 0; i < oakCourses; i++) {
      const oak = colour.mean(oakStartV + i * course, oakStartV + (i + 1) * course);
      expect(deck.light).toBeGreaterThan(1.9 * oak.light);
      expect(deck.b / deck.r).toBeGreaterThan(1.7 * (oak.b / oak.r));
    }
    expect(deck.light).toBeLessThan(0.36);
  });

  it('matches the fingerprints recorded by the last export', () => {
    const recorded = readFileSync(resolve('../assets/blender/ships/exports.sha256'), 'utf8').trim().split('\n');
    expect(recorded.map((line) => line.slice(66)).sort()).toEqual([
      'crew-cloth.png',
      'hero-merchant.glb',
      'lateen-coaster.glb',
      'shipwright.png',
      'surfaces.png',
      'three-mast-trader.glb',
    ]);
    for (const line of recorded) {
      const name = line.slice(66);
      const sha = createHash('sha256')
        .update(readFileSync(resolve(assetDirectory, name)))
        .digest('hex');
      expect(`${sha}  ${name}`).toBe(line);
    }
  });
});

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

  it('keeps both hands weighted to their working grips at each crew detail level', () => {
    const binary = 28 + file.readUInt32LE(12);
    const tiller = spec.id === coaster.id;
    for (const role of ['Deckhand', 'Skipper']) {
      const sailor = role === 'Deckhand';
      const arm = sailor ? 3 : tiller ? 6 : 5;
      for (const level of ['Near', 'Distant']) {
        const name = role + level;
        const mesh = document.meshes!.find((mesh) => mesh.name === name)!;
        expect(mesh.primitives, name).toHaveLength(1);
        const attrs = mesh.primitives[0]!.attributes;
        const position = document.accessors![attrs.POSITION!]!;
        const pose = document.accessors![attrs.COLOR_0!]!;
        expect(position.componentType).toBe(5126);
        expect(pose.componentType).toBe(5123);
        expect(pose.normalized).toBe(true);
        const xyz = document.bufferViews![position.bufferView!]!;
        const rgba = document.bufferViews![pose.bufferView!]!;
        const grips = [];
        const joints = new Set<number>();
        let elbow = false;
        for (let i = 0; i < position.count; i++) {
          const c = binary + (rgba.byteOffset ?? 0) + (pose.byteOffset ?? 0) + i * (rgba.byteStride ?? 8);
          const joint = Math.round((file.readUInt16LE(c) * 10) / 65535);
          joints.add(joint);
          if (joint !== arm) continue;
          const weight = file.readUInt16LE(c + 2) / 65535;
          if (weight > 0.3 && weight < 0.6) elbow = true;
          if (weight < 0.999) continue;
          const p = binary + (xyz.byteOffset ?? 0) + (position.byteOffset ?? 0) + i * (xyz.byteStride ?? 12);
          grips.push({ x: file.readFloatLE(p), y: file.readFloatLE(p + 4), z: file.readFloatLE(p + 8) });
        }
        expect(elbow, name).toBe(true);
        if (!sailor) expect(joints.has(tiller ? 8 : 4), name).toBe(true);
        // All hands use the same sweep and capstan pose, including on the coaster.
        for (const side of [-1, 1]) {
          const x = sailor ? side * 0.192 : tiller ? -0.066 + side * 0.108 : side * 0.46 * Math.SQRT1_2;
          const y = sailor || tiller ? 1.05 : 1.04 + 0.46 * Math.SQRT1_2;
          const z = sailor ? 0.3 : tiller ? 0.347 : 0.414;
          expect(
            grips.some((p) => Math.hypot(p.x - x, p.y - y, p.z - z) < 0.06),
            name,
          ).toBe(true);
        }
      }
    }
  });

  it('keeps skipper dyes and removable parts on whole triangles with the correct pose and swatch', () => {
    const binary = 28 + file.readUInt32LE(12);
    function attribute(index: number, type: number, size: number) {
      const field = document.accessors![index]!;
      const view = document.bufferViews![field.bufferView!]!;
      expect(field.componentType).toBe(type);
      const start = binary + (view.byteOffset ?? 0) + (field.byteOffset ?? 0);
      return (i: number) => start + i * (view.byteStride ?? size);
    }
    const vector = (p: number) => new Vector3(file.readFloatLE(p), file.readFloatLE(p + 4), file.readFloatLE(p + 8));
    for (const mesh of document.meshes!.filter((m) => /^(Skipper|Deckhand)/.test(m.name!))) {
      const skipper = mesh.name!.startsWith('Skipper');
      const primitive = mesh.primitives[0]!;
      const attrs = primitive.attributes;
      const color = attribute(attrs.COLOR_0!, 5123, 8);
      const position = attribute(attrs.POSITION!, 5126, 12);
      const normal = attribute(attrs.NORMAL!, 5126, 12);
      const uv = attribute(attrs.TEXCOORD_0!, 5126, 8);
      const index = attribute(primitive.indices!, 5123, 2);
      const count = document.accessors![attrs.POSITION!]!.count;
      const vertices = Array.from({ length: count }, (_, i) => {
        const joint = Math.round(file.readUInt16LE(color(i)) / 6553.5);
        const blue = file.readUInt16LE(color(i) + 4);
        const region = Math.round(blue / 6553.5);
        if (Math.abs(blue - region * 6553.5) > 1) throw Error(`${mesh.name} invalid region at vertex ${i}`);
        const swatch = Math.floor(file.readFloatLE(uv(i)) * 8);
        // Hair occupies the upper band of the leather column, after the glTF V flip.
        const hair = swatch === 5 && (1 - file.readFloatLE(uv(i) + 4)) * 4 > 0.55;
        if (skipper && hair !== [4, 6, 7].includes(region))
          throw Error(`${mesh.name} wrong hair swatch at vertex ${i}`);
        return { joint, region, swatch, p: vector(position(i)), n: vector(normal(i)) };
      });
      const regions = new Set<number>();
      const vertex = (i: number) => vertices[file.readUInt16LE(index(i))]!;
      for (let i = 0; i < document.accessors![primitive.indices!]!.count; i += 3) {
        const a = vertex(i),
          b = vertex(i + 1),
          c = vertex(i + 2);
        if ([b, c].some((v) => v.region !== a.region || v.joint !== a.joint))
          throw Error(`${mesh.name} changes joint or region within triangle ${i / 3}`);
        const cross = Vector3.Cross(b.p.subtract(a.p), c.p.subtract(a.p));
        if (!(Vector3.Dot(cross, a.n.add(b.n).add(c.n)) > 0))
          throw Error(`${mesh.name} reversed or degenerate triangle ${i / 3}`);
        regions.add(a.region);
      }
      expect(regions, mesh.name).toEqual(new Set(skipper ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [0]));
      if (!skipper) continue;
      const arm = spec.id === coaster.id ? 6 : 5;
      // Coat includes sleeves. The cravat and cuffs stay ivory. All gold on the head goes with the hat.
      const joints = [[], [1, arm], [1], [1, 2, arm], [2], [2], [2], [2], [2]];
      const swatches = [[], [0], [4], [2], [5], [3, 6], [5], [5], [4]];
      for (let region = 1; region <= 8; region++) {
        const part = vertices.filter((v) => v.region === region);
        expect(new Set(part.map((v) => v.joint)), mesh.name).toEqual(new Set(joints[region]));
        expect(new Set(part.map((v) => v.swatch)), mesh.name).toEqual(new Set(swatches[region]));
      }
      expect(
        vertices.filter((v) => v.joint === 2 && v.region === 0).every((v) => v.swatch === 5 || v.swatch === 7),
      ).toBe(true);
      expect(vertices.some((v) => v.region === 0 && v.swatch === 4 && v.p.y > 1.3)).toBe(true);
      expect(vertices.some((v) => v.region === 2 && v.p.y < 1.04 && v.p.z > 0.14)).toBe(true);
      expect(vertices.some((v) => v.region === 4 && v.p.y > 1.68)).toBe(true);
      expect(vertices.some((v) => v.region === 3 && v.joint === 2 && v.p.y < 1.46 && v.p.z > 0.12)).toBe(true);
      expect(vertices.some((v) => v.region === 4 && v.p.y < 1.6 && v.p.z > 0.1)).toBe(true);
      expect(vertices.some((v) => v.region === 0 && v.joint === 2 && v.swatch === 7)).toBe(true);
      expect(vertices.some((v) => v.region === 6 && v.p.y > 1.5 && v.p.z > 0.13)).toBe(true);
    }
  });

  it('isolates the linen swatch and each oak plank course on whole triangles across the rig and hull', () => {
    const binary = 28 + file.readUInt32LE(12);
    for (const mesh of document.meshes!.filter((m) => /^LOD\d+_(Rig|Hull)$/.test(m.name!))) {
      const primitive = mesh.primitives[0]!;
      const uv = document.accessors![primitive.attributes.TEXCOORD_0!]!;
      const view = document.bufferViews![uv.bufferView!]!;
      const start = binary + (view.byteOffset ?? 0) + (uv.byteOffset ?? 0);
      expect(uv.componentType).toBe(5126);
      const regions = Array.from({ length: uv.count }, (_, i) => {
        const v = file.readFloatLE(start + i * (view.byteStride ?? 8) + 4);
        if (v <= oakStartV) return v < linenEndV ? 'linen' : 'other';
        // paint.py counts the courses upwards: tide, strake, plank, then the plain oak of spars and fittings.
        const course = ((1 - v) * oakCourses) / (1 - oakStartV);
        // shipyard.py keeps two texels clear of each neighbour.
        if (Math.abs(course - Math.round(course)) * (128 / oakCourses) < 1.9)
          throw Error(`${mesh.name} samples the edge of a plank course at vertex ${i}`);
        return ['tide', 'strake', 'plank', 'oak'][Math.floor(course)]!;
      });
      const rig = mesh.name!.endsWith('_Rig');
      expect(regions.includes('linen'), mesh.name).toBe(rig);
      expect(regions).toContain('other');
      // Pine spars and tarred yards: no rig samples the oak band. The far hull has too few runs for every course.
      for (const course of ['tide', 'strake', 'oak']) expect(regions.includes(course), mesh.name).toBe(!rig);
      expect(regions.includes('plank'), mesh.name).toBe(!rig && !mesh.name!.startsWith('LOD2'));
      const indices = document.accessors![primitive.indices!]!;
      const faces = document.bufferViews![indices.bufferView!]!;
      const offset = binary + (faces.byteOffset ?? 0) + (indices.byteOffset ?? 0);
      expect(indices.componentType).toBe(5123);
      const region = (i: number) => regions[file.readUInt16LE(offset + 2 * i)];
      for (let i = 0; i < indices.count; i += 3) {
        if (region(i) !== region(i + 1) || region(i) !== region(i + 2))
          throw Error(`${mesh.name} straddles an atlas boundary at index ${i}`);
      }
    }
  });

  it('stains the planking near the waterline only and darkens the cabin glass, not the lanterns', () => {
    const binary = 28 + file.readUInt32LE(12);
    const scale = loftScale(spec);
    function shades(name: string) {
      const attributes = document.meshes!.find((mesh) => mesh.name === name)!.primitives[0]!.attributes;
      const color = document.accessors![attributes.COLOR_0!]!;
      const position = document.accessors![attributes.POSITION!]!;
      expect([color.type, color.componentType, color.normalized], name).toEqual(['VEC4', 5123, true]);
      const rgba = document.bufferViews![color.bufferView!]!;
      const xyz = document.bufferViews![position.bufferView!]!;
      return Array.from({ length: color.count }, (_, i) => {
        const at = binary + (rgba.byteOffset ?? 0) + (color.byteOffset ?? 0) + i * (rgba.byteStride ?? 8);
        const p = binary + (xyz.byteOffset ?? 0) + (position.byteOffset ?? 0) + i * (xyz.byteStride ?? 12);
        const [r, g, b] = [0, 2, 4].map((channel) => file.readUInt16LE(at + channel) / 65535);
        return { r: r!, g: g!, b: b!, height: file.readFloatLE(p + 4) * scale.y };
      });
    }
    for (const level of spec.id === 'hero-merchant' ? [0, 1, 2] : [1, 2]) {
      if (level < 2) {
        const hull = shades(`LOD${level}_Hull`);
        // Weed takes more red and blue than green. hull.py clears it by 0.77 m in the common loft.
        expect(hull.some((v) => Math.abs(v.height) < 0.15 && v.g > 1.03 * v.r && v.g > 1.08 * v.b)).toBe(true);
        const chroma = (v: (typeof hull)[number]) => Math.max(v.r, v.g, v.b) - Math.min(v.r, v.g, v.b);
        expect(hull.reduce((least, v) => Math.min(least, v.r, v.g, v.b), 1)).toBeGreaterThan(0.42);
        expect(hull.reduce((most, v) => (v.height > 0.9 ? Math.max(most, chroma(v)) : most), 0)).toBeLessThan(0.004);
      }
      const glass = shades(`LOD${level}_Glass`);
      const panes = glass.filter((v) => v.r < 0.99);
      expect(panes.length).toBeGreaterThanOrEqual(8);
      expect(glass.length).toBeGreaterThan(panes.length);
      // Against the amber base colour these leave near-black glass, bluer towards the head of a bay.
      expect(panes.every((pane) => pane.r < 0.09 && pane.b > pane.g && pane.b < 0.75)).toBe(true);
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

  function surfaceHeights(faces: ReturnType<typeof trianglePoints>, x: number, z: number) {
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
      if (u >= 0 && v >= 0 && u + v <= 1) hits.push(a.y + u * (b.y - a.y) + v * (c.y - a.y));
    }
    return hits;
  }

  const workingStations = spec.crewStations.flatMap((at) => {
    const path: (DeckStation & { stride?: number })[] =
      at.job === 'capstan'
        ? Array.from({ length: 24 }, (_, i) =>
            atHandspike(at, spec.anchors.capstan.z, spec.capstanDeck, (i * Math.PI) / 12),
          )
        : [at];
    const patrol = createPatrol(spec.id, at, 0);
    if (patrol) {
      for (let i = 0; i < 80; i++) path.push({ ...patrol(i * 0.25)! });
    }
    if (spec.id === trader.id) {
      for (let i = 0; i <= 50; i++) {
        const rush = { age: i / 20, side: 1, defenders: false, beam: spec.beamM, rush: { bearingRad: 0 } };
        const station = rushStation(at, rush, false);
        if (station) path.push(station);
      }
    }
    return path;
  });

  it('seats the rotating ornament on the planks clear of the watch, helm and deck fittings', () => {
    const engine = new NullEngine();
    try {
      const root = new TransformNode(spec.id, new Scene(engine));
      const { deck } = createHullOrnaments({ root, spec });
      const { x, y, z } = deck.position;
      const vertices = deck.getVerticesData('position')!;
      // The furthest vertex traces the outer limit at every bearing.
      let radius = 0,
        rim = 0;
      const bottom = deck.getBoundingInfo().boundingBox.minimum.y;
      for (let i = 0; i < vertices.length; i += 3) {
        const r = Math.hypot(vertices[i]! * deck.scaling.x, vertices[i + 2]! * deck.scaling.z);
        radius = Math.max(radius, r);
        if (vertices[i + 1]! === bottom) rim = Math.max(rim, r);
      }
      expect(rim).toBeGreaterThan(0);
      const base = y + bottom * deck.scaling.y;
      for (const p of workingStations) {
        expect(Math.hypot(p.x - x, p.z - z) - radius, p.job).toBeGreaterThan(0.42);
        if (p.job === 'captain') {
          // The tiller post and wheel centre are relative to the captain in crew.py.
          const tiller = spec.id === 'lateen-coaster';
          const helmX = p.x - (tiller ? 0.18 : 0);
          const helmZ = p.z + (tiller ? -0.84 : 0.414);
          expect(Math.hypot(helmX - x, helmZ - z) - radius).toBeGreaterThan(0.6);
        }
      }
      for (const mesh of document.meshes!.filter((m) => /^LOD[01]_Hull$/.test(m.name!))) {
        const faces = trianglePoints(mesh.primitives[0]!);
        // Probe the base and the swept silhouette against the actual deck, hatches and masts.
        for (let i = 0; i < 24; i++) {
          const angle = (i * Math.PI) / 12;
          for (const r of [rim, radius]) {
            const hits = surfaceHeights(faces, x + r * Math.cos(angle), z + r * Math.sin(angle));
            if (r === rim)
              expect(
                hits.some((h) => h >= base && h < base + 0.2),
                mesh.name,
              ).toBe(true);
            expect(
              hits.filter((h) => h > y - 0.6 * deck.scaling.y && h < y + 0.5),
              mesh.name,
            ).toEqual([]);
          }
        }
      }
    } finally {
      engine.dispose();
    }
  });

  it('plants both shoes on exported deck triangles and keeps the watch clear of furniture and mast partners', () => {
    const mastZ = spec.id === 'hero-merchant' ? [7, -4.9] : spec.id === 'lateen-coaster' ? [1.8] : [8.4, -0.85, -9.2];
    for (const mesh of document.meshes!.filter((m) => /^LOD[01]_Hull$/.test(m.name!))) {
      const primitive = mesh.primitives[0]!;
      const faces = trianglePoints(primitive);
      for (const p of workingStations) {
        for (const mast of mastZ)
          expect(Math.hypot(p.x, p.z - (mast * spec.lengthM) / 30)).toBeGreaterThan((0.44 * spec.beamM) / 8 + 0.3);
        const yaw = (p.yaw * Math.PI) / 180;
        for (const foot of [-1, 1]) {
          const advance = 0.078 + (p.stride ?? 0);
          const x = p.x + foot * (0.153 * Math.cos(yaw) + advance * Math.sin(yaw));
          const z = p.z + foot * (-0.153 * Math.sin(yaw) + advance * Math.cos(yaw));
          const sole = p.y + (x - p.x) * p.slopeX + (z - p.z) * p.slopeZ;
          const hits = surfaceHeights(faces, x, z).map((height) => height - sole);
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
