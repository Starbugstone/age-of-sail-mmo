import { ref, watch } from 'vue';
import { newCommandId, read } from './marketRequest';
import { silver } from './useFactionSignals';

type Demand = { targetId: number; name: string; issuedMs: number; deadlineMs: number; amountMinor: number };

export function useChallengeWarning(
  challenger: () => number | undefined,
  panelOpponent: () => number | undefined,
  helmTime: () => number | undefined,
) {
  const until = ref(0);
  watch([challenger, panelOpponent], ([id, opponent], [, previousOpponent]) => {
    // Dismiss must not reveal the old opponent's challenge. A different
    // patrol that arrived behind the result panel still gets its full warning.
    const now = helmTime();
    until.value = id && id !== previousOpponent && !opponent && now !== undefined ? now + 8000 : 0;
  });
  return until;
}

export function useToll(pursuit?: (epoch: number, receipt: { duel?: unknown; appliedAtMs?: unknown }) => void) {
  const demand = ref<Demand>();
  const safe = ref<number[]>([]);
  const notice = ref('');
  const sending = ref(false);
  const failure = ref('');
  const settled = new Map<number, number>();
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
      ![row.targetId, row.issuedMs, row.deadlineMs, row.amountMinor].every(Number.isSafeInteger) ||
      row.issuedMs <= (settled.get(row.targetId!) ?? 0)
    )
      return;
    const current = row as Demand;
    if (row.status === 'open') {
      demand.value = current;
      if (previous?.targetId !== current.targetId || previous?.issuedMs !== current.issuedMs) {
        failure.value = '';
        retry = newCommandId();
      }
    } else if (row.status === 'cargo' || row.status === 'paid') {
      settled.set(current.targetId, current.issuedMs);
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
      const receipt = await read<{ purseMinor: number; duel?: unknown; appliedAtMs?: unknown }>(
        'movement/factions/toll',
        {
          commandId: retry + '-' + action,
          action,
          epoch,
          targetId: current.targetId,
          issuedMs: current.issuedMs,
        },
      );
      settled.set(current.targetId, current.issuedMs);
      if (demand.value?.targetId === current.targetId && demand.value?.issuedMs === current.issuedMs)
        demand.value = undefined;
      if (action === 'pay' && !safe.value.includes(current.targetId)) safe.value.push(current.targetId);
      if (action === 'refuse' && receipt.duel) {
        notice.value = '';
        pursuit?.(epoch, receipt);
        return;
      }
      notice.value =
        action === 'pay'
          ? 'Paid ' +
            silver(current.amountMinor) +
            ' to ' +
            current.name +
            ' for safe passage. Purse aboard · ' +
            silver(receipt.purseMinor)
          : 'Refused the toll from ' + current.name + '.';
    } catch (error) {
      failure.value = error instanceof Error ? error.message : 'No reply. Retry the toll.';
    } finally {
      sending.value = false;
    }
  }
  return { demand, safe, notice, sending, failure, sync, answer };
}
