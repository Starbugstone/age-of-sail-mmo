import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchPostEffect } from 'vue';
import { isFormControl } from './input';
import { hasHudModal, type LabState } from './state';

// Short landscape phones have a wide layout viewport but very little room above the helm.
const phoneLayout = '(max-width: 720px), (max-width: 1000px) and (max-height: 500px)';

export function useSailingMenu(s: LabState) {
  const layout = window.matchMedia(phoneLayout);
  const landscape = window.matchMedia('(orientation: landscape)');
  const compact = ref(layout.matches);
  const menuOpen = ref(false);
  const raidsOpen = ref(false);
  const instrumentsOpen = ref(false);
  const bottomHud = ref<HTMLElement | null>(null);
  const toggle = ref<HTMLButtonElement | null>(null);
  const brief = computed(() => compact.value && !menuOpen.value);
  let returnToMenu = false;

  function resize() {
    compact.value = layout.matches;
    menuOpen.value = false;
    instrumentsOpen.value = false;
  }

  // Measure only on layout changes. Reading layout in the render loop would stall the sea view.
  // Opening the instruments or a menu should never pull the ship out from under a finger.
  watchPostEffect((cleanup) => {
    const bar = bottomHud.value;
    if (!bar || !compact.value) {
      s.ui.helmInset = 0;
      return;
    }
    // The mini chart and helm stay put when the point of sail or speed text wraps.
    const map = bar.querySelector<HTMLElement>('.minimap')!;
    const helm = bar.querySelector<HTMLElement>('.helm-frame')!;
    const observer = new ResizeObserver(() => {
      if (!instrumentsOpen.value && window.innerHeight > 0) {
        const top = Math.min(map.getBoundingClientRect().top, helm.getBoundingClientRect().top);
        s.ui.helmInset = 1 - top / window.innerHeight;
      }
    });
    observer.observe(map);
    observer.observe(helm);
    observer.observe(bar.parentElement!);
    cleanup(() => observer.disconnect());
  });

  function showPiracy() {
    raidsOpen.value = !raidsOpen.value;
    menuOpen.value = false;
  }

  function dismiss() {
    menuOpen.value = false;
    raidsOpen.value = false;
    toggle.value?.focus({ preventScroll: true });
  }

  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || hasHudModal(s.ui) || s.ui.contact) return;
    if (!menuOpen.value && !raidsOpen.value && !instrumentsOpen.value) return;
    if (isFormControl(event.target)) return;
    // The helm's Escape shortcut would otherwise also clear the plotted course.
    event.preventDefault();
    if (menuOpen.value || raidsOpen.value) dismiss();
    else instrumentsOpen.value = false;
  }

  watch(
    () => hasHudModal(s.ui),
    (open) => {
      if (open) {
        // A dialog opened from this disclosure outlives its initiating button.
        returnToMenu = menuOpen.value;
        menuOpen.value = false;
      } else if (returnToMenu) {
        returnToMenu = false;
        void nextTick(() => toggle.value?.focus({ preventScroll: true }));
      }
    },
  );
  watch(
    () => !s.ui.hudVisible || !!s.ui.ashore || !!s.ui.contact || !!s.trade?.patrol.battle,
    (away) => {
      if (away) {
        menuOpen.value = raidsOpen.value = instrumentsOpen.value = false;
        returnToMenu = false;
      }
    },
  );
  watch(menuOpen, (open) => {
    if (open) instrumentsOpen.value = raidsOpen.value = false;
  });

  onMounted(() => {
    layout.addEventListener('change', resize);
    landscape.addEventListener('change', resize);
    window.addEventListener('keydown', escape, true);
  });
  onBeforeUnmount(() => {
    layout.removeEventListener('change', resize);
    landscape.removeEventListener('change', resize);
    window.removeEventListener('keydown', escape, true);
  });
  return { compact, menuOpen, brief, toggle, dismiss, bottomHud, instrumentsOpen, raidsOpen, showPiracy };
}
