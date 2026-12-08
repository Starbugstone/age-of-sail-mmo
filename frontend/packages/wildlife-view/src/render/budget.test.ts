import { WILDLIFE_BUDGETS, type WildlifeLodKind as AnimalKind } from '@aos/contracts';
import { describe, expect, it } from 'vitest';
import { DrawPlan, LEVEL_FULL, LEVEL_IMPOSTOR, LEVEL_SIMPLE, levelFor } from './budget';

const PRESETS = ['low', 'medium', 'high'] as const;
/** Eight species, as the full roster will have: enough mesh batches to break every draw cap. */
const KINDS: AnimalKind[] = ['swimmer', 'bird', 'bird', 'bird', 'bird', 'swimmer', 'bird', 'bird'];

/** Deterministic scatter: 600 animals from 5 m to 3 km. */
function offer(plan: DrawPlan, preset: (typeof PRESETS)[number], count = 600): void {
  const budget = WILDLIFE_BUDGETS[preset];
  plan.reset();
  let seed = 12345;
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const species = i % KINDS.length;
    const distance = 5 + (seed / 2 ** 32) ** 2 * 3000;
    const level = levelFor(budget, KINDS[species]!, distance);
    if (level >= 0) plan.add(species, species, i, distance, species === 0 ? 0 : 1, level);
  }
}

function meshBatches(plan: DrawPlan): Set<number> {
  const used = new Set<number>();
  for (let n = 0; n < plan.kept; n++) {
    const i = plan.order[n]!;
    if (plan.level[i] !== LEVEL_IMPOSTOR) used.add(plan.species[i]! * 2 + plan.level[i]!);
  }
  return used;
}

