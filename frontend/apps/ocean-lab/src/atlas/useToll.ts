import { ref } from 'vue';
import { newCommandId, read } from './marketRequest';
import { silver } from './useFactionSignals';

type Demand = { targetId: number; name: string; issuedMs: number; deadlineMs: number; amountMinor: number };

export function useToll() {
  const demand = ref<Demand>();
  const safe = ref<number[]>([]);
  const notice = ref('');
  const sending = ref(false);
  const failure = ref('');
  let settled = 0;
  let retry = '';

  function sync(value: unknown) {
    const row = value as (Partial<Demand> & { safe?: number[]; status?: string }) | null;
    safe.value = Array.isArray(row?.safe) ? row.safe.filter(Number.isSafeInteger) : [];
    const previous = demand.value;
    demand.value = undefined;
    if (
      !row ||
      typeof row.name !== 'string' ||
      !row.issuedMs ||
      row.issuedMs <= settled ||
      ![row.targetId, row.issuedMs, row.deadlineMs, row.amountMinor].every(Number.isSafeInteger)
    )
      return;
    const current = row as Demand;
    if (row.status === 'open') {
      demand.value = current;
      if (previous?.issuedMs !== current.issuedMs) {
        failure.value = '';
        retry = newCommandId();
      }
    } else if (row.status === 'cargo' || row.status === 'paid') {
      settled = current.issuedMs;
      notice.value =
        row.status === 'cargo'
          ? current.name + ' took cargo worth ' + silver(current.amountMinor) + '.'
          : 'Paid ' + silver(current.amountMinor) + ' to ' + current.name + ' for safe passage.';
    }
  }

  async function answer(action: 'pay' | 'refuse', epoch?: number) {
    const current = demand.value;
    if (!epoch || !current || sending.value) return;
    sending.value = true;
    failure.value = '';
    try {
      const receipt = await read<{ purseMinor: number }>('movement/factions/toll', {
        commandId: retry + '-' + action,
        action,
        epoch,
        targetId: current.targetId,
        issuedMs: current.issuedMs,
      });
      settled = current.issuedMs;
      if (demand.value?.issuedMs === settled) demand.value = undefined;
      if (action === 'pay') safe.value.push(current.targetId);
      notice.value =
        action === 'pay'
          ? 'Paid ' +
            silver(current.amountMinor) +
            ' to ' +
            current.name +
            ' for safe passage. Purse aboard · ' +
            silver(receipt.purseMinor)
          : 'Refused the toll from ' + current.name + '. The challenge continues.';
    } catch (error) {
      failure.value = error instanceof Error ? error.message : 'No reply. Retry the toll.';
    } finally {
      sending.value = false;
    }
  }
  return { demand, safe, notice, sending, failure, sync, answer };
}
