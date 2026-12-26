import { defineAsyncComponent, type Component } from 'vue';
import { twice } from './later';
import { inTime } from './useVeil';

const tookBack = <T extends Component>(load: () => Promise<{ default: T }>, failed: () => void) =>
  defineAsyncComponent(() =>
    load().catch((e: unknown) => {
      failed();
      throw e;
    }),
  );

/** A part whose file loads when it is shown. `failed` hears of it when the file fails twice. */
export const lateSlip = <T extends Component>(load: () => Promise<{ default: T }>, failed: () => void) =>
  tookBack(() => twice(load), failed);

/**
 * A window whose file loads when it opens. The keys, the chart and the town rest under an open window, so
 * `failed` takes it back when the file fails twice or is late. A late file opens nothing by itself; the next
 * opening asks again.
 */
export const lateWindow = <T extends Component>(load: () => Promise<{ default: T }>, failed: () => void) =>
  tookBack(() => inTime(twice(load)), failed);
