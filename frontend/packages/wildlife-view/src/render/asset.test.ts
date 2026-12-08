import { describe, expect, it } from 'vitest';
import { ASSET_ATLAS_PX, AssetError, readSpeciesAsset, tintFromAtlas, writeSpeciesAsset } from './asset';
import { Glb, GlbWriter } from './glb';
import type { ModelData } from './model';
import { WHALE_BLOWHOLE_Z } from './swimmers';
import { buildCatalogue, type SpeciesVisual } from './visuals';

const catalogue = buildCatalogue();
const visual = (id: string): SpeciesVisual => catalogue.species.find((s) => s.id === id)!;
/** A species' procedural levels written as the contract's file: full as the close level too. */
const file = (s: SpeciesVisual, levels: readonly (ModelData | undefined)[] = [s.lods[0], s.lods[0], s.lods[1]]) =>
  writeSpeciesAsset(s.asset, s.params.shape, levels, [0, 0, WHALE_BLOWHOLE_Z]);
const problems = (run: () => unknown): readonly string[] => {
  try {
    run();
  } catch (error) {
    if (error instanceof AssetError) return error.problems;
    throw error;
  }
  return [];
};
const near = (actual: ArrayLike<number>, wanted: ArrayLike<number>, what: string, within = 2e-6): void => {
  expect(actual.length, what).toBe(wanted.length);
  let worst = 0;
  for (let i = 0; i < wanted.length; i++) worst = Math.max(worst, Math.abs(actual[i]! - wanted[i]!));
  expect(worst, what).toBeLessThan(within);
};

describe('glb reader', () => {
  it('reads back floats, indices and names it wrote', () => {
    const writer = new GlbWriter();
    const positions = writer.floats([0, 1, 2, 3, 4, 5, 6, 7, 8], 3);
    const weights = writer.floats([0.25, 0.5, 1], 1);
    const indices = writer.indices([0, 1, 2]);
    writer.meshes.push({
      name: 'triangle',
      primitives: [{ attributes: { POSITION: positions, _W: weights }, indices }],
    });
    writer.nodes.push({ name: 'thing', mesh: 0 }, { name: 'joint', translation: [1, 2, 3] });
    const glb = Glb.parse(writer.finish());
    expect([...glb.floats(positions)]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(glb.width(positions)).toBe(3);
    expect([...glb.floats(weights)]).toEqual([0.25, 0.5, 1]);
    expect([...glb.indices(indices)]).toEqual([0, 1, 2]);
    expect(glb.json.nodes?.map((node) => node.name)).toEqual(['thing', 'joint']);
    expect(glb.json.meshes?.[0]?.name).toBe('triangle');
  });

  it('reads normalised bytes, interleaved views and sparse accessors', () => {
    // One view of two interleaved attributes: a float and a normalised byte pair, stride 8.
    const bin = new DataView(new ArrayBuffer(32));
    for (let i = 0; i < 3; i++) {
      bin.setFloat32(i * 8, i + 0.5, true);
      bin.setUint8(i * 8 + 4, 255);
      bin.setUint8(i * 8 + 5, 51 * i);
    }
    bin.setUint16(24, 2, true);
    bin.setFloat32(28, 9, true);
    const json = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: 32 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 24, byteStride: 8 },
        { buffer: 0, byteOffset: 24, byteLength: 2 },
        { buffer: 0, byteOffset: 28, byteLength: 4 },
      ],
      accessors: [
        { bufferView: 0, byteOffset: 0, componentType: 5126, count: 3, type: 'SCALAR' },
        { bufferView: 0, byteOffset: 4, componentType: 5121, normalized: true, count: 3, type: 'VEC2' },
        {
          componentType: 5126,
          count: 4,
          type: 'SCALAR',
          sparse: { count: 1, indices: { bufferView: 1, componentType: 5123 }, values: { bufferView: 2 } },
        },
      ],
    };
    const text = new TextEncoder().encode(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4));
    const bytes = new Uint8Array(12 + 8 + text.length + 8 + 32);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, bytes.length, true);
    view.setUint32(12, text.length, true);
    view.setUint32(16, 0x4e4f534a, true);
    bytes.set(text, 20);
    view.setUint32(20 + text.length, 32, true);
    view.setUint32(24 + text.length, 0x004e4942, true);
    bytes.set(new Uint8Array(bin.buffer), 28 + text.length);
    const glb = Glb.parse(bytes);
    expect([...glb.floats(0)]).toEqual([0.5, 1.5, 2.5]);
    const pairs = glb.floats(1);
    expect(pairs[0]).toBe(1);
    expect(pairs[3]).toBeCloseTo(0.2, 6);
    expect(pairs[5]).toBeCloseTo(0.4, 6);
    // A sparse accessor with no view of its own is zero but where it says otherwise.
    expect([...glb.floats(2)]).toEqual([0, 0, 9, 0]);
  });

  it('refuses what is not a glb, with the reason', () => {
    expect(() => Glb.parse(new Uint8Array(40))).toThrow('not a glb file');
    const bytes = new GlbWriter().finish();
    new DataView(bytes.buffer).setUint32(4, 1, true);
    expect(() => Glb.parse(bytes)).toThrow('not glTF version 2');
    const glb = Glb.parse(new GlbWriter().finish());
    expect(() => glb.floats(3)).toThrow('no accessor 3');
  });
});

