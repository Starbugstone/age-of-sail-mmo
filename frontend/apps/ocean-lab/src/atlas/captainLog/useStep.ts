import { shallowRef, watch, type Ref } from 'vue';
import type { CargoPlan } from '../cargoPlan';
import type { Bearings, Step } from './logGuide';
import type { Pursuit } from './pursuit';

/** The step the chart marks. It follows the ship by her `place`, which moves in coarse steps there. */
export function useChartStep(
  now: { readonly goal?: Pursuit; readonly ship?: Partial<Bearings> },
  place: Readonly<Ref<unknown>>,
  plan?: Readonly<Ref<CargoPlan | undefined>>,
) {
  const step = shallowRef<Step>();
  watch(
    [() => now.goal, place, () => plan?.value, () => now.ship?.laden],
    () => {
      const { goal, ship } = now;
      step.value = goal && ship && goal.step(ship as Bearings, plan?.value);
    },
    { immediate: true },
  );
  return step;
}

/**
 * The next step of the goal or commission in hand, written once a second: bearings arrive five times a
 * second and the words change far less often. A new goal, deed, buyer or cargo is written at once.
 */
export function useStep(
  now: { readonly pursuit: Pursuit; readonly ship: Bearings },
  plan?: Readonly<Ref<CargoPlan | undefined>>,
) {
  const read = () => now.pursuit.step(now.ship, plan?.value);
  const step = shallowRef<Step>(read());
  let writtenAt = now.ship.utcMs;
  const write = () => {
    writtenAt = now.ship.utcMs;
    step.value = read();
  };
  watch([() => now.pursuit, () => plan?.value, () => now.ship.laden], write);
  watch(
    () => now.ship,
    (ship) => {
      if (ship.utcMs - writtenAt >= 1000) write();
    },
  );
  return step;
}
