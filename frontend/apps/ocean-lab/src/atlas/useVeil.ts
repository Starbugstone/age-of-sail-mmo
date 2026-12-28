import { nextTick, ref } from 'vue';

const CLOSE_MS = 140;
/** Never keep the captain in the dark for a file that does not come or a scene that does not report. */
const LONGEST_S = 6;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
/** Counted in seconds that the page lived through: a frozen one costs a single second, and what came meanwhile gets its turn. */
async function longest() {
  for (let s = 0; s < LONGEST_S; s++) await wait(1000);
}
/** Settles with `ready`, or fails when it takes longer than anyone should stand in the dark. */
export const inTime = <T>(ready: T | Promise<T>, late: Promise<unknown> = longest()) =>
  Promise.race([ready, late.then(() => Promise.reject(Error('Still loading. Try again in a moment.')))]);

/**
 * A dip through dark between sea and shore. It starts with the tap, hides the build of the next
 * scene and lifts on that scene's second frame. `change` may return a promise that settles once the
 * scene is up. Reduced motion changes the scene at once. When `ready` fails or is late the scene does
 * not change and this rejects.
 */
export function useVeil() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const drawn = ref(false);
  async function across(change: () => unknown, ready?: Promise<unknown>) {
    // One limit for the file and the scene together.
    const late = longest();
    const here = inTime(ready, late);
    if (reduced) {
      await here;
      change();
      return;
    }
    drawn.value = true;
    try {
      await Promise.all([here, wait(CLOSE_MS)]);
      const shown = change();
      await nextTick();
      await Promise.race([shown, late]);
      await frame();
      await frame();
    } finally {
      drawn.value = false;
    }
  }
  return { drawn, across };
}
