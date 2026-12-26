import { shallowRef } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planned, useCargoPlan } from './cargoPlan';
import { towns } from './directory';
import { memoryStore } from './soloStore';
import type { Hold } from './usePurse';

const salt = shallowRef<Hold | undefined>({ salt: 4 });
const chioggia = towns.find((t) => t.name === 'Chioggia')!;

beforeEach(() => void vi.stubGlobal('window', new EventTarget()));
afterEach(() => void vi.unstubAllGlobals());

describe('the buyer a cargo was loaded for', () => {
  it('is kept for the next visit', () => {
    const store = memoryStore();
    useCargoPlan(store, salt).load('salt', chioggia.id);
    expect(useCargoPlan(store, salt).plan.value).toEqual({ good: 'salt', port: chioggia.id });
  });
  it('is dropped by a cargo loaded for nobody', () => {
    const store = memoryStore();
    const plans = useCargoPlan(store, salt);
    plans.load('salt', chioggia.id);
    plans.load('grain', undefined);
    expect(plans.plan.value).toBeUndefined();
    expect(useCargoPlan(store, salt).plan.value).toBeUndefined();
  });
  it('ends with the cargo it was made for, whatever else is aboard', () => {
    const hold = shallowRef<Hold | undefined>({ salt: 4, grain: 10 });
    const { plan, load } = useCargoPlan(memoryStore(), hold);
    load('salt', chioggia.id);
    expect(plan.value?.good).toBe('salt');
    hold.value = { salt: 0, grain: 10 };
    expect(plan.value).toBeUndefined();
    hold.value = { grain: 10 };
    expect(plan.value).toBeUndefined();
  });
  it('is no plan when the save names no port or good of this chart', () => {
    expect(planned({ good: 'salt', port: 'atlantis' })).toBeUndefined();
    expect(planned({ good: 'moonlight', port: chioggia.id })).toBeUndefined();
  });
  it('is no plan when any part of the note is damaged', () => {
    const wrong = [null, 0, 'x', [], {}, undefined];
    const notes = [
      '',
      '{"good":',
      ...wrong.map((note) => JSON.stringify(note) ?? 'undefined'),
      ...wrong.map((good) => JSON.stringify({ good, port: chioggia.id })),
      ...wrong.map((port) => JSON.stringify({ good: 'salt', port })),
    ];
    for (const note of notes) {
      vi.stubGlobal('window', new EventTarget());
      const store = memoryStore();
      store.setItem('maestrale.solo.cargo-plan.v1', note);
      const plans = useCargoPlan(store, salt);
      expect(plans.plan.value, note).toBeUndefined();
      plans.load('salt', chioggia.id);
      expect(plans.plan.value?.port).toBe(chioggia.id);
    }
  });
});
