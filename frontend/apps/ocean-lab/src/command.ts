/**
 * Commands that the server answers in the online game (`LabCommand` in @aos/trade-lab). The lab
 * authority answers synchronously, so offline everything below runs in the same tick as before.
 */
import { ref } from 'vue';

export const CONFIRMING = 'Confirming…';
export const OFFLINE_ONLY = 'Offline demo only — opens when ships sail on server time';

function isPromise<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof (value as { then?: unknown } | null)?.then === 'function';
}

/** Runs `onOk` with the result: at once for a value, when it resolves for a promise. */
export function settle<T, U>(result: Promise<T>, onOk: (value: T) => U): Promise<U>;
export function settle<T, U>(result: T | Promise<T>, onOk: (value: T) => U): U | Promise<U>;
export function settle<T, U>(result: T | Promise<T>, onOk: (value: T) => U): U | Promise<U> {
  return isPromise(result) ? result.then(onOk) : onOk(result);
}

/**
 * One command in flight per dialog. While a server answer is pending, `pending` is true (disable the
 * buttons and show CONFIRMING) and further commands are ignored.
 */
export function useCommand() {
  const pending = ref(false);
  function run<T>(command: () => T | Promise<T> | undefined, onResult: (value: T) => void): void {
    if (pending.value) return;
    const result = command();
    if (result === undefined) return;
    if (!isPromise(result)) {
      onResult(result);
      return;
    }
    pending.value = true;
    void result.then(onResult).finally(() => {
      pending.value = false;
    });
  }
  return { pending, run };
}