describe('wildlife budgets (review gate R6)', () => {
  it('are the documented caps', () => {
    expect(PRESETS.map((p) => WILDLIFE_BUDGETS[p].animals)).toEqual([40, 120, 240]);
    expect(PRESETS.map((p) => WILDLIFE_BUDGETS[p].drawCalls)).toEqual([6, 12, 20]);
    expect(PRESETS.map((p) => WILDLIFE_BUDGETS[p].waveSamples)).toEqual([16, 48, 96]);
  });

  it('pick a level by distance and class, and nothing beyond impostor range', () => {
    const medium = WILDLIFE_BUDGETS.medium;
    expect(levelFor(medium, 'bird', 79)).toBe(LEVEL_FULL);
    expect(levelFor(medium, 'bird', 81)).toBe(LEVEL_SIMPLE);
    expect(levelFor(medium, 'swimmer', 240)).toBe(LEVEL_FULL);
    expect(levelFor(medium, 'bird', 301)).toBe(LEVEL_IMPOSTOR);
    expect(levelFor(medium, 'bird', 1501)).toBe(-1);
    // Low has no simplified mesh: full, then impostors.
    expect(levelFor(WILDLIFE_BUDGETS.low, 'bird', 41)).toBe(LEVEL_IMPOSTOR);
  });

  for (const preset of PRESETS) {
    it(`never exceeds the ${preset} animal and draw caps`, () => {
      const budget = WILDLIFE_BUDGETS[preset];
      const plan = new DrawPlan(1024, KINDS.length);
      offer(plan, preset);
      plan.resolve(budget, true);
      expect(plan.count).toBeGreaterThan(budget.animals);
      expect(plan.kept).toBe(budget.animals);
      const meshes = meshBatches(plan).size;
      let impostors = 0;
      for (let n = 0; n < plan.kept; n++) if (plan.level[plan.order[n]!] === LEVEL_IMPOSTOR) impostors++;
      expect(meshes + (impostors > 0 ? 1 : 0) + (plan.sprayAllowed ? 1 : 0)).toBe(plan.drawCalls);
      expect(plan.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
    });
  }

  it('keeps points of interest first, then the nearest', () => {
    const plan = new DrawPlan(1024, KINDS.length);
    offer(plan, 'low');
    plan.resolve(WILDLIFE_BUDGETS.low, false);
    const kept = new Set<number>();
    const farthestKept = [0, 0];
    for (let n = 0; n < plan.kept; n++) {
      const i = plan.order[n]!;
      kept.add(i);
      const p = plan.species[i] === 0 ? 0 : 1;
      farthestKept[p] = Math.max(farthestKept[p]!, plan.distance[i]!);
    }
    let droppedImportant = 0,
      keptAmbient = 0;
    for (let i = 0; i < plan.count; i++) {
      const important = plan.species[i] === 0;
      if (important && !kept.has(i)) droppedImportant++;
      if (!important && kept.has(i)) keptAmbient++;
      // Nothing left out is nearer than something kept at the same priority.
      if (!kept.has(i)) expect(plan.distance[i]!).toBeGreaterThanOrEqual(farthestKept[important ? 0 : 1]!);
    }
    expect(droppedImportant === 0 || keptAmbient === 0).toBe(true);
  });

  it('demotes the farthest mesh batches to the shared impostor draw', () => {
    const budget = { ...WILDLIFE_BUDGETS.high, drawCalls: 6 };
    const plan = new DrawPlan(1024, KINDS.length);
    offer(plan, 'high');
    plan.resolve(budget, true);
    expect(plan.drawCalls).toBe(6);
    expect(plan.sprayAllowed).toBe(true);
    const used = meshBatches(plan);
    expect(used.size).toBe(4);
    // Every kept batch has an animal nearer than every animal that was demoted.
    let nearestDemoted = Infinity;
    for (let n = 0; n < plan.kept; n++) {
      const i = plan.order[n]!;
      const wanted = levelFor(WILDLIFE_BUDGETS.high, KINDS[plan.species[i]!]!, plan.distance[i]!);
      if (wanted !== LEVEL_IMPOSTOR && plan.level[i] === LEVEL_IMPOSTOR)
        nearestDemoted = Math.min(nearestDemoted, plan.distance[i]!);
    }
    for (const batch of used) {
      let nearest = Infinity;
      for (let n = 0; n < plan.kept; n++) {
        const i = plan.order[n]!;
        if (plan.level[i] !== LEVEL_IMPOSTOR && plan.species[i]! * 2 + plan.level[i]! === batch)
          nearest = Math.min(nearest, plan.distance[i]!);
      }
      expect(nearest).toBeLessThanOrEqual(nearestDemoted);
    }
  });

  it('resolves the same scene the same way, whatever was planned before', () => {
    const a = new DrawPlan(1024, KINDS.length),
      b = new DrawPlan(1024, KINDS.length);
    offer(b, 'high', 900);
    b.resolve(WILDLIFE_BUDGETS.high, true);
    for (const plan of [a, b]) {
      offer(plan, 'medium');
      plan.resolve(WILDLIFE_BUDGETS.medium, true);
    }
    expect(b.kept).toBe(a.kept);
    expect(Array.from(b.order.subarray(0, b.kept))).toEqual(Array.from(a.order.subarray(0, a.kept)));
    expect(Array.from(b.level.subarray(0, b.count))).toEqual(Array.from(a.level.subarray(0, a.count)));
    expect(b.drawCalls).toBe(a.drawCalls);
  });

  it('keeps the spray draw for a distant blow, alone when no animal is drawn', () => {
    const plan = new DrawPlan(64, KINDS.length);
    // Nothing in range: the blow of a whale too far to draw is the one draw.
    plan.reset();
    plan.resolve(WILDLIFE_BUDGETS.low, false, true);
    expect(plan).toMatchObject({ kept: 0, sprayAllowed: true, drawCalls: 1 });
    // A cap of one draw still shows it; a cap of none shows nothing.
    plan.reset();
    plan.resolve({ ...WILDLIFE_BUDGETS.low, drawCalls: 1 }, false, true);
    expect(plan).toMatchObject({ sprayAllowed: true, drawCalls: 1 });
    plan.reset();
    plan.resolve({ ...WILDLIFE_BUDGETS.low, drawCalls: 0 }, false, true);
    expect(plan).toMatchObject({ sprayAllowed: false, drawCalls: 0 });
    // Without a distant blow an empty plan draws nothing, whatever the animals wanted.
    plan.reset();
    plan.resolve(WILDLIFE_BUDGETS.low, true);
    expect(plan).toMatchObject({ sprayAllowed: false, drawCalls: 0 });
    // Beside animals the blow shares the spray draw, inside the cap, though none of them asked for it.
    for (const preset of PRESETS) {
      offer(plan, preset);
      plan.resolve(WILDLIFE_BUDGETS[preset], false, true);
      expect(plan.kept).toBeGreaterThan(0);
      expect(plan.sprayAllowed).toBe(true);
      expect(plan.drawCalls).toBeLessThanOrEqual(WILDLIFE_BUDGETS[preset].drawCalls);
    }
  });

  it('survives tiny caps and a full candidate pool', () => {
    const plan = new DrawPlan(64, KINDS.length);
    offer(plan, 'high');
    expect(plan.count).toBe(64);
    expect(plan.overflow).toBeGreaterThan(0);
    for (const drawCalls of [0, 1, 2, 3]) {
      offer(plan, 'high');
      plan.resolve({ ...WILDLIFE_BUDGETS.high, drawCalls }, true);
      expect(plan.drawCalls).toBeLessThanOrEqual(drawCalls);
      if (drawCalls === 0) expect(plan.kept).toBe(0);
    }
  });
});
