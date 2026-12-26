import { computed, ref } from 'vue';
import { walkKeys } from '../port/walk';

const labels = { ready: 'Bank', opening: 'Opening bank…', failed: 'Bank did not open. Try again.' };

const controls = 'button, a, summary, label, input, select, [role="button"]';
/** Keys that only walk, steer or go to a control. Pressing a control with one of them is a click. */
const idleKeys = new Set([...walkKeys, 'Tab', 'Enter', 'Space', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight']);
/** The player pressed a control or a shortcut, whatever that opens or closes. */
function chooses(e: Event) {
  if (e.type === 'keydown') return !idleKeys.has((e as KeyboardEvent).code);
  return !!(e.target as Partial<Element> | null)?.closest?.(controls);
}

/**
 * The way into the Bank window. It counts as open only once its file is here, so the berth and the town
 * keep their controls until then. The player's last choice counts: any control or shortcut pressed
 * meanwhile gives the Bank up. What the game opens by itself, such as the menu after a town that did
 * not load, does not.
 */
export function bankDoor(load: () => Promise<unknown>) {
  /** Undefined until the bank is first opened. Its window then stays, with a transfer that has no confirmation yet. */
  const open = ref<boolean>();
  const state = ref<keyof typeof labels>('ready');
  /** Only the newest attempt may open the window or say that it failed. */
  let attempt = 0;
  function watchChoices(on: boolean) {
    // Before the control itself hears of it, so that the Bank button can start afresh.
    for (const type of ['click', 'keydown'])
      if (on) window.addEventListener(type, onChoice, true);
      else window.removeEventListener(type, onChoice, true);
  }
  function onChoice(e: Event) {
    if (chooses(e)) pass();
  }
  async function choose() {
    if (state.value === 'opening') return;
    const mine = ++attempt;
    state.value = 'opening';
    watchChoices(true);
    const loaded = await load().then(
      () => true,
      () => false,
    );
    if (mine !== attempt) return;
    state.value = loaded ? 'ready' : 'failed';
    if (!loaded) return;
    watchChoices(false);
    open.value = true;
  }
  /** The player chose something else. */
  function pass() {
    watchChoices(false);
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
