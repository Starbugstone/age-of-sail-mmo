import { computed, onScopeDispose, shallowRef, type InjectionKey, type Ref } from 'vue';
import { towns } from './directory';
import { goodsById } from './markets';
import { quayPoint } from './tradeDesk';
import { savedElsewhere, type SoloStore } from './soloStore';
import { soloTradeKey } from './soloTrade';
import { carries, type Hold } from './usePurse';

/** The buyer on the order slip when the captain last loaded: where the cargo aboard is bound. */
export interface CargoPlan {
  readonly good: string;
  readonly port: string;
}
export interface CargoPlans {
  readonly plan: Readonly<Ref<CargoPlan | undefined>>;
  /** Loaded for this buyer, or for none the slip named. */
  load(good: string, port: string | undefined): void;
}
export const cargoPlanKey: InjectionKey<CargoPlans> = Symbol('cargoPlan');

const byId = new Map(towns.map((t) => [t.id, t]));
/** What the plan says to do. */
export function planned(plan: CargoPlan | undefined) {
  const town = plan && byId.get(plan.port);
  const good = plan && goodsById.get(plan.good);
  return town && good && { good: good.name.toLowerCase(), name: town.name, at: town.approach, quay: quayPoint(town) };
}

/**
 * The captain's own choice of buyer, kept in the `notes` (soloStore.ts) for the log's next step. No
 * rule reads it: the cargo sells anywhere. The plan holds only while some of that good is in the
 * `hold`: sold, stored or lost, there is nothing left to deliver. Another tab of the same solo voyage
 * may load for another buyer, so the note is read again with the hold (usePurse.ts).
 */
export function useCargoPlan(notes: SoloStore, hold: Readonly<Ref<Hold | undefined>>): CargoPlans {
  const key = 'maestrale.solo.cargo-plan.v1';
  function noted() {
    try {
      const saved = JSON.parse(notes.getItem(key) ?? 'null') as CargoPlan | null;
      // A damaged note names no port or good, and counts as none.
      return saved && planned(saved) ? saved : undefined;
    } catch {
      return undefined; // Unreadable or blocked storage.
    }
  }
  const chosen = shallowRef(noted());
  const elsewhere = (e: StorageEvent) => {
    if (e.key === key || savedElsewhere(e, soloTradeKey)) chosen.value = noted();
  };
  window.addEventListener('storage', elsewhere);
  onScopeDispose(() => window.removeEventListener('storage', elsewhere), true);
  return {
    plan: computed(() => (chosen.value && carries(hold.value, chosen.value.good) ? chosen.value : undefined)),
    load(good, port) {
      chosen.value = port ? { good, port } : undefined;
      try {
        notes.setItem(key, JSON.stringify(chosen.value ?? null));
      } catch {
        /* Private browsing: the plan lasts for the page. */
      }
    },
  };
}
