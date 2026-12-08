import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { describe, expect, it } from 'vitest';
import { ATLAS_COLUMNS, ATLAS_ROWS, CELL_PX, paintAtlas } from './impostors';
import type { ModelData } from './model';
import { writePoseMatrix } from './transform';
import { buildCatalogue } from './visuals';

const catalogue = buildCatalogue();
const visual = (id: string) => catalogue.species.find((s) => s.id === id)!;

function extent(model: ModelData, axis: number): number {
  let lo = Infinity,
    hi = -Infinity;
  for (let i = axis; i < model.positions.length; i += 3) {
    lo = Math.min(lo, model.positions[i]!);
    hi = Math.max(hi, model.positions[i]!);
  }
  return hi - lo;
}

describe('wildlife models', () => {
  it('are life size', () => {
    // docs/wildlife.md §9.6: a gull's wingspan is 1.4 m, a dolphin about 2.2 m long.
    expect(extent(visual('yellow-legged-gull').lods[0], 0)).toBeCloseTo(1.4, 2);
    expect(extent(visual('yellow-legged-gull').lods[0], 2)).toBeCloseTo(0.58, 2);
    expect(extent(visual('scopolis-shearwater').lods[0], 0)).toBeCloseTo(1.18, 2);
    expect(extent(visual('bottlenose-dolphin').lods[0], 2)).toBeCloseTo(2.22, 2);
    // Shag: 1.0 m span. Grey heron: 1.85 m span. Feral goat: about 1.2 m nose to tail and 0.7 m at
    // the shoulder. Monk seal: 2.4 m. Fin whale: 20 m.
    expect(extent(visual('mediterranean-shag').lods[0], 0)).toBeCloseTo(1.0, 1);
    expect(extent(visual('grey-heron').lods[0], 0)).toBeCloseTo(1.85, 1);
    expect(extent(visual('goat').lods[0], 2)).toBeCloseTo(1.17, 1);
    expect(visual('goat').footing!.liftM + 0.15).toBeCloseTo(0.7, 1);
    expect(extent(visual('monk-seal').lods[0], 2)).toBeCloseTo(2.42, 1);
    expect(extent(visual('fin-whale').lods[0], 2)).toBeCloseTo(20.1, 1);
  });

  it('stay inside the triangle caps, with a simplified mesh at a third or less', () => {
    // docs/wildlife.md §9.2: bird 300, dolphin 800, goat 600, whale 2,500. A seal is held to the dolphin's.
    const caps: Record<string, number> = { goat: 600, 'fin-whale': 2500, 'monk-seal': 800, 'bottlenose-dolphin': 800 };
    for (const s of catalogue.species) {
      const cap = caps[s.id] ?? 300;
      expect(s.lods[0].triangles, s.id).toBeLessThanOrEqual(cap);
      expect(s.lods[1].triangles, s.id).toBeLessThanOrEqual(cap / 3);
      expect(s.lods[1].triangles, s.id).toBeLessThan(s.lods[0].triangles / 2);
    }
  });

  it('have the triangle and vertex counts recorded in docs/provenance/wildlife.md', () => {
    const counts = Object.fromEntries(
      catalogue.species.map((s) => [s.id, s.lods.map((m) => [m.triangles, m.positions.length / 3])]),
    );
    expect(counts).toEqual({
      'bottlenose-dolphin': [
        [318, 196],
        [102, 88],
      ],
      'fin-whale': [
        [318, 196],
        [102, 88],
      ],
      'monk-seal': [
        [288, 174],
        [96, 78],
      ],
      'mediterranean-shag': [
        [300, 190],
        [96, 76],
      ],
      'grey-heron': [
        [296, 192],
        [96, 80],
      ],
      goat: [
        [318, 185],
        [92, 62],
      ],
      'yellow-legged-gull': [
        [262, 169],
        [86, 69],
      ],
      'scopolis-shearwater': [
        [262, 169],
        [86, 69],
      ],
    });
  });

  it('keep the same silhouette at both levels of detail', () => {
    for (const s of catalogue.species)
      for (const axis of [0, 2]) expect(extent(s.lods[1], axis), s.id).toBeCloseTo(extent(s.lods[0], axis), 1);
  });

  it('face outwards the way Babylon culls', () => {
    for (const s of catalogue.species)
      for (const model of s.lods) {
        const expected = new Float32Array(model.positions.length);
        VertexData.ComputeNormals(model.positions, model.indices, expected);
        let aligned = 0;
        for (let i = 0; i < expected.length; i += 3)
          aligned +=
            expected[i]! * model.normals[i]! +
              expected[i + 1]! * model.normals[i + 1]! +
              expected[i + 2]! * model.normals[i + 2]! >
            0
              ? 1
              : 0;
        expect(aligned, s.id).toBe(expected.length / 3);
        // On the body, outwards is away from the spine.
        let outward = 0,
          body = 0;
        for (let i = 0; i < model.positions.length; i += 3) {
          const k = (i / 3) * 4;
          // Wings, and a goat's head and legs (their tops, inside the thigh, face the spine): only
          // the trunk has a spine to face away from.
          const limb = model.anim[k] !== 0 || model.anim[k + 1] !== 0 || model.positions[i + 1]! < -0.08;
          if (s.motion === 'bird' ? model.anim[k] !== 0 : s.motion === 'walker' && limb) continue;
          const x = model.positions[i]!;
          // Fins and flukes face up and down; only the flanks say which way is out.
          if (Math.abs(x) < 0.03 || Math.abs(model.normals[i]!) < 0.6) continue;
          body++;
          if (Math.sign(x) === Math.sign(model.normals[i]!)) outward++;
        }
        expect(outward / body, s.id).toBeGreaterThan(0.9);
      }
  });

  it('give every vertex finite, display-range colours and a rest pose', () => {
    for (const s of catalogue.species)
      for (const model of s.lods) {
        const vertices = model.positions.length / 3;
        expect(model.colors.length).toBe(vertices * 4);
        expect(model.anim.length).toBe(vertices * 4);
        expect(model.rest.length).toBe(vertices * 3);
        for (const v of model.colors) expect(v >= 0 && v <= 1).toBe(true);
        for (const v of model.rest) expect(Number.isFinite(v)).toBe(true);
        for (const i of model.indices) expect(i).toBeLessThan(vertices);
      }
  });

  it('fold a bird into the length of its body', () => {
    for (const id of ['yellow-legged-gull', 'scopolis-shearwater']) {
      const model = visual(id).lods[0];
      let widest = 0;
      for (let i = 0; i < model.rest.length; i += 3) widest = Math.max(widest, Math.abs(model.rest[i]!));
      expect(widest, id).toBeLessThan(0.09);
    }
  });
});

