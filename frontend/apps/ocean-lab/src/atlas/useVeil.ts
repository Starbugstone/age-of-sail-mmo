import { nextTick, ref } from 'vue';

const CLOSE_MS = 140;
/** Never keep the captain in the dark for a scene that does not report. */
const LONGEST_MS = 6000;
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * A dip through dark between sea and shore. It starts with the tap, hides the build of the next
 * scene and lifts on that scene's second frame. `change` may return a promise that settles once the
 * scene has drawn. Reduced motion changes the scene at once.
 */
export function useVeil() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const drawn = ref(false);
  async function across(change: () => unknown, ready?: Promise<unknown>) {
    if (reduced) {
      await ready;
      change();
      return;
    }
    drawn.value = true;
    try {
      await Promise.all([ready, new Promise((resolve) => setTimeout(resolve, CLOSE_MS))]);
      const shown = change();
      await nextTick();
      await Promise.race([shown, new Promise((resolve) => setTimeout(resolve, LONGEST_MS))]);
      await frame();
      await frame();
    } finally {
      drawn.value = false;
    }
  }
  return { drawn, across };
}
