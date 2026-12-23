import { describe, expect, it } from 'vitest';
import { Roster, type MovementPlan, type RosterEntry } from '@aos/net-sync';
import {
  captainLabel,
  drawableHull,
  MAX_LABEL_CHARS,
  outOfView,
  planViews,
  quantizedOpacity,
  takesTurn,
} from './rosterView';

describe('roster → views', () => {
  it('creates a model for each new actor and keeps the drawn ones', () => {
    const plan = planViews(new Map([[1, 'hero-merchant']]), [
      { actorId: 1, hullId: 'hero-merchant' },
      { actorId: 2, hullId: 'lateen-coaster' },
    ]);
    expect(plan).toEqual({ create: [{ actorId: 2, hullId: 'lateen-coaster' }], dispose: [] });
  });

  it('disposes of actors no longer held by the roster', () => {
    const plan = planViews(
      new Map([
        [1, 'hero-merchant'],
        [3, 'three-mast-trader'],
      ]),
      [{ actorId: 1, hullId: 'hero-merchant' }],
    );
    expect(plan).toEqual({ create: [], dispose: [3] });
  });

  it('replaces the model when a captain changes hull', () => {
    const plan = planViews(new Map([[1, 'hero-merchant']]), [{ actorId: 1, hullId: 'three-mast-trader' }]);
    expect(plan).toEqual({ create: [{ actorId: 1, hullId: 'three-mast-trader' }], dispose: [1] });
  });

  it('draws an unknown hull with the fallback and does not reload it every time', () => {
    expect(drawableHull('galleon-of-doom')).toBe('hero-merchant');
    const first = planViews(new Map(), [{ actorId: 4, hullId: 'galleon-of-doom' }]);
    expect(first.create).toEqual([{ actorId: 4, hullId: 'hero-merchant' }]);
    expect(planViews(new Map([[4, 'hero-merchant']]), [{ actorId: 4, hullId: 'galleon-of-doom' }])).toEqual({
      create: [],
      dispose: [],
    });
  });

  it('ignores a duplicated actor', () => {
    const plan = planViews(new Map(), [
      { actorId: 5, hullId: 'hero-merchant' },
      { actorId: 5, hullId: 'lateen-coaster' },
    ]);
    expect(plan.create).toEqual([{ actorId: 5, hullId: 'hero-merchant' }]);
  });

  it('keeps a departing ship until its fade ends, then drops it (with the real Roster)', () => {
    const roster = new Roster({ departFadeMs: 2000 });
    const entry = (actorId: number): RosterEntry => ({
      actorId,
      kind: 'captain',
      name: `Captain ${actorId}`,
      hullId: 'hero-merchant',
      plan: plan(actorId),
      away: false,
    });
    const wanted = () => roster.actorIds().map((actorId) => ({ actorId, hullId: roster.entry(actorId)!.hullId }));
    const drawn = new Map<number, string>();
    const sync = () => {
      const p = planViews(drawn, wanted());
      for (const id of p.dispose) drawn.delete(id);
      for (const s of p.create) drawn.set(s.actorId, s.hullId);
    };
    roster.apply([entry(1), entry(2)], 1_000);
    sync();
    expect([...drawn.keys()].sort()).toEqual([1, 2]);
    roster.apply([entry(1)], 4_000);
    sync();
    expect(drawn.has(2)).toBe(true);
    expect(roster.opacity(2, 5_000)).toBeCloseTo(0.5);
    roster.sweep(6_000);
    sync();
    expect([...drawn.keys()]).toEqual([1]);
  });
});

describe('labels and fades', () => {
  it('cleans and bounds captain names', () => {
    expect(captainLabel('  Ada\u0007   Lovelace\n')).toBe('Ada Lovelace');
    expect(captainLabel('\u0000\u0001')).toBe('Unnamed captain');
    const long = captainLabel('x'.repeat(80));
    expect([...long]).toHaveLength(MAX_LABEL_CHARS);
    expect(long.endsWith('…')).toBe(true);
  });

  it('quantizes opacity to 5 % steps, clamped', () => {
    expect(quantizedOpacity(1.2)).toBe(1);
    expect(quantizedOpacity(-0.1)).toBe(0);
    expect(quantizedOpacity(Number.NaN)).toBe(0);
    expect(quantizedOpacity(0.512)).toBe(0.5);
    expect(quantizedOpacity(0.526)).toBe(0.55);
  });
});

function plan(actorId: number): MovementPlan {
  return {
    v: 1,
    actorId,
    sceneId: 'sea:lab-region',
    epoch: 1,
    rev: 1,
    t0: 0,
    start: { x: 0, z: 0, h: 0, v: 0 },
    legs: [{ ms: 30_000, w: 0, vt: 3, tau: 4, s: 4.3 }],
    endMs: 30_000,
    end: 'open',
  };
}

describe('takesTurn', () => {
  const moved = (id: number, range: number, fov = 0.8) =>
    [0, 1, 2, 3, 4, 5].filter((frame) => takesTurn(id, frame, range, fov)).length;

  it('moves a near ship every frame and a distant one every third', () => {
    expect(moved(-7, 300)).toBe(6);
    expect([-7, -8, -9, 4821].map((id) => moved(id, 1500))).toEqual([2, 2, 2, 2]);
    expect([0, 1, 2].map((id) => takesTurn(id, 0, 1500, 0.8))).toEqual([true, false, false]);
  });

  it('moves a distant ship every frame while the glass is on it', () => {
    expect(moved(-7, 1500, 0.17)).toBe(6);
  });
});

it('lets a ship rest only when she is astern of the camera or far to one side', () => {
  const plane = (x: number, z: number, d = 0) => ({ normal: { x, z }, d });
  // An eye at the origin that looks north, with 45 degrees to either side.
  const planes = [
    plane(0, 1, -1),
    plane(0, -1, 9000),
    plane(Math.SQRT1_2, Math.SQRT1_2),
    plane(-Math.SQRT1_2, Math.SQRT1_2),
  ];
  const rests = (x: number, z: number) => outOfView(planes, { x, z });
  expect([rests(0, 300), rests(0, 12_000), rests(320, 300), rests(20, -30)]).toEqual([false, false, false, false]);
  expect([rests(0, -100), rests(600, 300), rests(-600, 300)]).toEqual([true, true, true]);
  expect(outOfView([], { x: 0, z: -900 })).toBe(false);
});
