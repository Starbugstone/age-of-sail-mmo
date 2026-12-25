import { onBeforeUnmount, ref, watch, type Ref } from 'vue';

/** How tall an element stands, 0 while it is not there. */
export function useHeight(el: Readonly<Ref<HTMLElement | undefined>>): Readonly<Ref<number>> {
  const height = ref(0);
  const measure = () => (height.value = el.value?.offsetHeight ?? 0);
  const sizes = new ResizeObserver(measure);
  watch(
    el,
    (now) => {
      sizes.disconnect();
      if (now) sizes.observe(now);
      measure();
    },
    { flush: 'post' },
  );
  onBeforeUnmount(() => sizes.disconnect());
  return height;
}
