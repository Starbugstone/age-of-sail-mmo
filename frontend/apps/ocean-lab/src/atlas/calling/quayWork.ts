import { computed, shallowRef, watch, type Ref } from 'vue';
import type { Giver } from '../quest/questMark';
import { twice } from '../later';
import type { patronById } from './tales';
import { workById, type TaskState } from './callingRules';

interface QuayCall {
  kind: 'over' | 'decide' | 'board' | 'trait';
  title: string;
}

/** The patron's name comes with the log. A captain can still hand over a paper if the words never arrive. */
export function quayWork(quay: Readonly<Ref<QuayCall | undefined>>, task: Ref<TaskState>) {
  const names = shallowRef<typeof patronById>();
  const patron = computed(() => {
    const kind = quay.value?.kind;
    const hand = task.value.now;
    return hand && (kind === 'over' || kind === 'decide') ? workById.get(hand.work)?.patron : undefined;
  });
  watch(
    patron,
    (id) => {
      if (id && !names.value)
        void twice(() => import('./tales')).then(
          (words) => (names.value = words.patronById),
          () => undefined,
        );
    },
    { immediate: true },
  );
  return computed<Giver | undefined>(() => {
    const call = quay.value;
    if (!call || call.kind === 'trait') return;
    if (call.kind === 'board')
      return { from: 'work', key: 'work:board', id: 'board', mark: 'offer', title: call.title, who: 'Notice board' };
    const id = patron.value;
    const hand = task.value.now;
    if (!id || !hand) return;
    return {
      from: 'work',
      key: 'work:' + hand.key,
      id,
      mark: 'return',
      title: call.title,
      who: names.value?.get(id)?.name ?? 'Commission agent',
    };
  });
}
