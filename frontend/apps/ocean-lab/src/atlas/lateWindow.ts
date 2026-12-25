import { defineAsyncComponent, type Component } from 'vue';
import { twice } from './later';

/**
 * A window whose file loads when it opens. The keys, the chart and the town rest under an open window, so
 * `failed` takes it back when the file fails twice. The next opening asks again.
 */
export const lateWindow = <T extends Component>(load: () => Promise<{ default: T }>, failed: () => void) =>
  defineAsyncComponent(() =>
    twice(load).catch((e: unknown) => {
      failed();
      throw e;
    }),
  );