describe('impostor atlas', () => {
  const pixels = paintAtlas(catalogue.cells);
  const coverage = (cell: number): number => {
    const left = (cell % ATLAS_COLUMNS) * CELL_PX,
      top = Math.floor(cell / ATLAS_COLUMNS) * CELL_PX;
    let on = 0;
    for (let y = 0; y < CELL_PX; y++)
      for (let x = 0; x < CELL_PX; x++)
        if (pixels[((top + y) * ATLAS_COLUMNS * CELL_PX + left + x) * 4 + 3] === 255) on++;
    return on / (CELL_PX * CELL_PX);
  };

  it('is one small texture for every species', () => {
    expect(pixels.length).toBe(ATLAS_COLUMNS * CELL_PX * ATLAS_ROWS * CELL_PX * 4);
    expect(catalogue.cells.length).toBeLessThanOrEqual(ATLAS_COLUMNS * ATLAS_ROWS);
  });

  it('draws a silhouette in every cell and none outside', () => {
    for (const s of catalogue.species) {
      expect(coverage(s.cell), s.id).toBeGreaterThan(0.04);
      expect(coverage(s.cell), s.id).toBeLessThan(0.6);
      expect(coverage(s.restCell), s.id).toBeGreaterThan(0.01);
    }
    for (let cell = catalogue.cells.length; cell < ATLAS_COLUMNS * ATLAS_ROWS; cell++) expect(coverage(cell)).toBe(0);
  });

  it('is deterministic', () => {
    expect(paintAtlas(buildCatalogue().cells)).toEqual(pixels);
  });
});

describe('pose transform', () => {
  it('matches the ships: heading clockwise, pitch head-up, roll right-side-down', () => {
    const m = new Float32Array(32);
    const expected = new Matrix();
    for (const [heading, pitch, roll, scale] of [
      [0, 0, 0, 1],
      [1.1, 0.3, -0.4, 1.05],
      [4.2, -0.7, 0.9, 0.94],
      [Math.PI / 2, 0.2, -Math.PI / 2, 2.4],
    ] as const) {
      writePoseMatrix(m, 16, 10, 2, -30, heading, pitch, roll, scale);
      Matrix.ComposeToRef(
        new Vector3(scale, scale, scale),
        Quaternion.RotationYawPitchRoll(heading, -pitch, -roll),
        new Vector3(10, 2, -30),
        expected,
      );
      for (let i = 0; i < 16; i++) expect(m[16 + i]).toBeCloseTo(expected.m[i]!, 5);
    }
    // Heading 90° points the bill east; positive pitch lifts it.
    writePoseMatrix(m, 0, 0, 0, 0, Math.PI / 2, 0.5, 0, 1);
    expect(m[8]).toBeGreaterThan(0.8);
    expect(m[9]).toBeGreaterThan(0.4);
  });
});
