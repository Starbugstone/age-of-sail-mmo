import { ref, shallowRef } from 'vue';
import { dock } from './harbour';
import { newCommandId, OrderRefused, read } from './marketRequest';

export interface Statement {
  serverTimeMs: number;
  balanceMinor: number;
  purseMinor: number;
  withdrawFeeBp: number;
  recent: { captain: string; delta: number; counterparty: string; created_at: string }[];
}
export interface TransferOrder {
  side: 'deposit' | 'withdraw';
  amountMinor: number;
}
/** Where the captain is now. A berth means the helm of a docked ship, where the dock is confirmed first. */
export interface Quay {
  epoch: number | undefined;
  berth?: string;
}

/**
 * The statement, and one transfer at a time. A transfer without a confirmation stays in this page's
 * memory and is sent again as it was, so that the server answers it once (docs/economy.md#fleet-bank).
 */
export function fleetBank() {
  const statement = shallowRef<Statement>();
  const pending = shallowRef<TransferOrder & { commandId: string; epoch: number; sent: boolean }>();
  const busy = ref(false);
  const notice = ref('');

  async function transfer({ epoch, berth }: Quay) {
    if (!pending.value) return;
    if (!pending.value.sent) {
      // The bank has not seen it, so it goes from where the captain is now, perhaps another port than before.
      const next = { ...pending.value, epoch: epoch ?? pending.value.epoch };
      if (berth) await dock(berth, next.epoch);
      pending.value = { ...next, sent: true };
    }
    const { side, commandId, epoch: helm, amountMinor } = pending.value;
    await read('bank/' + side, { commandId, epoch: helm, amountMinor });
    pending.value = undefined;
    notice.value = 'Transfer confirmed.';
  }
  /** Sends `order`, or the transfer that still waits for its confirmation, and reads the statement. */
  async function refresh(quay: Quay, order?: TransferOrder) {
    if (busy.value) return;
    if (order && quay.epoch && !pending.value)
      pending.value = { ...order, commandId: newCommandId(), epoch: quay.epoch, sent: false };
    busy.value = true;
    notice.value = '';
    try {
      await transfer(quay);
      statement.value = await read<Statement>('bank');
    } catch (e) {
      if (e instanceof OrderRefused) pending.value = undefined;
      notice.value += pending.value
        ? 'No confirmation. Retry the same transfer.'
        : ' ' + (e instanceof Error ? e.message : 'Refresh the statement.');
    } finally {
      busy.value = false;
    }
  }
  return { statement, pending, busy, notice, refresh };
}
