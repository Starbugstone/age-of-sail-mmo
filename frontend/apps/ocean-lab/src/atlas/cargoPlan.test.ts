import { shallowRef } from 'vue';
import { describe, expect, it } from 'vitest';
import { planned, useCargoPlan } from './cargoPlan';
import { towns } from './directory';
import { memoryStore } from './soloStore';
import type { Hold } from './usePurse';

const salt = shallowRef<Hold | undefined>({ salt: 4 });
const chioggia = towns.find((t) => t.name === 'Chioggia')!;

describe('the buyer a cargo was loaded for', () => {
  it('is kept for the next visit, one for each captain of a fleet', () => {
    const store = memoryStore();
    useCargoPlan(store, 4, salt).load('salt', chioggia.id);
    expect(useCargoPlan(store, 4, salt).plan.value).toEqual({ good: 'salt', port: chioggia.id });
    expect(useCargoPlan(store, 5, salt).plan.value).toBeUndefined();
  });
  it('is dropped by a cargo loaded for nobody', () => {
    const store = memoryStore();
    const plans = useCargoPlan(store, null, salt);
    plans.load('salt', chioggia.id);
    plans.load('grain', undefined);
    expect(plans.plan.value).toBeUndefined();
    expect(useCargoPlan(store, null, salt).plan.value).toBeUndefined();
  });
  it('ends with the cargo it was made for, whatever else is aboard', () => {
    const hold = shallowRef<Hold | undefined>({ salt: 4, grain: 10 });
    const { plan, load } = useCargoPlan(memoryStore(), null, hold);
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
    const store = memoryStore();
    store.setItem('maestrale.captain.cargo-plan.v1.solo', '{"good":');
    expect(useCargoPlan(store, null, salt).plan.value).toBeUndefined();
  });
});
