import { describe, expect, it } from 'vitest';
import { Roster } from './roster';
import { makeEntry, T0 } from './testing';
import { evaluatePlan } from './trajectory';
import { DEFAULT_TUNING } from './tuning';

const FADE = DEFAULT_TUNING.departFadeMs;
const ids = (entries: { actorId: number }[]): number[] => entries.map((entry) => entry.actorId);

describe('Roster', () => {
  it('reports spawned, updated and departed actors', () => {
    const roster = new Roster();
    const first = roster.apply([makeEntry(7), makeEntry(9)], T0);
    expect(ids(first.spawned)).toEqual([7, 9]);
    expect(first.updated).toEqual([]);
    expect(first.departed).toEqual([]);
    expect(first.removed).toEqual([]);

    // 7 gets a newer plan, 9 is unchanged, 11 is new.
    const second = roster.apply([makeEntry(7, { rev: 2 }), makeEntry(9), makeEntry(11)], T0 + 3000);
    expect(ids(second.spawned)).toEqual([11]);
    expect(ids(second.updated)).toEqual([7]);
    expect(second.departed).toEqual([]);

    const third = roster.apply([makeEntry(11)], T0 + 6000);
    expect(third.spawned).toEqual([]);
    expect(third.updated).toEqual([]);
    expect(third.departed.sort()).toEqual([7, 9]);
    expect(roster.actorIds().sort()).toEqual([11, 7, 9]);
  });

  it('keeps the newer plan when an older one is listed again', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7, { rev: 5 })], T0);
    const change = roster.apply([makeEntry(7, { rev: 4, start: { x: 999 } })], T0 + 3000);
    expect(change.updated).toEqual([]);
    expect(roster.entry(7)?.plan.rev).toBe(5);
    expect(roster.pose(7, T0 + 3000)?.x).toBe(0);
  });

  it('reports a renamed captain or a changed hull as updated', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7)], T0);
    const change = roster.apply([{ ...makeEntry(7), hullId: 'hero-merchant' }], T0 + 3000);
    expect(ids(change.updated)).toEqual([7]);
    expect(roster.entry(7)?.hullId).toBe('hero-merchant');
  });

  it('reports a captain going away or coming back as updated', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7)], T0);
    expect(ids(roster.apply([{ ...makeEntry(7), away: true }], T0 + 3000).updated)).toEqual([7]);
    expect(roster.entry(7)?.away).toBe(true);
    expect(ids(roster.apply([{ ...makeEntry(7), away: true }], T0 + 6000).updated)).toEqual([]);
    expect(ids(roster.apply([makeEntry(7)], T0 + 9000).updated)).toEqual([7]);
  });

  it('fades a departed actor, then removes it', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7)], T0);
    expect(roster.opacity(7, T0)).toBe(1);
    expect(roster.opacity(8, T0)).toBe(0);
    const left = T0 + 3000;
    expect(roster.apply([], left).departed).toEqual([7]);
    expect(roster.opacity(7, left)).toBe(1);
    expect(roster.opacity(7, left + FADE / 4)).toBeCloseTo(0.75, 12);
    expect(roster.opacity(7, left + FADE / 2)).toBeCloseTo(0.5, 12);
    expect(roster.opacity(7, left + FADE)).toBe(0);
    expect(roster.opacity(7, left + FADE * 3)).toBe(0);
    // It keeps sailing its last plan while it fades.
    expect(roster.pose(7, left + FADE / 2)).toEqual(evaluatePlan(makeEntry(7).plan, left + FADE / 2));

    expect(roster.sweep(left + FADE - 1)).toEqual([]);
    expect(roster.apply([], left + FADE - 1).departed).toEqual([]);
    expect(roster.sweep(left + FADE)).toEqual([7]);
    expect(roster.sweep(left + FADE)).toEqual([]);
    expect(roster.pose(7, left + FADE)).toBeNull();
    expect(roster.entry(7)).toBeNull();
    expect(roster.actorIds()).toEqual([]);
  });

  it('removes faded actors on apply as well', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7), makeEntry(9)], T0);
    roster.apply([makeEntry(9)], T0 + 3000);
    const change = roster.apply([makeEntry(9)], T0 + 3000 + FADE);
    expect(change.removed).toEqual([7]);
    expect(roster.actorIds()).toEqual([9]);
  });

  it('restores an actor that returns while fading', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7)], T0);
    roster.apply([], T0 + 3000);
    expect(roster.opacity(7, T0 + 4000)).toBeCloseTo(0.5, 12);
    const back = roster.apply([makeEntry(7)], T0 + 4000);
    expect(back.spawned).toEqual([]);
    expect(ids(back.updated)).toEqual([7]);
    expect(roster.opacity(7, T0 + 4000)).toBe(1);
    expect(roster.sweep(T0 + 60_000)).toEqual([]);
    expect(roster.opacity(7, T0 + 60_000)).toBe(1);
  });

  it('spawns an actor again when it returns after removal', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7, { epoch: 4 })], T0);
    roster.apply([], T0 + 3000);
    // A captain whose row was reset comes back with a lower epoch: a fresh track accepts it.
    const back = roster.apply([makeEntry(7, { epoch: 1 })], T0 + 3000 + FADE);
    expect(back.removed).toEqual([7]);
    expect(ids(back.spawned)).toEqual([7]);
    expect(roster.entry(7)?.plan.epoch).toBe(1);
  });

  it('uses the first of two entries for the same actor', () => {
    const roster = new Roster();
    const change = roster.apply([makeEntry(7, { rev: 2 }), makeEntry(7, { rev: 3 })], T0);
    expect(ids(change.spawned)).toEqual([7]);
    expect(roster.entry(7)?.plan.rev).toBe(2);
  });

  it('blends a listed actor onto its newer plan', () => {
    const roster = new Roster();
    roster.apply([makeEntry(7)], T0);
    const t = T0 + 3000;
    const drawn = roster.pose(7, t);
    roster.apply([makeEntry(7, { rev: 2, t0: t, start: { x: 15, z: (drawn?.z ?? 0) + 5 } })], t);
    expect(roster.pose(7, t)?.x).toBeCloseTo(drawn?.x ?? Number.NaN, 9);
    expect(roster.pose(7, t + 5000)?.x).toBeCloseTo(15, 9);
  });

  it('clears everyone for a scene change', () => {
    const roster = new Roster({ departFadeMs: 500 });
    roster.apply([makeEntry(7), makeEntry(9)], T0);
    expect(roster.clear().sort()).toEqual([7, 9]);
    expect(roster.actorIds()).toEqual([]);
  });
});
