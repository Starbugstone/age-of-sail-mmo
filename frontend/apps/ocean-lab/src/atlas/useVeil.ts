import { nextTick, ref } from 'vue';

const CLOSE_MS = 140;
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * A dip through dark between sea and shore. It starts with the tap, hides the build of the next
 * scene and lifts on that scene's second frame. Reduced motion changes the scene at once.
 */
export function useVeil() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const drawn = ref(false);
  async function across(change: () => void, ready?: Promise<unknown>) {
    if (reduced) {
      await ready;
      return change();
    }
    drawn.value = true;
    try {
      await Promise.all([ready, new Promise((resolve) => setTimeout(resolve, CLOSE_MS))]);
      change();
      await nextTick();
      await frame();
      await frame();
    } finally {
      drawn.value = false;
    }
  }
  return { drawn, across };
}
