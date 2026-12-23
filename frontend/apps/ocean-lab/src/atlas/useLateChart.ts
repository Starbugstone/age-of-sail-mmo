import { ref } from 'vue';
import { inTime } from './useVeil';

const failed = 'The chart did not load. Check the connection and open it again.';
const READ_MS = 10_000;

/**
 * Opens the chart once its files are here. The ship sails on while they load. A file that fails or is
 * late leaves `notice`, and the same button or key tries again.
 */
export function useLateChart(load: () => Promise<unknown>, open: () => void, limit?: () => Promise<unknown>) {
  const notice = ref('');
  let here = false,
    asking = false;
  /** Whether the chart can open now. If not, it is fetched, and opens when it comes. */
  function ready() {
    if (here || asking) return here;
    asking = true;
    notice.value = 'Unrolling the chart…';
    void inTime(load(), limit?.())
      .then(
        () => {
          here = true;
          notice.value = '';
          open();
        },
        () => {
          notice.value = failed;
          setTimeout(() => {
            if (!asking) notice.value = '';
          }, READ_MS);
        },
      )
      .finally(() => (asking = false));
    return false;
  }
  return { notice, ready };
}
