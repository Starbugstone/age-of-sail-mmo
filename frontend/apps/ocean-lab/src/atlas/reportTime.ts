import { ref, watch } from 'vue';

/** "just now", "12 min ago", "3 h ago", "2 days ago", against the server's clock. */
export function ago(atMs: number, nowMs: number) {
  const min = Math.max(0, Math.floor((nowMs - atMs) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const hours = Math.floor(min / 60);
  if (hours < 48) return hours + ' h ago';
  return Math.floor(hours / 24) + ' days ago';
}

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
