import { ref, watch } from 'vue';
import { ago } from './marketMoves';

// Advance the age of an open report between reads without trusting the device's wall clock.
export function useReportTime(issued: () => number | undefined) {
  const now = ref(issued() ?? 0);
  watch(
    issued,
    (at, _, cleanup) => {
      if (!at) return;
      const began = performance.now();
      now.value = at;
      const timer = globalThis.setInterval(() => {
        now.value = at + performance.now() - began;
      }, 30000);
      cleanup(() => globalThis.clearInterval(timer));
    },
    { immediate: true },
  );
  return {
    age: (at: number) => (now.value && Number.isFinite(at) ? ago(at, now.value) : 'time unknown'),
    expected: (at: number) => expectedIn(at, now.value),
  };
}

export function expectedIn(due: number, now: number) {
  const mins = Math.ceil((due - now) / 60000);
  if (mins <= 0) return 'Due by now · check the quay';
  if (mins < 60) return 'Expected in ' + mins + ' min';
  return 'Expected in ' + Math.floor(mins / 60) + ' h' + (mins % 60 ? ' ' + (mins % 60) + ' min' : '');
}
