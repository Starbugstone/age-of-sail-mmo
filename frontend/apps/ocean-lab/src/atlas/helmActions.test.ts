import { describe, expect, it } from 'vitest';
import { helmActions, helmSlip, quayAdvice } from './helmActions';
import type { Call } from './story/useStories';
import { outpostById } from './outposts';
import { reading } from './readingFixture';
import type { Reading } from './sailing';

describe('helmActions', () => {
  it('offers Dock when moored in range with sails furled and speed under 1 kn', () => {
    expect(helmActions(reading(), { docked: false, docking: false })).toEqual([
      { kind: 'dock', label: 'Dock at Santa Flavia', disabled: false },
      { kind: 'market', label: 'Market', disabled: false },
    ]);
  });

  it('shows disabled Mooring state while docking is in flight', () => {
    expect(helmActions(reading(), { docked: false, docking: true })).toEqual([
      { kind: 'dock', label: 'Mooring…', disabled: true },
    ]);
  });

  it('offers to stop first while she is not ready to dock, and nothing out of reach', () => {
    const free = { docked: false, docking: false };
    const underWay: Partial<Reading>[] = [
      { sails: 'reefed' },
      { rowing: true },
      { speed: 1.2 },
      { target: { x: 100, z: 100 }, legs: [{ x: 100, z: 100 }] },
      { voyage: { status: 'sailing', remainingSeconds: 30 } },
    ];
    for (const patch of underWay)
      expect(helmActions(reading(patch), free)).toEqual([{ kind: 'moor', label: 'Stop and dock', disabled: false }]);
    expect(helmActions(reading({ anchored: true }), free)[0]!.label).toBe('Weigh and dock');
    for (const patch of [{ range: 500 }, { recovering: true }]) expect(helmActions(reading(patch), free)).toEqual([]);
  });

  it('says what the crew is doing under a standing order', () => {
    const state = { docked: false, docking: false, order: 'moor' as const, lostCourse: 'Zadar' };
    expect(helmActions(reading({ speed: 3 }), state)).toEqual([
      { kind: 'moor', label: 'Slowing to dock…', disabled: true },
    ]);
  });

  it('offers a dropped course after what can be done here', () => {
    const state = { docked: false, docking: false, lostCourse: 'Zadar' };
    expect(helmActions(reading({ range: 4000 }), state)).toEqual([
      { kind: 'course', label: 'Back to course · Zadar', disabled: false },
    ]);
    expect(helmActions(reading(), state).map((a) => a.kind)).toEqual(['dock', 'market', 'course']);
  });

  it('returns no quick actions while already docked', () => {
    expect(helmActions(reading({ canFish: true, canRecover: true }), { docked: true, docking: false })).toEqual([]);
  });

  it('offers Cast nets or Trail lines as soon as fishing is available', () => {
    expect(
      helmActions(reading({ range: 1200, canFish: true, netLabel: 'Cast nets' }), {
        docked: false,
        docking: false,
      }),
    ).toEqual([{ kind: 'fish', label: 'Cast nets', disabled: false }]);

    expect(
      helmActions(reading({ range: 4000, sails: 'full', speed: 4, canFish: true, netLabel: 'Trail lines' }), {
        docked: false,
        docking: false,
      }),
    ).toEqual([{ kind: 'fish', label: 'Trail lines', disabled: false }]);
  });

  it('keeps soaking/trailing countdown visible until haul is ready, then enables Haul', () => {
    expect(
      helmActions(reading({ range: 1200, netsOut: true, canFish: false, netLabel: 'Nets soaking · 42 s' }), {
        docked: false,
        docking: false,
      }),
    ).toEqual([{ kind: 'fish', label: 'Nets soaking · 42 s', disabled: true }]);

    expect(
      helmActions(
        reading({
          range: 1200,
          netsOut: true,
          canFish: true,
          netLabel: 'Haul 3 crates of fresh fish · full in 30 s',
        }),
        { docked: false, docking: false },
      ),
    ).toEqual([{ kind: 'fish', label: 'Haul 3 crates of fresh fish · full in 30 s', disabled: false }]);
  });

  it('hides fishing when weighing anchor or during cooldown drying', () => {
    expect(
      helmActions(reading({ range: 1200, weighing: true, canFish: true, netsOut: true, netLabel: 'Cast nets' }), {
        docked: false,
        docking: false,
      }),
    ).toEqual([]);
    expect(
      helmActions(
        reading({ range: 1200, anchored: true, canFish: false, netsOut: false, netLabel: 'Nets drying · 200 s' }),
        {
          docked: false,
          docking: false,
        },
      ),
    ).toEqual([]);
  });

  it('surfaces Row clear of shore alongside Dock or on its own when stranded', () => {
    expect(helmActions(reading({ canRecover: true }), { docked: false, docking: false })).toEqual([
      { kind: 'dock', label: 'Dock at Santa Flavia', disabled: false },
      { kind: 'market', label: 'Market', disabled: false },
      { kind: 'recover', label: 'Row clear of shore', disabled: false },
    ]);
    const stranded = reading({ range: 900, canRecover: true });
    expect(helmActions(stranded, { docked: false, docking: false })).toEqual([
      { kind: 'recover', label: 'Row clear of shore', disabled: false },
    ]);
    // Beside a course to take up too: the pilot may find no way back to it from here.
    expect(helmActions(stranded, { docked: false, docking: false, lostCourse: 'Chioggia' })).toEqual([
      { kind: 'recover', label: 'Row clear of shore', disabled: false },
      { kind: 'course', label: 'Back to course · Chioggia', disabled: false },
    ]);
  });
});

