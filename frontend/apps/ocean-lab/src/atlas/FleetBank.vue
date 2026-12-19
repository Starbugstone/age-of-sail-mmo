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
  <dialog ref="dialog" aria-label="Fleet bank" @cancel="busy && $event.preventDefault()" @close="emit('open', false)">
    <button class="close" :disabled="busy" @click="dialog?.close()">Close bank</button>
    <h2>Fleet bank</h2>
    <p role="status">{{ busy ? 'Checking the ledger…' : notice }}</p>
    <template v-if="statement">
      <p>
        Bank <strong>{{ silver(statement.balanceMinor) }}</strong> · Purse
        <strong>{{ silver(statement.purseMinor) }}</strong> aboard. Pirates can demand a share when you sail.
      </p>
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
        Withdrawal fee ({{ statement.withdrawFeeBp / 100 }}%) {{ silver(fee) }} · Total debit {{ silver(minor + fee) }}
      </p>
      <div v-if="!pending">
        <button :disabled="busy || !epoch || !minor || minor > statement.purseMinor" @click="refresh('deposit')">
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
          {{ age(Date.parse(line.created_at.replace(' ', 'T') + 'Z')) }} · {{ line.captain }} ·
          {{
            line.counterparty === 'sink:fee'
              ? 'Fee'
              : line.counterparty === 'sink:commission'
                ? 'Commission'
                : line.delta > 0
                  ? 'Deposit'
                  : 'Withdrawal'
          }}
          {{ silver(line.delta) }}
        </li>
      </ol>
    </template>
    <button :disabled="busy" @click="refresh()">{{ pending ? 'Retry transfer' : 'Refresh' }}</button>
  </dialog>
</template>
<style scoped>
dialog {
  color: #fff4d6;
  background: #102633;
  border: 1px solid #b99661;
  border-radius: 0.5rem;
  width: min(30rem, 85vw);
  max-height: 80dvh;
  pointer-events: auto;
  text-align: left;
  font:
    1rem/1.45 Georgia,
    serif;
  white-space: normal;
}
dialog::backdrop {
  background: #041923aa;
}
h2,
h3,
strong {
  color: #ffda98;
}
.close {
  float: right;
}
input,
button {
  border: 1px solid #b99661;
  border-radius: 0.35rem;
  padding: 0.55rem;
  font: inherit;
}
input {
  width: 8em;
  background: #fff4d6;
  color: #102633;
}
button {
  background: #143645;
  color: #fff4d6;
  cursor: pointer;
}
button + button {
  margin-left: 0.5rem;
}
button:disabled {
  opacity: 0.55;
  cursor: default;
}
ol {
  padding-left: 1.4rem;
  font-size: 0.94rem;
}
</style>
