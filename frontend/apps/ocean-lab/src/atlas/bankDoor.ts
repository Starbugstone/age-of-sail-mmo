import { computed, ref } from 'vue';

const labels = { ready: 'Bank', opening: 'Opening bank…', failed: 'Bank did not open. Try again.' };

/**
 * The way into the Bank window. It counts as open only once its file is here, so the berth and the town
 * keep their controls until then. The last choice counts: a window opened meanwhile stays in front.
 */
export function bankDoor(load: () => Promise<unknown>) {
  /** Undefined until the bank is first opened. Its window then stays, with a transfer that has no confirmation yet. */
  const open = ref<boolean>();
  const state = ref<keyof typeof labels>('ready');
  /** Only the newest attempt may open the window or say that it failed. */
  let attempt = 0;
  async function choose() {
    if (state.value === 'opening') return;
    const mine = ++attempt;
    state.value = 'opening';
    const loaded = await load().then(
      () => true,
      () => false,
    );
    if (mine !== attempt) return;
    state.value = loaded ? 'ready' : 'failed';
    if (loaded) open.value = true;
  }
  /** The player chose something else. */
  function pass() {
    if (state.value === 'opening') attempt++;
    state.value = 'ready';
  }
  /** Tells later whether the bank was chosen since now. */
  function since() {
    const before = attempt;
    return () => attempt !== before;
  }
  return { open, label: computed(() => labels[state.value]), choose, pass, since };
}
