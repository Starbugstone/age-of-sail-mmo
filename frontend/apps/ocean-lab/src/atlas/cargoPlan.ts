import { shallowRef, type InjectionKey, type ShallowRef } from 'vue';
import { towns } from './directory';
import { goodsById } from './markets';
import type { SoloStore } from './soloStore';

/** The buyer on the order slip when the captain last loaded: where the cargo aboard is bound. */
export interface CargoPlan {
  readonly good: string;
  readonly port: string;
}
export interface CargoPlans {
  readonly plan: Readonly<ShallowRef<CargoPlan | undefined>>;
  /** Loaded for this buyer, or for none the slip named. */
  load(good: string, port: string | undefined): void;
}
export const cargoPlanKey: InjectionKey<CargoPlans> = Symbol('cargoPlan');

const byId = new Map(towns.map((t) => [t.id, t]));
/** What the plan says to do, while there is cargo aboard. */
export function planned(plan: CargoPlan | undefined) {
  const town = plan && byId.get(plan.port);
  const good = plan && goodsById.get(plan.good);
  return town && good && { good: good.name.toLowerCase(), name: town.name, at: town.approach };
}

/**
 * The captain's own choice of buyer, kept in this browser for the log's next step. No rule reads it:
 * the cargo sells anywhere. `captain` keeps the plans of one fleet apart.
 */
export function useCargoPlan(store: SoloStore, captain: number | null): CargoPlans {
  const key = 'maestrale.captain.cargo-plan.v1.' + (captain ?? 'solo');
  let saved: CargoPlan | undefined;
  try {
    saved = (JSON.parse(store.getItem(key) ?? 'null') as CargoPlan | null) ?? undefined;
  } catch {
    /* Unreadable or blocked storage: no plan. */
  }
  const plan = shallowRef(saved);
  return {
    plan,
    load(good, port) {
      plan.value = port ? { good, port } : undefined;
      try {
        store.setItem(key, JSON.stringify(plan.value ?? null));
      } catch {
        /* Private browsing: the plan lasts for the page. */
      }
    },
  };
}
