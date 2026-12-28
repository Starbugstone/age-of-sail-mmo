import { shallowRef } from 'vue';
import { keepNote, type SoloStore } from './soloStore';

/**
 * Orders that wait for their answer, or whose reward has not been told yet. Written down in this browser, so
 * that a reload or another tab asks again. Each tab adds and removes only its own rows.
 */
export function unansweredOrders<T extends { readonly commandId: string }>(
  store: SoloStore,
  key: string,
  readable: (saved: unknown) => T | undefined,
) {
  /** Also what the browser had no room for. */
  const own = shallowRef<readonly T[]>([]);
  function saved(): T[] {
    try {
      const rows = JSON.parse(store.getItem(key) || '[]') as unknown;
      return Array.isArray(rows) ? rows.flatMap((row) => readable(row) ?? []) : [];
    } catch {
      return [];
    }
  }
  function change(commandId: string, next: readonly T[]) {
    const changed = (rows: readonly T[]) => [...rows.filter((r) => r.commandId !== commandId), ...next];
    own.value = changed(own.value);
    const rows = changed(saved());
    keepNote(store, key, rows.length ? JSON.stringify(rows) : '');
  }
  return {
    all(): readonly T[] {
      const mine = own.value;
      return [...mine, ...saved().filter((r) => !mine.some((m) => m.commandId === r.commandId))];
    },
    keep: (order: T) => change(order.commandId, [order]),
    drop: (commandId: string) => change(commandId, []),
  };
}
