import { describe, expect, it } from 'vitest';
import { planned, useCargoPlan } from './cargoPlan';
import { towns } from './directory';
import { memoryStore } from './soloStore';

const chioggia = towns.find((t) => t.name === 'Chioggia')!;

describe('the buyer a cargo was loaded for', () => {
  it('is kept for the next visit, one for each captain of a fleet', () => {
    const store = memoryStore();
    useCargoPlan(store, 4).load('salt', chioggia.id);
    expect(useCargoPlan(store, 4).plan.value).toEqual({ good: 'salt', port: chioggia.id });
    expect(useCargoPlan(store, 5).plan.value).toBeUndefined();
  });
  it('is dropped by a cargo loaded for nobody', () => {
    const store = memoryStore();
    const plans = useCargoPlan(store, null);
    plans.load('salt', chioggia.id);
    plans.load('grain', undefined);
    expect(plans.plan.value).toBeUndefined();
    expect(useCargoPlan(store, null).plan.value).toBeUndefined();
  });
  it('is no plan when the save names no port or good of this chart', () => {
    expect(planned({ good: 'salt', port: 'atlantis' })).toBeUndefined();
    expect(planned({ good: 'moonlight', port: chioggia.id })).toBeUndefined();
    const store = memoryStore();
    store.setItem('maestrale.captain.cargo-plan.v1.solo', '{"good":');
    expect(useCargoPlan(store, null).plan.value).toBeUndefined();
  });
});