describe('wildlife asset contract', () => {
  it('reads every species back as the model that was written, in the renderer’s frame', () => {
    for (const s of catalogue.species) {
      const asset = readSpeciesAsset(file(s), s.asset, s.params.shape);
      expect(asset.id).toBe(s.id);
      near(asset.shape, s.params.shape, `${s.id} shape`);
      const wanted = [s.lods[0], s.lods[0], s.lods[1]];
      asset.levels.forEach((model, l) => {
        const source = wanted[l]!;
        const what = `${s.id} level ${l}`;
        expect(model, what).toBeDefined();
        near(model!.positions, source.positions, `${what} positions`);
        near(model!.normals, source.normals, `${what} normals`);
        near(model!.rest, source.rest, `${what} rest`);
        near(model!.restNormals, source.restNormals, `${what} rest normals`);
        near(model!.perch, source.perch, `${what} perch`);
        near(model!.perchNormals, source.perchNormals, `${what} perch normals`);
        // A file's place along a swimmer's body is measured on the contract's length. The procedural
        // seal and whale measure on round half-lengths, within a percent of it.
        // A hip's place matters only on its leg: the procedural goat writes it on the hip ring too,
        // where the leg weight is still zero.
        const weights = Float32Array.from(source.anim, (value, i) =>
          s.motion === 'walker' && i % 4 > 1 && source.anim[i - (i % 4)] === 0 ? 0 : value,
        );
        near(model!.anim, weights, `${what} weights`, s.motion === 'swimmer' ? 0.01 : 2e-6);
        expect([...model!.indices], what).toEqual([...source.indices]);
        expect(model!.triangles, what).toBe(source.triangles);
        expect(model!.uvs!.length, what).toBe((source.positions.length / 3) * 2);
      });
    }
  });

  it('keeps an outward glTF face front-facing in the left-handed scene', () => {
    const dolphin = visual('bottlenose-dolphin');
    const writer = new GlbWriter();
    // A tetrahedron. Its first face is counterclockwise in glTF when seen from +Z.
    const attributes = {
      POSITION: writer.floats([0, 0, 0.5, 0.2, 0, 0.5, 0, 0.2, 0.5, 0, 0, -0.5], 3),
      NORMAL: writer.floats([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1], 3),
      TEXCOORD_0: writer.floats(new Float32Array(8).fill(0.25), 2),
    };
    writer.meshes.push({ primitives: [{ attributes, indices: writer.indices([0, 1, 2, 1, 0, 3, 0, 2, 3, 2, 1, 3]) }] });
    writer.nodes.push({ name: 'bottlenose-dolphin.lod0c', mesh: 0 }, { name: 'bottlenose-dolphin.joint.fluke' });
    const model = readSpeciesAsset(writer.finish(), { ...dolphin.asset, lengthM: 1 }, dolphin.params.shape).levels[0];
    const [a, b, c] = Array.from(model.indices.slice(0, 3), (index) => index * 3) as [number, number, number];
    const p = model.positions;
    // The same +Z face must appear clockwise after the X mirror.
    const signedArea = (p[b]! - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[b + 1]! - p[a + 1]!) * (p[c]! - p[a]!);
    expect(signedArea).toBeLessThan(0);
    expect(model.normals[a + 2]).toBe(1);
  });

  it('mirrors the file: the animal’s left is +X there and -X when drawn', () => {
    const gull = visual('yellow-legged-gull');
    const glb = Glb.parse(file(gull));
    const mesh = glb.json.meshes![0]!;
    const positions = glb.floats(mesh.primitives[0]!.attributes.POSITION!);
    const drawn = gull.lods[0].positions;
    for (let i = 0; i < drawn.length; i += 3) expect(positions[i]).toBeCloseTo(-drawn[i]!, 6);
    const shoulder = glb.json.nodes!.find((node) => node.name === 'yellow-legged-gull.joint.shoulder')!;
    expect(shoulder.translation![0]).toBeGreaterThan(0);
    // The left wing's weights are negative when drawn (animation.ts), on the -X side.
    const asset = readSpeciesAsset(file(gull), gull.asset, gull.params.shape);
    const model = asset.levels[0];
    for (let v = 0; v < model.anim.length / 4; v++)
      if (model.anim[v * 4]! !== 0) expect(Math.sign(model.anim[v * 4]!)).toBe(Math.sign(model.positions[v * 3]!));
  });

  it('keeps the file’s poses on the ground or the water and lowers them by the renderer’s lift', () => {
    // In the file a standing heron, a perched shag, a hauled-out seal and a goat touch y = 0.
    for (const [id, pose] of [
      ['grey-heron', 0],
      ['mediterranean-shag', 1],
      ['monk-seal', 0],
      ['goat', 0],
    ] as const) {
      const s = visual(id);
      const glb = Glb.parse(file(s));
      const primitive = glb.json.meshes![0]!.primitives[0]!;
      const base = glb.floats(primitive.attributes.POSITION!);
      const delta = glb.floats(primitive.targets![pose]!.POSITION!);
      let lowest = Infinity;
      for (let i = 1; i < base.length; i += 3) lowest = Math.min(lowest, base[i]! + delta[i]!);
      expect(Math.abs(lowest), id).toBeLessThan(0.005);
    }
    const goat = visual('goat');
    const glb = Glb.parse(file(goat));
    const standing = glb.floats(glb.json.meshes![0]!.primitives[0]!.attributes.POSITION!);
    let lowest = Infinity;
    for (let i = 1; i < standing.length; i += 3) lowest = Math.min(lowest, standing[i]!);
    expect(Math.abs(lowest)).toBeLessThan(0.005);
  });

  it('takes a file with only the close level, and leaves the other levels to the procedural meshes', () => {
    const dolphin = visual('bottlenose-dolphin');
    const asset = readSpeciesAsset(file(dolphin, [dolphin.lods[0]]), dolphin.asset, dolphin.params.shape);
    expect(asset.levels[0].triangles).toBe(dolphin.lods[0].triangles);
    expect(asset.levels[1]).toBeUndefined();
    expect(asset.levels[2]).toBeUndefined();
  });

  it('names every breach of the contract at once', () => {
    const gull = visual('yellow-legged-gull');
    const strict = { ...gull.asset, triangles: [100, 100, 100] as const, joints: ['shoulder', 'wrist', 'elbow'] };
    expect(problems(() => readSpeciesAsset(file(gull), strict, gull.params.shape))).toEqual(['no joint elbow']);
    const small = { ...gull.asset, triangles: [100, 300, 100] as const, lengthM: 0.7, boundM: 0.5 };
    const found = problems(() => readSpeciesAsset(file(gull), small, gull.params.shape));
    expect(found.some((text) => text.startsWith('lod0c: 262 triangles, over the cap of 100'))).toBe(true);
    expect(found.some((text) => text.startsWith('lod0c: length is 0.58'))).toBe(true);
    expect(found.some((text) => text.includes('beyond 0.5 m'))).toBe(true);

    // The wrong shape keys, a missing close level, another species' atlas rectangle.
    const shag = visual('mediterranean-shag');
    const keys = problems(() =>
      readSpeciesAsset(file(gull), { ...gull.asset, poses: ['rest', 'perch'] }, [0, 0, 0, 0]),
    );
    expect(keys).toEqual(
      ['lod0c', 'lod0', 'lod1'].map((level) => `${level}: shape keys are [rest], not [rest, perch]`),
    );
    expect(problems(() => readSpeciesAsset(file(gull, [undefined, gull.lods[0]]), gull.asset, [0, 0, 0, 0]))).toEqual([
      'lod0c: no mesh object named yellow-legged-gull.lod0c',
    ]);
    const elsewhere = { ...gull.asset, atlas: shag.asset.atlas };
    expect(problems(() => readSpeciesAsset(file(gull), elsewhere, [0, 0, 0, 0]))[0]).toContain('outside the species');
    // A pose that does not touch the ground.
    const heron = visual('grey-heron');
    const floating = { ...heron.asset, lift: { ...heron.asset.lift, rest: 0.3 } };
    const bytes = writeSpeciesAsset(floating, heron.params.shape, [heron.lods[0]]);
    expect(problems(() => readSpeciesAsset(bytes, heron.asset, heron.params.shape))[0]).toContain('not on the ground');
    expect(problems(() => readSpeciesAsset(new Uint8Array(64), gull.asset, [0, 0, 0, 0]))).toEqual(['not a glb file']);
  });

  it('keeps each species inside its own rectangle of the atlas, and the rectangles apart', () => {
    const taken = new Uint8Array((ASSET_ATLAS_PX / 32) ** 2);
    for (const s of catalogue.species) {
      const [left, top, wide, high] = s.asset.atlas;
      expect(left + wide, s.id).toBeLessThanOrEqual(ASSET_ATLAS_PX);
      expect(top + high, s.id).toBeLessThanOrEqual(ASSET_ATLAS_PX);
      for (let y = top; y < top + high; y += 32)
        for (let x = left; x < left + wide; x += 32) {
          const k = (y / 32) * (ASSET_ATLAS_PX / 32) + x / 32;
          expect(taken[k], `${s.id} at ${x}, ${y}`).toBe(0);
          taken[k] = 1;
        }
    }
  });

  it('copies the atlas colour under each vertex, for the impostor painter', () => {
    const gull = visual('yellow-legged-gull');
    const model = readSpeciesAsset(file(gull), gull.asset, gull.params.shape).levels[0];
    const pixels = new Uint8Array(ASSET_ATLAS_PX * ASSET_ATLAS_PX * 4);
    // The atlas is red to the left of the gull's rectangle's middle and blue to the right.
    const middle = gull.asset.atlas[0] + gull.asset.atlas[2] / 2;
    for (let y = 0; y < ASSET_ATLAS_PX; y++)
      for (let x = 0; x < ASSET_ATLAS_PX; x++) pixels[(y * ASSET_ATLAS_PX + x) * 4 + (x < middle ? 0 : 2)] = 255;
    tintFromAtlas(model, pixels, ASSET_ATLAS_PX, ASSET_ATLAS_PX);
    let red = 0,
      blue = 0;
    for (let v = 0; v < model.colors.length / 4; v++) {
      // The fixture's UVs run with z: the tail is on the left of the rectangle and the bill on the right.
      const behind = model.positions[v * 3 + 2]! < -0.01;
      if (model.positions[v * 3 + 2]! > 0.01 || behind) {
        expect(model.colors[v * 4], `vertex ${v}`).toBe(behind ? 1 : 0);
        expect(model.colors[v * 4 + 2], `vertex ${v}`).toBe(behind ? 0 : 1);
      }
      red += model.colors[v * 4]!;
      blue += model.colors[v * 4 + 2]!;
    }
    expect(red).toBeGreaterThan(0);
    expect(blue).toBeGreaterThan(0);
  });
});
