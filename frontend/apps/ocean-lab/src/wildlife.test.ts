import { beforeEach, expect, it, vi } from 'vitest';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext } from '@aos/contracts';
import { loadLabTradeData } from '@aos/trade-lab';
import { createLabWildlife, groundFishFor } from './wildlife';
import { parseLabParams } from './testParams';

const view = vi.hoisted(() => ({
  setEvents: vi.fn(),
  setGrounds: vi.fn(),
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
  grounds: loadLabTradeData().grounds,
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
it('draws the tuna boil only on the Banco during its bout, and reports it with its ground', async () => {
  const banco = { x: 1500, z: -2500 };
  const at = { ...options, ship: () => ({ pos: banco, headingRad: 0, speedMs: 0 }) };
  const lab = await createLabWildlife(scene, { wildlife: 'on', season: 'summer' }, at);
  const shownTuna = () =>
    (view.setEvents.mock.calls.at(-1)![0] as { speciesId: string }[]).filter((e) => e.speciesId === 'bluefin-tuna');
  // The shared schedule has tuna feeding on the Banco from 3524 to 3732 s (trade.test.ts).
  for (const [t, inBout] of [
    [3400, false],
    [3523, false],
    [3524, true],
    [3600, true],
    [3731, true],
    [3732, false],
    [3900, false],
  ] as const) {
    lab.update(frame(t));
    expect(shownTuna().length, `at ${t}`).toBe(inBout ? 1 : 0);
    expect(lab.feedingBout(banco, 300, ['bluefin-tuna'], t), `bout at ${t}`).toBe(inBout);
    expect(lab.inspect().events.some((e) => e.speciesId === 'bluefin-tuna')).toBe(inBout);
  }
  // Tuna also feed at an open-sea anchor a kilometre south, where there is no ground: never drawn.
  const south = await createLabWildlife(
    scene,
    { wildlife: 'on', season: 'summer' },
    { ...options, ship: () => ({ pos: { x: 1500, z: -3500 }, headingRad: 0, speedMs: 0 }) },
  );
  let scheduled = 0;
  const { loadLabWildlife, wildlifeEvents, dayPhaseAt } = await import('@aos/wildlife');
  const data = loadLabWildlife();
  for (let t = 0; t < 4 * 3600; t += 60) {
    south.update(frame(t));
    const all = wildlifeEvents(
      data,
      [{ seaState: 'breeze', effectiveUtcSec: Number.MIN_SAFE_INTEGER, visibilityM: 12500 }],
      () => ({ season: 'summer', dayPhase: dayPhaseAt(10) }),
      t,
      { x: 1500, z: -3500 },
    ).filter((e) => e.speciesId === 'bluefin-tuna' && e.track.kind === 'loiter' && e.track.centre.z === -3500);
    scheduled += all.length;
    for (const e of shownTuna()) expect(e).toMatchObject({ track: { centre: banco } });
  }
  expect(scheduled).toBeGreaterThan(0);
  // What the view drew comes back with the ground it is the cue of.
  const drawn = { x: 1510, y: 0.2, z: -2490, radiusM: 16, strength: 1, fish: 3, birds: 11, plunging: 1 };
  const inspect = vi.spyOn(view, 'inspect').mockReturnValue({ ...view.inspect(), boils: [drawn] } as never);
  expect(lab.inspect().boils).toEqual([{ ...drawn, groundId: 'banco-dei-tonni' }]);
  inspect.mockRestore();
  expect(lab.inspect().boils).toEqual([]);
});
it('passes the ocean’s foam input through to the view', async () => {
  const churn = vi.fn();
  await createLabWildlife(scene, {}, { ...options, churn });
  expect(factory).toHaveBeenCalledWith(scene, expect.objectContaining({ churn }));
});
it('gives the view the fish of the grounds: tuna on the shoal, reef fish on the reef, whatever the mode', async () => {
  await createLabWildlife(scene, { wildlife: 'fixture' }, options);
  const [, { grounds }] = factory.mock.calls.at(-1) as unknown as [unknown, { grounds: unknown }];
  // The lab's own grounds (shared/data/economy/fishing-grounds.json), circle for circle.
  expect(grounds).toEqual([
    { id: 'banco-dei-tonni', centre: { x: 1500, z: -2500 }, radiusM: 300, form: 'pelagic', speciesId: 'bluefin-tuna' },
    { id: 'secca-dei-franti', centre: { x: 1060, z: -220 }, radiusM: 130, form: 'school', speciesId: 'reef-fish' },
  ]);
  const ground = { id: 'g', centre: { x: 0, z: 0 }, radiusM: 50, cueSpeciesIds: [] };
  expect(
    groundFishFor([
      { ...ground, kind: 'lamp' },
      { ...ground, kind: 'trolling-lane' },
    ]),
  ).toEqual([]);
  expect(groundFishFor([{ ...ground, kind: 'shoal' }])).toEqual([
    { id: 'g', centre: { x: 0, z: 0 }, radiusM: 50, form: 'pelagic', speciesId: 'bluefin-tuna' },
  ]);
});
it('reports the ground fish the view drew, and none with wildlife off', async () => {
  const lab = await createLabWildlife(scene, {}, options);
  expect(lab.inspect().groundFish).toEqual([]);
  const drawn = { groundId: 'secca-dei-franti', speciesId: 'reef-fish', form: 'school', schools: 4, fish: 0 };
  const inspect = vi.spyOn(view, 'inspect').mockReturnValue({ ...view.inspect(), groundFish: [drawn] } as never);
  expect(lab.inspect().groundFish).toEqual([drawn]);
  inspect.mockRestore();
  expect((await createLabWildlife(scene, { wildlife: 'off' }, options)).inspect().groundFish).toEqual([]);
});
