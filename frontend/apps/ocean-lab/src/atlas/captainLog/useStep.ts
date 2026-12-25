import { shallowRef, watch, type Ref } from 'vue';
import type { CargoPlan } from '../cargoPlan';
import { nextStep, type Bearings, type Step } from './logGuide';
import type { Goal, LogState } from './logRules';

/** The step the chart marks. It follows the ship by her `place`, which moves in coarse steps there. */
export function useChartStep(
  now: { readonly goal?: Goal; readonly log?: LogState; readonly ship?: Partial<Bearings> },
  place: Readonly<Ref<unknown>>,
  plan?: Readonly<Ref<CargoPlan | undefined>>,
) {
  const step = shallowRef<Step>();
  watch(
    [() => now.goal, () => now.log, place, () => plan?.value, () => now.ship?.laden],
    () => {
      const { goal, log, ship } = now;
      step.value = goal && log && ship ? nextStep(goal, log, ship as Bearings, plan?.value) : undefined;
    },
    { immediate: true },
  );
  return step;
}

/**
 * The next step of the goal in hand, written once a second: bearings arrive five times a second and
 * the words change far less often. A new goal, deed, buyer or cargo is written at once.
 */
export function useStep(
  now: { readonly goal: Goal; readonly log: LogState; readonly ship: Bearings },
  plan?: Readonly<Ref<CargoPlan | undefined>>,
) {
  const read = () => nextStep(now.goal, now.log, now.ship, plan?.value);
  const step = shallowRef<Step>(read());
  let writtenAt = now.ship.utcMs;
  const write = () => {
    writtenAt = now.ship.utcMs;
    step.value = read();
  };
  watch([() => now.goal, () => now.log, () => plan?.value, () => now.ship.laden], write);
  watch(
    () => now.ship,
    (ship) => {
      if (ship.utcMs - writtenAt >= 1000) write();
    },
  );
  return step;
}
