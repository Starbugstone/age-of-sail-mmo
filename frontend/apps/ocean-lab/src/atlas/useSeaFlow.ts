import { computed, shallowRef, watch, type Ref } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { CourseMemory, type LostCourse } from './courseMemory';
import { helmActions } from './helmActions';
import type { Reading, sail } from './sailing';
import type { SoloStore } from './soloStore';
import { orderStep, type StandingOrder } from './standingOrder';

type Sea = Pick<Awaited<ReturnType<typeof sail>>, 'stop' | 'anchor' | 'fish' | 'plot'>;

/**
 * The short way through the loops at sea: one tap stops the ship and docks or casts the nets, and
 * one tap takes up a course dropped by a touch of the helm. Every step goes through the ordinary
 * orders, so their rules and refusals stand.
 */
export function useSeaFlow(sea: {
  ship: Readonly<Ref<Reading | undefined>>;
  docked: Readonly<Ref<boolean>>;
  docking: Readonly<Ref<boolean>>;
  onChart: Readonly<Ref<boolean>>;
  game(): Sea | undefined;
  dock(): Promise<void>;
  /** Where a solo voyage keeps its course. On the shared sea the server does. */
  store?: SoloStore | undefined;
}) {
  const { ship, docked, docking } = sea;
  const order = shallowRef<StandingOrder>();
  const lost = shallowRef<LostCourse>();
  const memory = new CourseMemory(sea.store);
  let givenMs = 0,
    acting = false,
    anchoring = false;

  function give(next: StandingOrder) {
    if (!ship.value) return;
    sea.game()?.stop();
    givenMs = ship.value.utcMs;
    anchoring = false;
    order.value = next;
  }

  async function carryOn(now: Reading) {
    const standing = order.value;
    // Only a reading taken after the order shows whether the crew is still at it.
    if (!standing || acting || now.utcMs <= givenMs) return;
    const step = docked.value ? 'drop' : orderStep(standing, now);
    if (step === 'wait') return;
    // One try at the anchor: it says itself why it does not hold here.
    if (step === 'drop' || (step === 'anchor' && anchoring)) return (order.value = undefined);
    acting = true;
    try {
      if (step === 'anchor') {
        anchoring = true;
        await sea.game()?.anchor();
        givenMs = now.utcMs;
      } else {
        order.value = undefined;
        await (step === 'dock' ? sea.dock() : sea.game()?.fish());
      }
    } finally {
      acting = false;
    }
  }

  watch(ship, (now) => {
    if (!now) return;
    memory.observe(now, sea.onChart.value);
    lost.value = memory.lost;
    void carryOn(now);
  });

  function forget() {
    memory.forget();
    lost.value = undefined;
  }

  async function resume() {
    const game = sea.game();
    const stops: readonly Vec2[] = lost.value?.stops ?? [];
    for (const [i, stop] of stops.entries()) if (!(await game?.plot(stop, i > 0))) return;
  }

  const actions = computed(() =>
    ship.value
      ? helmActions(ship.value, {
          docked: docked.value,
          docking: docking.value,
          order: order.value,
          lostCourse: lost.value?.name,
        })
      : [],
  );
  return { actions, give, resume, forget };
}