describe('a fort that takes provisions', () => {
  const fort = outpostById('sant-andrea')!;
  const free = { docked: false, docking: false };
  const action = { kind: 'outpost', label: "Dock at Fort Sant'Andrea", disabled: false };

  it('offers its dock beside the town’s, which stays first', () => {
    expect(helmActions(reading({ pos: fort.approach, range: 4000 }), free)).toEqual([action]);
    expect(helmActions(reading({ pos: fort.approach }), free).map((a) => a.kind)).toEqual([
      'dock',
      'market',
      'outpost',
    ]);
    expect(helmActions(reading({ pos: fort.approach, range: 4000 }), { docked: true, docking: false })).toEqual([]);
  });
  it('is offered while the pilot eases her onto the last mark, but not on the way there', () => {
    const { x, z } = fort.approach;
    const easing = { pos: { x: x + 20, z }, range: 4000, speed: 0.9, target: { x, z }, legs: [{ x, z }] };
    expect(helmActions(reading(easing), free)).toEqual([action]);
    const passing: Partial<Reading>[] = [
      { pos: { x: x + 60, z } },
      { speed: 1.2 },
      { sails: 'full' },
      {
        legs: [
          { x, z },
          { x: x + 900, z },
        ],
      },
      // The server refuses the quay until its own voyage has ended.
      { voyage: { status: 'sailing', remainingSeconds: 8 } },
    ];
    for (const not of passing) expect(helmActions(reading({ ...easing, ...not }), free)).toEqual([]);
  });
  it('waits until she has stopped in reach with everything stowed', () => {
    const at = { pos: fort.approach, range: 4000 };
    const underway: Partial<Reading>[] = [{ speed: 2 }, { sails: 'reefed' }, { rowing: true }, { anchored: true }];
    for (const not of underway) expect(helmActions(reading({ ...at, ...not }), free)).toEqual([]);
    const out = { x: fort.approach.x + 700, z: fort.approach.z };
    expect(helmActions(reading({ ...at, pos: out }), free)).toEqual([]);
    expect(quayAdvice(reading({ ...at, pos: out }))).toBe("Approach within 475 m of Fort Sant'Andrea.");
    expect(quayAdvice(reading({ ...at, sails: 'reefed' }))).toBe('Furl sails and stow oars to dock.');
  });
});

describe('advice on docking', () => {
  const off = (overrides: Partial<Reading>) =>
    quayAdvice(
      reading({
        range: 800,
        nearby: { town: { id: 'a', name: 'A', approach: { x: 0, z: 800 } } } as unknown as Reading['nearby'],
        ...overrides,
      }),
    );
  it('helps a ship that is closing on the quay', () => {
    expect(off({ speed: 4, headingRad: 0 })).toBe('Approach within 475 m of the quay.');
  });
  it('keeps quiet when she leaves, follows a course or is well clear', () => {
    expect(off({ speed: 4, headingRad: Math.PI })).toBe('');
    expect(off({ target: { x: 1, z: 1 } })).toBe('');
    expect(off({ range: 1300 })).toBe('');
  });
});

describe('the slip above the helm', () => {
  const slip = (o: { crisis?: boolean; docked?: boolean; story?: Call['kind']; far?: boolean; work?: boolean }) =>
    helmSlip({ crisis: false, docked: true, work: false, ...o, story: o.story && { kind: o.story, far: o.far } });
  it('lets work on the quay be seen past a greeting, and not past a story', () => {
    expect(slip({ story: 'greeting', work: true })).toBe('work');
    expect(slip({ story: 'greeting' })).toBe('greeting');
    expect(slip({ story: 'meet', work: true })).toBe('story');
    expect(slip({ story: 'sight', work: true })).toBe('story');
    expect(slip({ work: true })).toBe('work');
    expect(slip({})).toBeUndefined();
  });
  it('puts a town in need first, but at sea behind a story', () => {
    const near = { crisis: true, work: true };
    for (const story of ['meet', 'sail', 'sight', 'greeting', undefined] as const)
      expect(slip({ ...near, story }), story).toBe('crisis');
    // Within nine kilometres of the town its slip never goes, so behind it a sighting could not be opened at all.
    for (const story of ['meet', 'sail', 'sight'] as const)
      expect(slip({ ...near, docked: false, story }), story).toBe('story');
    expect(slip({ ...near, docked: false })).toBe('crisis');
    // A promise kilometres away leads there for the whole crossing, and must not hide the town all that time.
    expect(slip({ ...near, docked: false, story: 'sail', far: true })).toBe('crisis');
    expect(slip({ docked: false, story: 'sail', far: true })).toBe('story');
  });
});
