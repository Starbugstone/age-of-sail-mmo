import { ref, shallowRef } from 'vue';
import { dock } from './harbour';
import { berthKept, losesCaptain, newCommandId, OrderRefused, read } from './marketRequest';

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
 * What the bank itself answers: after it has looked for the receipt of this transfer, or to amounts that it
 * never takes (MarketService::bank). Any other refusal, such as a session that ended, says nothing about a
 * transfer that was sent before.
 */
const decided = new Set([
  'invalid_order',
  'invalid_amount',
  'idempotency_conflict',
  'helm_required',
  'dock_required',
  'port_unknown',
  'no_bank',
  'bank_balance',
  'insufficient_balance',
]);
/** The server's words. A lost line or a timeout has only the browser's, which say nothing to a captain. */
const why = (e: unknown) =>
  e instanceof Error && !(e instanceof TypeError || e instanceof DOMException) ? ' ' + e.message : '';

/**
 * The statement, and one transfer at a time. A transfer without an answer from the bank stays in this
 * page's memory and is sent again as it was, so that it counts once (docs/economy.md#fleet-bank).
 */
export function fleetBank() {
  const statement = shallowRef<Statement>();
  const pending = shallowRef<TransferOrder & { commandId: string; epoch: number; sent: boolean }>();
  const busy = ref(false);
  const notice = ref('');

  async function send(waiting: NonNullable<typeof pending.value>, { epoch, berth }: Quay) {
    if (!waiting.sent) {
      // The bank has not seen it, so it goes from where the captain is now, perhaps another port than before.
      const next = { ...waiting, epoch: epoch ?? waiting.epoch };
      if (berth) await dock(berth, next.epoch);
      if (!(await berthKept())) throw Error('The mooring ended.');
      pending.value = waiting = { ...next, sent: true };
    }
    const { side, commandId, epoch: helm, amountMinor } = waiting;
    await read('bank/' + side, { commandId, epoch: helm, amountMinor });
  }
  /** The balances shown may be of another account by now. */
  function hide(e: unknown) {
    if (losesCaptain(e)) statement.value = undefined;
  }
  async function consult() {
    try {
      statement.value = await read<Statement>('bank');
    } catch (e) {
      hide(e);
      notice.value += why(e) || ' Refresh the statement.';
    }
  }
  async function once<T>(act: () => Promise<T>, keep = false) {
    if (busy.value) return;
    busy.value = true;
    if (!keep) notice.value = '';
    try {
      return await act();
    } finally {
      busy.value = false;
    }
  }
  /** Reads the statement. A transfer that waits goes on waiting. `keep` leaves the last notice in place. */
  const refresh = (keep = false) => once(consult, keep);
  /** Sends the transfer that waits, or else `order`, then reads the statement. True once it is confirmed. */
  const transfer = (quay: Quay, order?: TransferOrder) =>
    once(async () => {
      if (order && quay.epoch && !pending.value)
        pending.value = { ...order, commandId: newCommandId(), epoch: quay.epoch, sent: false };
      if (!pending.value) return false;
      try {
        await send(pending.value, quay);
        pending.value = undefined;
        notice.value = 'Transfer confirmed.';
      } catch (e) {
        if (e instanceof OrderRefused && decided.has(e.refusal.code ?? '')) {
          // Under a newer helm the bank's reason is about the old one, and says nothing about this berth.
          const reason = pending.value?.epoch === quay.epoch ? why(e) : '';
          pending.value = undefined;
          notice.value = 'The bank did not make this transfer.' + reason + ' You can order it again.';
        } else notice.value = (pending.value?.sent ? 'No confirmation.' : 'The transfer has not left.') + why(e);
        hide(e);
        return false;
      }
      await consult();
      return true;
    });
  /** Only while the bank cannot have it. */
  function drop() {
    if (busy.value || pending.value?.sent) return;
    pending.value = undefined;
    notice.value = '';
  }
  return { statement, pending, busy, notice, refresh, transfer, drop };
}
