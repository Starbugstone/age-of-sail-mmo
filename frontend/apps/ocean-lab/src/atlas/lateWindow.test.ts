import { expect, it, vi } from 'vitest';
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue';
import { lateWindow } from './lateWindow';

/** What is on the page, without a browser. */
function page() {
  const texts = new Set<object>();
  const { createApp } = createRenderer<object, object>({
    insert: (node) => void texts.add(node),
    remove: (node) => void texts.delete(node),
    createElement: (tag) => ({ tag }),
    createText: () => ({}),
    createComment: () => ({}),
    setText: () => undefined,
    setElementText: () => undefined,
    parentNode: () => ({}),
    nextSibling: () => null,
    patchProp: () => undefined,
  });
  return { createApp, shown: (tag: string) => [...texts].some((node) => 'tag' in node && node.tag === tag) };
}

const log = { [Symbol.toStringTag]: 'Module', default: defineComponent(() => () => h('log')) };
function helm(load: () => Promise<typeof log>) {
  const open = ref(false);
  const Log = lateWindow(load, () => (open.value = false));
  const { createApp, shown } = page();
  const app = createApp(() => (open.value ? h(Log) : null));
  app.config.errorHandler = () => undefined;
  app.mount({});
  return { open, shown };
}

it('closes again when its file fails, and opens once the file can be had', async () => {
  const load = vi.fn(async () => log);
  load.mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(Error('offline'));
  const { open, shown } = helm(load);

  open.value = true;
  await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(open.value).toBe(false));
  await nextTick();
  expect(shown('log')).toBe(false);

  open.value = true;
  await vi.waitFor(() => expect(shown('log')).toBe(true));
  expect(open.value).toBe(true);
  expect(load).toHaveBeenCalledTimes(3);
});

it.each(['arrives', 'fails'])('closes again when its file is late, and nothing happens when that %s', async (how) => {
  vi.useFakeTimers();
  let end = () => {};
  const late = new Promise<typeof log>((resolve, reject) => {
    end = () => (how === 'fails' ? reject(Error('offline')) : resolve(log));
  });
  const load = vi.fn(async () => log).mockReturnValueOnce(late);
  const { open, shown } = helm(load);

  open.value = true;
  await vi.advanceTimersByTimeAsync(5000);
  expect(open.value).toBe(true);
  await vi.advanceTimersByTimeAsync(2000);
  expect(open.value).toBe(false);

  end();
  await vi.advanceTimersByTimeAsync(10_000);
  expect([open.value, shown('log')]).toEqual([false, false]);

  open.value = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect([open.value, shown('log')]).toEqual([true, true]);
  vi.useRealTimers();
});
