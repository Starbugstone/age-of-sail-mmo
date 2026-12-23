<script setup lang="ts">
import { useReportTime } from './reportTime';
import { computed, ref } from 'vue';
import { dock } from './harbour';
import { newCommandId, OrderRefused, read } from './marketRequest';

const props = defineProps<{ epoch: number | undefined; berth?: string; externalButton?: boolean }>();
const emit = defineEmits<{ open: [boolean] }>();
type Statement = {
  serverTimeMs: number;
  balanceMinor: number;
  purseMinor: number;
  withdrawFeeBp: number;
  recent: { captain: string; delta: number; counterparty: string; created_at: string }[];
};
type Transfer = { side: 'deposit' | 'withdraw'; commandId: string; epoch: number; amountMinor: number };
const dialog = ref<HTMLDialogElement>();
const statement = ref<Statement>();
const { age } = useReportTime(() => statement.value?.serverTimeMs);
const pending = ref<{ transfer: Transfer; berth?: string }>();
const amount = ref('');
const busy = ref(false);
const notice = ref('');
const minor = computed(() =>
  /^\d{1,11}(\.\d{1,2})?$/.test(amount.value) ? Math.round(Number(amount.value) * 100) : 0,
);
const fee = computed(() => Math.ceil((minor.value * (statement.value?.withdrawFeeBp ?? 0)) / 10000));
const silver = (n: number) => (n / 100).toFixed(2) + ' silver';

async function refresh(side?: Transfer['side']) {
  if (busy.value) return;
  if (side && props.epoch)
    pending.value = {
      transfer: { side, epoch: props.epoch, commandId: newCommandId(), amountMinor: minor.value },
      berth: props.berth,
    };
  busy.value = true;
  notice.value = '';
  try {
    if (pending.value) {
      const { side, ...body } = pending.value.transfer;
      // Once docked, retry only the transfer so a lost receipt can be recovered after the helm expires.
      if (pending.value.berth) {
        await dock(pending.value.berth, body.epoch);
        pending.value.berth = undefined;
      }
      await read('bank/' + side, body);
      pending.value = undefined;
      amount.value = '';
      notice.value = 'Transfer confirmed.';
    }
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
function open() {
  dialog.value?.showModal();
  emit('open', true);
  if (!pending.value) void refresh();
}
defineExpose({ open });
</script>
<template>
  <button v-if="!externalButton" type="button" aria-haspopup="dialog" @click="open">Bank</button>
  <dialog
    ref="dialog"
    class="m-window"
    aria-label="Fleet bank"
    @cancel="busy && $event.preventDefault()"
    @close="emit('open', false)"
  >
    <header>
      <h2>Fleet bank</h2>
      <button :disabled="busy" @click="dialog?.close()">Close bank</button>
    </header>
    <div class="m-paper m-sheet sheet">
      <p role="status">{{ busy ? 'Checking the ledger…' : notice }}</p>
      <template v-if="statement">
        <dl class="accounts">
          <div>
            <dt>Bank{{ ' ' }}</dt>
            <dd>{{ silver(statement.balanceMinor) }}</dd>
          </div>
          <div>
            <dt>Purse{{ ' ' }}</dt>
            <dd>{{ silver(statement.purseMinor) }}</dd>
          </div>
        </dl>
        <p>Pirates can demand a share of the purse at sea, never of the bank.</p>
        <label
          >Amount in silver
          <input
            v-model.trim="amount"
            inputmode="decimal"
            maxlength="14"
            :disabled="busy || !!pending"
            placeholder="0.00"
        /></label>
        <p>
          Withdrawal fee ({{ statement.withdrawFeeBp / 100 }}%) {{ silver(fee) }} · Total debit
          {{ silver(minor + fee) }}
        </p>
        <div v-if="!pending" class="orders">
          <button
            class="m-primary"
            :disabled="busy || !epoch || !minor || minor > statement.purseMinor"
            @click="refresh('deposit')"
          >
            Deposit
          </button>
          <button
            :disabled="busy || !epoch || !minor || minor + fee > statement.balanceMinor"
            @click="refresh('withdraw')"
          >
            Withdraw
          </button>
        </div>
        <h3>Recent movements</h3>
        <p v-if="!statement.recent.length">No movements yet.</p>
        <ol>
          <li v-for="(line, i) in statement.recent" :key="i">
            <span
              >{{
                line.counterparty === 'sink:fee'
                  ? 'Fee'
                  : line.counterparty === 'sink:commission'
                    ? 'Commission'
                    : line.delta > 0
                      ? 'Deposit'
                      : 'Withdrawal'
              }}{{ ' ' }}</span
            >
            <b :class="{ out: line.delta < 0 }">{{ silver(line.delta) }}</b>
            <small>{{ line.captain }} · {{ age(Date.parse(line.created_at.replace(' ', 'T') + 'Z')) }}</small>
          </li>
        </ol>
      </template>
      <button :disabled="busy" @click="refresh()">{{ pending ? 'Retry transfer' : 'Refresh' }}</button>
    </div>
  </dialog>
</template>
<style scoped>
.sheet {
  display: grid;
  gap: 0.7em;
}
.sheet > * {
  margin: 0;
}
.accounts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6em;
}
.accounts div {
  padding: 0.55em 0.8em;
  border: 1px solid var(--m-line);
  border-radius: 4px;
  background: var(--m-deep);
}
.accounts :is(dt, dd) {
  margin: 0;
}
.accounts dt {
  color: var(--m-dim);
  font-size: 0.9em;
}
.accounts dd {
  color: var(--m-title);
  font: 600 1.25em/1.3 var(--m-serif);
}
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.8em;
  font-weight: 700;
}
input {
  width: 9em;
  text-align: right;
}
.orders {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6em;
}
ol {
  display: grid;
  gap: 1px;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 0.8em;
  padding: 0.35em 0;
  border-bottom: 1px dotted var(--m-line);
}
li b {
  color: var(--m-good);
}
li b.out {
  color: var(--m-bad);
}
li small {
  grid-column: 1 / -1;
}
</style>
