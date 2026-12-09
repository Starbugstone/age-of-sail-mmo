import { beforeEach, expect, it, vi } from 'vitest';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext } from '@aos/contracts';
import { createLabWildlife } from './wildlife';
import { parseLabParams } from './testParams';

const view = vi.hoisted(() => ({
  setEvents: vi.fn(),
  setQuality: vi.fn(),
  update: vi.fn(),
  dispose: vi.fn(),
  inspect: () => ({ animals: 4, drawCalls: 1, samplesUsed: 4, sampleBudget: 16 }),
}));
const factory = vi.hoisted(() => vi.fn(() => view));
vi.mock('@aos/wildlife-view', () => ({ createWildlife: factory }));
const scene = {} as Scene;
const pos = { x: 780, z: -290 };
const options = {
  sampler: { heightAt: () => 0, sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) },
  world: { bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 }, elevationAt: () => -20 },
  quality: 'low' as const,
  ship: () => ({ pos, headingRad: 0, speedMs: 0 }),
  environment: () => ({ seaState: 'breeze' as const, timeOfDayHours: 10, wind: { fromRad: 0, speedMs: 4 } }),
};
const frame = (timeSec: number) => ({ timeSec }) as FrameContext;
beforeEach(() => vi.clearAllMocks());
it('defaults to on, stays off when asked, and passes fixture mode straight to the view', async () => {
  const byDefault = await createLabWildlife(scene, {}, options);
  expect(byDefault.inspect().mode).toBe('on');
  expect(factory).toHaveBeenCalledWith(scene, expect.objectContaining({ fixture: false }));
  byDefault.dispose();
  vi.clearAllMocks();
  const off = await createLabWildlife(scene, { wildlife: 'off' }, options);
  off.update(frame(39600));
  expect(factory).not.toHaveBeenCalled();
  expect(off.inspect().mode).toBe('off');
  const { params, warnings } = parseLabParams(new URLSearchParams('wildlife=fixture&season=autumn&t=39600&hour=10'));
  expect(warnings).toEqual([]);
  expect(params.season).toBe('autumn');
  const lab = await createLabWildlife(scene, params, options);
  lab.update(frame(39600));
  lab.setQuality('high');
  lab.dispose();
  expect(factory).toHaveBeenCalledWith(scene, expect.objectContaining({ fixture: true }));
  expect(view.update).toHaveBeenCalledOnce();
  expect(view.setEvents).not.toHaveBeenCalled();
  expect(view.setQuality).toHaveBeenCalledWith('high');
  expect(view.dispose).toHaveBeenCalledOnce();
});
it('feeds the current half-second schedule once and refreshes a paused weather change', async () => {
  const lab = await createLabWildlife(scene, { wildlife: 'on', season: 'summer' }, options);
  for (const t of [39600, 39600, 39600.25, 39600.49, 39600.5]) lab.update(frame(t));
  expect(view.setEvents).toHaveBeenCalledTimes(2);
  expect(lab.inspect()).toMatchObject({
    animals: 4,
    samplesUsed: 4,
    sampleBudget: 16,
    events: [{ speciesId: 'bottlenose-dolphin' }],
  });
  lab.environmentChanged({ ...options.environment(), seaState: 'storm' }, 39601);
  lab.update(frame(39621));
  expect(lab.inspect().events).toEqual([]);
});
