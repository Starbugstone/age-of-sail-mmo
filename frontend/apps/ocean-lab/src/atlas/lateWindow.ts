import { defineAsyncComponent, type Component } from 'vue';
import { twice } from './later';
import { inTime } from './useVeil';

/**
 * A window whose file loads when it opens. The keys, the chart and the town rest under an open window, so
 * `failed` takes it back when the file fails twice or is late. A late file opens nothing by itself; the next
 * opening asks again.
 */
export const lateWindow = <T extends Component>(load: () => Promise<{ default: T }>, failed: () => void) =>
  defineAsyncComponent(() =>
    inTime(twice(load)).catch((e: unknown) => {
      failed();
      throw e;
    }),
  );
